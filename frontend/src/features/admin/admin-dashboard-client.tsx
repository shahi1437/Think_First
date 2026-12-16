"use client";

import {
  Activity,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Database,
  GraduationCap,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { TeacherManagementSection } from "@/features/admin/teacher-management-section";
import { formatUtcDateTime } from "@/lib/format-date";
import type {
  AdminDashboardOverview,
  AdminOperationsHealth,
  AdminUserSummary,
  TeacherInvitationView,
} from "@/types/admin";

interface AdminDashboardClientProps {
  adminName: string;
  overview: AdminDashboardOverview;
  operationsHealth?: AdminOperationsHealth | null;
  accessToken?: string;
  initialActiveTeachers?: AdminUserSummary[];
  initialTeacherInvitations?: TeacherInvitationView[];
}

export function AdminDashboardClient({
  adminName,
  overview,
  operationsHealth = null,
  accessToken = "",
  initialActiveTeachers = [],
  initialTeacherInvitations = [],
}: AdminDashboardClientProps) {
  return (
    <div className="space-y-6">
      {/* Executive Control Center Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">
              Authorized Admin Studio
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              Curriculum &amp; Assessment Control Center — {adminName}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              All user counts, course oversight metrics, and system health probes
              below are queried live from PostgreSQL with strict Admin RBAC.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/audit"
              className="rounded-lg bg-[#0b1221] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
            >
              Manage Users &amp; Roles
            </Link>
            <Link
              href="/admin/problems"
              className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800"
            >
              Open Problem Studio
            </Link>
            <Link
              href="/admin/curriculum"
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50"
            >
              Manage Lessons &amp; Tracks
            </Link>
          </div>
        </div>

        {/* Real Platform Users & Course Oversight Counters */}
        <div className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Students</span>
              <GraduationCap className="h-4 w-4 text-teal-700" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-3xl font-bold text-slate-950 tabular-nums">
              {overview.students_count ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">DB-backed student role</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Teachers</span>
              <Users className="h-4 w-4 text-teal-700" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-3xl font-bold text-slate-950 tabular-nums">
              {overview.teachers_count ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">Approved instructors</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Admins</span>
              <ShieldCheck className="h-4 w-4 text-slate-700" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-3xl font-bold text-slate-950 tabular-nums">
              {overview.admins_count ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">Authorized governors</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Courses &amp; Enrollments</span>
              <BookOpen className="h-4 w-4 text-teal-700" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-3xl font-bold text-slate-950 tabular-nums">
              {overview.courses_active ?? 0}
              <span className="ml-1.5 text-sm font-normal text-slate-500">
                / {overview.courses_total ?? 0} active
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {overview.enrollments_active ?? 0} enrollments ·{" "}
              {overview.assignments_published ?? 0} published assignments
            </p>
          </div>
        </div>
      </section>

      {operationsHealth ? (
        <section
          aria-label="Live infrastructure health"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Live Infrastructure &amp; AI Operations Telemetry
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge
                variant={
                  operationsHealth.overall_status === "ok" ? "emerald" : "amber"
                }
              >
                {operationsHealth.overall_status}
              </Badge>
              <Badge
                variant={
                  operationsHealth.llm_provider_mode === "live_llm"
                    ? "emerald"
                    : "amber"
                }
              >
                LLM: {operationsHealth.llm_provider_mode}
              </Badge>
              <Badge variant="neutral">
                Rate Limit:{" "}
                {operationsHealth.rate_limit_enabled ? "enabled" : "off"}
              </Badge>
            </div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {operationsHealth.checks.map((chk) => (
              <div
                key={chk.name}
                className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className="min-w-0 truncate font-mono font-semibold text-slate-800"
                    title={chk.name}
                  >
                    {chk.name}
                  </span>
                  <Badge
                    variant={
                      chk.status === "ok"
                        ? "emerald"
                        : chk.status === "degraded"
                          ? "amber"
                          : "rose"
                    }
                  >
                    {chk.status}
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] text-slate-600">{chk.detail}</p>
                {chk.latency_ms != null ? (
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {chk.latency_ms} ms
                  </p>
                ) : null}
              </div>
            ))}
          </div>

          {/* Cloud Execution & Multi-Provider Failover Telemetry (PC-Independent Status) */}
          {operationsHealth.cloud_execution ? (
            <div
              data-testid="admin-cloud-execution-telemetry"
              className="mt-4 rounded-xl border border-slate-200 bg-[#f7f8fa] p-4 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">
                    Cloud Execution &amp; Failover Telemetry
                  </span>
                  <Badge
                    variant={
                      operationsHealth.cloud_execution.pc_independent
                        ? "emerald"
                        : operationsHealth.cloud_execution.active_provider !==
                          "unavailable"
                          ? "amber"
                          : "rose"
                    }
                  >
                    {operationsHealth.cloud_execution.pc_independent
                      ? "PC-Independent Cloud Ready"
                      : operationsHealth.cloud_execution.active_provider !==
                        "unavailable"
                        ? "Local Backup Active"
                        : "Execution Offline"}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="indigo">
                    Active Provider:{" "}
                    {operationsHealth.cloud_execution.active_provider ===
                      "onlinecompiler"
                      ? "OnlineCompiler.io Cloud"
                      : operationsHealth.cloud_execution.active_provider ===
                        "judge0"
                        ? "Local Judge0 CE"
                        : operationsHealth.cloud_execution.active_provider ===
                          "piston"
                          ? "Local Piston"
                          : "Unavailable"}
                  </Badge>
                  <Badge
                    variant={
                      operationsHealth.cloud_execution.circuit_breaker_state ===
                        "closed"
                        ? "emerald"
                        : "amber"
                    }
                  >
                    Circuit:{" "}
                    {operationsHealth.cloud_execution.circuit_breaker_state}
                  </Badge>
                </div>
              </div>

              <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[11px] text-slate-500">
                    OnlineCompiler.io Cloud
                  </p>
                  <p className="mt-1 flex items-center justify-between font-semibold text-slate-900">
                    <span className="uppercase">
                      {operationsHealth.cloud_execution.cloud_readiness_state
                        ? operationsHealth.cloud_execution.cloud_readiness_state.replace(
                            /_/g,
                            " ",
                          )
                        : operationsHealth.cloud_execution.cloud_api_status}
                    </span>
                    {operationsHealth.cloud_execution.cloud_api_latency_ms !=
                      null ? (
                      <span className="font-mono text-[10px] text-slate-500">
                        {operationsHealth.cloud_execution.cloud_api_latency_ms}{" "}
                        ms
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-600">
                    {operationsHealth.cloud_execution.cloud_api_detail}
                  </p>
                  {operationsHealth.cloud_execution.last_verified_health_at ? (
                    <p className="mt-1 font-mono text-[10px] text-slate-500">
                      Verified:{" "}
                      {formatUtcDateTime(
                        operationsHealth.cloud_execution
                          .last_verified_health_at,
                      )}
                    </p>
                  ) : null}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[11px] text-slate-500">
                    Monthly Free Quota (
                    {operationsHealth.cloud_execution.month || "current"})
                  </p>
                  <p className="mt-1 text-base font-bold text-slate-950">
                    {operationsHealth.cloud_execution
                      .provider_monthly_remaining != null
                      ? `${operationsHealth.cloud_execution.provider_monthly_remaining.toLocaleString()} left`
                      : "Not reported"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Provider used:{" "}
                    {operationsHealth.cloud_execution.provider_monthly_used !=
                      null
                      ? `${operationsHealth.cloud_execution.provider_monthly_used.toLocaleString()} / ${(operationsHealth.cloud_execution.provider_monthly_limit ?? 0).toLocaleString()}`
                      : "—"}
                    {" · "}App tracked:{" "}
                    {operationsHealth.cloud_execution.local_monthly_runs_used.toLocaleString()}{" "}
                    /{" "}
                    {operationsHealth.cloud_execution.hard_quota_ceiling.toLocaleString()}{" "}
                    cap
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[11px] text-slate-500">
                    Local Backup &amp; Queue
                  </p>
                  <p className="mt-1 font-semibold text-slate-900">
                    Worker:{" "}
                    {operationsHealth.cloud_execution.external_worker_status} (
                    {operationsHealth.cloud_execution.external_worker_count}) ·
                    Queue:{" "}
                    {operationsHealth.cloud_execution.execution_queue_depth}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Judge0:{" "}
                    {operationsHealth.cloud_execution.local_judge0_status} ·
                    Piston:{" "}
                    {operationsHealth.cloud_execution.local_piston_status}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3">
                  <p className="text-[11px] text-slate-500">
                    Last Cloud Run &amp; Errors
                  </p>
                  <p className="mt-1 font-semibold text-slate-900">
                    Last OK:{" "}
                    {operationsHealth.cloud_execution.last_cloud_success_at
                      ? formatUtcDateTime(
                        operationsHealth.cloud_execution
                          .last_cloud_success_at,
                      )
                      : "None yet"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {operationsHealth.cloud_execution.last_cloud_error_code
                      ? `Last error (${operationsHealth.cloud_execution.last_cloud_error_code}): ${operationsHealth.cloud_execution.last_cloud_error_message ?? ""}`
                      : "No recent cloud provider errors"}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Phase 11: Real Execution Failure Statistics & Anonymized User Activity Overview */}
          {operationsHealth.execution_stats ||
            operationsHealth.activity_overview ? (
            <div
              data-testid="admin-observability-stats"
              className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2"
            >
              {operationsHealth.execution_stats ? (
                <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      Execution Failure Statistics (Last{" "}
                      {operationsHealth.execution_stats.window_days} Days)
                    </span>
                    <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                      {operationsHealth.execution_stats.total_executions} total
                      runs
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 tabular-nums">
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Accepted</p>
                      <p className="mt-0.5 text-base font-bold text-emerald-700">
                        {operationsHealth.execution_stats.accepted_executions}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Non-Accepted</p>
                      <p className="mt-0.5 text-base font-bold text-amber-800">
                        {operationsHealth.execution_stats.failed_executions}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Failure Rate</p>
                      <p className="mt-0.5 text-base font-bold text-slate-900">
                        {operationsHealth.execution_stats.failure_rate_pct !=
                          null
                          ? `${operationsHealth.execution_stats.failure_rate_pct}%`
                          : "—"}
                      </p>
                    </div>
                  </div>
                  {Object.keys(
                    operationsHealth.execution_stats.failures_by_language,
                  ).length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {Object.entries(
                        operationsHealth.execution_stats.failures_by_language,
                      ).map(([lg, cnt]) => (
                        <span
                          key={lg}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 tabular-nums"
                        >
                          {lg}: {cnt} fail
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {operationsHealth.activity_overview ? (
                <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      Platform User Activity Overview (Aggregate · Zero PII)
                    </span>
                    <span className="font-mono text-[11px] text-teal-800">
                      FORCE RLS Active
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Active (24h)</p>
                      <p className="mt-0.5 text-base font-bold text-slate-950">
                        {operationsHealth.activity_overview.active_learners_24h}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Active (7d)</p>
                      <p className="mt-0.5 text-base font-bold text-slate-950">
                        {operationsHealth.activity_overview.active_learners_7d}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">Runs (24h)</p>
                      <p className="mt-0.5 text-base font-bold text-teal-800">
                        {operationsHealth.activity_overview.submissions_24h}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <p className="text-[11px] text-slate-500">
                        ML Diag (24h)
                      </p>
                      <p className="mt-0.5 text-base font-bold text-slate-950">
                        {operationsHealth.activity_overview.diagnoses_24h}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                    Total persisted in-app notifications:{" "}
                    <strong>
                      {operationsHealth.activity_overview.notifications_total}
                    </strong>
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Primary KPI Grid */}
      <TeacherManagementSection
        accessToken={accessToken}
        initialActiveTeachers={initialActiveTeachers}
        initialInvitations={initialTeacherInvitations}
      />

      <section
        aria-label="Platform content statistics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Problem Bank</span>
            <Layers className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {overview.problems_published}
            <span className="ml-1.5 text-sm font-medium text-slate-500">
              / {overview.problems_total} published
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {overview.problems_intermediate_or_advanced} Intermediate &amp;
            Advanced · {overview.problems_draft} drafts ·{" "}
            {overview.problems_archived} archived
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Review &amp; Validation Queue</span>
            <ClipboardCheck className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {overview.problems_validated +
              overview.problems_in_review +
              overview.problems_approved}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {overview.problems_validated} validated ·{" "}
            {overview.problems_in_review} in review ·{" "}
            {overview.problems_approved} approved
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Curriculum &amp; Skill Graph</span>
            <BookOpen className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {overview.lessons_published}
            <span className="ml-1.5 text-sm font-medium text-slate-500">
              lessons live
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {overview.skill_nodes_count} Skill Graph DAG nodes across 4 tracks
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Diagnostics &amp; RAG Corpus</span>
            <Database className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {overview.diagnostic_published}
            <span className="ml-1.5 text-sm font-medium text-slate-500">
              items ({overview.diagnostic_stretch_count} stretch)
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {overview.knowledge_approved}/{overview.knowledge_total} RAG docs
            approved for Mentor
          </p>
        </div>
      </section>

      {/* Curriculum Track Coverage */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Learner Track Curriculum Coverage
            </h2>
            <p className="text-xs text-slate-600">
              Live published lesson &amp; problem density across all four tracks.
            </p>
          </div>
          <Link
            href="/admin/curriculum"
            className="text-xs font-semibold text-indigo-700 hover:underline"
          >
            Edit Tracks &amp; Lessons →
          </Link>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {overview.track_coverage.map((track) => (
            <div
              key={track.track_slug}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <p className="text-xs font-bold text-indigo-800">
                {track.title_en}
              </p>
              <p className="text-[11px] text-slate-500">{track.title_bn}</p>
              <div className="mt-3 flex items-center justify-between text-xs font-semibold text-slate-800">
                <span>{track.lesson_count} lessons</span>
                <span>{track.problem_count} problems</span>
              </div>
              <p className="mt-2 truncate text-[11px] text-slate-500">
                Skills: {track.focus_skills.slice(0, 3).join(", ")}
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Review Queue */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">
                Content Review &amp; Publishing Queue
              </h2>
            </div>
            <Link
              href="/admin/problems"
              className="text-xs font-semibold text-indigo-700 hover:underline"
            >
              View Studio →
            </Link>
          </div>

          {overview.review_queue.length === 0 ? (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                All validated problem versions are already reviewed and
                published.
              </span>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              {overview.review_queue.map((item) => (
                <Link
                  key={item.version_id}
                  href={`/admin/problems?problem=${item.problem_id}`}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs transition hover:border-indigo-400 hover:bg-indigo-50/40"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {item.title}{" "}
                      <span className="font-mono text-[11px] text-slate-500">
                        (v{item.version_number})
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {item.slug} · {item.difficulty} · {item.mode}
                    </p>
                  </div>
                  <Badge variant="amber">{item.status}</Badge>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Recent Immutable Audit Logs */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-bold text-slate-900">
                Recent Admin &amp; Governance Audit Trail
              </h2>
            </div>
            <Link
              href="/admin/audit"
              className="text-xs font-semibold text-indigo-700 hover:underline"
            >
              Full Audit &amp; Roles →
            </Link>
          </div>

          <div className="mt-4 space-y-2">
            {overview.recent_audit_logs.slice(0, 7).map((log) => (
              <div
                key={log.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-slate-900">
                    {log.action}
                  </p>
                  <p className="truncate text-[11px] text-slate-600">
                    {log.target_type} ·{" "}
                    {log.actor_email || log.actor_user_id || "system"}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] text-slate-500">
                  {formatUtcDateTime(log.created_at)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
