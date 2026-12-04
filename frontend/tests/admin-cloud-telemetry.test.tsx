import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AdminDashboardClient } from "@/features/admin/admin-dashboard-client";
import type { AdminDashboardOverview, AdminOperationsHealth } from "@/types/admin";

const sampleOverview: AdminDashboardOverview = {
  problems_total: 6,
  problems_published: 6,
  problems_draft: 0,
  problems_validated: 0,
  problems_in_review: 0,
  problems_approved: 0,
  problems_archived: 0,
  problems_intermediate_or_advanced: 2,
  lessons_published: 48,
  lessons_total: 48,
  diagnostic_published: 54,
  diagnostic_stretch_count: 8,
  knowledge_approved: 26,
  knowledge_total: 26,
  skill_nodes_count: 18,
  students_count: 5,
  teachers_count: 1,
  admins_count: 1,
  courses_total: 0,
  courses_active: 0,
  enrollments_active: 0,
  assignments_published: 0,
  review_queue: [],
  track_coverage: [],
  recent_audit_logs: [],
};

describe("AdminDashboardClient cloud execution telemetry", () => {
  it("renders PC-independent cloud telemetry even when local worker is offline", () => {
    const health: AdminOperationsHealth = {
      overall_status: "ok",
      environment: "production",
      rate_limit_enabled: true,
      llm_provider_mode: "live_llm",
      llm_provider: "gemini",
      llm_model: "gemini-2.5-flash-lite",
      checks: [
        {
          name: "onlinecompiler_cloud",
          status: "ok",
          latency_ms: 140.5,
          detail: "OnlineCompiler.io cloud sandbox healthy.",
        },
        {
          name: "judge0",
          status: "unavailable",
          latency_ms: 12.1,
          detail: "Execution queue worker offline (queue=0).",
        },
      ],
      cloud_execution: {
        cloud_api_configured: true,
        cloud_api_status: "ok",
        cloud_readiness_state: "healthy",
        cloud_api_latency_ms: 140.5,
        cloud_api_detail: "OnlineCompiler.io cloud sandbox healthy.",
        last_verified_health_at: "2026-12-03T06:00:00Z",
        active_provider: "onlinecompiler",
        pc_independent: true,
        local_judge0_status: "unavailable",
        local_piston_status: "unavailable",
        external_worker_status: "offline",
        external_worker_count: 0,
        execution_queue_depth: 0,
        month: "2026-12",
        local_monthly_runs_used: 12,
        hard_quota_ceiling: 90000,
        provider_monthly_used: 12,
        provider_monthly_limit: 100000,
        provider_monthly_remaining: 99988,
        provider_resets_at: "2027-01-01T00:00:00Z",
        circuit_breaker_state: "closed",
        last_cloud_success_at: "2026-12-03T06:00:00Z",
        last_cloud_error_at: null,
        last_cloud_error_code: null,
        last_cloud_error_message: null,
      },
    };

    render(
      <AdminDashboardClient
        adminName="Admin Tester"
        overview={sampleOverview}
        operationsHealth={health}
      />,
    );

    expect(
      screen.getByTestId("admin-cloud-execution-telemetry"),
    ).toBeInTheDocument();
    expect(screen.getByText("PC-Independent Cloud Ready")).toBeInTheDocument();
    expect(screen.getByText("healthy")).toBeInTheDocument();
    expect(
      screen.getByText(/Active Provider:\s*OnlineCompiler\.io Cloud/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/99,988 left/i)).toBeInTheDocument();
    expect(screen.getByText(/Worker: offline/i)).toBeInTheDocument();
  });

  it("displays auth_failed readiness truthfully without claiming PC-independent availability", () => {
    const degradedHealth: AdminOperationsHealth = {
      overall_status: "degraded",
      environment: "production",
      rate_limit_enabled: true,
      llm_provider_mode: "live_llm",
      llm_provider: "gemini",
      llm_model: "gemini-2.5-flash-lite",
      checks: [
        {
          name: "onlinecompiler_cloud",
          status: "degraded",
          latency_ms: 82.0,
          detail: "OnlineCompiler.io rejected configured credentials (HTTP 401).",
        },
      ],
      cloud_execution: {
        cloud_api_configured: true,
        cloud_api_status: "degraded",
        cloud_readiness_state: "auth_failed",
        cloud_api_latency_ms: 82.0,
        cloud_api_detail: "OnlineCompiler.io rejected configured credentials (HTTP 401).",
        last_verified_health_at: "2026-12-03T06:05:00Z",
        active_provider: "unavailable",
        pc_independent: false,
        local_judge0_status: "unavailable",
        local_piston_status: "unavailable",
        external_worker_status: "offline",
        external_worker_count: 0,
        execution_queue_depth: 0,
        month: "2026-12",
        local_monthly_runs_used: 0,
        hard_quota_ceiling: 90000,
        provider_monthly_used: null,
        provider_monthly_limit: null,
        provider_monthly_remaining: null,
        provider_resets_at: null,
        circuit_breaker_state: "closed",
        last_cloud_success_at: null,
        last_cloud_error_at: "2026-12-03T06:05:00Z",
        last_cloud_error_code: "EXECUTION_AUTH_FAILED",
        last_cloud_error_message: "OnlineCompiler.io authentication failed (HTTP 401).",
      },
    };

    render(
      <AdminDashboardClient
        adminName="Admin Tester"
        overview={sampleOverview}
        operationsHealth={degradedHealth}
      />,
    );

    expect(screen.queryByText("PC-Independent Cloud Ready")).not.toBeInTheDocument();
    expect(screen.getByText(/auth failed/i)).toBeInTheDocument();
    expect(screen.getByText(/EXECUTION_AUTH_FAILED/)).toBeInTheDocument();
  });
});
