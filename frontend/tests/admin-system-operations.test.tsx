import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  SystemOperations,
  type FailedBackupRun,
  type SuccessfulBackupRun,
  type SystemOperationsFeeds,
} from "@/features/admin/system-operations";
import type { BackendConnectivityStatus } from "@/lib/api-client";

const readyHealth: BackendConnectivityStatus = {
  meta: {
    service: "CodeMentor AI API",
    api_version: "v1",
    app_version: "0.1.0",
    environment: "test",
    request_id: "ops-health-test",
  },
  readiness: {
    status: "ok",
    service: "CodeMentor AI API",
    version: "0.1.0",
    database: "ok",
  },
  readinessHttpStatus: 200,
};

const successfulRun: SuccessfulBackupRun = {
  id: "snapshot-completed",
  source: "Snapshot scheduler",
  status: "succeeded",
  startedAt: "2026-12-07T03:10:00Z",
  finishedAt: "2026-12-07T03:15:00Z",
};

const failedRun: FailedBackupRun = {
  id: "snapshot-failed",
  source: "Snapshot scheduler",
  status: "failed",
  finishedAt: "2026-12-08T03:15:00Z",
  reason: "Snapshot job timed out.",
};

function renderOperations(
  feeds?: Partial<SystemOperationsFeeds>,
  fetchStatus: () => Promise<BackendConnectivityStatus> = vi.fn().mockResolvedValue(readyHealth),
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SystemOperations feeds={feeds} fetchStatus={fetchStatus} />
    </QueryClientProvider>,
  );
}

function section(name: string) {
  return within(screen.getByRole("region", { name }));
}

describe("System Operations", () => {
  it("shows all read-only sections and leaves unconnected feeds distinct from empty ones", () => {
    renderOperations();

    expect(screen.getByRole("heading", { level: 1, name: "Backup, Recovery & System Operations" })).toBeVisible();
    for (const name of [
      "Last Successful Backup",
      "Backup History",
      "Backup Integrity Status",
      "Database Health",
      "Storage Monitoring",
      "Recovery Point Information",
      "Failed Backup Alerts",
      "System Maintenance Logs",
    ]) {
      expect(screen.getByRole("heading", { name })).toBeVisible();
    }
    expect(screen.getByRole("link", { name: "Supabase Dashboard" })).toHaveAttribute(
      "href", "https://supabase.com/dashboard",
    );
    expect(screen.queryByRole("button", { name: /backup|restore/i })).not.toBeInTheDocument();
    expect(screen.getAllByText("Not connected.")).toHaveLength(7);
    expect(screen.getByRole("combobox", { name: "Filter by status" })).toBeDisabled();
    expect(screen.queryByText("No failed backups were reported.")).not.toBeInTheDocument();
    expect(screen.queryByText("0 B")).not.toBeInTheDocument();
  });

  it("shows explicitly empty results only when the adapter returned no records", () => {
    renderOperations({
      lastSuccessfulBackup: { status: "ready", data: null },
      backupHistory: { status: "ready", data: [] },
      backupIntegrity: { status: "ready", data: { checksum: null, restoreDrill: null } },
      recoveryPoints: { status: "ready", data: { snapshotAt: null, pitrWindow: null } },
      storage: { status: "ready", data: null },
      failedBackupAlerts: { status: "ready", data: [] },
      maintenanceLogs: { status: "ready", data: [] },
    });

    for (const message of [
      "No successful backup was reported.",
      "No backup runs were reported.",
      "No backup integrity checks were reported.",
      "No snapshot or PITR window was reported.",
      "No storage usage was reported.",
      "No failed backups were reported.",
      "No maintenance activity was reported.",
    ]) {
      expect(screen.getByText(message)).toBeVisible();
    }
    expect(screen.queryByText("Not connected.")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Filter by status" })).toBeDisabled();
  });

  it("reports feed loading and errors without inferring a backup result", () => {
    renderOperations({
      backupHistory: { status: "loading" },
      failedBackupAlerts: { status: "error" },
    });

    expect(section("Backup History").getByRole("status")).toHaveTextContent("Loading backup history");
    expect(section("Backups & Recovery").getByRole("alert")).toHaveTextContent(
      "Could not load failed backup records.",
    );
    expect(screen.queryByText("No failed backups were reported.")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Reported backup failures" })).not.toBeInTheDocument();
  });

  it("filters reported history locally without changing actual failure alerts", () => {
    renderOperations({
      backupHistory: { status: "ready", data: [failedRun, successfulRun] },
      failedBackupAlerts: { status: "ready", data: [failedRun] },
    });

    const history = section("Backup History");
    const filter = history.getByRole("combobox", { name: "Filter by status" });
    const alerts = within(screen.getByRole("list", { name: "Reported backup failures" }));
    expect(filter).toBeEnabled();
    expect(history.getByRole("status")).toHaveTextContent("Showing 2 of 2 backup runs.");
    expect(history.getByText(successfulRun.id)).toBeVisible();
    expect(history.getByText(failedRun.id)).toBeVisible();
    expect(alerts.getByText(failedRun.id)).toBeVisible();
    expect(alerts.getByText("Snapshot job timed out.")).toBeVisible();
    expect(alerts.queryByText(successfulRun.id)).not.toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "failed" } });
    expect(history.getByRole("status")).toHaveTextContent("Showing 1 of 2 backup runs.");
    expect(history.queryByText(successfulRun.id)).not.toBeInTheDocument();
    expect(history.getByText(failedRun.id)).toBeVisible();

    fireEvent.change(filter, { target: { value: "in-progress" } });
    expect(history.getByRole("status")).toHaveTextContent("No backup runs match this status.");
    expect(history.queryByRole("list", { name: "Backup runs" })).not.toBeInTheDocument();
    expect(alerts.getByText(failedRun.id)).toBeVisible();

    fireEvent.change(filter, { target: { value: "all" } });
    expect(history.getByText(successfulRun.id)).toBeVisible();
  });

  it("shows successful completion and separate, scoped checksum and restore-drill evidence", () => {
    renderOperations({
      lastSuccessfulBackup: { status: "ready", data: successfulRun },
      backupIntegrity: {
        status: "ready",
        data: {
          checksum: {
            backupId: successfulRun.id,
            checkedAt: "2026-12-07T03:25:00Z",
            outcome: "passed",
            scope: "Database dump file",
          },
          restoreDrill: {
            backupId: "previous-snapshot",
            checkedAt: "2026-12-06T04:30:00Z",
            outcome: "failed",
            scope: "PostgreSQL tables only",
          },
        },
      },
    });

    const recovery = section("Backups & Recovery");
    expect(recovery.getByText("Dec 07, 2026, 03:15 UTC")).toHaveAttribute("datetime", successfulRun.finishedAt);
    expect(recovery.getByText(/Completion is not verification/)).toBeVisible();
    expect(recovery.getByText("Checksum").nextElementSibling).toHaveTextContent("Passed");
    expect(recovery.getByText("Scope: Database dump file")).toBeVisible();
    expect(recovery.getByText("Restore drill").nextElementSibling).toHaveTextContent("Failed");
    expect(recovery.getByText(/Backup previous-snapshot/)).toBeVisible();
    expect(recovery.getByText("Scope: PostgreSQL tables only")).toBeVisible();
    expect(screen.queryByRole("list", { name: "Reported backup failures" })).not.toBeInTheDocument();
  });

  it("shows observed zero usage, actual snapshot and PITR bounds, and maintenance details", () => {
    renderOperations({
      storage: { status: "ready", data: { usedBytes: 0, observedAt: "2026-12-08T07:20:00Z" } },
      recoveryPoints: {
        status: "ready",
        data: {
          snapshotAt: "2026-12-07T03:00:00Z",
          pitrWindow: { earliestAt: "2026-12-01T08:00:00Z", latestAt: "2026-12-08T07:00:00Z" },
        },
      },
      maintenanceLogs: {
        status: "ready",
        data: [{
          id: "maintenance-1",
          source: "Database scheduler",
          action: "Reindexed activity table",
          occurredAt: "2026-12-08T06:20:00Z",
          outcome: "succeeded",
        }],
      },
    });

    const storage = section("Storage Monitoring");
    expect(storage.getByText("Storage used").nextElementSibling).toHaveTextContent("0 B");
    expect(storage.getByText("Project limit").nextElementSibling).toHaveTextContent("Not reported");
    expect(storage.getByText("Dec 08, 2026, 07:20 UTC")).toBeVisible();

    const recovery = section("Backups & Recovery");
    expect(recovery.getByText("Latest snapshot").nextElementSibling).toHaveTextContent("Dec 07, 2026, 03:00 UTC");
    const window = recovery.getByText("Point-in-time recovery (PITR) window").nextElementSibling;
    expect(window).toHaveTextContent("Earliest: Dec 01, 2026, 08:00 UTC");
    expect(window).toHaveTextContent("Latest: Dec 08, 2026, 07:00 UTC");

    const logs = section("System Maintenance Logs");
    expect(logs.getByText("Time").nextElementSibling).toHaveTextContent("Dec 08, 2026, 06:20 UTC");
    expect(logs.getByText("Source").nextElementSibling).toHaveTextContent("Database scheduler");
    expect(logs.getByText("Action").nextElementSibling).toHaveTextContent("Reindexed activity table");
    expect(logs.getByText("Outcome").nextElementSibling).toHaveTextContent("Successful");
  });

  it("does not infer zero usage from a reported limit or infer PITR from a snapshot", () => {
    renderOperations({
      storage: {
        status: "ready",
        data: { usedBytes: null, projectLimitBytes: 2 * 1024 ** 3, observedAt: "2026-12-08T07:20:00Z" },
      },
      recoveryPoints: {
        status: "ready",
        data: { snapshotAt: "2026-12-07T03:00:00Z", pitrWindow: null },
      },
    });

    const storage = section("Storage Monitoring");
    expect(storage.getByText("Storage used").nextElementSibling).toHaveTextContent("Not reported");
    expect(storage.getByText("Project limit").nextElementSibling).toHaveTextContent("2 GiB");
    expect(section("Backups & Recovery").getByText("Point-in-time recovery (PITR) window").nextElementSibling)
      .toHaveTextContent("Not reported");
  });

  it("re-checks the real connectivity card and distinguishes database degradation from a read error", async () => {
    const degraded: BackendConnectivityStatus = {
      ...readyHealth,
      readiness: { ...readyHealth.readiness, status: "degraded", database: "unavailable" },
      readinessHttpStatus: 503,
    };
    const fetchStatus = vi.fn<() => Promise<BackendConnectivityStatus>>()
      .mockResolvedValueOnce(readyHealth)
      .mockResolvedValueOnce(degraded)
      .mockRejectedValueOnce(new Error("Network error"));
    renderOperations(undefined, fetchStatus);

    const health = section("Database Health");
    expect(health.getByRole("button", { name: "Checking..." })).toBeDisabled();
    expect(await health.findByText("PostgreSQL: Ready")).toBeVisible();
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    fireEvent.click(health.getByRole("button", { name: "Re-check" }));
    expect(await health.findByText("PostgreSQL: Unavailable")).toBeVisible();
    expect(health.getByText("API Server Connected")).toBeVisible();
    expect(health.queryByRole("alert")).not.toBeInTheDocument();
    expect(fetchStatus).toHaveBeenCalledTimes(2);

    fireEvent.click(health.getByRole("button", { name: "Re-check" }));
    const error = await health.findByRole("alert");
    expect(error).toHaveTextContent("Backend API unreachable");
    expect(error).toHaveTextContent("Network error");
    expect(health.queryByText("API Server Connected")).not.toBeInTheDocument();
    expect(health.getByRole("button", { name: "Re-check" })).toBeEnabled();
    expect(fetchStatus).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("list", { name: "Reported backup failures" })).not.toBeInTheDocument();
  });
});
