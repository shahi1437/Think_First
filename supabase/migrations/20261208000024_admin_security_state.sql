BEGIN;

-- Application-owned controls. FastAPI must authorize, apply, enforce, and audit
-- changes. This migration does not change Supabase Auth sessions or backups.
CREATE TABLE IF NOT EXISTS public.admin_account_security_controls (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    suspended_until timestamptz,
    restricted_scope_id text,
    password_reset_required_at timestamptz,
    sessions_revoked_before timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_admin_account_security_controls_scope CHECK (
        restricted_scope_id IS NULL OR restricted_scope_id ~ '^[a-z][a-z0-9:_-]{0,63}$'
    )
);

-- Store only observations and revocations that the application owns. The trusted
-- session identifier is a UUID from verified Auth claims, not an access token.
CREATE TABLE IF NOT EXISTS public.admin_session_security_state (
    session_id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    last_active_at timestamptz,
    revoked_at timestamptz,
    CONSTRAINT ck_admin_session_security_state_has_evidence CHECK (
        last_active_at IS NOT NULL OR revoked_at IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_admin_session_security_state_user_activity
    ON public.admin_session_security_state (user_id, last_active_at DESC NULLS LAST);

ALTER TABLE public.admin_account_security_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_account_security_controls FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_session_security_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_session_security_state FORCE ROW LEVEL SECURITY;

-- Even an app admin accesses this state through the authorized server API.
REVOKE ALL ON public.admin_account_security_controls, public.admin_session_security_state
    FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.admin_account_security_controls TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_session_security_state TO service_role;

COMMENT ON COLUMN public.admin_account_security_controls.restricted_scope_id IS
    'Server-allowlisted access scope. NULL means no app-specific restriction.';
COMMENT ON COLUMN public.admin_account_security_controls.sessions_revoked_before IS
    'Account-wide logout cutoff. Compare trusted original session start, not a refreshed JWT issue time.';
COMMENT ON COLUMN public.admin_session_security_state.last_active_at IS
    'Last authenticated application activity observed by the server, not proof the user is online.';
COMMENT ON COLUMN public.admin_session_security_state.revoked_at IS
    'Server-enforced revocation of this session. Retain until it can no longer be used.';

COMMIT;
