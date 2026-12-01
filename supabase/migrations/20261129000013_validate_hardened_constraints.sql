-- =============================================================================
-- Migration 0013: Validate Composite Ownership Foreign Keys in Separate Tx
-- =============================================================================
-- Separated from migration 0012 (CR3-13) so historical row repairs and NOT VALID
-- constraint creation commit first, and historical validation runs in its own
-- transaction with minimal lock contention (SHARE UPDATE EXCLUSIVE only).
-- =============================================================================

ALTER TABLE public.assignment_submissions
    VALIDATE CONSTRAINT fk_assignment_submissions_assignment_course;

ALTER TABLE public.assignment_attempts
    VALIDATE CONSTRAINT fk_assignment_attempts_submission_composite;

ALTER TABLE public.assignment_grades
    VALIDATE CONSTRAINT fk_assignment_grades_submission_composite;

ALTER TABLE public.teacher_feedback
    VALIDATE CONSTRAINT fk_teacher_feedback_submission_composite;

ALTER TABLE public.grading_audit_events
    VALIDATE CONSTRAINT fk_grading_audit_events_submission_composite;
