-- =============================================================================
-- Migration 0032: Stage 6.2 — Problem Q&A and Comments with Spoiler & Moderation
-- =============================================================================
-- Additive-only migration:
-- - public.problem_comments: student/teacher Q&A under a problem
-- - RLS ENABLE + FORCE with (SELECT auth.uid()) InitPlan wrapping
-- - Respects public.social_blocks so blocked users' comments are hidden
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.problem_comments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    problem_id uuid NOT NULL REFERENCES public.problems(id) ON DELETE CASCADE,
    author_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    parent_comment_id uuid NULL REFERENCES public.problem_comments(id) ON DELETE CASCADE,
    body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 3 AND 1500),
    is_spoiler boolean NOT NULL DEFAULT false,
    is_hidden boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_problem_comments_problem_created
    ON public.problem_comments (problem_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_problem_comments_author_created
    ON public.problem_comments (author_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_problem_comments_parent_id
    ON public.problem_comments (parent_comment_id)
    WHERE parent_comment_id IS NOT NULL;

ALTER TABLE public.problem_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.problem_comments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS problem_comments_select ON public.problem_comments;
CREATE POLICY problem_comments_select ON public.problem_comments
    FOR SELECT TO authenticated
    USING (
        (
            is_hidden = false
            OR author_user_id = (SELECT auth.uid())
            OR public.has_role((SELECT auth.uid()), 'admin')
            OR public.has_role((SELECT auth.uid()), 'teacher')
        )
        AND NOT EXISTS (
            SELECT 1 FROM public.social_blocks sb
            WHERE (sb.blocker_user_id = (SELECT auth.uid()) AND sb.blocked_user_id = author_user_id)
               OR (sb.blocker_user_id = author_user_id AND sb.blocked_user_id = (SELECT auth.uid()))
        )
    );

DROP POLICY IF EXISTS problem_comments_insert_own ON public.problem_comments;
CREATE POLICY problem_comments_insert_own ON public.problem_comments
    FOR INSERT TO authenticated
    WITH CHECK (author_user_id = (SELECT auth.uid()) AND is_hidden = false);

DROP POLICY IF EXISTS problem_comments_update_own_or_staff ON public.problem_comments;
CREATE POLICY problem_comments_update_own_or_staff ON public.problem_comments
    FOR UPDATE TO authenticated
    USING (
        author_user_id = (SELECT auth.uid())
        OR public.has_role((SELECT auth.uid()), 'admin')
        OR public.has_role((SELECT auth.uid()), 'teacher')
    )
    WITH CHECK (
        author_user_id = (SELECT auth.uid())
        OR public.has_role((SELECT auth.uid()), 'admin')
        OR public.has_role((SELECT auth.uid()), 'teacher')
    );

DROP POLICY IF EXISTS problem_comments_delete_own_or_staff ON public.problem_comments;
CREATE POLICY problem_comments_delete_own_or_staff ON public.problem_comments
    FOR DELETE TO authenticated
    USING (
        author_user_id = (SELECT auth.uid())
        OR public.has_role((SELECT auth.uid()), 'admin')
        OR public.has_role((SELECT auth.uid()), 'teacher')
    );
