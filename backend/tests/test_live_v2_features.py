"""Live Stage 2 integration tests for V2 features against local Supabase + Judge0.

Verifies with real Supabase Auth JWTs and real PostgreSQL 17 RLS:
1. Cross-student isolation on XP, streak, badges, push subscriptions, and private groups.
2. Direct write denial on xp_events, user_badges, and user_engagement_state.
3. Opt-in-only weekly leaderboard privacy & zero email leakage across social endpoints.
4. Study-group membership isolation, leave flow, block hiding, and admin moderation.
5. Concurrency guarantees:
   - 20x parallel identical XP events count strictly once.
   - 10x parallel joins into a max_members=3 study group enforce the member cap strictly.
6. Live engagement, push subscription CRUD, and public demo execution against local Judge0.
"""

from __future__ import annotations

import asyncio
import json
import os
from uuid import UUID, uuid4

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError, ProgrammingError

from app.core.config import Settings, get_settings
from app.core.database import DatabaseManager, get_db_manager, get_db_session
from app.main import create_app
from app.repositories.growth import GrowthRepository
from app.services.growth.engagement_service import EngagementService

LIVE_ENABLED = os.getenv("RUN_LIVE_INTEGRATION_TESTS") == "1"
pytestmark = [
    pytest.mark.live,
    pytest.mark.skipif(
        not LIVE_ENABLED,
        reason="Set RUN_LIVE_INTEGRATION_TESTS=1 with local Supabase + Judge0 running.",
    ),
]

SUPABASE_URL = os.getenv("SUPABASE_URL", "http://127.0.0.1:54321")
SUPABASE_ANON_KEY = os.getenv(
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0",
)
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+asyncpg://postgres:postgres@127.0.0.1:54322/postgres",
)
JUDGE0_BASE_URL = os.getenv("JUDGE0_BASE_URL", "http://127.0.0.1:2359")


async def _signup_and_login(
    http: httpx.AsyncClient, email: str, password: str, full_name: str
) -> tuple[str, str]:
    resp = await http.post(
        f"{SUPABASE_URL}/auth/v1/signup",
        headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
        json={"email": email, "password": password, "data": {"full_name": full_name}},
    )
    assert resp.status_code in (200, 201), resp.text
    payload = resp.json()
    token = payload.get("access_token")
    uid = payload.get("user", {}).get("id") or payload.get("id")
    if not token:
        login = await http.post(
            f"{SUPABASE_URL}/auth/v1/token?grant_type=password",
            headers={"apikey": SUPABASE_ANON_KEY, "Content-Type": "application/json"},
            json={"email": email, "password": password},
        )
        assert login.status_code == 200, login.text
        data = login.json()
        token = data["access_token"]
        uid = data["user"]["id"]
    return str(uid), str(token)


async def _grant_role(db_manager: DatabaseManager, user_id: str, role_name: str) -> None:
    async for session in db_manager.session():
        await session.execute(
            text(
                """
                INSERT INTO public.user_roles (user_id, role, granted_by)
                VALUES (CAST(:uid AS uuid), :role_name, CAST(:uid AS uuid))
                ON CONFLICT DO NOTHING
                """
            ),
            {"uid": user_id, "role_name": role_name},
        )
        await session.commit()


async def _cleanup_users(db_manager: DatabaseManager, user_ids: list[str]) -> None:
    if not user_ids:
        return
    async for session in db_manager.session():
        for uid in user_ids:
            await session.execute(
                text("DELETE FROM auth.users WHERE id = CAST(:uid AS uuid)"),
                {"uid": uid},
            )
        await session.commit()


def _build_live_app() -> tuple[Settings, DatabaseManager, object]:
    settings = Settings(
        app_env="development",
        database_url=DATABASE_URL,
        supabase_url=SUPABASE_URL,
        supabase_jwt_audience="authenticated",
        judge0_base_url=JUDGE0_BASE_URL,
        onlinecompiler_api_key=None,
        piston_base_url="",
    )
    db_manager = DatabaseManager(settings)
    app = create_app(settings=settings)
    app.state.db_manager = db_manager
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_db_manager] = lambda: db_manager

    async def _override_session():
        async for sess in db_manager.session():
            yield sess

    app.dependency_overrides[get_db_session] = _override_session
    return settings, db_manager, app


async def test_live_v2_rls_jwt_isolation_social_push_and_demo() -> None:
    """Real JWTs + direct Postgres RLS checks for V2 engagement, push, demo, and social."""
    _settings, db_manager, app = _build_live_app()
    suffix = uuid4().hex[:8]
    password = "TestPassword123!"
    created_ids: list[str] = []

    email_a = f"v2-student-a-{suffix}@thinkfirst.test"
    email_b = f"v2-student-b-{suffix}@thinkfirst.test"
    email_c = f"v2-student-c-{suffix}@thinkfirst.test"
    email_teacher = f"v2-teacher-{suffix}@thinkfirst.test"
    email_admin = f"v2-admin-{suffix}@thinkfirst.test"

    try:
        async with (
            httpx.AsyncClient(timeout=20.0) as http,
            AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as api,  # type: ignore[arg-type]
        ):
            uid_a, tok_a = await _signup_and_login(http, email_a, password, "Ayesha Rahman")
            uid_b, tok_b = await _signup_and_login(http, email_b, password, "Bappy Hasan")
            uid_c, tok_c = await _signup_and_login(http, email_c, password, "Chisty Karim")
            uid_t, _tok_t = await _signup_and_login(http, email_teacher, password, "Teacher Rahim")
            uid_adm, tok_adm = await _signup_and_login(http, email_admin, password, "Admin Nabila")
            created_ids.extend([uid_a, uid_b, uid_c, uid_t, uid_adm])

            await _grant_role(db_manager, uid_t, "teacher")
            await _grant_role(db_manager, uid_adm, "admin")

            # Seed verified XP + badge for Student A and Student B via server-only helper
            async for session in db_manager.session():
                await session.execute(
                    text(
                        """
                        SELECT public.record_verified_xp_event(
                            CAST(:uid AS uuid), 'accepted_submission', :src, 40, 0
                        )
                        """
                    ),
                    {"uid": uid_a, "src": f"live-rls-a-{suffix}"},
                )
                await session.execute(
                    text(
                        """
                        SELECT public.record_verified_xp_event(
                            CAST(:uid AS uuid), 'accepted_submission', :src, 60, 0
                        )
                        """
                    ),
                    {"uid": uid_b, "src": f"live-rls-b-{suffix}"},
                )
                await session.execute(
                    text(
                        """
                        INSERT INTO public.user_badges (user_id, badge_slug, evidence_ref)
                        VALUES (CAST(:uid AS uuid), 'first_fix', 'live-rls')
                        ON CONFLICT DO NOTHING
                        """
                    ),
                    {"uid": uid_b},
                )
                await session.execute(
                    text(
                        """
                        INSERT INTO public.user_engagement_state
                            (user_id, total_xp, current_streak, longest_streak)
                        VALUES (CAST(:uid AS uuid), 60, 2, 2)
                        ON CONFLICT (user_id) DO UPDATE SET total_xp = 60
                        """
                    ),
                    {"uid": uid_b},
                )
                await session.commit()

            # 1. Engagement endpoints (real JWT)
            eng_a = await api.get(
                "/api/v1/growth/engagement",
                headers={"Authorization": f"Bearer {tok_a}"},
            )
            assert eng_a.status_code == 200, eng_a.text
            assert eng_a.json()["total_xp"] >= 40

            goal_a = await api.put(
                "/api/v1/growth/daily-goal",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={"daily_xp_target": 80, "timezone": "Asia/Dhaka"},
            )
            assert goal_a.status_code == 200, goal_a.text
            assert goal_a.json()["daily_xp_target"] == 80

            botd = await api.get(
                "/api/v1/growth/bug-of-the-day",
                headers={"Authorization": f"Bearer {tok_a}"},
            )
            assert botd.status_code == 200, botd.text
            assert "hidden" not in json.dumps(botd.json()).lower()

            # 2. Push subscriptions & cross-student isolation
            sub_b_endpoint = f"https://fcm.googleapis.com/fcm/send/live-b-{suffix}"
            sub_b = await api.post(
                "/api/v1/notifications/push-subscriptions",
                headers={"Authorization": f"Bearer {tok_b}"},
                json={
                    "platform": "web",
                    "endpoint_or_token": sub_b_endpoint,
                    "keys": {"p256dh": "k1", "auth": "k2"},
                    "locale": "bn",
                },
            )
            assert sub_b.status_code == 201, sub_b.text

            pref_b = await api.put(
                "/api/v1/notifications/preferences",
                headers={"Authorization": f"Bearer {tok_b}"},
                json={"push_enabled": True, "quiet_hours_start": 23, "quiet_hours_end": 6},
            )
            assert pref_b.status_code == 200, pref_b.text
            assert pref_b.json()["active_subscriptions_count"] == 1

            # Student A cannot revoke Student B's push subscription
            revoke_attempt = await api.request(
                "DELETE",
                "/api/v1/notifications/push-subscriptions",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={"endpoint_or_token": sub_b_endpoint},
            )
            assert revoke_attempt.status_code == 200
            assert revoke_attempt.json()["revoked"] is False

            # Student B revokes own subscription cleanly
            revoke_own = await api.request(
                "DELETE",
                "/api/v1/notifications/push-subscriptions",
                headers={"Authorization": f"Bearer {tok_b}"},
                json={"endpoint_or_token": sub_b_endpoint},
            )
            assert revoke_own.status_code == 200
            assert revoke_own.json()["revoked"] is True

            # Re-register B's subscription so direct RLS check tests a real active row
            sub_b2 = await api.post(
                "/api/v1/notifications/push-subscriptions",
                headers={"Authorization": f"Bearer {tok_b}"},
                json={
                    "platform": "web",
                    "endpoint_or_token": f"https://fcm.googleapis.com/fcm/send/live-b2-{suffix}",
                    "keys": {"p256dh": "k1", "auth": "k2"},
                    "locale": "en",
                },
            )
            assert sub_b2.status_code == 201

            # 3. Study groups, leaderboard privacy, no email leak, block, leave, and moderation
            create_g = await api.post(
                "/api/v1/social/study-groups",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={
                    "name": f"Dhaka Python Squad {suffix[:4]}",
                    "description": "Weekly loop practice",
                    "max_members": 5,
                },
            )
            assert create_g.status_code == 201, create_g.text
            group_data = create_g.json()
            group_id = group_data["id"]
            invite_code = group_data["invite_code_plain"]
            assert invite_code and len(invite_code) >= 6

            # Also verify real PostgREST JWT RLS (A cannot read B or insert XP)
            for table_name in (
                "xp_events",
                "user_badges",
                "user_engagement_state",
                "push_subscriptions",
            ):
                rest_r = await http.get(
                    f"{SUPABASE_URL}/rest/v1/{table_name}?user_id=eq.{uid_b}",
                    headers={
                        "apikey": SUPABASE_ANON_KEY,
                        "Authorization": f"Bearer {tok_a}",
                    },
                )
                assert rest_r.status_code == 200, f"{table_name}: {rest_r.text}"
                assert rest_r.json() == [], f"RLS leak on {table_name}: {rest_r.json()}"

            rest_cheat = await http.post(
                f"{SUPABASE_URL}/rest/v1/xp_events",
                headers={
                    "apikey": SUPABASE_ANON_KEY,
                    "Authorization": f"Bearer {tok_a}",
                    "Content-Type": "application/json",
                },
                json={
                    "user_id": uid_a,
                    "source_type": "lesson_reading",
                    "source_id": f"postgrest-cheat-{suffix}",
                    "xp_amount": 500,
                },
            )
            assert rest_cheat.status_code in (401, 403), rest_cheat.text

            # Direct Postgres RLS check BEFORE B joins:
            # - Student A cannot see B's XP, badges, engagement state, push subscriptions
            # - Student A cannot write xp_events, user_badges, or user_engagement_state directly
            # - Student B (non-member) cannot read Student A's private study_groups or members
            async for session in db_manager.session():
                await session.execute(text("SET LOCAL ROLE authenticated"))
                await session.execute(
                    text("SELECT set_config('request.jwt.claim.sub', :uid, true)"),
                    {"uid": uid_a},
                )
                b_xp = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.xp_events WHERE user_id = CAST(:b AS uuid)"
                        ),
                        {"b": uid_b},
                    )
                ).scalar_one()
                b_badges = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.user_badges "
                            "WHERE user_id = CAST(:b AS uuid)"
                        ),
                        {"b": uid_b},
                    )
                ).scalar_one()
                b_state = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.user_engagement_state "
                            "WHERE user_id = CAST(:b AS uuid)"
                        ),
                        {"b": uid_b},
                    )
                ).scalar_one()
                b_subs = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.push_subscriptions "
                            "WHERE user_id = CAST(:b AS uuid)"
                        ),
                        {"b": uid_b},
                    )
                ).scalar_one()
                assert (b_xp, b_badges, b_state, b_subs) == (0, 0, 0, 0)

                # Direct authenticated SELECT on study_group_members works (no RLS recursion)
                a_memberships = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.study_group_members "
                            "WHERE group_id = CAST(:gid AS uuid)"
                        ),
                        {"gid": group_id},
                    )
                ).scalar_one()
                assert a_memberships == 1

                # Direct writes to XP, badges, engagement state must be denied
                for write_sql in (
                    (
                        "INSERT INTO public.xp_events "
                        "(user_id, source_type, source_id, xp_amount) "
                        f"VALUES ('{uid_a}', 'lesson_reading', 'cheat-{suffix}', 500)"
                    ),
                    (
                        "INSERT INTO public.user_badges (user_id, badge_slug) "
                        f"VALUES ('{uid_a}', 'streak_30')"
                    ),
                    (
                        "INSERT INTO public.user_engagement_state (user_id, total_xp) "
                        f"VALUES ('{uid_a}', 9999)"
                    ),
                ):
                    with pytest.raises((ProgrammingError, DBAPIError)):
                        async with session.begin_nested():
                            await session.execute(text(write_sql))
                await session.rollback()

            # Non-member Student B cannot see Student A's private group via RLS
            async for session in db_manager.session():
                await session.execute(text("SET LOCAL ROLE authenticated"))
                await session.execute(
                    text("SELECT set_config('request.jwt.claim.sub', :uid, true)"),
                    {"uid": uid_b},
                )
                b_sees_group = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.study_groups WHERE id = CAST(:gid AS uuid)"
                        ),
                        {"gid": group_id},
                    )
                ).scalar_one()
                b_sees_members = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.study_group_members "
                            "WHERE group_id = CAST(:gid AS uuid)"
                        ),
                        {"gid": group_id},
                    )
                ).scalar_one()
                assert (b_sees_group, b_sees_members) == (0, 0)
                await session.rollback()

            # Student B and Student C join the group
            join_b = await api.post(
                "/api/v1/social/study-groups/join",
                headers={"Authorization": f"Bearer {tok_b}"},
                json={"invite_code": invite_code},
            )
            assert join_b.status_code == 200, join_b.text
            join_c = await api.post(
                "/api/v1/social/study-groups/join",
                headers={"Authorization": f"Bearer {tok_c}"},
                json={"invite_code": invite_code},
            )
            assert join_c.status_code == 200, join_c.text

            # Opt-in check: Student A opts in, Student B stays opted OUT (default false)
            opt_a = await api.put(
                "/api/v1/social/privacy",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={"show_on_leaderboard": True},
            )
            assert opt_a.status_code == 200, opt_a.text
            lb_entry_ids = [e["user_id"] for e in opt_a.json()["entries"]]
            assert uid_a in lb_entry_ids
            assert uid_b not in lb_entry_ids  # Opted-out student NEVER appears

            # Now Student B opts in -> appears on A's leaderboard, zero emails anywhere
            opt_b = await api.put(
                "/api/v1/social/privacy",
                headers={"Authorization": f"Bearer {tok_b}"},
                json={"show_on_leaderboard": True},
            )
            assert opt_b.status_code == 200
            lb_a = await api.get(
                "/api/v1/social/leaderboard",
                headers={"Authorization": f"Bearer {tok_a}"},
            )
            assert lb_a.status_code == 200
            lb_text = json.dumps(lb_a.json())
            assert uid_b in [e["user_id"] for e in lb_a.json()["entries"]]
            assert "@" not in lb_text
            assert email_a not in lb_text and email_b not in lb_text

            groups_a = await api.get(
                "/api/v1/social/study-groups",
                headers={"Authorization": f"Bearer {tok_a}"},
            )
            assert groups_a.status_code == 200
            groups_text = json.dumps(groups_a.json())
            assert "@" not in groups_text
            assert email_a not in groups_text and email_b not in groups_text

            # Student A blocks Student B -> Student B disappears from A's leaderboard & group view
            blk = await api.post(
                "/api/v1/social/blocks",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={"target_user_id": uid_b},
            )
            assert blk.status_code == 201
            lb_after_block = await api.get(
                "/api/v1/social/leaderboard",
                headers={"Authorization": f"Bearer {tok_a}"},
            )
            assert uid_b not in [e["user_id"] for e in lb_after_block.json()["entries"]]
            groups_after_block = await api.get(
                "/api/v1/social/study-groups",
                headers={"Authorization": f"Bearer {tok_a}"},
            )
            member_ids_after_block = [m["user_id"] for m in groups_after_block.json()[0]["members"]]
            assert uid_b not in member_ids_after_block

            # Student C leaves the group -> no longer sees it
            leave_c = await api.post(
                f"/api/v1/social/study-groups/{group_id}/leave",
                headers={"Authorization": f"Bearer {tok_c}"},
            )
            assert leave_c.status_code == 200
            assert leave_c.json()["left"] is True
            groups_c = await api.get(
                "/api/v1/social/study-groups",
                headers={"Authorization": f"Bearer {tok_c}"},
            )
            assert groups_c.json() == []

            # Admin removes Student B from group via moderation -> B loses access (API + RLS)
            mod = await api.post(
                f"/api/v1/social/study-groups/{group_id}/moderate",
                headers={"Authorization": f"Bearer {tok_adm}"},
                json={
                    "action": "remove_member",
                    "target_user_id": uid_b,
                    "reason": "Live moderation verification",
                },
            )
            assert mod.status_code == 200, mod.text
            groups_b_removed = await api.get(
                "/api/v1/social/study-groups",
                headers={"Authorization": f"Bearer {tok_b}"},
            )
            assert groups_b_removed.json() == []

            # 4. Public Demo API backed by public.public_demo_problems + real local Judge0
            demo_prob = await api.get("/api/v1/demo/problem")
            assert demo_prob.status_code == 200, demo_prob.text
            assert demo_prob.json()["slug"] == "demo-fix-inclusive-sum"

            demo_fail = await api.post(
                "/api/v1/demo/run",
                json={
                    "source_code": (
                        "n = int(input().strip())\n"
                        "total = 0\n"
                        "for i in range(1, n):\n"
                        "    total += i\n"
                        "print(total)\n"
                    )
                },
            )
            assert demo_fail.status_code == 200, demo_fail.text
            assert demo_fail.json()["passed_all"] is False
            assert demo_fail.json()["persisted"] is False

            demo_pass = await api.post(
                "/api/v1/demo/run",
                json={
                    "source_code": (
                        "n = int(input().strip())\n"
                        "total = 0\n"
                        "for i in range(1, n + 1):\n"
                        "    total += i\n"
                        "print(total)\n"
                    )
                },
            )
            assert demo_pass.status_code == 200, demo_pass.text
            assert demo_pass.json()["passed_all"] is True
            assert demo_pass.json()["passed_count"] == 2
            assert demo_pass.json()["persisted"] is False
    finally:
        await _cleanup_users(db_manager, created_ids)
        await db_manager.dispose()


async def test_live_v2_concurrency_xp_idempotency_and_group_member_cap() -> None:
    """Real PostgreSQL concurrency proof: 20x XP race + 10x study-group cap race."""
    _settings, db_manager, app = _build_live_app()
    suffix = uuid4().hex[:8]
    password = "TestPassword123!"
    created_ids: list[str] = []

    try:
        async with (
            httpx.AsyncClient(timeout=20.0) as http,
            AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as api,  # type: ignore[arg-type]
        ):
            # Create owner + 10 candidate joiners
            owner_id, owner_tok = await _signup_and_login(
                http, f"v2-conc-owner-{suffix}@thinkfirst.test", password, "Owner Concurrency"
            )
            created_ids.append(owner_id)

            joiner_pairs = await asyncio.gather(
                *(
                    _signup_and_login(
                        http,
                        f"v2-conc-u{idx}-{suffix}@thinkfirst.test",
                        password,
                        f"Joiner {idx}",
                    )
                    for idx in range(10)
                )
            )
            joiner_ids = [uid for uid, _ in joiner_pairs]
            created_ids.extend(joiner_ids)

            # Concurrency Test 1: 20 parallel identical XP events for owner_id
            owner_uuid = UUID(owner_id)
            source_id = f"parallel-race-{suffix}"

            async def _fire_xp_once() -> bool:
                async for session in db_manager.session():
                    svc = EngagementService(
                        session=session,
                        growth_repo=GrowthRepository(session),
                    )
                    awarded = await svc.award_xp_idempotent(
                        user_id=owner_uuid,
                        source_type="transfer_check",
                        source_id=source_id,
                        hints_used=0,
                    )
                    await session.commit()
                    return awarded
                return False

            xp_results = await asyncio.gather(*(_fire_xp_once() for _ in range(20)))
            assert sum(1 for r in xp_results if r) == 1

            async for session in db_manager.session():
                row_count, total_xp = (
                    await session.execute(
                        text(
                            """
                            SELECT count(*), COALESCE(SUM(xp_amount), 0)
                            FROM public.xp_events
                            WHERE user_id = CAST(:uid AS uuid)
                              AND source_id = :src
                            """
                        ),
                        {"uid": owner_id, "src": source_id},
                    )
                ).one()
                assert int(row_count) == 1
                assert int(total_xp) == 50

            # Concurrency Test 2: 10 parallel joins against max_members=3 study group
            create_g = await api.post(
                "/api/v1/social/study-groups",
                headers={"Authorization": f"Bearer {owner_tok}"},
                json={
                    "name": f"Cap Race Group {suffix[:4]}",
                    "description": "Concurrency cap verification",
                    "max_members": 3,
                },
            )
            assert create_g.status_code == 201, create_g.text
            group_id = create_g.json()["id"]

            async def _attempt_direct_join(candidate_uid: str) -> str:
                async for session in db_manager.session():
                    try:
                        await session.execute(
                            text(
                                """
                                INSERT INTO public.study_group_members (group_id, user_id, role)
                                VALUES (CAST(:gid AS uuid), CAST(:uid AS uuid), 'member')
                                """
                            ),
                            {"gid": group_id, "uid": candidate_uid},
                        )
                        await session.commit()
                        return "joined"
                    except (DBAPIError, IntegrityError) as exc:
                        await session.rollback()
                        if "study_group_full" in str(exc):
                            return "full"
                        return f"other:{type(exc).__name__}"
                return "none"

            join_outcomes = await asyncio.gather(*(_attempt_direct_join(uid) for uid in joiner_ids))
            assert join_outcomes.count("joined") == 2, join_outcomes
            assert join_outcomes.count("full") == 8, join_outcomes

            async for session in db_manager.session():
                final_count = (
                    await session.execute(
                        text(
                            "SELECT count(*) FROM public.study_group_members "
                            "WHERE group_id = CAST(:gid AS uuid)"
                        ),
                        {"gid": group_id},
                    )
                ).scalar_one()
                assert int(final_count) == 3
    finally:
        await _cleanup_users(db_manager, created_ids)
        await db_manager.dispose()
