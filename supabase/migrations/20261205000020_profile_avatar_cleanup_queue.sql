BEGIN;

CREATE TABLE public.profile_avatar_cleanup_queue (
    object_path text PRIMARY KEY,
    user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_attempt_at timestamptz,
    retry_after timestamptz
);

CREATE INDEX profile_avatar_cleanup_retry_idx
    ON public.profile_avatar_cleanup_queue (retry_after, last_attempt_at, created_at);

ALTER TABLE public.profile_avatar_cleanup_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_avatar_cleanup_queue FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_avatar_cleanup_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
    ON public.profile_avatar_cleanup_queue TO service_role;

COMMIT;
