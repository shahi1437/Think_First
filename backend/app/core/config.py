import ipaddress
import json
from functools import lru_cache
from typing import Annotated, Literal
from urllib.parse import urlparse

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

IPNetwork = ipaddress.IPv4Network | ipaddress.IPv6Network
_ALLOWED_PROXY_IP_HEADERS = frozenset({"cf-connecting-ip", "true-client-ip", "x-real-ip"})


_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def _parse_endpoint_scheme_and_host(raw_url: str) -> tuple[str, str]:
    """Return normalized (scheme, host_without_trailing_dot) or ('', '') if invalid."""
    cleaned = (raw_url or "").strip()
    if not cleaned:
        return "", ""
    try:
        parsed = urlparse(cleaned)
    except ValueError:
        return "", ""
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    return (parsed.scheme or "").lower(), host


def _is_loopback_host(host: str) -> bool:
    cleaned = (host or "").strip().lower().rstrip(".")
    if not cleaned:
        return False
    if cleaned == "localhost":
        return True
    try:
        addr = ipaddress.ip_address(cleaned)
    except ValueError:
        return cleaned in _LOOPBACK_HOSTS
    if addr.is_loopback or addr.is_unspecified:
        return True
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        return addr.ipv4_mapped.is_loopback or addr.ipv4_mapped.is_unspecified
    return False


is_loopback_host = _is_loopback_host


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: Literal["development", "test", "staging", "production"] = "development"
    app_name: str = "CodeMentor AI API"
    app_version: str = "0.1.0"
    log_level: str = "INFO"

    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:3000"]
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(item).strip().rstrip("/") for item in parsed if str(item).strip()]
            return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
        if isinstance(value, list):
            return [str(item).strip().rstrip("/") for item in value if str(item).strip()]
        raise ValueError("CORS_ORIGINS must be a JSON array or comma-separated list of origins.")

    database_url: str = "postgresql+asyncpg://codementor:codementor_dev@localhost:5432/codementor"
    # Sized for Supabase free Supavisor pooler (15 session clients, 200 transaction) and 512MB Render
    db_pool_size: int = 8
    db_max_overflow: int = 7
    db_health_timeout_seconds: float = 5.0

    # Phase 2+ Supabase settings (validated when auth endpoints are enabled)
    supabase_url: str | None = None
    supabase_service_role_key: SecretStr | None = Field(default=None, repr=False)
    supabase_jwt_audience: str = "authenticated"
    jwks_cache_ttl_seconds: int = 3600
    jwks_fetch_timeout_seconds: float = 5.0

    # Phase 3+ Judge0 CE isolated code execution settings
    judge0_base_url: str = "http://127.0.0.1:2359"
    # Supported modes: "auto" | "auth_token" | "rapidapi" | "worker_queue" | "disabled"
    judge0_auth_mode: str = "auto"
    judge0_auth_token: str | None = None
    judge0_rapidapi_key: str | None = None
    judge0_rapidapi_host: str = "judge0-ce.p.rapidapi.com"
    judge0_http_timeout_seconds: float = 15.0
    judge0_poll_interval_seconds: float = 0.4
    judge0_poll_timeout_seconds: float = 20.0
    judge0_max_retries: int = 2
    # Outbound & embedded execution worker queue settings (`judge0_auth_mode == "worker_queue"`)
    execution_worker_token: str | None = None
    execution_worker_heartbeat_ttl_seconds: int = 35
    execution_job_ttl_seconds: int = 90
    execution_job_lease_seconds: int = 45
    execution_max_concurrent_jobs_per_user: int = 2
    execution_max_queue_depth: int = 25
    execution_sync_wait_timeout_seconds: float = 35.0
    execution_embedded_worker_enabled: bool = True
    # Fail closed by default: never silently route learner source code & hidden tests to
    # public ce.judge0.com unless explicitly configured and opted in (CR4-Arch-01).
    execution_embedded_judge0_base_url: str = ""
    execution_allow_untrusted_public_judge0: bool = False
    execution_embedded_worker_concurrency: int = Field(default=1, ge=1, le=2)
    execution_embedded_worker_poll_seconds: float = Field(default=15.0, ge=1.0, le=30.0)
    execution_embedded_worker_heartbeat_seconds: float = Field(default=15.0, ge=5.0, le=25.0)
    execution_allowed_emails: Annotated[list[str], NoDecode] = Field(default_factory=list)

    @field_validator("execution_allowed_emails", mode="before")
    @classmethod
    def _parse_execution_allowed_emails(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    return [str(item).strip().lower() for item in parsed if str(item).strip()]
            return [item.strip().lower() for item in raw.split(",") if item.strip()]
        if isinstance(value, list):
            return [str(item).strip().lower() for item in value if str(item).strip()]
        raise ValueError("EXECUTION_ALLOWED_EMAILS must be a JSON array or comma-separated emails.")

    # Phase 3+ Self-hosted Piston secure fallback execution settings
    execution_fallback_enabled: bool = True
    piston_enabled: bool = True
    piston_base_url: str = "http://127.0.0.1:2000"
    piston_isolated_host_verified: bool = False
    piston_http_timeout_seconds: float = 15.0
    piston_compile_timeout_ms: int = 10000
    piston_run_timeout_ms: int = 5000
    piston_max_output_bytes: int = 65536

    # Free Cloud Code Execution (OnlineCompiler.io primary provider, PC-independent)
    onlinecompiler_enabled: bool = True
    onlinecompiler_api_key: str | None = None
    onlinecompiler_base_url: str = "https://api.onlinecompiler.io"
    onlinecompiler_http_timeout_seconds: float = 25.0

    # V2 Phase 7 Free Push Notifications (Web Push VAPID + FCM v1 + Cron Reminders)
    # Any long random secret works here; the public key is worked out from it.
    vapid_private_key: SecretStr | None = Field(default=None, repr=False)
    vapid_subject: str = "https://think-first-pi.vercel.app"
    fcm_service_account_json: SecretStr | None = Field(default=None, repr=False)
    reminder_cron_secret: SecretStr | None = Field(default=None, repr=False)
    push_daily_max_per_user: int = Field(default=3, ge=1, le=10)

    # V2 Phase 8 Public Demo Sandbox Guardrails (protect free OnlineCompiler quota)
    demo_ip_rate_limit_per_10m: int = Field(default=5, ge=1, le=30)
    demo_global_daily_cap: int = Field(default=150, ge=10, le=2000)
    onlinecompiler_max_retries: int = 1
    onlinecompiler_monthly_hard_quota_limit: int = Field(default=90000, ge=1, le=1000000)
    onlinecompiler_max_concurrent_requests: int = Field(default=4, ge=1, le=16)
    onlinecompiler_requests_per_minute_limit: int = Field(default=50, ge=1, le=600)
    onlinecompiler_circuit_breaker_threshold: int = Field(default=5, ge=2, le=50)
    onlinecompiler_circuit_breaker_cooldown_seconds: float = Field(default=60.0, ge=5.0, le=600.0)

    max_source_code_bytes: int = 65536
    execution_rate_limit_per_minute: int = 20
    execution_daily_quota: int = 200

    # Phase 4+ ML, RAG & Socratic AI Mentor settings
    ml_model_artifact_path: str = "../ml/artifacts/error_classifier_v1.joblib"
    ml_low_confidence_threshold: float = 0.55
    rag_embedding_dimensions: int = 256
    rag_similarity_threshold: float = 0.22
    llm_provider: Literal["none", "openai", "gemini", "ollama"] = "none"
    llm_model: str = ""
    llm_api_key: str | None = None
    llm_base_url: str | None = None
    llm_timeout_seconds: float = 30.0
    mentor_rate_limit_per_minute: int = 15

    # Phase 9 security & observability settings
    rate_limit_enabled: bool = True
    api_write_rate_limit_per_minute: int = 120
    class_join_rate_limit_per_minute: int = 15
    portal_verify_rate_limit_per_minute: int = 20
    trusted_proxy_cidrs: Annotated[list[str], NoDecode] = Field(default_factory=list)
    trusted_proxy_hops: int = Field(default=1, ge=1, le=10)
    trusted_proxy_client_ip_header: str | None = None
    # Optional error reporting (Sentry free plan). Empty means off.
    sentry_dsn: SecretStr | None = None
    max_request_body_bytes: int = 2_097_152
    slow_request_threshold_ms: float = 2500.0

    @field_validator("trusted_proxy_cidrs", mode="before")
    @classmethod
    def _parse_trusted_proxy_cidrs(cls, value: object) -> list[str]:
        if value is None:
            return []
        items: list[str]
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                parsed = json.loads(raw)
                if not isinstance(parsed, list):
                    raise ValueError(
                        "TRUSTED_PROXY_CIDRS must be a JSON array or comma-separated list of CIDRs."
                    )
                items = [str(item).strip() for item in parsed if str(item).strip()]
            else:
                items = [item.strip() for item in raw.split(",") if item.strip()]
        elif isinstance(value, list):
            items = [str(item).strip() for item in value if str(item).strip()]
        else:
            raise ValueError(
                "TRUSTED_PROXY_CIDRS must be a JSON array or comma-separated list of CIDRs."
            )
        return [str(ipaddress.ip_network(cidr, strict=False)) for cidr in items]

    @field_validator("trusted_proxy_client_ip_header", mode="before")
    @classmethod
    def _validate_trusted_proxy_client_ip_header(cls, value: object) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned:
            return None
        if cleaned.lower() not in _ALLOWED_PROXY_IP_HEADERS:
            allowed = ", ".join(sorted(_ALLOWED_PROXY_IP_HEADERS))
            raise ValueError(f"TRUSTED_PROXY_CLIENT_IP_HEADER must be one of: {allowed}")
        return cleaned

    def parsed_trusted_proxy_networks(self) -> tuple[IPNetwork, ...]:
        """Return parsed trusted reverse-proxy CIDR networks."""
        return tuple(ipaddress.ip_network(cidr, strict=False) for cidr in self.trusted_proxy_cidrs)

    @model_validator(mode="after")
    def _enforce_production_piston_default(self) -> "Settings":
        """Keep Piston fallback secure-by-default (disabled) in production unless explicitly set."""
        if self.app_env == "production" and "piston_enabled" not in self.model_fields_set:
            self.piston_enabled = False
        return self

    def validate_production_readiness(self) -> list[str]:
        """Return configuration gap keys in production without exposing secret values."""
        issues: list[str] = []
        if self.app_env != "production":
            return issues

        db_lower = self.database_url.lower()
        if "localhost" in db_lower or "127.0.0.1" in db_lower or "codementor_dev" in db_lower:
            issues.append("DATABASE_URL points to local or dev defaults")

        supa = (self.supabase_url or "").strip().lower()
        if not supa or "127.0.0.1" in supa or "localhost" in supa or "your-project-ref" in supa:
            issues.append("SUPABASE_URL missing or points to local/placeholder host")

        if any(
            origin.strip() == "*" or "localhost" in origin.lower() or "127.0.0.1" in origin.lower()
            for origin in self.cors_origins
        ):
            issues.append("CORS_ORIGINS allows wildcard or localhost in production")

        j0_mode = (self.judge0_auth_mode or "auto").strip().lower()
        if j0_mode == "disabled":
            issues.append("JUDGE0_AUTH_MODE is disabled (code execution unavailable)")
        elif j0_mode == "worker_queue":
            if len((self.execution_worker_token or "").strip()) < 24:
                issues.append(
                    "EXECUTION_WORKER_TOKEN is missing or too short (<24 chars) "
                    "for worker_queue mode"
                )
            if self.execution_embedded_worker_enabled:
                emb_scheme, emb_host = _parse_endpoint_scheme_and_host(
                    self.execution_embedded_judge0_base_url
                )
                primary_scheme, primary_host = _parse_endpoint_scheme_and_host(self.judge0_base_url)
                is_public_primary = primary_host == "ce.judge0.com" or primary_host.endswith(
                    ".ce.judge0.com"
                )
                has_valid_primary = (
                    bool(primary_host)
                    and primary_scheme == "https"
                    and not _is_loopback_host(primary_host)
                    and (not is_public_primary or self.execution_allow_untrusted_public_judge0)
                )
                is_public_emb = emb_host == "ce.judge0.com" or emb_host.endswith(".ce.judge0.com")
                if not has_valid_primary:
                    if not emb_host or emb_scheme != "https" or _is_loopback_host(emb_host):
                        if is_public_primary and not self.execution_allow_untrusted_public_judge0:
                            issues.append(
                                "JUDGE0_BASE_URL targets untrusted public ce.judge0.com without "
                                "EXECUTION_ALLOW_UNTRUSTED_PUBLIC_JUDGE0=true and no trusted "
                                "EXECUTION_EMBEDDED_JUDGE0_BASE_URL fallback is configured"
                            )
                        else:
                            issues.append(
                                "EXECUTION_EMBEDDED_JUDGE0_BASE_URL must be a non-loopback HTTPS "
                                "URL in production when embedded worker is enabled"
                            )
                    elif is_public_emb and not self.execution_allow_untrusted_public_judge0:
                        issues.append(
                            "EXECUTION_EMBEDDED_JUDGE0_BASE_URL targets untrusted public "
                            "ce.judge0.com without EXECUTION_ALLOW_UNTRUSTED_PUBLIC_JUDGE0=true"
                        )
        elif j0_mode not in {"auto", "auth_token", "rapidapi"}:
            issues.append(
                "JUDGE0_AUTH_MODE must be one of: auto, auth_token, rapidapi, "
                "worker_queue, disabled"
            )
        else:
            j0_scheme, j0_host = _parse_endpoint_scheme_and_host(self.judge0_base_url)
            if not j0_host or _is_loopback_host(j0_host):
                issues.append("JUDGE0_BASE_URL points to local loopback in production")
            if j0_mode == "rapidapi" or (
                j0_mode == "auto"
                and (j0_host == "rapidapi.com" or j0_host.endswith(".rapidapi.com"))
            ):
                if not (self.judge0_rapidapi_key or "").strip():
                    issues.append("JUDGE0_RAPIDAPI_KEY is missing for RapidAPI Judge0 mode")
                if j0_host and j0_scheme != "https":
                    issues.append("JUDGE0_BASE_URL must use HTTPS for RapidAPI Judge0 mode")

        if self.execution_fallback_enabled and self.piston_enabled:
            piston_scheme, piston_host = _parse_endpoint_scheme_and_host(self.piston_base_url)
            if not piston_host or _is_loopback_host(piston_host):
                issues.append(
                    "PISTON_BASE_URL points to local loopback in production; disable Piston "
                    "(PISTON_ENABLED=false) or host Piston on a dedicated isolated VM"
                )
            elif piston_scheme != "https":
                issues.append(
                    "PISTON_BASE_URL must use HTTPS in production; disable Piston "
                    "(PISTON_ENABLED=false) or configure an HTTPS isolated endpoint"
                )
            if not self.piston_isolated_host_verified:
                issues.append(
                    "Piston fallback requires dedicated VM/microVM isolation in production "
                    "(disable PISTON_ENABLED or set PISTON_ISOLATED_HOST_VERIFIED=true)"
                )

        if self.onlinecompiler_enabled and (self.onlinecompiler_api_key or "").strip():
            oc_scheme, oc_host = _parse_endpoint_scheme_and_host(self.onlinecompiler_base_url)
            if not oc_host or _is_loopback_host(oc_host):
                issues.append("ONLINECOMPILER_BASE_URL points to local loopback in production")
            elif oc_scheme != "https":
                issues.append("ONLINECOMPILER_BASE_URL must use HTTPS in production")

        return issues


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
