import threading
import warnings
from io import BytesIO
from urllib.parse import quote, urlparse

import httpx
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings
from app.core.errors import AppError
from app.core.http_client import shared_http_client
from app.core.logging import get_logger

logger = get_logger(__name__)

AVATAR_BUCKET = "profile-avatars"
MAX_AVATAR_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_AVATAR_PIXELS = 25_000_000
MAX_OPTIMIZED_AVATAR_BYTES = 512 * 1024
_MIME_BY_FORMAT = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}
_AVATAR_OPTIMIZATION_SLOT = threading.BoundedSemaphore(1)


def optimize_avatar_image(image_data: bytes, content_type: str | None) -> bytes:
    if not image_data or len(image_data) > MAX_AVATAR_UPLOAD_BYTES:
        raise AppError(
            code="INVALID_AVATAR",
            message="Choose an image no larger than 2 MB.",
            status_code=413,
        )
    if content_type not in set(_MIME_BY_FORMAT.values()):
        raise AppError(
            code="INVALID_AVATAR",
            message="Use a JPG, PNG, or WebP image.",
            status_code=415,
        )

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(image_data)) as source:
                image_format = source.format
                width, height = source.size
                if (
                    image_format not in _MIME_BY_FORMAT
                    or _MIME_BY_FORMAT[image_format] != content_type
                    or width < 1
                    or height < 1
                    or width * height > MAX_AVATAR_PIXELS
                    or getattr(source, "is_animated", False)
                ):
                    raise ValueError("Unsupported or oversized image.")
                source.verify()

            with Image.open(BytesIO(image_data)) as source:
                source.load()
                mode = "RGBA" if "A" in source.getbands() else "RGB"
                oriented = ImageOps.exif_transpose(source)
                square = ImageOps.fit(oriented.convert(mode), (512, 512))
                for quality in (82, 72, 62, 52):
                    output = BytesIO()
                    square.save(output, format="WEBP", quality=quality, method=6, exif=b"")
                    optimized = output.getvalue()
                    if len(optimized) <= MAX_OPTIMIZED_AVATAR_BYTES:
                        return optimized
    except AppError:
        raise
    except (
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        OSError,
        UnidentifiedImageError,
        ValueError,
    ) as exc:
        raise AppError(
            code="INVALID_AVATAR",
            message="The selected image is invalid or exceeds safe image limits.",
            status_code=422,
        ) from exc

    raise AppError(
        code="INVALID_AVATAR",
        message="The image could not be compressed to a safe avatar size.",
        status_code=422,
    )


async def optimize_avatar_image_bounded(image_data: bytes, content_type: str | None) -> bytes:
    if not _AVATAR_OPTIMIZATION_SLOT.acquire(blocking=False):
        raise AppError(
            code="PROFILE_IMAGE_PROCESSING_BUSY",
            message="Profile photo processing is busy. Please try again shortly.",
            status_code=503,
            details={"retryable": True},
        )
    try:
        return await run_in_threadpool(optimize_avatar_image, image_data, content_type)
    finally:
        _AVATAR_OPTIMIZATION_SLOT.release()


class SupabaseProfileAvatarStorage:
    def __init__(self, settings: Settings) -> None:
        service_key = settings.supabase_service_role_key
        if (
            not settings.supabase_url
            or not service_key
            or not service_key.get_secret_value().strip()
        ):
            raise AppError(
                code="PROFILE_STORAGE_NOT_CONFIGURED",
                message="Profile photo storage is not configured.",
                status_code=503,
            )
        storage_origin = urlparse(settings.supabase_url)
        local_http_hosts = {"localhost", "127.0.0.1", "::1"}
        if (
            not storage_origin.hostname
            or (
                storage_origin.scheme != "https"
                and not (
                    storage_origin.scheme == "http"
                    and storage_origin.hostname.lower() in local_http_hosts
                )
            )
            or storage_origin.username is not None
            or storage_origin.password is not None
            or storage_origin.path not in ("", "/")
            or storage_origin.query
            or storage_origin.fragment
        ):
            raise AppError(
                code="PROFILE_STORAGE_NOT_CONFIGURED",
                message="Profile photo storage must use a secure HTTPS origin.",
                status_code=503,
            )
        self._base_url = settings.supabase_url.rstrip("/")
        self._service_key = service_key.get_secret_value()

    @property
    def _headers(self) -> dict[str, str]:
        return {
            "apikey": self._service_key,
            "Authorization": f"Bearer {self._service_key}",
        }

    def _object_url(self, path: str) -> str:
        return f"{self._base_url}/storage/v1/object/{AVATAR_BUCKET}/{quote(path, safe='/')}"

    async def upload(self, path: str, image_data: bytes) -> None:
        await self._request(
            "upload",
            "POST",
            self._object_url(path),
            content=image_data,
            headers={"Content-Type": "image/webp", "x-upsert": "false"},
            accepted_statuses={200, 201},
        )

    async def signed_url(self, path: str) -> str:
        response = await self._request(
            "sign",
            "POST",
            f"{self._object_url(path).replace('/object/', '/object/sign/', 1)}",
            json={"expiresIn": 3600},
            accepted_statuses={200},
        )
        try:
            signed_path = response.json().get("signedURL")
        except (ValueError, AttributeError) as exc:
            raise AppError(
                code="PROFILE_STORAGE_UNAVAILABLE",
                message="Could not create secure access to the profile photo.",
                status_code=503,
            ) from exc
        if not isinstance(signed_path, str) or not signed_path:
            raise AppError(
                code="PROFILE_STORAGE_UNAVAILABLE",
                message="Could not create secure access to the profile photo.",
                status_code=503,
            )
        if signed_path.startswith("/"):
            return f"{self._base_url}/storage/v1{signed_path}"
        signed_url = urlparse(signed_path)
        base_url = urlparse(self._base_url)
        if signed_url.scheme != "https" or signed_url.netloc != base_url.netloc:
            raise AppError(
                code="PROFILE_STORAGE_UNAVAILABLE",
                message="Could not create secure access to the profile photo.",
                status_code=503,
            )
        return signed_path

    async def remove(self, path: str) -> None:
        await self._request(
            "delete",
            "DELETE",
            f"{self._base_url}/storage/v1/object/{AVATAR_BUCKET}",
            json={"prefixes": [path]},
            accepted_statuses={200, 204, 404},
        )

    async def _request(
        self,
        operation: str,
        method: str,
        url: str,
        *,
        accepted_statuses: set[int],
        content: bytes | None = None,
        json: dict[str, object] | None = None,
        headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        request_headers = self._headers
        if headers:
            request_headers.update(headers)
        try:
            async with shared_http_client(timeout=10.0) as client:
                response = await client.request(
                    method,
                    url,
                    headers=request_headers,
                    content=content,
                    json=json,
                    timeout=10.0,
                )
        except httpx.RequestError as exc:
            logger.warning(
                "profile_avatar_storage_request_failed",
                operation=operation,
                error_type=type(exc).__name__,
            )
            raise AppError(
                code="PROFILE_STORAGE_UNAVAILABLE",
                message="Profile photo storage is temporarily unavailable.",
                status_code=503,
            ) from exc
        if response.status_code not in accepted_statuses:
            logger.warning(
                "profile_avatar_storage_response_failed",
                operation=operation,
                status_code=response.status_code,
            )
            raise AppError(
                code="PROFILE_STORAGE_UNAVAILABLE",
                message="Profile photo storage is temporarily unavailable.",
                status_code=503,
            )
        return response
