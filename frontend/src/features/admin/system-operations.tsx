"use client";

import { useTx } from "@/i18n/staff-phrases";
import { useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { SystemStatusCard } from "@/components/system-status-card";
import { Badge } from "@/components/ui/badge";
import {
  AdminConsoleHeader,
  AdminConsoleSection,
  AdminFeedMessage,
  NOT_CONNECTED,
  adminControlClass,
  adminFieldClass,
  type AdminFeed,
} from "@/features/admin/admin-console";
import { formatUtcDateTime } from "@/lib/format-date";

type BackupRunIdentity = Readonly<{
  id: string;
  source: string;
  startedAt?: string | null;
}>;

export type SuccessfulBackupRun = BackupRunIdentity & Readonly<{
  status: "succeeded";
  finishedAt: string;
}>;

export type FailedBackupRun = BackupRunIdentity & Readonly<{
  status: "failed";
  finishedAt: string;
  reason?: string | null;
}>;

export type BackupRun =
  | SuccessfulBackupRun
  | FailedBackupRun
  | (BackupRunIdentity & Readonly<{ status: "in-progress" }>);

export type BackupIntegrityCheck = Readonly<{
  backupId: string;
  checkedAt: string;
  outcome: "passed" | "failed";
  scope: string;
}>;

export type BackupIntegrity = Readonly<{
  checksum: BackupIntegrityCheck | null;
  restoreDrill: BackupIntegrityCheck | null;
}>;

export type RecoveryPoints = Readonly<{
  snapshotAt: string | null;
  pitrWindow: Readonly<{ earliestAt: string; latestAt: string }> | null;
}>;

export type StorageObservation = Readonly<{
  usedBytes: number | null;
  projectLimitBytes?: number | null;
  observedAt: string;
}>;

export type MaintenanceLog = Readonly<{
  id: string;
  occurredAt: string;
  source: string;
  action: string;
  outcome: BackupRun["status"] | "skipped";
}>;

type Feed<T> = Readonly<AdminFeed<T>>;

export type SystemOperationsFeeds = Readonly<{
  lastSuccessfulBackup: Feed<SuccessfulBackupRun | null>;
  backupHistory: Feed<readonly BackupRun[]>;
  backupIntegrity: Feed<BackupIntegrity>;
  recoveryPoints: Feed<RecoveryPoints>;
  failedBackupAlerts: Feed<readonly FailedBackupRun[]>;
  storage: Feed<StorageObservation | null>;
  maintenanceLogs: Feed<readonly MaintenanceLog[]>;
}>;

interface SystemOperationsProps {
  feeds?: Partial<SystemOperationsFeeds>;
  fetchStatus?: ComponentProps<typeof SystemStatusCard>["fetchStatus"];
}

const sections = [
  { id: "database-health", label: "Database health" },
  { id: "backup-recovery", label: "Backups & recovery" },
  { id: "backup-history", label: "Backup history" },
  { id: "storage-monitoring", label: "Storage monitoring" },
  { id: "maintenance-logs", label: "Maintenance logs" },
] as const;

const runStatuses = {
  succeeded: { label: "Successful", variant: "emerald" },
  failed: { label: "Failed", variant: "rose" },
  "in-progress": { label: "In progress", variant: "blue" },
} as const;

const mutedText = "text-sm text-slate-600 dark:text-slate-300";
const rowDividers = "divide-y divide-slate-200 dark:divide-slate-800";
const recordRow = "py-3 first:pt-0 last:pb-0";
const recordFields = "grid grid-cols-2 gap-x-4 gap-y-2 lg:grid-cols-4";
const notReported = "Not reported";
const byteUnits = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
const byteNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function formatBytes(bytes: number | null | undefined) {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return notReported;
  let unit = 0;
  let value = bytes;
  while (value >= 1024 && unit < byteUnits.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${byteNumber.format(value)} ${byteUnits[unit]}`;
}

function UtcTime({ value }: { value?: string | null }) {
  const formatted = formatUtcDateTime(value);
  return value && formatted ? (
    <time dateTime={value} className="tabular-nums">{formatted}</time>
  ) : notReported;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={mutedText}>{label}</dt>
      <dd className="mt-0.5 wrap-anywhere text-sm font-medium text-slate-900 dark:text-slate-100">
        {children}
      </dd>
    </div>
  );
}

function SummaryRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:gap-5">
      <h3 className="text-sm font-semibold text-slate-950 dark:text-slate-50">{title}</h3>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}

function FeedContent<T>({
  feed,
  name,
  empty,
  children,
}: {
  feed: Feed<T>;
  name: string;
  empty: string;
  children: (data: T) => ReactElement | null;
}) {
  const status = feed.status === "ready" ? "empty" : feed.status;
  const content = feed.status === "ready" ? children(feed.data) : null;

  return content ?? (
    <AdminFeedMessage
      status={status}
      notConnected={`This console does not receive ${name} yet.`}
      loading={`Loading ${name}…`}
      error={`Could not load ${name}. Check again later.`}
      empty={empty}
    />
  );
}

function RunStatus({ status }: { status: BackupRun["status"] }) {
  const { label, variant } = runStatuses[status];
  return <Badge variant={variant}>{label}</Badge>;
}

function IntegrityMethod({
  label,
  check,
}: {
  label: string;
  check: BackupIntegrityCheck | null;
}) {
  const tx = useTx();
  return (
    <Detail label={label}>
      {check ? (
        <>
          <Badge variant={check.outcome === "passed" ? "emerald" : "rose"}>
            {check.outcome === "passed" ? tx("Passed") : tx("Failed")}
          </Badge>
          <span className={`mt-1 block ${mutedText}`}>{tx("Backup")}{" "}{check.backupId} · <UtcTime value={check.checkedAt} />
          </span>
          <span className={`block ${mutedText}`}>{tx("Scope:")}{" "}{check.scope}</span>
        </>
      ) : notReported}
    </Detail>
  );
}

function BackupHistory({ feed }: { feed: SystemOperationsFeeds["backupHistory"] }) {
  const tx = useTx();
  const [filter, setFilter] = useState<"all" | BackupRun["status"]>("all");

  return (
    <AdminConsoleSection
      id="backup-history"
      title={tx("Backup History")}
      description={tx("Browse reported backup runs by their completion status.")}
      action={
        <label className="flex flex-wrap items-center gap-2">
          <span className={mutedText}>{tx("Filter by status")}</span>
          <select
            className={adminFieldClass}
            value={filter}
            disabled={feed.status !== "ready" || feed.data.length === 0}
            onChange={(event) => setFilter(event.currentTarget.value as typeof filter)}
          >
            <option value="all">{tx("All statuses")}</option>
            {Object.entries(runStatuses).map(([status, { label }]) => (
              <option key={status} value={status}>{label}</option>
            ))}
          </select>
        </label>
      }
    >
      <FeedContent feed={feed} name="backup history" empty="No backup runs were reported.">
        {(runs) => {
          if (runs.length === 0) return null;
          const visibleRuns = filter === "all" ? runs : runs.filter((run) => run.status === filter);

          return (
            <div className="space-y-3">
              <p role="status" className={mutedText}>
                {visibleRuns.length > 0
                  ? `Showing ${visibleRuns.length} of ${runs.length} backup runs.`
                  : tx("No backup runs match this status.")}
              </p>
              {visibleRuns.length > 0 && (
                <ul aria-label={tx("Backup runs")} className={rowDividers}>
                  {visibleRuns.map((run) => (
                    <li className={recordRow} key={run.id}>
                      <dl className={recordFields}>
                        <Detail label={tx("Backup run")}>
                          {run.id}<span className={`block ${mutedText}`}>{run.source}</span>
                        </Detail>
                        <Detail label={tx("Status")}><RunStatus status={run.status} /></Detail>
                        <Detail label={tx("Started at")}><UtcTime value={run.startedAt} /></Detail>
                        <Detail label={tx("Finished at")}>
                          {run.status === "in-progress" ? tx("Not finished") : <UtcTime value={run.finishedAt} />}
                        </Detail>
                      </dl>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        }}
      </FeedContent>
    </AdminConsoleSection>
  );
}

export function SystemOperations({ feeds = {}, fetchStatus }: SystemOperationsProps) {
  const tx = useTx();
  const {
    lastSuccessfulBackup = NOT_CONNECTED,
    backupHistory = NOT_CONNECTED,
    backupIntegrity = NOT_CONNECTED,
    recoveryPoints = NOT_CONNECTED,
    failedBackupAlerts = NOT_CONNECTED,
    storage = NOT_CONNECTED,
    maintenanceLogs = NOT_CONNECTED,
  } = feeds;

  return (
    <div className="min-w-0 space-y-6">
      <AdminConsoleHeader
        title={tx("Backup, Recovery & System Status")}
        description={tx("Review backup evidence, recovery points, and maintenance activity. For managed backup and restore controls, open the Supabase Dashboard.")}
        sections={sections}
        action={
          <a className={adminControlClass} href="https://supabase.com/dashboard">{tx("Supabase Dashboard")}</a>
        }
      />

      <AdminConsoleSection
        id="database-health"
        title={tx("Database Health")}
        description={tx("This live readiness check does not verify backups or recovery.")}
      >
        <div className="[&>section]:border-0 [&>section]:p-0 [&>section]:shadow-none">
          <SystemStatusCard fetchStatus={fetchStatus} />
        </div>
      </AdminConsoleSection>

      <AdminConsoleSection id="backup-recovery" title={tx("Backups & Recovery")}>
        <div className={rowDividers}>
          <SummaryRow title={tx("Last Successful Backup")}>
            <FeedContent
              feed={lastSuccessfulBackup}
              name="successful backup data"
              empty="No successful backup was reported."
            >
              {(run) => run ? (
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Detail label={tx("Completed at")}><UtcTime value={run.finishedAt} /></Detail>
                  <Detail label={tx("Backup run")}>
                    {run.id}<span className={`block ${mutedText}`}>{run.source}</span>
                  </Detail>
                </dl>
              ) : null}
            </FeedContent>
          </SummaryRow>

          <SummaryRow title={tx("Backup Integrity Status")}>
            <p className={mutedText}>{tx("Completion is not verification. A checksum checks that the backup file matches its expected digest. A restore drill tests recovery only for the data in its scope.")}</p>
            <FeedContent
              feed={backupIntegrity}
              name="backup integrity checks"
              empty="No backup integrity checks were reported."
            >
              {({ checksum, restoreDrill }) => checksum || restoreDrill ? (
                <dl className="grid gap-3 sm:grid-cols-2">
                  <IntegrityMethod label={tx("Checksum")} check={checksum} />
                  <IntegrityMethod label={tx("Restore drill")} check={restoreDrill} />
                </dl>
              ) : null}
            </FeedContent>
          </SummaryRow>

          <SummaryRow title={tx("Recovery Point Information")}>
            <p className={mutedText}>{tx("A snapshot is a fixed recovery point. Point-in-time recovery (PITR) applies within a reported time window.")}</p>
            <FeedContent
              feed={recoveryPoints}
              name="recovery point data"
              empty="No snapshot or PITR window was reported."
            >
              {({ snapshotAt, pitrWindow }) => snapshotAt || pitrWindow ? (
                <dl className="grid gap-3 sm:grid-cols-2">
                  <Detail label={tx("Latest snapshot")}><UtcTime value={snapshotAt} /></Detail>
                  <Detail label={tx("Point-in-time recovery (PITR) window")}>
                    {pitrWindow ? (
                      <>
                        <span className="block">{tx("Earliest:")}{" "}<UtcTime value={pitrWindow.earliestAt} /></span>
                        <span className="block">{tx("Latest:")}{" "}<UtcTime value={pitrWindow.latestAt} /></span>
                      </>
                    ) : notReported}
                  </Detail>
                </dl>
              ) : null}
            </FeedContent>
          </SummaryRow>

          <SummaryRow title={tx("Failed Backup Alerts")}>
            <FeedContent
              feed={failedBackupAlerts}
              name="failed backup records"
              empty="No failed backups were reported."
            >
              {(runs) => runs.length > 0 ? (
                <ul aria-label={tx("Reported backup failures")} className={rowDividers}>
                  {runs.map((run) => (
                    <li key={run.id} className={`${recordRow} space-y-1 wrap-anywhere`}>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                        <RunStatus status={run.status} />
                        <span>{run.id}</span>
                      </div>
                      <p className={mutedText}>{run.source} · <UtcTime value={run.finishedAt} /></p>
                      <p className={mutedText}>{run.reason || tx("Failure reason not reported.")}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </FeedContent>
          </SummaryRow>
        </div>
      </AdminConsoleSection>

      <BackupHistory feed={backupHistory} />

      <AdminConsoleSection
        id="storage-monitoring"
        title={tx("Storage Monitoring")}
        description={tx("Storage usage and the project limit, when reported, reflect the observation time shown.")}
      >
        <FeedContent feed={storage} name="storage observations" empty="No storage usage was reported.">
          {(observation) => observation ? (
            <dl className="grid gap-3 sm:grid-cols-3">
              <Detail label={tx("Storage used")}>{formatBytes(observation.usedBytes)}</Detail>
              <Detail label={tx("Project limit")}>{formatBytes(observation.projectLimitBytes)}</Detail>
              <Detail label={tx("Observed at")}><UtcTime value={observation.observedAt} /></Detail>
            </dl>
          ) : null}
        </FeedContent>
      </AdminConsoleSection>

      <AdminConsoleSection id="maintenance-logs" title={tx("System Maintenance Logs")}>
        <FeedContent feed={maintenanceLogs} name="maintenance logs" empty="No maintenance activity was reported.">
          {(logs) => logs.length > 0 ? (
            <ul aria-label={tx("Maintenance activity")} className={rowDividers}>
              {logs.map((log) => (
                <li key={log.id} className={recordRow}>
                  <dl className={recordFields}>
                    <Detail label={tx("Time")}><UtcTime value={log.occurredAt} /></Detail>
                    <Detail label={tx("Source")}>{log.source}</Detail>
                    <Detail label={tx("Action")}>{log.action}</Detail>
                    <Detail label={tx("Outcome")}>
                      {log.outcome === "skipped" ? <Badge>{tx("Skipped")}</Badge> : <RunStatus status={log.outcome} />}
                    </Detail>
                  </dl>
                </li>
              ))}
            </ul>
          ) : null}
        </FeedContent>
      </AdminConsoleSection>
    </div>
  );
}
