-- =============================================================================
-- Migration 0031: Security hardening for study group trigger & RLS helper functions
-- =============================================================================
-- 1. Revoke direct EXECUTE on trigger functions from PUBLIC, anon, authenticated.
--    Postgres invokes BEFORE INSERT triggers internally; end users must never
--    call trigger functions directly via PostgREST RPC.
-- 2. Harden public.is_study_group_member(p_group_id, p_user_id) with the same
--    caller-identity guard already used by has_role, is_course_teacher, and
--    is_enrolled_student (migration 0012), preventing an authenticated user
--    from probing another user's private study group membership via RPC.
--    EXECUTE remains granted to authenticated & service_role for RLS policies.
-- =============================================================================

REVOKE ALL ON FUNCTION public.enforce_study_group_creation_limit()
    FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.enforce_study_group_member_limit()
    FROM PUBLIC, anon, authenticated;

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
    SELECT (
        ((SELECT auth.role()) = 'service_role' OR p_user_id = (SELECT auth.uid()))
        AND EXISTS (
            SELECT 1
            FROM public.study_group_members m
            WHERE m.group_id = p_group_id
              AND m.user_id = p_user_id
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_study_group_member(uuid, uuid)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_study_group_member(uuid, uuid)
    TO authenticated, service_role;
