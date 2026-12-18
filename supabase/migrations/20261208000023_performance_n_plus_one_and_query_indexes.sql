-- Additive, backward-compatible composite, foreign-key, and partial B-tree indexes
-- backing verified hot query paths and N+1 batch replacements across worker heartbeats,
-- student submissions, Socratic hint counts, teacher invitations, avatar cleanup,
-- assignment problem lookups, admin operations telemetry, notifications, and transfers.
-- No schema mutations, no RLS modifications, 100% idempotent via IF NOT EXISTS.

BEGIN;

-- Worker heartbeat last-completed lookup (replaces seq-scan on completed job history)
CREATE INDEX IF NOT EXISTS idx_execution_jobs_worker_completed
    ON public.execution_jobs (claimed_by_worker_id, completed_at DESC)
    WHERE status = 'completed' AND claimed_by_worker_id IS NOT NULL;

-- Student submission history & latest submission lookup per problem
CREATE INDEX IF NOT EXISTS idx_submissions_student_problem_created
    ON public.submissions (student_id, problem_id, created_at DESC);

-- Missing FK index on hint_events.session_id + per-problem hint count aggregation
CREATE INDEX IF NOT EXISTS idx_hint_events_session_created
    ON public.hint_events (session_id, created_at DESC);

-- Teacher invitation & target-scoped audit log timeline lookup
CREATE INDEX IF NOT EXISTS idx_audit_logs_target_type_id_created
    ON public.audit_logs (target_type, target_id, created_at ASC, id ASC);

-- Partial index for profile avatar cleanup reference existence checks
CREATE INDEX IF NOT EXISTS idx_profiles_avatar_url
    ON public.profiles (avatar_url)
    WHERE avatar_url IS NOT NULL;

-- Per-user pending avatar cleanup retry queue lookup
CREATE INDEX IF NOT EXISTS idx_profile_avatar_cleanup_user
    ON public.profile_avatar_cleanup_queue (user_id, retry_after);

-- Missing FK indexes on assignment_problem_links (ON DELETE RESTRICT + lookup queries)
CREATE INDEX IF NOT EXISTS idx_assignment_problem_links_problem
    ON public.assignment_problem_links (problem_id, assignment_id);

CREATE INDEX IF NOT EXISTS idx_assignment_problem_links_version
    ON public.assignment_problem_links (problem_version_id, assignment_id);

-- Admin operations health 24h / 7d telemetry windows
CREATE INDEX IF NOT EXISTS idx_submissions_created_at_verdict
    ON public.submissions (created_at DESC, verdict, language_slug);

CREATE INDEX IF NOT EXISTS idx_error_diagnoses_created_at
    ON public.error_diagnoses (created_at DESC);

-- Role-agnostic unread notifications filter & mark_all_read
CREATE INDEX IF NOT EXISTS idx_user_notifications_recipient_unread_partial
    ON public.user_notifications (recipient_user_id, created_at DESC)
    WHERE is_read = FALSE;

-- Verified independent transfer evidence batch sync & classroom analytics
CREATE INDEX IF NOT EXISTS idx_verification_attempts_student_verified
    ON public.verification_attempts (student_id, created_at DESC)
    WHERE outcome = 'verified_independent';

COMMIT;
