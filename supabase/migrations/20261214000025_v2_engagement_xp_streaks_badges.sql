BEGIN;

-- Phase 6 V2 Engagement & Fun Pack (additive only)
-- All XP, streaks, and badges are computed and persisted server-side from verified learning events.

CREATE TABLE IF NOT EXISTS public.xp_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    source_type text NOT NULL,
    source_id text NOT NULL,
    xp_amount integer NOT NULL,
    hints_used integer NOT NULL DEFAULT 0,
    metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_xp_events_user_source UNIQUE (user_id, source_type, source_id),
    CONSTRAINT ck_xp_events_amount_positive CHECK (xp_amount > 0 AND xp_amount <= 500),
    CONSTRAINT ck_xp_events_hints_non_negative CHECK (hints_used >= 0),
    CONSTRAINT ck_xp_events_source_type CHECK (
        source_type IN (
            'accepted_submission',
            'lesson_reading',
            'lesson_exercise',
            'transfer_check',
            'retention_check'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_xp_events_user_occurred
    ON public.xp_events (user_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.user_badges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    badge_slug text NOT NULL,
    evidence_ref text,
    unlocked_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_user_badges_user_slug UNIQUE (user_id, badge_slug),
    CONSTRAINT ck_user_badges_slug CHECK (
        badge_slug IN (
            'first_run',
            'first_fix',
            'streak_3',
            'streak_7',
            'streak_30',
            'lesson_explorer',
            'transfer_master',
            'retention_keeper',
            'bug_hunter'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_user_badges_user_unlocked
    ON public.user_badges (user_id, unlocked_at DESC);

CREATE TABLE IF NOT EXISTS public.daily_goal_settings (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    daily_xp_target integer NOT NULL DEFAULT 50,
    timezone text NOT NULL DEFAULT 'Asia/Dhaka',
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_daily_goal_settings_target CHECK (daily_xp_target BETWEEN 10 AND 500),
    CONSTRAINT ck_daily_goal_settings_timezone CHECK (length(trim(timezone)) BETWEEN 2 AND 64)
);

CREATE TABLE IF NOT EXISTS public.user_engagement_state (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    total_xp integer NOT NULL DEFAULT 0,
    current_streak integer NOT NULL DEFAULT 0,
    longest_streak integer NOT NULL DEFAULT 0,
    last_active_date date,
    freeze_used_week text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_user_engagement_state_non_negative CHECK (
        total_xp >= 0 AND current_streak >= 0 AND longest_streak >= 0
    )
);

-- Enable and force Row-Level Security on all new engagement tables.
ALTER TABLE public.xp_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xp_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_badges FORCE ROW LEVEL SECURITY;
ALTER TABLE public.daily_goal_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_goal_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_engagement_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_engagement_state FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.xp_events, public.user_badges, public.daily_goal_settings, public.user_engagement_state
    FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.xp_events, public.user_badges, public.user_engagement_state TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.daily_goal_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.xp_events, public.user_badges, public.daily_goal_settings, public.user_engagement_state
    TO service_role;

DROP POLICY IF EXISTS xp_events_select_own ON public.xp_events;
CREATE POLICY xp_events_select_own ON public.xp_events
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_badges_select_own ON public.user_badges;
CREATE POLICY user_badges_select_own ON public.user_badges
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS user_engagement_state_select_own ON public.user_engagement_state;
CREATE POLICY user_engagement_state_select_own ON public.user_engagement_state
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS daily_goal_settings_select_own ON public.daily_goal_settings;
CREATE POLICY daily_goal_settings_select_own ON public.daily_goal_settings
    FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS daily_goal_settings_insert_own ON public.daily_goal_settings;
CREATE POLICY daily_goal_settings_insert_own ON public.daily_goal_settings
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS daily_goal_settings_update_own ON public.daily_goal_settings;
CREATE POLICY daily_goal_settings_update_own ON public.daily_goal_settings
    FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- Idempotent server-only helper for recording verified XP events safely.
CREATE OR REPLACE FUNCTION public.record_verified_xp_event(
    p_user_id uuid,
    p_source_type text,
    p_source_id text,
    p_xp_amount integer,
    p_hints_used integer DEFAULT 0,
    p_occurred_at timestamptz DEFAULT now(),
    p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    inserted_id uuid;
BEGIN
    INSERT INTO public.xp_events (
        user_id,
        source_type,
        source_id,
        xp_amount,
        hints_used,
        occurred_at,
        metadata_json
    )
    VALUES (
        p_user_id,
        p_source_type,
        p_source_id,
        p_xp_amount,
        GREATEST(0, p_hints_used),
        COALESCE(p_occurred_at, now()),
        COALESCE(p_metadata, '{}'::jsonb)
    )
    ON CONFLICT (user_id, source_type, source_id) DO NOTHING
    RETURNING id INTO inserted_id;

    RETURN inserted_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_xp_event(uuid, text, text, integer, integer, timestamptz, jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_xp_event(uuid, text, text, integer, integer, timestamptz, jsonb)
    TO service_role;

COMMIT;
