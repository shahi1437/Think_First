-- =============================================================================
-- Migration 0013: Validate All Hardened Constraints in Separate Transaction
-- =============================================================================
-- Separated from migration 0012 (CR3-13, CR4-Arch) so NOT VALID constraints
-- commit first (immediately enforcing rules on all new writes) and historical
-- scans run in their own transaction with SHARE UPDATE EXCLUSIVE locks only,
-- avoiding extended lock overlap with DDL/UNIQUE constraint creation in 0012.
-- =============================================================================

-- 1. Composite Classroom & Learner Ownership Foreign Keys (7)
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

ALTER TABLE public.daily_plan_tasks
    VALIDATE CONSTRAINT fk_daily_plan_tasks_plan_student;

ALTER TABLE public.retention_attempts
    VALIDATE CONSTRAINT fk_retention_attempts_schedule_student;

-- 2. Data-Integrity CHECK Constraints (6)
ALTER TABLE public.class_invitations
    VALIDATE CONSTRAINT chk_class_invitations_uses_le_max;

ALTER TABLE public.assignments
    VALIDATE CONSTRAINT chk_assignments_due_ge_opens;

ALTER TABLE public.assignment_attempts
    VALIDATE CONSTRAINT chk_assignment_attempts_counts;

ALTER TABLE public.retention_attempts
    VALIDATE CONSTRAINT chk_retention_attempts_counts;

ALTER TABLE public.submissions
    VALIDATE CONSTRAINT chk_submissions_test_counts;

ALTER TABLE public.execution_results
    VALIDATE CONSTRAINT chk_execution_results_metrics_nonneg;
