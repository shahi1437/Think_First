import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from io import BytesIO
from unittest.mock import AsyncMock, Mock
from uuid import UUID, uuid4

import pytest
from PIL import Image, ImageOps
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.requests import Request

import app.api.v1.profiles as profile_api
import app.main as app_main
from app.api.v1.profiles import (
    ProfileUpdate,
    ProfileView,
    _enqueue_avatar_cleanup,
    _retry_pending_avatar_cleanup,
    check_portal,
    get_profile_avatar,
    patch_profile,
    remove_profile_avatar,
    upload_profile_avatar,
)
from app.core.config import Settings
from app.core.errors import AppError
from app.repositories.identity import UserRecord
from app.services.profile_avatar import (
    SupabaseProfileAvatarStorage,
    optimize_avatar_image,
    optimize_avatar_image_bounded,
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


def request_with_body(body: bytes) -> Request:
    received = False

    async def receive():
        nonlocal received
        if received:
            return {"type": "http.disconnect"}
        received = True
        return {"type": "http.request", "body": body, "more_body": False}

    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/avatar",
            "headers": [(b"content-type", b"image/webp")],
            "query_string": b"",
            "server": ("test", 80),
            "client": ("test", 1234),
        },
        receive,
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


@pytest.mark.asyncio
async def test_avatar_optimizer_rejects_excess_concurrency_before_decoding(monkeypatch):
    entered = asyncio.Event()
    release = asyncio.Event()
    calls = 0

    async def hold_slot(_optimizer, _image_data, _content_type):
        nonlocal calls
        calls += 1
        entered.set()
        await release.wait()
        return b"webp"

    monkeypatch.setattr("app.services.profile_avatar.run_in_threadpool", hold_slot)
    first = asyncio.create_task(optimize_avatar_image_bounded(b"image", "image/webp"))
    await entered.wait()

    with pytest.raises(AppError) as error:
        await optimize_avatar_image_bounded(b"other-image", "image/webp")

    assert error.value.status_code == 503
    assert error.value.details == {"retryable": True}
    assert calls == 1
    release.set()
    assert await first == b"webp"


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
        def mappings(self):
            return self

        def all(self):
            return [
                {"object_path": referenced_path, "user_id": user_id},
                {"object_path": orphaned_path, "user_id": user_id},
            ]

    session = AsyncMock()
    session.execute.return_value = Rows()
    session.scalar.side_effect = [True, False, False]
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

        def mappings(self):
            return self

        def all(self):
            return [{"object_path": path, "user_id": user_id}]

    session = AsyncMock()
    session.execute.return_value = Rows()
    session.scalar.side_effect = [False, True]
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
    statements = [str(call.args[0]) for call in session.execute.call_args_list]
    assert "retry_after <= now()" in statements[0]
    assert "ORDER BY last_attempt_at NULLS FIRST, created_at" in statements[0]
    assert "FOR UPDATE SKIP LOCKED" in statements[0]
    retry_update = next(
        statement for statement in statements if "attempts = attempts + 1" in statement
    )
    assert "last_attempt_at = now()" in retry_update
    assert "retry_after = now() + interval '1 minute'" in retry_update


@pytest.mark.asyncio
async def test_avatar_retirement_resets_cleanup_deadline_on_conflict():
    session = AsyncMock()
    account = user("student")
    path = f"{account.id}/{'f' * 32}.webp"

    await _enqueue_avatar_cleanup(session, account.id, path)

    statement = str(session.execute.call_args.args[0])
    assert "ON CONFLICT (object_path) DO UPDATE SET" in statement
    assert "retry_after = EXCLUDED.retry_after" in statement


@pytest.mark.asyncio
async def test_avatar_cleanup_worker_retries_after_connection_timeout(monkeypatch):
    calls = 0

    async def process_batch(_settings):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise TimeoutError("connection timed out")
        raise asyncio.CancelledError

    sleep = AsyncMock()
    monkeypatch.setattr(
        app_main,
        "process_pending_profile_avatar_cleanup_batch",
        process_batch,
    )
    monkeypatch.setattr(app_main.asyncio, "sleep", sleep)

    with pytest.raises(asyncio.CancelledError):
        await app_main._run_profile_avatar_cleanup_worker(Settings())

    assert calls == 2
    sleep.assert_awaited_once_with(60)


@pytest.mark.asyncio
@pytest.mark.parametrize("intent_expired", [False, True])
async def test_avatar_upload_preserves_cleanup_when_finalization_is_unsafe(
    monkeypatch,
    intent_expired,
):
    user_id = UUID("11111111-1111-4111-8111-111111111111")
    avatar_id = UUID("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
    account = UserRecord(
        id=user_id,
        email="example@example.test",
        full_name="Example",
        avatar_url=None,
        roles=["student"],
        onboarding_completed=False,
        onboarding_completed_at=None,
        created_at=datetime.now(UTC),
    )
    path = f"{user_id}/{avatar_id.hex}.webp"
    events: list[str] = []
    intent_session = AsyncMock()
    intent_result = Mock()
    intent_result.scalar_one_or_none.return_value = path
    intent_session.execute.return_value = intent_result
    intent_session.commit.side_effect = lambda: events.append("intent-commit")

    class Manager:
        @asynccontextmanager
        async def session_scope(self):
            yield intent_session

    monkeypatch.setattr(profile_api, "get_db_manager", lambda: Manager())
    monkeypatch.setattr(profile_api, "uuid4", lambda: avatar_id)
    monkeypatch.setattr(
        profile_api,
        "optimize_avatar_image_bounded",
        AsyncMock(return_value=b"optimized"),
    )

    class Storage:
        async def upload(self, _path, _image):
            events.append("storage-upload")

        async def signed_url(self, _path):
            return "https://project.supabase.co/signed/avatar"

        remove = AsyncMock()

    storage = Storage()
    monkeypatch.setattr(profile_api, "SupabaseProfileAvatarStorage", lambda _settings: storage)

    session = AsyncMock()
    session.add = Mock()
    update_result = Mock()
    update_result.scalar_one_or_none.return_value = path
    release_result = Mock()
    release_result.scalar_one_or_none.return_value = None if intent_expired else path
    session.execute.side_effect = [update_result, release_result]
    session.commit.side_effect = SQLAlchemyError("commit acknowledgement lost")
    monkeypatch.setattr(
        profile_api,
        "_current_avatar_path",
        AsyncMock(return_value=None),
    )

    with pytest.raises(AppError) as error:
        await upload_profile_avatar(
            request_with_body(b"source"),
            user=account,
            session=session,
            settings=Settings(
                supabase_url="https://project.supabase.co",
                supabase_service_role_key="server-only-key",
            ),
        )

    assert events == ["intent-commit", "storage-upload"]
    intent_sql = str(intent_session.execute.call_args.args[0])
    assert "INSERT INTO public.profile_avatar_cleanup_queue" in intent_sql
    assert "now() + interval '30 minutes'" in intent_sql
    release_sql = str(session.execute.call_args.args[0])
    assert "attempts = 0" in release_sql
    assert "retry_after > clock_timestamp()" in release_sql
    if intent_expired:
        session.rollback.assert_awaited_once()
        session.commit.assert_not_awaited()
        assert error.value.details == {"cleanup_pending": True}
    else:
        assert error.value.details == {"outcome_unknown": True, "cleanup_pending": True}
    storage.remove.assert_not_awaited()


@pytest.mark.asyncio
async def test_avatar_read_uses_fresh_pointer_without_running_cleanup(monkeypatch):
    account = user("student")
    path = f"{account.id}/{'d' * 32}.webp"
    monkeypatch.setattr(profile_api, "_current_avatar_path", AsyncMock(return_value=path))
    monkeypatch.setattr(
        profile_api,
        "_retry_pending_avatar_cleanup",
        AsyncMock(side_effect=AssertionError("GET must not run Storage cleanup.")),
    )

    class Storage:
        async def signed_url(self, object_path):
            assert object_path == path
            return "https://project.supabase.co/signed/current"

    monkeypatch.setattr(profile_api, "SupabaseProfileAvatarStorage", lambda _settings: Storage())
    response = await get_profile_avatar(
        user=account,
        settings=Settings(
            supabase_url="https://project.supabase.co",
            supabase_service_role_key="server-only-key",
        ),
    )

    assert response.avatar_path == path
    assert response.signed_url == "https://project.supabase.co/signed/current"


@pytest.mark.asyncio
async def test_avatar_cleanup_database_error_does_not_hide_committed_removal(monkeypatch):
    account = user("student")
    account.avatar_url = f"{account.id}/{'e' * 32}.webp"
    session = AsyncMock()
    session.add = Mock()
    update_result = Mock()
    update_result.scalar_one_or_none.return_value = account.id
    session.execute.return_value = update_result
    session.commit = AsyncMock()
    monkeypatch.setattr(
        profile_api,
        "SupabaseProfileAvatarStorage",
        lambda _settings: Mock(),
    )
    monkeypatch.setattr(
        profile_api,
        "_retry_pending_avatar_cleanup",
        AsyncMock(side_effect=SQLAlchemyError("cleanup query failed")),
    )

    response = await remove_profile_avatar(
        request_with_body(b""),
        user=account,
        session=session,
        settings=Settings(
            supabase_url="https://project.supabase.co",
            supabase_service_role_key="server-only-key",
        ),
    )

    assert response.avatar_path is None
    assert response.cleanup_pending is True
    session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_profile_patch_reads_response_before_commit(monkeypatch):
    events: list[str] = []
    session = AsyncMock()
    session.add = Mock()
    session.commit.side_effect = lambda: events.append("commit")
    result = ProfileView(
        full_name="Old name",
        email="example@example.test",
        portal="student",
        authorized_instructor=False,
        account_created_at=datetime.now(UTC),
        completion_percent=0,
    )

    async def read_updated_profile(_session, _user, _portal):
        events.append("read")
        return result

    monkeypatch.setattr(profile_api, "read_profile", read_updated_profile)
    monkeypatch.setattr(profile_api, "_record_profile_audit", Mock())
    response = await patch_profile(
        "student",
        ProfileUpdate(full_name="New name"),
        request_with_body(b""),
        user=user("student"),
        session=session,
    )

    assert events == ["read", "commit"]
    assert response.full_name == "New name"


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
