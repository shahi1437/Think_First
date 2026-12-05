from datetime import UTC, datetime
from io import BytesIO
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from PIL import Image, ImageOps
from pydantic import ValidationError

from app.api.v1.profiles import (
    ProfileUpdate,
    ProfileView,
    _retry_pending_avatar_cleanup,
    check_portal,
)
from app.core.config import Settings
from app.core.errors import AppError
from app.repositories.identity import UserRecord
from app.services.profile_avatar import (
    SupabaseProfileAvatarStorage,
    optimize_avatar_image,
)


def user(*roles):
    return UserRecord(
        id=uuid4(),
        email="example@example.test",
        full_name="Example",
        avatar_url=None,
        roles=list(roles),
        onboarding_completed=False,
        onboarding_completed_at=None,
        created_at=datetime.now(UTC),
    )


@pytest.mark.parametrize("field", ["roles", "user_id", "avatar_url", "verified_statistics"])
def test_protected_fields_are_rejected(field):
    with pytest.raises(ValidationError):
        ProfileUpdate.model_validate({field: "unexpected"})


def test_student_cannot_write_teacher_details():
    payload = ProfileUpdate.model_validate({"teacher": {"designation": "Instructor"}})
    with pytest.raises(AppError):
        check_portal(user("student"), "student", payload)
    check_portal(user("student", "teacher"), "teacher", payload)


def test_profile_allows_clearing_a_field_but_rejects_non_web_links():
    assert ProfileUpdate.model_validate({"student": {"portfolio": None}}).model_dump(
        exclude_unset=True
    ) == {"student": {"portfolio": None}}
    with pytest.raises(ValidationError):
        ProfileUpdate.model_validate({"student": {"portfolio": "javascript:alert(1)"}})


def test_profile_response_accepts_legacy_names_beyond_the_update_limit():
    response = ProfileView(
        full_name="A" * 140,
        email="example@example.test",
        portal="student",
        authorized_instructor=False,
        account_created_at=datetime.now(UTC),
        completion_percent=0,
    )

    assert len(response.full_name or "") == 140
    with pytest.raises(ValidationError):
        ProfileUpdate.model_validate({"full_name": "A" * 140})


def test_avatar_is_reencoded_to_bounded_webp():
    source = BytesIO()
    Image.new("RGB", (800, 400), "indigo").save(source, format="JPEG")

    optimized = optimize_avatar_image(source.getvalue(), "image/jpeg")

    with Image.open(BytesIO(optimized)) as image:
        assert image.format == "WEBP"
        assert image.size == (512, 512)
        assert len(optimized) <= 512 * 1024


def test_avatar_optimizer_applies_exif_orientation(monkeypatch):
    source = BytesIO()
    image = Image.new("RGB", (800, 400), "indigo")
    exif = image.getexif()
    exif[274] = 6
    image.save(source, format="JPEG", exif=exif)
    observed_sizes = []
    original_transpose = ImageOps.exif_transpose

    def record_transposed_dimensions(value):
        result = original_transpose(value)
        observed_sizes.append(result.size)
        return result

    monkeypatch.setattr(ImageOps, "exif_transpose", record_transposed_dimensions)

    optimize_avatar_image(source.getvalue(), "image/jpeg")

    assert observed_sizes == [(400, 800)]


@pytest.mark.parametrize(
    ("url", "accepted"),
    [
        ("https://project.supabase.co", True),
        ("http://127.0.0.1:54321", True),
        ("http://localhost:54321", True),
        ("https://project.supabase.co/storage", False),
        ("http://project.supabase.co", False),
        ("https://user:password@project.supabase.co", False),
    ],
)
def test_avatar_storage_requires_secure_supabase_origin(url, accepted):
    settings = Settings(
        supabase_url=url,
        supabase_service_role_key="server-only-key",
    )

    if accepted:
        storage = SupabaseProfileAvatarStorage(settings)
        assert storage._base_url == url
    else:
        with pytest.raises(AppError) as error:
            SupabaseProfileAvatarStorage(settings)
        assert error.value.status_code == 503


@pytest.mark.asyncio
async def test_avatar_cleanup_retries_only_paths_no_profile_references():
    user_id = uuid4()
    referenced_path = f"{user_id}/{'a' * 32}.webp"
    orphaned_path = f"{user_id}/{'b' * 32}.webp"

    class Rows:
        def scalars(self):
            return self

        def all(self):
            return [referenced_path, orphaned_path]

    session = AsyncMock()
    session.execute.return_value = Rows()
    session.scalar.side_effect = [True, False]
    storage = AsyncMock()

    cleanup_pending = await _retry_pending_avatar_cleanup(session, storage, user_id)

    assert cleanup_pending is False
    storage.remove.assert_awaited_once_with(orphaned_path)
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_avatar_cleanup_keeps_failed_deletion_queued_for_retry():
    user_id = uuid4()
    path = f"{user_id}/{'c' * 32}.webp"

    class Rows:
        def scalars(self):
            return self

        def all(self):
            return [path]

    session = AsyncMock()
    session.execute.return_value = Rows()
    session.scalar.return_value = False
    storage = AsyncMock()
    storage.remove.side_effect = AppError(
        code="PROFILE_STORAGE_UNAVAILABLE",
        message="Storage unavailable",
        status_code=503,
    )

    cleanup_pending = await _retry_pending_avatar_cleanup(session, storage, user_id)

    assert cleanup_pending is True
    storage.remove.assert_awaited_once_with(path)
    session.commit.assert_awaited_once()


@pytest.mark.parametrize(
    ("image_data", "content_type", "status_code"),
    [
        (b"<svg></svg>", "image/svg+xml", 415),
        (b"not an image", "image/jpeg", 422),
        (b"", "image/png", 413),
        (b"x" * (2 * 1024 * 1024 + 1), "image/png", 413),
    ],
)
def test_avatar_rejects_invalid_or_unsafe_uploads(image_data, content_type, status_code):
    with pytest.raises(AppError) as error:
        optimize_avatar_image(image_data, content_type)

    assert error.value.status_code == status_code
