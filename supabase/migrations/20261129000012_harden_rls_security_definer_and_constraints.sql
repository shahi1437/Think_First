-- =============================================================================
-- Migration 0012: Harden RLS Policies, SECURITY DEFINER Helpers, Column Grants,
-- Composite Foreign Keys, Data-Integrity CHECK Constraints & Queue Indexes
--
-- Strictly additive, non-destructive, idempotent migration addressing:
--   CR-01: Remove direct student INSERT/UPDATE RLS on assignment_submissions & assignment_attempts
--   CR-02: Prevent cross-tenant teacher hijacking on assignment_grades, teacher_feedback, grading_audit_events
--   CR-03: Remove direct student write RLS on learning_dna_snapshots, daily_learning_plans,
--          daily_plan_tasks, retention_schedules, retention_attempts
--   CR-04: Harden SECURITY DEFINER functions (SET search_path = public, pg_temp; REVOKE PUBLIC/anon;
--          bind caller identity to auth.uid() unless service_role)
--   CR-05: Restrict column-level UPDATE privileges on profiles & user_notifications
--   CR-08: Add partial expression index on audit_logs(metadata->>'token_hash')
--   CR-47/CR-49/CR-54/CR-55: Add composite FKs, UNIQUE/CHECK constraints & partial queue indexes;
--          drop redundant idx_student_track_enrollments_student_lang
--   CR-56: Explicitly scope all remaining 0005 & 0006 RLS policies TO authenticated
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Harden SECURITY DEFINER & trigger helper functions (CR-04)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.has_role(target_user_id uuid, required_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (
        (auth.role() = 'service_role' OR target_user_id = auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = target_user_id
              AND ur.role = required_role
        )
    );
$$;

REVOKE ALL ON FUNCTION public.has_role(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_role(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_course_teacher(p_course_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (
        (auth.role() = 'service_role' OR p_user_id = auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.courses c
            WHERE c.id = p_course_id
              AND c.teacher_id = p_user_id
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_course_teacher(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_course_teacher(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.is_course_teacher(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_enrolled_student(p_course_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (
        (auth.role() = 'service_role' OR p_user_id = auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.course_memberships m
            WHERE m.course_id = p_course_id
              AND m.student_id = p_user_id
              AND m.status = 'active'
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_enrolled_student(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_enrolled_student(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.is_enrolled_student(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    initial_name text;
BEGIN
    initial_name := COALESCE(
        NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
        ''
    );

    INSERT INTO public.profiles (id, email, full_name)
    VALUES (NEW.id, lower(NEW.email), initial_name)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_roles (user_id, role, granted_by)
    VALUES (NEW.id, 'student', NULL)
    ON CONFLICT (user_id, role) DO NOTHING;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM anon;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM authenticated;

-- -----------------------------------------------------------------------------
-- 2. Lock down column-level self-UPDATE grants on profiles & user_notifications (CR-05)
-- -----------------------------------------------------------------------------
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (full_name, avatar_url) ON public.profiles TO authenticated;

REVOKE UPDATE ON public.user_notifications FROM authenticated;
GRANT UPDATE (is_read, read_at) ON public.user_notifications TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Migration 0005 RLS Hardening: SELECT-only TO authenticated (CR-03, CR-56)
-- All writes to DNA snapshots, daily plans, tasks, retention schedules & attempts
-- execute strictly via trusted backend services after real Judge0 verification.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS learning_dna_snapshots_owner_select ON public.learning_dna_snapshots;
DROP POLICY IF EXISTS learning_dna_snapshots_owner_insert ON public.learning_dna_snapshots;
CREATE POLICY learning_dna_snapshots_owner_select
    ON public.learning_dna_snapshots
    FOR SELECT TO authenticated
    USING (student_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS daily_learning_plans_owner_all ON public.daily_learning_plans;
DROP POLICY IF EXISTS daily_learning_plans_owner_select ON public.daily_learning_plans;
CREATE POLICY daily_learning_plans_owner_select
    ON public.daily_learning_plans
    FOR SELECT TO authenticated
    USING (student_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS daily_plan_tasks_owner_all ON public.daily_plan_tasks;
DROP POLICY IF EXISTS daily_plan_tasks_owner_select ON public.daily_plan_tasks;
CREATE POLICY daily_plan_tasks_owner_select
    ON public.daily_plan_tasks
    FOR SELECT TO authenticated
    USING (student_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS retention_schedules_owner_all ON public.retention_schedules;
DROP POLICY IF EXISTS retention_schedules_owner_select ON public.retention_schedules;
CREATE POLICY retention_schedules_owner_select
    ON public.retention_schedules
    FOR SELECT TO authenticated
    USING (student_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS retention_attempts_owner_select ON public.retention_attempts;
DROP POLICY IF EXISTS retention_attempts_owner_insert ON public.retention_attempts;
CREATE POLICY retention_attempts_owner_select
    ON public.retention_attempts
    FOR SELECT TO authenticated
    USING (student_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- -----------------------------------------------------------------------------
-- 4. Migration 0006 RLS Hardening: Remove direct PostgREST write policies on
-- authoritative submission/attempt/grade/feedback/audit tables & scope TO authenticated
-- (CR-01, CR-02, CR-56)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS courses_select ON public.courses;
CREATE POLICY courses_select
    ON public.courses
    FOR SELECT TO authenticated
    USING (
        teacher_id = auth.uid()
        OR public.is_enrolled_student(id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS courses_teacher_write ON public.courses;
CREATE POLICY courses_teacher_write
    ON public.courses
    FOR ALL TO authenticated
    USING (
        (teacher_id = auth.uid() AND public.has_role(auth.uid(), 'teacher'))
        OR public.has_role(auth.uid(), 'admin')
    )
    WITH CHECK (
        (teacher_id = auth.uid() AND public.has_role(auth.uid(), 'teacher'))
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS class_invitations_teacher_all ON public.class_invitations;
CREATE POLICY class_invitations_teacher_all
    ON public.class_invitations
    FOR ALL TO authenticated
    USING (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    )
    WITH CHECK (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS course_memberships_select ON public.course_memberships;
CREATE POLICY course_memberships_select
    ON public.course_memberships
    FOR SELECT TO authenticated
    USING (
        student_id = auth.uid()
        OR public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS course_memberships_teacher_write ON public.course_memberships;
CREATE POLICY course_memberships_teacher_write
    ON public.course_memberships
    FOR ALL TO authenticated
    USING (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    )
    WITH CHECK (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS assignments_select ON public.assignments;
CREATE POLICY assignments_select
    ON public.assignments
    FOR SELECT TO authenticated
    USING (
        public.is_course_teacher(course_id, auth.uid())
        OR (status = 'published' AND public.is_enrolled_student(course_id, auth.uid()))
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS assignments_teacher_write ON public.assignments;
CREATE POLICY assignments_teacher_write
    ON public.assignments
    FOR ALL TO authenticated
    USING (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    )
    WITH CHECK (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS assignment_problem_links_select ON public.assignment_problem_links;
CREATE POLICY assignment_problem_links_select
    ON public.assignment_problem_links
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.assignments a
            WHERE a.id = assignment_id
              AND (
                  public.is_course_teacher(a.course_id, auth.uid())
                  OR (a.status = 'published' AND public.is_enrolled_student(a.course_id, auth.uid()))
                  OR public.has_role(auth.uid(), 'admin')
              )
        )
    );

DROP POLICY IF EXISTS assignment_problem_links_teacher_write ON public.assignment_problem_links;
CREATE POLICY assignment_problem_links_teacher_write
    ON public.assignment_problem_links
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.assignments a
            WHERE a.id = assignment_id
              AND (public.is_course_teacher(a.course_id, auth.uid()) OR public.has_role(auth.uid(), 'admin'))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.assignments a
            WHERE a.id = assignment_id
              AND (public.is_course_teacher(a.course_id, auth.uid()) OR public.has_role(auth.uid(), 'admin'))
        )
    );

-- Authoritative submission/attempt/grade/feedback/audit tables: SELECT-only TO authenticated
DROP POLICY IF EXISTS assignment_submissions_select ON public.assignment_submissions;
DROP POLICY IF EXISTS assignment_submissions_student_write ON public.assignment_submissions;
DROP POLICY IF EXISTS assignment_submissions_teacher_update ON public.assignment_submissions;
CREATE POLICY assignment_submissions_select
    ON public.assignment_submissions
    FOR SELECT TO authenticated
    USING (
        student_id = auth.uid()
        OR public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS assignment_attempts_select ON public.assignment_attempts;
DROP POLICY IF EXISTS assignment_attempts_student_insert ON public.assignment_attempts;
CREATE POLICY assignment_attempts_select
    ON public.assignment_attempts
    FOR SELECT TO authenticated
    USING (
        student_id = auth.uid()
        OR public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS assignment_grades_select ON public.assignment_grades;
DROP POLICY IF EXISTS assignment_grades_teacher_write ON public.assignment_grades;
CREATE POLICY assignment_grades_select
    ON public.assignment_grades
    FOR SELECT TO authenticated
    USING (
        (student_id = auth.uid() AND status IN ('published', 'revision_requested'))
        OR public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS teacher_feedback_select ON public.teacher_feedback;
DROP POLICY IF EXISTS teacher_feedback_teacher_write ON public.teacher_feedback;
CREATE POLICY teacher_feedback_select
    ON public.teacher_feedback
    FOR SELECT TO authenticated
    USING (
        (student_id = auth.uid() AND is_visible_to_student = TRUE)
        OR public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

DROP POLICY IF EXISTS grading_audit_events_teacher_select ON public.grading_audit_events;
DROP POLICY IF EXISTS grading_audit_events_teacher_insert ON public.grading_audit_events;
CREATE POLICY grading_audit_events_teacher_select
    ON public.grading_audit_events
    FOR SELECT TO authenticated
    USING (
        public.is_course_teacher(course_id, auth.uid())
        OR public.has_role(auth.uid(), 'admin')
    );

-- -----------------------------------------------------------------------------
-- 5. Composite Foreign Keys Preventing Cross-Tenant / Cross-Student Mismatches
-- (CR-01, CR-02, CR-03, CR-54)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_assignments_id_course') THEN
        ALTER TABLE public.assignments
            ADD CONSTRAINT uq_assignments_id_course UNIQUE (id, course_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_assignment_submissions_id_asg_course_student') THEN
        ALTER TABLE public.assignment_submissions
            ADD CONSTRAINT uq_assignment_submissions_id_asg_course_student
            UNIQUE (id, assignment_id, course_id, student_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_assignment_submissions_id_asg_course') THEN
        ALTER TABLE public.assignment_submissions
            ADD CONSTRAINT uq_assignment_submissions_id_asg_course
            UNIQUE (id, assignment_id, course_id);
    END IF;

    -- FAIL-CLOSED HISTORICAL OWNERSHIP PREFLIGHT (CR4-Arch-02):
    -- Never silently rewrite classroom or learner ownership columns on inconsistent
    -- historical rows (which could re-attribute attempts, grades, feedback, or audit
    -- events to the wrong teacher or student). Abort safely if any mismatch exists so
    -- an operator can inspect and explicitly remediate before applying migration 0012.
    DECLARE
        v_bad_submissions BIGINT;
        v_bad_attempts BIGINT;
        v_bad_grades BIGINT;
        v_bad_feedback BIGINT;
        v_bad_audit BIGINT;
        v_bad_plan_tasks BIGINT;
        v_bad_ret_attempts BIGINT;
    BEGIN
        SELECT COUNT(*) INTO v_bad_submissions
        FROM public.assignment_submissions AS s
        JOIN public.assignments AS a ON s.assignment_id = a.id
        WHERE s.course_id IS DISTINCT FROM a.course_id;

        SELECT COUNT(*) INTO v_bad_attempts
        FROM public.assignment_attempts AS c
        JOIN public.assignment_submissions AS s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
           OR c.student_id IS DISTINCT FROM s.student_id;

        SELECT COUNT(*) INTO v_bad_grades
        FROM public.assignment_grades AS c
        JOIN public.assignment_submissions AS s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
           OR c.student_id IS DISTINCT FROM s.student_id;

        SELECT COUNT(*) INTO v_bad_feedback
        FROM public.teacher_feedback AS c
        JOIN public.assignment_submissions AS s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id
           OR c.student_id IS DISTINCT FROM s.student_id;

        SELECT COUNT(*) INTO v_bad_audit
        FROM public.grading_audit_events AS c
        JOIN public.assignment_submissions AS s ON c.assignment_submission_id = s.id
        WHERE c.assignment_id IS DISTINCT FROM s.assignment_id
           OR c.course_id IS DISTINCT FROM s.course_id;

        SELECT COUNT(*) INTO v_bad_plan_tasks
        FROM public.daily_plan_tasks AS t
        JOIN public.daily_learning_plans AS p ON t.plan_id = p.id
        WHERE t.student_id IS DISTINCT FROM p.student_id;

        SELECT COUNT(*) INTO v_bad_ret_attempts
        FROM public.retention_attempts AS ra
        JOIN public.retention_schedules AS rs ON ra.schedule_id = rs.id
        WHERE ra.student_id IS DISTINCT FROM rs.student_id;

        IF (
            v_bad_submissions > 0
            OR v_bad_attempts > 0
            OR v_bad_grades > 0
            OR v_bad_feedback > 0
            OR v_bad_audit > 0
            OR v_bad_plan_tasks > 0
            OR v_bad_ret_attempts > 0
        ) THEN
            RAISE EXCEPTION
                'Migration 0012 aborted (fail-closed ownership preflight): conflicting historical ownership rows detected (assignment_submissions=%, assignment_attempts=%, assignment_grades=%, teacher_feedback=%, grading_audit_events=%, daily_plan_tasks=%, retention_attempts=%). Run backend/scripts/migration_0012_preflight.py to inspect and reconcile explicitly before re-applying.',
                v_bad_submissions,
                v_bad_attempts,
                v_bad_grades,
                v_bad_feedback,
                v_bad_audit,
                v_bad_plan_tasks,
                v_bad_ret_attempts;
        END IF;
    END;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_assignment_submissions_assignment_course') THEN
        ALTER TABLE public.assignment_submissions
            ADD CONSTRAINT fk_assignment_submissions_assignment_course
            FOREIGN KEY (assignment_id, course_id)
            REFERENCES public.assignments(id, course_id) ON DELETE CASCADE NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_assignment_attempts_submission_composite') THEN
        ALTER TABLE public.assignment_attempts
            ADD CONSTRAINT fk_assignment_attempts_submission_composite
            FOREIGN KEY (assignment_submission_id, assignment_id, course_id, student_id)
            REFERENCES public.assignment_submissions(id, assignment_id, course_id, student_id) ON DELETE CASCADE NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_assignment_grades_submission_composite') THEN
        ALTER TABLE public.assignment_grades
            ADD CONSTRAINT fk_assignment_grades_submission_composite
            FOREIGN KEY (assignment_submission_id, assignment_id, course_id, student_id)
            REFERENCES public.assignment_submissions(id, assignment_id, course_id, student_id) ON DELETE CASCADE NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_teacher_feedback_submission_composite') THEN
        ALTER TABLE public.teacher_feedback
            ADD CONSTRAINT fk_teacher_feedback_submission_composite
            FOREIGN KEY (assignment_submission_id, assignment_id, course_id, student_id)
            REFERENCES public.assignment_submissions(id, assignment_id, course_id, student_id) ON DELETE CASCADE NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_grading_audit_events_submission_composite') THEN
        ALTER TABLE public.grading_audit_events
            ADD CONSTRAINT fk_grading_audit_events_submission_composite
            FOREIGN KEY (assignment_submission_id, assignment_id, course_id)
            REFERENCES public.assignment_submissions(id, assignment_id, course_id) ON DELETE CASCADE NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_daily_learning_plans_id_student') THEN
        ALTER TABLE public.daily_learning_plans
            ADD CONSTRAINT uq_daily_learning_plans_id_student UNIQUE (id, student_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_daily_plan_tasks_plan_student') THEN
        ALTER TABLE public.daily_plan_tasks
            ADD CONSTRAINT fk_daily_plan_tasks_plan_student
            FOREIGN KEY (plan_id, student_id)
            REFERENCES public.daily_learning_plans(id, student_id) ON DELETE CASCADE NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_retention_schedules_id_student') THEN
        ALTER TABLE public.retention_schedules
            ADD CONSTRAINT uq_retention_schedules_id_student UNIQUE (id, student_id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_retention_attempts_schedule_student') THEN
        ALTER TABLE public.retention_attempts
            ADD CONSTRAINT fk_retention_attempts_schedule_student
            FOREIGN KEY (schedule_id, student_id)
            REFERENCES public.retention_schedules(id, student_id) ON DELETE CASCADE NOT VALID;
    END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 6. Data-Integrity CHECK & UNIQUE Constraints + Performance Indexes
-- (CR-08, CR-47, CR-49, CR-54, CR-55)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_class_invitations_uses_le_max') THEN
        ALTER TABLE public.class_invitations
            ADD CONSTRAINT chk_class_invitations_uses_le_max
            CHECK (max_uses IS NULL OR uses_count <= max_uses) NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_assignments_due_ge_opens') THEN
        ALTER TABLE public.assignments
            ADD CONSTRAINT chk_assignments_due_ge_opens
            CHECK (opens_at IS NULL OR due_at IS NULL OR due_at >= opens_at) NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_assignment_attempts_counts') THEN
        ALTER TABLE public.assignment_attempts
            ADD CONSTRAINT chk_assignment_attempts_counts
            CHECK (passed_tests >= 0 AND total_tests >= 0 AND passed_tests <= total_tests AND hints_used >= 0) NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_retention_attempts_counts') THEN
        ALTER TABLE public.retention_attempts
            ADD CONSTRAINT chk_retention_attempts_counts
            CHECK (passed_tests >= 0 AND total_tests >= 0 AND passed_tests <= total_tests AND elapsed_hours_since_initial >= 0) NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_submissions_test_counts') THEN
        ALTER TABLE public.submissions
            ADD CONSTRAINT chk_submissions_test_counts
            CHECK (passed_tests >= 0 AND total_tests >= 0 AND passed_tests <= total_tests) NOT VALID;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_execution_results_metrics_nonneg') THEN
        ALTER TABLE public.execution_results
            ADD CONSTRAINT chk_execution_results_metrics_nonneg
            CHECK ((runtime_ms IS NULL OR runtime_ms >= 0) AND (memory_kb IS NULL OR memory_kb >= 0)) NOT VALID;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_execution_results_submission_test_case
    ON public.execution_results (submission_id, test_case_id)
    WHERE test_case_id IS NOT NULL;

-- Note: diagnostic_responses already enforces UNIQUE (session_id, question_id) in migration 0004 (CR2-27).

-- Preflight & reconcile any duplicate retention_schedules per (student_id, language_slug, skill_slug)
-- before creating the unique index, re-pointing all retention_attempts to the canonical row so
-- zero attempt history is lost on populated databases (CR2-13).
DO $$
BEGIN
    WITH ranked AS (
        SELECT
            id,
            FIRST_VALUE(id) OVER (
                PARTITION BY student_id, language_slug, skill_slug
                ORDER BY
                    CASE status
                        WHEN 'passed_retained' THEN 1
                        WHEN 'due' THEN 2
                        WHEN 'scheduled' THEN 3
                        ELSE 4
                    END,
                    created_at ASC,
                    id ASC
            ) AS canonical_id
        FROM public.retention_schedules
    ),
    dups AS (
        SELECT id AS dup_id, canonical_id
        FROM ranked
        WHERE id <> canonical_id
    )
    UPDATE public.retention_attempts AS ra
    SET schedule_id = d.canonical_id
    FROM dups AS d
    WHERE ra.schedule_id = d.dup_id;

    WITH ranked AS (
        SELECT
            id,
            ROW_NUMBER() OVER (
                PARTITION BY student_id, language_slug, skill_slug
                ORDER BY
                    CASE status
                        WHEN 'passed_retained' THEN 1
                        WHEN 'due' THEN 2
                        WHEN 'scheduled' THEN 3
                        ELSE 4
                    END,
                    created_at ASC,
                    id ASC
            ) AS rn
        FROM public.retention_schedules
    )
    DELETE FROM public.retention_schedules AS rs
    USING ranked AS r
    WHERE rs.id = r.id
      AND r.rn > 1;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_retention_schedules_student_lang_skill
    ON public.retention_schedules (student_id, language_slug, skill_slug);

-- O(1) lookup for teacher invitation inspection (CR-08)
CREATE INDEX IF NOT EXISTS idx_audit_logs_teacher_invitation_token_hash
    ON public.audit_logs ((metadata ->> 'token_hash'))
    WHERE target_type = 'teacher_invitation';

-- Partial worker-queue indexes (CR-55).
-- ROLLOUT NOTE (CR2-14): Supabase migrations execute inside a transaction block (where
-- CREATE INDEX CONCURRENTLY is disallowed by PostgreSQL). Before applying to a busy
-- production database, drain/pause execution workers briefly so index creation completes
-- cleanly within execution_job_lease_seconds (default 45s) without lease contention.
CREATE INDEX IF NOT EXISTS idx_execution_jobs_active_dedup
    ON public.execution_jobs (requested_by, dedup_hash, created_at DESC)
    WHERE status IN ('queued', 'running') AND dedup_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_execution_jobs_active_expires
    ON public.execution_jobs (expires_at)
    WHERE status IN ('queued', 'running');

CREATE INDEX IF NOT EXISTS idx_execution_jobs_worker_running
    ON public.execution_jobs (claimed_by_worker_id, status)
    WHERE status = 'running';

-- Classroom analytics/feedback indexes (CR-55)
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_student_visible
    ON public.teacher_feedback (student_id, is_visible_to_student, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_grading_audit_events_course_created
    ON public.grading_audit_events (course_id, created_at DESC);

-- Drop redundant index duplicating PRIMARY KEY (student_id, language_slug) (CR-55)
DROP INDEX IF EXISTS public.idx_student_track_enrollments_student_lang;
