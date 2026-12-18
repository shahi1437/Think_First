-- Additive, backward-compatible performance composite and partial B-tree indexes
-- covering verified hot query paths across execution quotas, adaptive learning,
-- verification transfers, growth history, and multi-language problem filtering.
-- No schema mutations, no RLS modifications, 100% idempotent via IF NOT EXISTS.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_diagnostic_responses_student_created
    ON public.diagnostic_responses (student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_learning_events_student_type_created
    ON public.learning_events (student_id, event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_submissions_student_problem_accepted_submit
    ON public.submissions (student_id, problem_id)
    WHERE submission_kind = 'submit' AND verdict = 'accepted';

CREATE INDEX IF NOT EXISTS idx_verification_links_source_active
    ON public.verification_links (source_problem_id)
    WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_verification_links_transfer_active
    ON public.verification_links (transfer_problem_id)
    WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_verification_attempts_student_link_created
    ON public.verification_attempts (student_id, verification_link_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_problem_language_variants_lang_version
    ON public.problem_language_variants (language_slug, problem_version_id);

CREATE INDEX IF NOT EXISTS idx_code_revisions_student_lang_created
    ON public.code_revisions (student_id, language_slug, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_retention_attempts_student_lang_created
    ON public.retention_attempts (student_id, language_slug, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_student_status
    ON public.lesson_progress (student_id, status);

CREATE INDEX IF NOT EXISTS idx_mentor_turns_session_role_created
    ON public.mentor_turns (session_id, role, created_at DESC);

COMMIT;
