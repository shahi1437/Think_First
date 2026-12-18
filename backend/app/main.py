import asyncio
import ipaddress
import re
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from contextlib import asynccontextmanager, suppress

import structlog
from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError

from app.api.v1.health import health_router
from app.api.v1.profiles import process_pending_profile_avatar_cleanup_batch
from app.api.v1.router import api_v1_router
from app.core.config import IPNetwork, Settings, get_settings
from app.core.database import (
    begin_request_sql_metrics,
    end_request_sql_metrics,
    get_db_manager,
)
from app.core.errors import AppError, register_exception_handlers
from app.core.http_client import close_shared_http_client, init_shared_http_client
from app.core.logging import configure_logging, get_logger
from app.core.monitoring import init_error_reporting
from app.core.rate_limit import InMemorySlidingWindowRateLimiter
from app.schemas.common import ErrorResponse
from app.services.execution.cloud_worker import (
    CloudExecutionConsumer,
    start_cloud_consumer_if_configured,
    stop_cloud_consumer,
)
from app.services.execution.embedded_worker import (
    EmbeddedExecutionWorker,
    start_embedded_worker_if_enabled,
    stop_embedded_worker,
)

_REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
_MUTATING_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
logger = get_logger(__name__)


async def _run_profile_avatar_cleanup_worker(settings: Settings) -> None:
    while True:
        try:
            await process_pending_profile_avatar_cleanup_batch(settings)
        except (SQLAlchemyError, TimeoutError) as exc:
            logger.error(
                "profile_avatar_cleanup_worker_database_failure",
                error_type=type(exc).__name__,
            )
        except AppError as exc:
            logger.warning(
                "profile_avatar_cleanup_worker_unavailable",
                error_code=exc.code,
            )
        await asyncio.sleep(60)


def _apply_security_headers(response: Response, *, path: str, is_production: bool = False) -> None:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=()",
    )
    if is_production:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    if path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
        )


def _parse_ip(raw: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        return ipaddress.ip_address(cleaned)
    except ValueError:
        return None


def _is_ip_in_networks(
    ip_addr: ipaddress.IPv4Address | ipaddress.IPv6Address,
    networks: Sequence[IPNetwork],
) -> bool:
    return any(ip_addr in network for network in networks)


def _extract_client_ip(
    request: Request,
    *,
    settings: Settings,
    trusted_networks: Sequence[IPNetwork],
) -> str:
    """Resolve client IP without trusting forwarding headers from untrusted peers.

    Forwarding headers are inspected ONLY when the direct TCP peer matches
    `TRUSTED_PROXY_CIDRS`. When trusted, an explicitly configured edge header
    (`TRUSTED_PROXY_CLIENT_IP_HEADER`) is checked first; otherwise `X-Forwarded-For`
    is walked right-to-left peeling at most `TRUSTED_PROXY_HOPS - 1` intermediate
    trusted proxy hops.
    """
    peer_host = (request.client.host or "").strip() if request.client else ""
    if not peer_host:
        return "unknown"

    peer_ip = _parse_ip(peer_host)
    if peer_ip is None or not trusted_networks or not _is_ip_in_networks(peer_ip, trusted_networks):
        return peer_host

    if settings.trusted_proxy_client_ip_header:
        edge_ip = _parse_ip(request.headers.get(settings.trusted_proxy_client_ip_header, ""))
        if edge_ip is not None:
            return str(edge_ip)

    forwarded = request.headers.get("X-Forwarded-For", "").strip()
    if forwarded:
        hops = [hop.strip() for hop in forwarded.split(",") if hop.strip()]
        max_intermediate_skips = max(settings.trusted_proxy_hops - 1, 0)
        skipped = 0
        for raw_hop in reversed(hops):
            parsed = _parse_ip(raw_hop)
            if parsed is None:
                return peer_host
            if skipped < max_intermediate_skips and _is_ip_in_networks(parsed, trusted_networks):
                skipped += 1
                continue
            return str(parsed)

    return str(peer_ip)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = getattr(app.state, "settings", None) or get_settings()
    app.state.http_client = await init_shared_http_client()
    embedded_worker: EmbeddedExecutionWorker | None = None
    cloud_consumer: CloudExecutionConsumer | None = None
    profile_avatar_cleanup_task: asyncio.Task[None] | None = None
    if settings.app_env != "test":
        embedded_worker = start_embedded_worker_if_enabled(settings=settings)
        cloud_consumer = start_cloud_consumer_if_configured(settings=settings)
        if settings.supabase_url and settings.supabase_service_role_key:
            profile_avatar_cleanup_task = asyncio.create_task(
                _run_profile_avatar_cleanup_worker(settings),
                name="profile-avatar-cleanup",
            )
    prod_issues = settings.validate_production_readiness()
    if prod_issues:
        logger.warning("production_config_warnings", warnings=prod_issues)
    logger.info(
        "application_startup",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        embedded_worker_active=embedded_worker is not None,
        cloud_consumer_active=cloud_consumer is not None,
        profile_avatar_cleanup_active=profile_avatar_cleanup_task is not None,
    )
    try:
        yield
    finally:
        if profile_avatar_cleanup_task is not None:
            profile_avatar_cleanup_task.cancel()
            with suppress(asyncio.CancelledError):
                await profile_avatar_cleanup_task
        if cloud_consumer is not None:
            await stop_cloud_consumer(cloud_consumer)
        if embedded_worker is not None:
            await stop_embedded_worker(embedded_worker)
        await close_shared_http_client()
        await get_db_manager().dispose()
        logger.info("application_shutdown")


def create_app(settings: Settings | None = None) -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    resolved_settings = settings or get_settings()
    configure_logging(resolved_settings.log_level)
    init_error_reporting(resolved_settings)

    app = FastAPI(
        title=resolved_settings.app_name,
        version=resolved_settings.app_version,
        description="Modular monolith API for CodeMentor AI (Think_First).",
        lifespan=_lifespan,
        docs_url="/docs" if resolved_settings.app_env != "production" else None,
        redoc_url="/redoc" if resolved_settings.app_env != "production" else None,
        openapi_url="/openapi.json" if resolved_settings.app_env != "production" else None,
    )
    app.state.settings = resolved_settings

    write_limiter = InMemorySlidingWindowRateLimiter(window_seconds=60.0)
    join_limiter = InMemorySlidingWindowRateLimiter(window_seconds=60.0)
    portal_verify_limiter = InMemorySlidingWindowRateLimiter(window_seconds=60.0)
    invite_inspect_limiter = InMemorySlidingWindowRateLimiter(window_seconds=60.0)
    worker_internal_limiter = InMemorySlidingWindowRateLimiter(window_seconds=60.0)
    trusted_proxy_networks = resolved_settings.parsed_trusted_proxy_networks()

    @app.middleware("http")
    async def request_context_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        incoming_id = request.headers.get("X-Request-ID", "").strip()
        request_id = incoming_id if _REQUEST_ID_PATTERN.match(incoming_id) else str(uuid.uuid4())
        request.state.request_id = request_id

        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)

        path = request.url.path
        is_prod = resolved_settings.app_env == "production"
        max_bytes = resolved_settings.max_request_body_bytes
        content_length_raw = request.headers.get("Content-Length")
        if content_length_raw is not None:
            try:
                content_length = int(content_length_raw.strip())
            except ValueError:
                content_length = -1
            if content_length < 0:
                payload = ErrorResponse(
                    code="INVALID_CONTENT_LENGTH",
                    message="Invalid Content-Length header.",
                    details={},
                    request_id=request_id,
                )
                resp = JSONResponse(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    content=payload.model_dump(),
                )
                resp.headers["X-Request-ID"] = request_id
                _apply_security_headers(resp, path=path, is_production=is_prod)
                return resp
            if content_length > max_bytes:
                payload = ErrorResponse(
                    code="PAYLOAD_TOO_LARGE",
                    message="Request body exceeds maximum allowed size.",
                    details={"max_bytes": max_bytes},
                    request_id=request_id,
                )
                resp = JSONResponse(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    content=payload.model_dump(),
                )
                resp.headers["X-Request-ID"] = request_id
                _apply_security_headers(resp, path=path, is_production=is_prod)
                return resp
        elif request.method in _MUTATING_METHODS:
            # Enforce body-size limit even for Transfer-Encoding: chunked payloads (CR-38).
            received = 0
            chunks: list[bytes] = []
            async for chunk in request.stream():
                received += len(chunk)
                if received > max_bytes:
                    payload = ErrorResponse(
                        code="PAYLOAD_TOO_LARGE",
                        message="Request body exceeds maximum allowed size.",
                        details={"max_bytes": max_bytes},
                        request_id=request_id,
                    )
                    resp = JSONResponse(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        content=payload.model_dump(),
                    )
                    resp.headers["X-Request-ID"] = request_id
                    _apply_security_headers(resp, path=path, is_production=is_prod)
                    return resp
                chunks.append(chunk)
            request._body = b"".join(chunks)

        normalized_path = path.rstrip("/")
        should_rate_limit = resolved_settings.rate_limit_enabled and (
            (request.method in _MUTATING_METHODS and path.startswith("/api/v1/"))
            or (
                request.method == "GET"
                and normalized_path
                in {
                    "/api/v1/users/teacher-invitations/inspect",
                    "/api/v1/users/me/profile/avatar",
                }
            )
        )
        if should_rate_limit or normalized_path == "/api/v1/demo/run":
            client_ip = _extract_client_ip(
                request,
                settings=resolved_settings,
                trusted_networks=trusted_proxy_networks,
            )
            request.state.client_ip = client_ip
        if should_rate_limit:
            if normalized_path == "/api/v1/student/classes/join":
                decision = join_limiter.check(
                    f"join:{client_ip}",
                    limit=resolved_settings.class_join_rate_limit_per_minute,
                )
            elif normalized_path == "/api/v1/users/me/verify-portal":
                decision = portal_verify_limiter.check(
                    f"portal_verify:{client_ip}",
                    limit=resolved_settings.portal_verify_rate_limit_per_minute,
                )
            elif normalized_path == "/api/v1/users/teacher-invitations/inspect":
                decision = invite_inspect_limiter.check(
                    f"invite_inspect:{client_ip}",
                    limit=max(resolved_settings.class_join_rate_limit_per_minute, 20),
                )
            elif path.startswith("/api/v1/internal/execution-worker/"):
                # Always rate-limit by client IP before authentication; never trust unverified
                # caller-supplied X-Worker-ID headers to mint fresh rate-limit buckets (CR2-16).
                decision = worker_internal_limiter.check(
                    f"worker_ip:{client_ip}",
                    limit=max(resolved_settings.api_write_rate_limit_per_minute * 4, 240),
                )
            else:
                decision = write_limiter.check(
                    f"write:{client_ip}",
                    limit=resolved_settings.api_write_rate_limit_per_minute,
                )
            if not decision.allowed:
                payload = ErrorResponse(
                    code="RATE_LIMITED",
                    message="Too many requests. Please slow down and try again shortly.",
                    details={"retry_after_seconds": decision.retry_after_seconds},
                    request_id=request_id,
                )
                resp = JSONResponse(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    content=payload.model_dump(),
                )
                resp.headers["Retry-After"] = str(decision.retry_after_seconds)
                resp.headers["X-Request-ID"] = request_id
                _apply_security_headers(resp, path=path, is_production=is_prod)
                return resp

        start = time.perf_counter()
        sql_metrics, sql_token = begin_request_sql_metrics()
        try:
            response = await call_next(request)
        finally:
            end_request_sql_metrics(sql_token)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        db_ms = round(sql_metrics.db_ms, 2)
        sql_queries = sql_metrics.query_count

        response.headers["X-Request-ID"] = request_id
        response.headers["Server-Timing"] = (
            f'app;dur={duration_ms}, db;dur={db_ms};desc="q={sql_queries}"'
        )
        _apply_security_headers(response, path=path, is_production=is_prod)
        logger.info(
            "http_request",
            method=request.method,
            path=path,
            status_code=response.status_code,
            duration_ms=duration_ms,
            db_ms=db_ms,
            sql_queries=sql_queries,
        )
        if duration_ms >= resolved_settings.slow_request_threshold_ms:
            logger.warning(
                "slow_http_request",
                method=request.method,
                path=path,
                status_code=response.status_code,
                duration_ms=duration_ms,
            )
        return response

    # Compress JSON payloads >= 1 KiB while keeping CORSMiddleware outermost so
    # preflight and early 400/413/429 responses always carry valid CORS headers.
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID", "Retry-After", "Server-Timing"],
    )

    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(api_v1_router)

    return app


app = create_app()
