-- =============================================================================
-- Migration 0034: Stage 6.5 — Verifiable Completion Certificates (opt-in public)
-- =============================================================================
-- Additive-only table:
-- - Issued strictly by the server after verifying 100% completion of a track.
-- - Private by default (is_public = false); student chooses whether to make it
--   publicly verifiable via verification_code.
-- - Never stores or exposes email addresses.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.completion_certificates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    verification_code text NOT NULL UNIQUE CHECK (char_length(verification_code) BETWEEN 12 AND 64),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    track_slug text NOT NULL REFERENCES public.learning_tracks(slug),
    language_slug text NOT NULL DEFAULT 'python',
    recipient_display_name text NOT NULL CHECK (char_length(btrim(recipient_display_name)) BETWEEN 1 AND 80),
    is_public boolean NOT NULL DEFAULT false,
    issued_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, track_slug, language_slug)
);

CREATE INDEX IF NOT EXISTS idx_completion_certificates_user_id
    ON public.completion_certificates (user_id);

ALTER TABLE public.completion_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.completion_certificates FORCE ROW LEVEL SECURITY;

REVOKE INSERT, DELETE ON public.completion_certificates FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS completion_certificates_owner_select ON public.completion_certificates;
CREATE POLICY completion_certificates_owner_select ON public.completion_certificates
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS completion_certificates_owner_visibility_update ON public.completion_certificates;
CREATE POLICY completion_certificates_owner_visibility_update ON public.completion_certificates
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
