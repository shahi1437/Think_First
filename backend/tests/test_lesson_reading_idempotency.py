"""Unit tests verifying server-side idempotency of offline lesson reading sync."""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.learning import LessonReadingCompleteRequest
from app.services.learning.lessons_service import LessonsAndTracksService


def test_lesson_reading_request_accepts_optional_client_event_id_and_forbids_extras() -> None:
    req = LessonReadingCompleteRequest(reading_completed=True, client_event_id="evt-123")
    assert req.reading_completed is True
    assert req.client_event_id == "evt-123"

    default_req = LessonReadingCompleteRequest()
    assert default_req.client_event_id is None

    with pytest.raises(ValidationError):
        LessonReadingCompleteRequest(reading_completed=True, unexpected_field="bad")  # type: ignore[call-arg]


@pytest.mark.asyncio
async def test_mark_reading_complete_is_strictly_idempotent_on_retry() -> None:
    user_id = uuid4()
    lesson_id = uuid4()
    version_id = uuid4()
    user = SimpleNamespace(id=user_id, email="student@example.test", roles=["student"])
    lesson = SimpleNamespace(
        id=lesson_id,
        slug="intro-to-programming",
        language_slug="python",
        skill_slug="variables_io",
        display_order=1,
    )
    version = SimpleNamespace(
        id=version_id,
        title_en="Intro to Programming",
        title_bn="প্রোগ্রামিং পরিচিতি",
        summary_en="Summary",
        summary_bn="সারাংশ",
        prerequisite_lesson_slugs=[],
        track_slugs=["beginner"],
        estimated_minutes=15,
        content_en_md="Hello",
        content_bn_md="হ্যালো",
        learning_objectives=["Understand print"],
        interactive_examples=[],
        guided_exercise={
            "prompt_en": "Print hi",
            "prompt_bn": "hi প্রিন্ট করো",
            "language_slug": "python",
            "starter_code": "print('hi')",
            "test_cases": [],
        },
    )

    progress_state: dict[str, object] = {"row": None}

    async def get_lesson_progress(*, student_id, lesson_id):  # type: ignore[no-untyped-def]
        del student_id, lesson_id
        return progress_state["row"]

    async def upsert_lesson_progress(**kwargs):  # type: ignore[no-untyped-def]
        del kwargs
        progress_state["row"] = SimpleNamespace(
            lesson_id=lesson_id,
            status="in_progress",
            reading_completed=True,
            exercise_passed=False,
            exercise_attempts=0,
            last_code=None,
            last_verdict=None,
            last_stdout=None,
            last_stderr=None,
            completed_at=None,
        )
        return progress_state["row"]

    learning_repo = SimpleNamespace(
        get_published_lesson_by_id=AsyncMock(return_value=(lesson, version)),
        get_published_lesson_by_slug=AsyncMock(return_value=(lesson, version)),
        get_lesson_progress=AsyncMock(side_effect=get_lesson_progress),
        upsert_lesson_progress=AsyncMock(side_effect=upsert_lesson_progress),
        list_student_lesson_progress=AsyncMock(
            side_effect=lambda _uid: (
                {lesson_id: progress_state["row"]} if progress_state["row"] else {}
            )
        ),
        list_completed_lesson_slugs=AsyncMock(return_value=set()),
    )
    skill_graph = SimpleNamespace(record_evidence=AsyncMock())
    service = LessonsAndTracksService(
        learning_repo=learning_repo,  # type: ignore[arg-type]
        problem_repo=SimpleNamespace(),  # type: ignore[arg-type]
        mentor_repo=SimpleNamespace(),  # type: ignore[arg-type]
        judge0=SimpleNamespace(),  # type: ignore[arg-type]
        skill_graph=skill_graph,  # type: ignore[arg-type]
    )

    first = await service.mark_reading_complete(
        user=user,  # type: ignore[arg-type]
        lesson_id=lesson_id,
        client_event_id="offline-evt-1",
    )
    second = await service.mark_reading_complete(
        user=user,  # type: ignore[arg-type]
        lesson_id=lesson_id,
        client_event_id="offline-evt-1",
    )

    assert first.reading_completed is True
    assert second.reading_completed is True
    assert learning_repo.upsert_lesson_progress.await_count == 1
    assert skill_graph.record_evidence.await_count == 1
