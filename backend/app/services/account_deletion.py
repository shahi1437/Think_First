"""Self-service deletion of a student account and everything attached to it."""

from uuid import UUID

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.http_client import shared_http_client
from app.core.logging import get_logger
from app.models.identity import AuditLog
from app.repositories.identity import UserRecord
from app.services.profile_avatar import AVATAR_BUCKET

logger = get_logger(__name__)


def _unavailable() -> AppError:
    return AppError(
        code="ACCOUNT_DELETION_UNAVAILABLE",
        message="Your account could not be deleted right now. Please try again in a few minutes.",
        status_code=503,
    )


# A deleted owner must not take the group away from everyone else.
_HAND_OVER_GROUPS = text("""
    WITH heir AS (
        SELECT DISTINCT ON (member.group_id) member.group_id, member.user_id
        FROM public.study_group_members AS member
        JOIN public.study_groups AS study_group ON study_group.id = member.group_id
        WHERE study_group.owner_user_id = :user_id AND member.user_id <> :user_id
        ORDER BY member.group_id, member.joined_at, member.user_id
    ), promoted AS (
        UPDATE public.study_group_members AS member
        SET role = 'owner'
        FROM heir
        WHERE member.group_id = heir.group_id AND member.user_id = heir.user_id
    )
    UPDATE public.study_groups AS study_group
    SET owner_user_id = heir.user_id
    FROM heir
    WHERE study_group.id = heir.group_id
""")


class AccountDeletionService:
    def __init__(self, session: AsyncSession, settings: Settings) -> None:
        key = settings.supabase_service_role_key
        if not settings.supabase_url or not key or not key.get_secret_value().strip():
            raise _unavailable()
        self._session = session
        self._base_url = settings.supabase_url.rstrip("/")
        self._key = key.get_secret_value()

    async def delete(self, user: UserRecord, password: str) -> None:
        if set(user.roles) != {"student"}:
            raise AppError(
                code="ACCOUNT_DELETION_NEEDS_ADMIN",
                message=(
                    "Teacher and admin accounts hold class records. "
                    "Ask an admin to close this account."
                ),
                status_code=409,
            )
        await self._check_password(user.email, password)
        await self._remove_photos(user.id)

        await self._session.execute(_HAND_OVER_GROUPS, {"user_id": user.id})
        # Keeps proof that a deletion happened, without name or email.
        self._session.add(
            AuditLog(
                actor_user_id=None,
                action="account.deleted_by_owner",
                target_type="user",
                target_id=str(user.id),
                metadata_json={},
            )
        )
        await self._session.commit()

        # public.profiles and all learning data cascade from auth.users.
        response = await self._call("DELETE", f"/auth/v1/admin/users/{user.id}")
        if response.status_code not in {200, 204, 404}:
            logger.error(
                "account_deletion_auth_failed",
                user_id=str(user.id),
                status_code=response.status_code,
            )
            raise _unavailable()

    async def _check_password(self, email: str, password: str) -> None:
        response = await self._call(
            "POST",
            "/auth/v1/token?grant_type=password",
            json={"email": email, "password": password},
        )
        if response.status_code == 200:
            return
        if response.status_code in {400, 401, 403}:
            raise AppError(
                code="WRONG_PASSWORD",
                message="That password is not correct. Your account has not been deleted.",
                status_code=403,
            )
        if response.status_code == 429:
            raise AppError(
                code="RATE_LIMITED",
                message="Too many attempts. Please wait a few minutes and try again.",
                status_code=429,
            )
        raise _unavailable()

    async def _remove_photos(self, user_id: UUID) -> None:
        listing = await self._call(
            "POST",
            f"/storage/v1/object/list/{AVATAR_BUCKET}",
            json={"prefix": str(user_id), "limit": 1000},
        )
        if listing.status_code != 200:
            raise _unavailable()
        paths = [f"{user_id}/{item['name']}" for item in listing.json() if item.get("name")]
        if not paths:
            return
        removed = await self._call(
            "DELETE", f"/storage/v1/object/{AVATAR_BUCKET}", json={"prefixes": paths}
        )
        if removed.status_code not in {200, 204}:
            raise _unavailable()

    async def _call(
        self, method: str, path: str, json: dict[str, object] | None = None
    ) -> httpx.Response:
        try:
            async with shared_http_client(timeout=15.0) as client:
                return await client.request(
                    method,
                    f"{self._base_url}{path}",
                    headers={"apikey": self._key, "Authorization": f"Bearer {self._key}"},
                    json=json,
                    timeout=15.0,
                )
        except httpx.RequestError as exc:
            logger.warning("account_deletion_request_failed", error_type=type(exc).__name__)
            raise _unavailable() from exc
