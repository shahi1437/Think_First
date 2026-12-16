BEGIN;

-- Phase 10 V2 Privacy-First Weekly Leaderboard & Study Groups (additive only)

CREATE TABLE IF NOT EXISTS public.social_privacy_settings (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    show_on_leaderboard boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.study_groups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    owner_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    course_id uuid REFERENCES public.courses(id) ON DELETE SET NULL,
    invite_code_hash text NOT NULL UNIQUE,
    max_members integer NOT NULL DEFAULT 20,
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_study_groups_name_len CHECK (length(trim(name)) BETWEEN 3 AND 60),
    CONSTRAINT ck_study_groups_max_members CHECK (max_members BETWEEN 2 AND 50)
);

CREATE INDEX IF NOT EXISTS idx_study_groups_owner
    ON public.study_groups (owner_user_id)
    WHERE is_archived = false;

CREATE INDEX IF NOT EXISTS idx_study_groups_course
    ON public.study_groups (course_id)
    WHERE course_id IS NOT NULL AND is_archived = false;

CREATE TABLE IF NOT EXISTS public.study_group_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'member',
    joined_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_study_group_members_pair UNIQUE (group_id, user_id),
    CONSTRAINT ck_study_group_members_role CHECK (role IN ('owner', 'member'))
);

CREATE INDEX IF NOT EXISTS idx_study_group_members_user
    ON public.study_group_members (user_id, group_id);

CREATE TABLE IF NOT EXISTS public.social_blocks (
    blocker_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    blocked_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (blocker_user_id, blocked_user_id),
    CONSTRAINT ck_social_blocks_not_self CHECK (blocker_user_id <> blocked_user_id)
);

CREATE TABLE IF NOT EXISTS public.social_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    target_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    group_id uuid REFERENCES public.study_groups(id) ON DELETE SET NULL,
    reason text NOT NULL,
    status text NOT NULL DEFAULT 'open',
    reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_social_reports_reason_len CHECK (length(trim(reason)) BETWEEN 4 AND 400),
    CONSTRAINT ck_social_reports_status CHECK (status IN ('open', 'reviewed', 'dismissed'))
);

CREATE INDEX IF NOT EXISTS idx_social_reports_status
    ON public.social_reports (status, created_at DESC);

-- DB-enforced group creation & membership limits (never relies solely on client checks)
CREATE OR REPLACE FUNCTION public.enforce_study_group_creation_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    active_owned integer;
BEGIN
    PERFORM 1
    FROM public.profiles
    WHERE id = NEW.owner_user_id
    FOR UPDATE;

    SELECT COUNT(*) INTO active_owned
    FROM public.study_groups
    WHERE owner_user_id = NEW.owner_user_id
      AND is_archived = false;

    IF active_owned >= 5 THEN
        RAISE EXCEPTION 'study_group_owner_limit_reached';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_study_group_creation_limit ON public.study_groups;
CREATE TRIGGER trg_study_group_creation_limit
    BEFORE INSERT ON public.study_groups
    FOR EACH ROW EXECUTE FUNCTION public.enforce_study_group_creation_limit();

CREATE OR REPLACE FUNCTION public.enforce_study_group_member_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    current_members integer;
    allowed_max integer;
BEGIN
    SELECT max_members INTO allowed_max
    FROM public.study_groups
    WHERE id = NEW.group_id
    FOR UPDATE;

    SELECT COUNT(*) INTO current_members
    FROM public.study_group_members
    WHERE group_id = NEW.group_id;

    IF current_members >= COALESCE(allowed_max, 20) THEN
        RAISE EXCEPTION 'study_group_full';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_study_group_member_limit ON public.study_group_members;
CREATE TRIGGER trg_study_group_member_limit
    BEFORE INSERT ON public.study_group_members
    FOR EACH ROW EXECUTE FUNCTION public.enforce_study_group_member_limit();

-- Privacy-safe, opt-in weekly scoped leaderboard function (explicit search_path; no emails)
CREATE OR REPLACE FUNCTION public.get_weekly_scoped_leaderboard(
    p_requester_id uuid,
    p_week_start timestamptz
)
RETURNS TABLE (
    user_id uuid,
    display_name text,
    avatar_url text,
    weekly_xp bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH scoped_peers AS (
        SELECT p_requester_id AS peer_id
        UNION
        SELECT cm2.student_id AS peer_id
        FROM public.course_memberships cm1
        JOIN public.course_memberships cm2
          ON cm1.course_id = cm2.course_id
        WHERE cm1.student_id = p_requester_id
          AND cm1.status = 'active'
          AND cm2.status = 'active'
        UNION
        SELECT gm2.user_id AS peer_id
        FROM public.study_group_members gm1
        JOIN public.study_group_members gm2
          ON gm1.group_id = gm2.group_id
        WHERE gm1.user_id = p_requester_id
    )
    SELECT
        p.id AS user_id,
        COALESCE(NULLIF(trim(p.full_name), ''), 'Learner') AS display_name,
        p.avatar_url,
        COALESCE(SUM(xe.xp_amount), 0)::bigint AS weekly_xp
    FROM scoped_peers sp
    JOIN public.social_privacy_settings sps
      ON sps.user_id = sp.peer_id
     AND sps.show_on_leaderboard = true
    JOIN public.profiles p
      ON p.id = sp.peer_id
    LEFT JOIN public.xp_events xe
      ON xe.user_id = sp.peer_id
     AND xe.occurred_at >= p_week_start
    WHERE NOT EXISTS (
        SELECT 1 FROM public.social_blocks sb
        WHERE (sb.blocker_user_id = p_requester_id AND sb.blocked_user_id = sp.peer_id)
           OR (sb.blocker_user_id = sp.peer_id AND sb.blocked_user_id = p_requester_id)
    )
    GROUP BY p.id, p.full_name, p.avatar_url
    ORDER BY weekly_xp DESC, display_name ASC
    LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.get_weekly_scoped_leaderboard(uuid, timestamptz)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_weekly_scoped_leaderboard(uuid, timestamptz)
    TO service_role;

-- Enable and force Row-Level Security on every social table
ALTER TABLE public.social_privacy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_privacy_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.study_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_groups FORCE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.social_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_blocks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.social_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_reports FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.social_privacy_settings, public.study_groups, public.study_group_members,
              public.social_blocks, public.social_reports
    FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.social_privacy_settings TO authenticated;
GRANT SELECT ON public.study_groups, public.study_group_members TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.social_blocks TO authenticated;
GRANT SELECT, INSERT ON public.social_reports TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.social_privacy_settings,
    public.study_groups,
    public.study_group_members,
    public.social_blocks,
    public.social_reports
    TO service_role;

DROP POLICY IF EXISTS social_privacy_settings_own ON public.social_privacy_settings;
CREATE POLICY social_privacy_settings_own ON public.social_privacy_settings
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK ((SELECT auth.uid()) = user_id);

-- RLS helper avoiding self-referential policy recursion on study_group_members
CREATE OR REPLACE FUNCTION public.is_study_group_member(
    p_group_id uuid,
    p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.study_group_members m
        WHERE m.group_id = p_group_id
          AND m.user_id = p_user_id
    );
$$;

REVOKE ALL ON FUNCTION public.is_study_group_member(uuid, uuid)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_study_group_member(uuid, uuid)
    TO authenticated, service_role;

DROP POLICY IF EXISTS study_group_members_read_own_groups ON public.study_group_members;
CREATE POLICY study_group_members_read_own_groups ON public.study_group_members
    FOR SELECT TO authenticated
    USING (public.is_study_group_member(study_group_members.group_id, (SELECT auth.uid())));

DROP POLICY IF EXISTS study_groups_read_member ON public.study_groups;
CREATE POLICY study_groups_read_member ON public.study_groups
    FOR SELECT TO authenticated
    USING (public.is_study_group_member(study_groups.id, (SELECT auth.uid())));

DROP POLICY IF EXISTS social_blocks_own ON public.social_blocks;
CREATE POLICY social_blocks_own ON public.social_blocks
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = blocker_user_id)
    WITH CHECK ((SELECT auth.uid()) = blocker_user_id);

DROP POLICY IF EXISTS social_reports_own ON public.social_reports;
CREATE POLICY social_reports_own ON public.social_reports
    FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = reporter_user_id)
    WITH CHECK ((SELECT auth.uid()) = reporter_user_id);

COMMIT;
