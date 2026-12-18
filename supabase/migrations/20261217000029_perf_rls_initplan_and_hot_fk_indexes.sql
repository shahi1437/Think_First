-- =============================================================================
-- Migration 0029: Performance - RLS InitPlan auth.*() wrapping & hot FK indexes
-- =============================================================================
-- Additive-only performance migration:
-- 1. Wraps bare auth.uid() / auth.role() / auth.jwt() calls in existing RLS
--    policies as (SELECT auth.uid()) so Postgres evaluates auth once per query
--    (InitPlan) instead of once per scanned row. Zero visibility change.
-- 2. Adds indexes only on hot foreign keys exercised by real Student, Teacher,
--    and Admin queries. Drops no existing indexes.
-- =============================================================================

-- Part 1: RLS InitPlan optimization (semantics preserved identically)
ALTER POLICY "assignment_attempts_select" ON public."assignment_attempts" USING (((student_id = (SELECT auth.uid())) OR is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "assignment_grades_select" ON public."assignment_grades" USING ((((student_id = (SELECT auth.uid())) AND ((status)::text = ANY ((ARRAY['published'::character varying, 'revision_requested'::character varying])::text[]))) OR is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "assignment_problem_links_select" ON public."assignment_problem_links" USING ((EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = assignment_problem_links.assignment_id) AND (is_course_teacher(a.course_id, (SELECT auth.uid())) OR (((a.status)::text = 'published'::text) AND is_enrolled_student(a.course_id, (SELECT auth.uid()))) OR has_role((SELECT auth.uid()), 'admin'::text))))));
ALTER POLICY "assignment_problem_links_teacher_write" ON public."assignment_problem_links" USING ((EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = assignment_problem_links.assignment_id) AND (is_course_teacher(a.course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM assignments a
  WHERE ((a.id = assignment_problem_links.assignment_id) AND (is_course_teacher(a.course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text))))));
ALTER POLICY "assignment_submissions_select" ON public."assignment_submissions" USING (((student_id = (SELECT auth.uid())) OR is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "assignments_select" ON public."assignments" USING ((is_course_teacher(course_id, (SELECT auth.uid())) OR (((status)::text = 'published'::text) AND is_enrolled_student(course_id, (SELECT auth.uid()))) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "assignments_teacher_write" ON public."assignments" USING ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text))) WITH CHECK ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "audit_logs_select_admin" ON public."audit_logs" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "class_invitations_teacher_all" ON public."class_invitations" USING ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text))) WITH CHECK ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "cloud_execution_monthly_usage_admin_select" ON public."cloud_execution_monthly_usage" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "code_revisions_insert_own" ON public."code_revisions" WITH CHECK (((SELECT auth.uid()) = student_id));
ALTER POLICY "code_revisions_select_own" ON public."code_revisions" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "content_reviews_admin_only" ON public."content_reviews" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "course_memberships_select" ON public."course_memberships" USING (((student_id = (SELECT auth.uid())) OR is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "course_memberships_teacher_write" ON public."course_memberships" USING ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text))) WITH CHECK ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "courses_select" ON public."courses" USING (((teacher_id = (SELECT auth.uid())) OR is_enrolled_student(id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "courses_teacher_write" ON public."courses" USING ((((teacher_id = (SELECT auth.uid())) AND has_role((SELECT auth.uid()), 'teacher'::text)) OR has_role((SELECT auth.uid()), 'admin'::text))) WITH CHECK ((((teacher_id = (SELECT auth.uid())) AND has_role((SELECT auth.uid()), 'teacher'::text)) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "curriculum_validations_admin_only" ON public."curriculum_validations" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "daily_goal_settings_insert_own" ON public."daily_goal_settings" WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "daily_goal_settings_select_own" ON public."daily_goal_settings" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "daily_goal_settings_update_own" ON public."daily_goal_settings" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id)) WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "daily_learning_plans_owner_select" ON public."daily_learning_plans" USING (((student_id = (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "daily_plan_tasks_owner_select" ON public."daily_plan_tasks" USING (((student_id = (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "diagnostic_question_answers_admin_only" ON public."diagnostic_question_answers" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "diagnostic_questions_select_published_or_admin" ON public."diagnostic_questions" USING (((status = 'published'::text) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "diagnostic_responses_select_own_or_admin" ON public."diagnostic_responses" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "diagnostic_sessions_select_own_or_admin" ON public."diagnostic_sessions" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "error_diagnoses_select_own_or_admin" ON public."error_diagnoses" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "execution_jobs_admin_select" ON public."execution_jobs" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "execution_results_select_own_public_or_admin" ON public."execution_results" USING ((has_role((SELECT auth.uid()), 'admin'::text) OR ((is_hidden = false) AND (EXISTS ( SELECT 1
   FROM submissions s
  WHERE ((s.id = execution_results.submission_id) AND (s.student_id = (SELECT auth.uid()))))))));
ALTER POLICY "execution_workers_admin_select" ON public."execution_workers" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "grading_audit_events_teacher_select" ON public."grading_audit_events" USING ((is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "hint_events_select_own_or_admin" ON public."hint_events" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "knowledge_chunks_select_approved_or_admin" ON public."knowledge_chunks" USING ((has_role((SELECT auth.uid()), 'admin'::text) OR (EXISTS ( SELECT 1
   FROM knowledge_documents kd
  WHERE ((kd.id = knowledge_chunks.document_id) AND (kd.status = 'approved'::text))))));
ALTER POLICY "knowledge_docs_select_approved_or_admin" ON public."knowledge_documents" USING (((status = 'approved'::text) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "learning_dna_snapshots_owner_select" ON public."learning_dna_snapshots" USING (((student_id = (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "learning_events_select_own_or_admin" ON public."learning_events" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "lesson_progress_select_own_or_admin" ON public."lesson_progress" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "lesson_versions_select_published_or_admin" ON public."lesson_versions" USING (((status = 'published'::text) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "lessons_select_published_or_admin" ON public."lessons" USING (((current_published_version_id IS NOT NULL) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "mentor_sessions_select_own_or_admin" ON public."mentor_sessions" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "mentor_turns_select_own_or_admin" ON public."mentor_turns" USING ((has_role((SELECT auth.uid()), 'admin'::text) OR (EXISTS ( SELECT 1
   FROM mentor_sessions ms
  WHERE ((ms.id = mentor_turns.session_id) AND (ms.student_id = (SELECT auth.uid())))))));
ALTER POLICY "model_versions_select_admin" ON public."model_versions" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "notification_preferences_own_all" ON public."notification_preferences" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id)) WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "problem_variants_select_published_or_admin" ON public."problem_language_variants" USING ((has_role((SELECT auth.uid()), 'admin'::text) OR (EXISTS ( SELECT 1
   FROM problem_versions pv
  WHERE ((pv.id = problem_language_variants.problem_version_id) AND (pv.status = 'published'::text))))));
ALTER POLICY "problem_reference_solutions_admin_only" ON public."problem_reference_solutions" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "problem_versions_select_published_or_admin" ON public."problem_versions" USING (((status = 'published'::text) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "problems_select_published_or_admin" ON public."problems" USING ((((is_archived = false) AND (current_published_version_id IS NOT NULL)) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "profiles_select_admin" ON public."profiles" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "profiles_select_own" ON public."profiles" USING (((SELECT auth.uid()) = id));
ALTER POLICY "profiles_update_own" ON public."profiles" USING (((SELECT auth.uid()) = id)) WITH CHECK (((SELECT auth.uid()) = id));
ALTER POLICY "push_delivery_log_select_own" ON public."push_delivery_log" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "push_subscriptions_own_all" ON public."push_subscriptions" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id)) WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "retention_attempts_owner_select" ON public."retention_attempts" USING (((student_id = (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "retention_schedules_owner_select" ON public."retention_schedules" USING (((student_id = (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "skill_state_transitions_select_own_or_admin" ON public."skill_state_transitions" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "social_blocks_own" ON public."social_blocks" USING ((( SELECT (SELECT auth.uid()) AS uid) = blocker_user_id)) WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = blocker_user_id));
ALTER POLICY "social_privacy_settings_own" ON public."social_privacy_settings" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id)) WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "social_reports_own" ON public."social_reports" USING ((( SELECT (SELECT auth.uid()) AS uid) = reporter_user_id)) WITH CHECK ((( SELECT (SELECT auth.uid()) AS uid) = reporter_user_id));
ALTER POLICY "student_recommendations_select_own_or_admin" ON public."student_recommendations" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "student_skill_states_select_own_or_admin" ON public."student_skill_states" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "student_track_enrollments_select_own_or_admin" ON public."student_track_enrollments" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "study_group_members_read_own_groups" ON public."study_group_members" USING (is_study_group_member(group_id, ( SELECT (SELECT auth.uid()) AS uid)));
ALTER POLICY "study_groups_read_member" ON public."study_groups" USING (is_study_group_member(id, ( SELECT (SELECT auth.uid()) AS uid)));
ALTER POLICY "submissions_select_own_or_admin" ON public."submissions" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "supported_languages_select_enabled" ON public."supported_languages" USING (((is_enabled = true) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "teacher_feedback_select" ON public."teacher_feedback" USING ((((student_id = (SELECT auth.uid())) AND (is_visible_to_student = true)) OR is_course_teacher(course_id, (SELECT auth.uid())) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "test_cases_select_public_or_admin" ON public."test_cases" USING ((has_role((SELECT auth.uid()), 'admin'::text) OR ((is_hidden = false) AND (EXISTS ( SELECT 1
   FROM problem_versions pv
  WHERE ((pv.id = test_cases.problem_version_id) AND (pv.status = 'published'::text)))))));
ALTER POLICY "user_badges_select_own" ON public."user_badges" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "user_engagement_state_select_own" ON public."user_engagement_state" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id));
ALTER POLICY "user_notifications_admin_select" ON public."user_notifications" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "user_notifications_self_select" ON public."user_notifications" USING (((SELECT auth.uid()) = recipient_user_id));
ALTER POLICY "user_notifications_self_update" ON public."user_notifications" USING (((SELECT auth.uid()) = recipient_user_id)) WITH CHECK (((SELECT auth.uid()) = recipient_user_id));
ALTER POLICY "user_preferences_insert_own" ON public."user_preferences" WITH CHECK (((SELECT auth.uid()) = user_id));
ALTER POLICY "user_preferences_select_admin" ON public."user_preferences" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "user_preferences_select_own" ON public."user_preferences" USING (((SELECT auth.uid()) = user_id));
ALTER POLICY "user_preferences_update_own" ON public."user_preferences" USING (((SELECT auth.uid()) = user_id)) WITH CHECK (((SELECT auth.uid()) = user_id));
ALTER POLICY "user_roles_select_admin" ON public."user_roles" USING (has_role((SELECT auth.uid()), 'admin'::text));
ALTER POLICY "user_roles_select_own" ON public."user_roles" USING (((SELECT auth.uid()) = user_id));
ALTER POLICY "verification_attempts_select_own_or_admin" ON public."verification_attempts" USING ((((SELECT auth.uid()) = student_id) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "verification_links_select_active" ON public."verification_links" USING (((is_active = true) OR has_role((SELECT auth.uid()), 'admin'::text)));
ALTER POLICY "xp_events_select_own" ON public."xp_events" USING ((( SELECT (SELECT auth.uid()) AS uid) = user_id));

-- =============================================================================
-- Part 2: Targeted indexes on hot foreign keys used by real dashboard/portal queries
-- (Does NOT add unused low-traffic FK indexes and does NOT drop any existing index)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_submissions_student_id ON public.submissions (student_id);
CREATE INDEX IF NOT EXISTS idx_submissions_problem_version_id ON public.submissions (problem_version_id);
CREATE INDEX IF NOT EXISTS idx_execution_results_submission_id ON public.execution_results (submission_id);
CREATE INDEX IF NOT EXISTS idx_error_diagnoses_student_id ON public.error_diagnoses (student_id);
CREATE INDEX IF NOT EXISTS idx_error_diagnoses_submission_id ON public.error_diagnoses (submission_id);
CREATE INDEX IF NOT EXISTS idx_code_revisions_student_id ON public.code_revisions (student_id);
CREATE INDEX IF NOT EXISTS idx_daily_plan_tasks_plan_id ON public.daily_plan_tasks (plan_id);
CREATE INDEX IF NOT EXISTS idx_daily_plan_tasks_student_id ON public.daily_plan_tasks (student_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_sessions_student_id ON public.diagnostic_sessions (student_id);
CREATE INDEX IF NOT EXISTS idx_diagnostic_responses_session_id ON public.diagnostic_responses (session_id);
CREATE INDEX IF NOT EXISTS idx_mentor_sessions_student_id ON public.mentor_sessions (student_id);
CREATE INDEX IF NOT EXISTS idx_mentor_turns_session_id ON public.mentor_turns (session_id);
CREATE INDEX IF NOT EXISTS idx_retention_attempts_schedule_id ON public.retention_attempts (schedule_id);
CREATE INDEX IF NOT EXISTS idx_retention_attempts_student_id ON public.retention_attempts (student_id);
CREATE INDEX IF NOT EXISTS idx_assignment_submissions_course_id ON public.assignment_submissions (course_id);
CREATE INDEX IF NOT EXISTS idx_assignment_grades_student_id ON public.assignment_grades (student_id);
CREATE INDEX IF NOT EXISTS idx_assignment_grades_assignment_id ON public.assignment_grades (assignment_id);
CREATE INDEX IF NOT EXISTS idx_course_memberships_course_id ON public.course_memberships (course_id);
CREATE INDEX IF NOT EXISTS idx_assignments_teacher_id ON public.assignments (teacher_id);
CREATE INDEX IF NOT EXISTS idx_courses_teacher_id ON public.courses (teacher_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_user_id ON public.audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_study_groups_owner_user_id ON public.study_groups (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_lessons_language_slug ON public.lessons (language_slug);
