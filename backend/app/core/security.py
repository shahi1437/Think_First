import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import jwt
from fastapi import status
from jwt import (
    ExpiredSignatureError,
    ImmatureSignatureError,
    InvalidAlgorithmError,
    InvalidAudienceError,
    InvalidIssuerError,
    InvalidSignatureError,
    InvalidTokenError,
    MissingRequiredClaimError,
    PyJWK,
    PyJWKError,
)

from app.core.config import Settings
from app.core.errors import AppError
from app.core.http_client import shared_http_client
from app.core.logging import get_logger

logger = get_logger(__name__)

ALLOWED_ASYMMETRIC_ALGORITHMS = frozenset({"RS256", "ES256", "EdDSA"})


@dataclass(frozen=True, slots=True)
class AuthenticatedPrincipal:
    """Verified identity extracted from a Supabase JWT."""

    user_id: UUID
    email: str | None
    claims: dict[str, Any]


JWKSFetcher = Callable[[str], Awaitable[dict[str, Any]]]


async def _default_jwks_fetcher(jwks_url: str, timeout: float = 5.0) -> dict[str, Any]:
    async with shared_http_client(timeout=timeout) as client:
        response = await client.get(jwks_url, timeout=timeout)
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict) or not isinstance(payload.get("keys"), list):
            raise ValueError("Invalid JWKS payload structure")
        return payload


class SupabaseJWTVerifier:
    """Verifies Supabase asymmetric JWTs locally using cached JWKS public keys."""

    def __init__(
        self,
        settings: Settings,
        jwks_fetcher: JWKSFetcher | None = None,
        *,
        force_refresh_cooldown_seconds: float = 30.0,
    ) -> None:
        self._settings = settings
        self._jwks_fetcher = jwks_fetcher
        self._cached_keys: dict[str, dict[str, Any]] = {}
        self._cached_at: float = 0.0
        self._last_force_refresh_at: float = 0.0
        self._force_refresh_cooldown_seconds = max(force_refresh_cooldown_seconds, 0.0)
        self._refresh_lock = asyncio.Lock()

    def _require_supabase_url(self) -> str:
        normalized = (self._settings.supabase_url or "").strip().rstrip("/")
        if not normalized:
            raise AppError(
                code="AUTH_NOT_CONFIGURED",
                message="Authentication provider is not configured on the backend.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return normalized

    async def _fetch_jwks(self, force_refresh: bool = False) -> dict[str, dict[str, Any]]:
        now = time.monotonic()
        if (
            not force_refresh
            and self._cached_keys
            and (now - self._cached_at) < self._settings.jwks_cache_ttl_seconds
        ):
            return self._cached_keys

        # Debounce unknown-kid force refreshes to prevent outbound JWKS amplification DoS (CR-07).
        if (
            force_refresh
            and self._cached_keys
            and self._last_force_refresh_at > 0.0
            and (now - self._last_force_refresh_at) < self._force_refresh_cooldown_seconds
        ):
            return self._cached_keys

        async with self._refresh_lock:
            now = time.monotonic()
            if (
                not force_refresh
                and self._cached_keys
                and (now - self._cached_at) < self._settings.jwks_cache_ttl_seconds
            ):
                return self._cached_keys
            if (
                force_refresh
                and self._cached_keys
                and self._last_force_refresh_at > 0.0
                and (now - self._last_force_refresh_at) < self._force_refresh_cooldown_seconds
            ):
                return self._cached_keys

            base_url = self._require_supabase_url()
            jwks_url = f"{base_url}/auth/v1/.well-known/jwks.json"
            try:
                if self._jwks_fetcher is not None:
                    data = await self._jwks_fetcher(jwks_url)
                else:
                    data = await _default_jwks_fetcher(
                        jwks_url, timeout=self._settings.jwks_fetch_timeout_seconds
                    )
            except Exception as exc:
                logger.error("supabase_jwks_fetch_failed", error_type=type(exc).__name__)
                raise AppError(
                    code="AUTH_PROVIDER_UNAVAILABLE",
                    message="Unable to fetch authentication signing keys.",
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                ) from exc

            keys_by_kid: dict[str, dict[str, Any]] = {}
            for item in data.get("keys", []):
                if isinstance(item, dict) and isinstance(item.get("kid"), str):
                    keys_by_kid[item["kid"]] = item

            self._cached_keys = keys_by_kid
            self._cached_at = now
            if force_refresh:
                self._last_force_refresh_at = now
            return self._cached_keys

    async def verify_token(self, token: str) -> AuthenticatedPrincipal:
        """Cryptographically verify a Bearer JWT and extract the authenticated principal."""
        base_url = self._require_supabase_url()
        expected_issuer = f"{base_url}/auth/v1"
        expected_audience = (self._settings.supabase_jwt_audience or "").strip() or "authenticated"

        try:
            header = jwt.get_unverified_header(token)
        except InvalidTokenError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="invalid_header",
                error_type=type(exc).__name__,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Invalid authentication token header.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc

        alg = header.get("alg")
        kid = header.get("kid")
        if not isinstance(alg, str) or alg not in ALLOWED_ASYMMETRIC_ALGORITHMS:
            logger.warning(
                "jwt_validation_failed",
                reason="unsupported_algorithm",
                alg=alg if isinstance(alg, str) else None,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Unsupported token signing algorithm.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        if not isinstance(kid, str) or not kid:
            logger.warning(
                "jwt_validation_failed",
                reason="missing_kid",
                alg=alg,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Missing token signing key identifier.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        keys = await self._fetch_jwks(force_refresh=False)
        jwk_dict = keys.get(kid)
        if jwk_dict is None:
            keys = await self._fetch_jwks(force_refresh=True)
            jwk_dict = keys.get(kid)
        if jwk_dict is None:
            logger.warning(
                "jwt_validation_failed",
                reason="unknown_signing_key",
                alg=alg,
                kid=kid,
                cached_kid_count=len(keys),
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Unknown token signing key identifier.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        try:
            signing_key = PyJWK.from_dict(jwk_dict).key
            claims = jwt.decode(
                token,
                key=signing_key,
                algorithms=[alg],
                audience=expected_audience,
                issuer=expected_issuer,
                options={"require": ["sub", "exp", "aud", "iss"]},
            )
        except ExpiredSignatureError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="expired_token",
                alg=alg,
                kid=kid,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except InvalidSignatureError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="invalid_signature",
                alg=alg,
                kid=kid,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except InvalidIssuerError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="invalid_issuer",
                alg=alg,
                kid=kid,
                expected_issuer=expected_issuer,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except InvalidAudienceError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="invalid_audience",
                alg=alg,
                kid=kid,
                expected_audience=expected_audience,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except InvalidAlgorithmError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="unsupported_algorithm",
                alg=alg,
                kid=kid,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except ImmatureSignatureError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="immature_token",
                alg=alg,
                kid=kid,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except MissingRequiredClaimError as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="missing_required_claim",
                alg=alg,
                kid=kid,
                claim=exc.claim,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc
        except (InvalidTokenError, PyJWKError) as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="invalid_signing_key" if isinstance(exc, PyJWKError) else "invalid_token",
                alg=alg,
                kid=kid,
                error_type=type(exc).__name__,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Authentication token validation failed.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc

        sub = claims.get("sub")
        try:
            user_id = UUID(str(sub))
        except (ValueError, TypeError) as exc:
            logger.warning(
                "jwt_validation_failed",
                reason="invalid_subject_claim",
                alg=alg,
                kid=kid,
            )
            raise AppError(
                code="UNAUTHORIZED",
                message="Invalid subject claim in authentication token.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc

        email = claims.get("email")
        return AuthenticatedPrincipal(
            user_id=user_id,
            email=email.lower() if isinstance(email, str) else None,
            claims=dict(claims),
        )
