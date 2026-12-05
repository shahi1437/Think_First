from datetime import UTC, datetime
from io import BytesIO
from uuid import uuid4

import pytest
from PIL import Image
from pydantic import ValidationError

from app.api.v1.profiles import ProfileUpdate, check_portal
from app.core.errors import AppError
from app.repositories.identity import UserRecord
from app.services.profile_avatar import optimize_avatar_image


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


def test_avatar_is_reencoded_to_bounded_webp():
    source = BytesIO()
    Image.new("RGB", (800, 400), "indigo").save(source, format="JPEG")

    optimized = optimize_avatar_image(source.getvalue(), "image/jpeg")

    with Image.open(BytesIO(optimized)) as image:
        assert image.format == "WEBP"
        assert image.size == (512, 512)
        assert len(optimized) <= 512 * 1024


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
