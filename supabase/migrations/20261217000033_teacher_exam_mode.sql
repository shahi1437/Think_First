-- =============================================================================
-- Migration 0033: Stage 6.4 — Teacher Exam Mode (server time window & AI off)
-- =============================================================================
-- Additive-only columns on public.assignments:
-- - is_exam_mode       : enables strict server-enforced exam window & AI lockout
-- - exam_starts_at     : UTC timestamp when exam opens
-- - exam_ends_at       : UTC timestamp when exam closes
-- - ai_helper_disabled : disables AI Helper endpoints during exam
-- =============================================================================

ALTER TABLE public.assignments
    ADD COLUMN IF NOT EXISTS is_exam_mode boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS exam_starts_at timestamptz NULL,
    ADD COLUMN IF NOT EXISTS exam_ends_at timestamptz NULL,
    ADD COLUMN IF NOT EXISTS ai_helper_disabled boolean NOT NULL DEFAULT false;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_assignments_exam_window_valid'
    ) THEN
        ALTER TABLE public.assignments
            ADD CONSTRAINT chk_assignments_exam_window_valid
            CHECK (
                is_exam_mode = false
                OR (
                    exam_starts_at IS NOT NULL
                    AND exam_ends_at IS NOT NULL
                    AND exam_ends_at > exam_starts_at
                    AND ai_helper_disabled = true
                )
            );
    END IF;
END;
$$;
