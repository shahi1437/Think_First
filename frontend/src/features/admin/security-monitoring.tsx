import { useTx } from "@/i18n/staff-phrases";
import { Badge } from "@/components/ui/badge";
import {
  AdminConsoleSection,
  AdminFeedMessage,
  NOT_CONNECTED,
  type AdminFeed,
} from "@/features/admin/admin-console";
import type { PortalDenial, SecurityEvent, SecurityMonitoringFeeds } from "./security-contract";
import { formatUtcDateTime } from "@/lib/format-date";

const MONITORING = [
  ["failedLoginAttempts", "Failed Login Attempts", "Failed sign-in telemetry is unavailable."],
  ["repeatedLoginFailures", "Repeated Login Failures", "Repeated-failure signals are unavailable."],
  ["suspiciousLoginActivity", "Suspicious Login Activity", "Suspicious sign-in signals are unavailable."],
  ["unusualSessionChanges", "Unusual Session Changes", "Session change signals are unavailable."],
  ["unauthorizedAccessAttempts", "Unauthorized Access Attempts", "Broader unauthorized-access monitoring is unavailable."],
  ["securityEventHistory", "Security Event History", "The full security event feed is unavailable."],
] as const;

export function SecurityEventFeed({
  feed,
  notConnected,
  empty = "No events were returned for this feed.",
}: {
  feed: AdminFeed<readonly SecurityEvent[]>;
  notConnected: string;
  empty?: string;
}) {
  const tx = useTx();
  if (feed.status !== "ready" || !feed.data.length) {
    return (
      <AdminFeedMessage
        status={feed.status === "ready" ? "empty" : feed.status}
        notConnected={notConnected}
        empty={empty}
        error="Could not load security events. Try again later."
        loading="Loading security events…"
      />
    );
  }

  return (
    <ul className="divide-y divide-slate-200 dark:divide-slate-800">
      {feed.data.map((event) => (
        <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
          <div className="min-w-0 wrap-break-word">
            <p className="font-medium text-slate-900 dark:text-slate-100">{event.title}</p>
            {event.accountEmail && <p>{event.accountEmail}</p>}
            {event.detail && <p>{event.detail}</p>}
          </div>
          <time className="tabular-nums" dateTime={event.occurredAt}>
            {formatUtcDateTime(event.occurredAt) || tx("Time not reported")}
          </time>
        </li>
      ))}
    </ul>
  );
}

function PortalDenials({ feed }: { feed: AdminFeed<readonly PortalDenial[]> }) {
  const tx = useTx();
  return (
    <div className="mt-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tx("Portal Access Denials")}</h4>
        <Badge variant="amber">{tx("Partial evidence")}</Badge>
      </div>
      <p className="max-w-[68ch] text-sm text-slate-600 dark:text-slate-300">{tx("Recent denials from authenticated accounts attempting to open a portal they cannot access. These are not failed password attempts or a complete security history.")}</p>
      {feed.status === "ready" && feed.data.length > 0 ? (
        <ul aria-label={tx("Recent portal access denials")} className="divide-y divide-slate-200 dark:divide-slate-800">
          {feed.data.map((event) => (
            <li key={event.id} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(7rem,auto)_auto] sm:gap-4">
              <span className="min-w-0 wrap-break-word font-medium text-slate-900 dark:text-slate-100">
                {event.accountEmail || tx("Account not reported")}
              </span>
              <span className={event.portal ? "capitalize" : undefined}>
                {event.portal ? `${event.portal} portal` : tx("Portal not reported")}
              </span>
              <time dateTime={event.occurredAt} className="tabular-nums">
                {formatUtcDateTime(event.occurredAt) || tx("Time not reported")}
              </time>
            </li>
          ))}
        </ul>
      ) : (
        <AdminFeedMessage
          status={feed.status === "ready" ? "empty" : feed.status}
          notConnected="Portal access denials are unavailable."
          empty="No recent portal access denials were returned. Other security events may exist."
          error="Could not load portal access denials. Try reloading the page."
          loading="Loading portal access denials…"
        />
      )}
    </div>
  );
}

export function SecurityMonitoring({
  feeds,
  portalDenials,
}: {
  feeds: SecurityMonitoringFeeds;
  portalDenials: AdminFeed<readonly PortalDenial[]>;
}) {
  const tx = useTx();
  return (
    <AdminConsoleSection
      id="security-monitoring"
      title={tx("Security Monitoring")}
      description={tx("Review the signals each source reports. A disconnected feed does not mean no incidents occurred.")}
    >
      <div className="grid gap-x-6 gap-y-4 text-slate-600 sm:grid-cols-2 dark:text-slate-300">
        {MONITORING.map(([key, title, notConnected], index) => (
          <section
            key={key}
            aria-labelledby={`security-${key}`}
            className={`min-w-0 space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800 ${index >= 4 ? "sm:col-span-2" : ""}`}
          >
            <h3 id={`security-${key}`} className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
            <SecurityEventFeed feed={feeds[key] ?? NOT_CONNECTED} notConnected={notConnected} />
            {key === "unauthorizedAccessAttempts" && <PortalDenials feed={portalDenials} />}
          </section>
        ))}
      </div>
    </AdminConsoleSection>
  );
}
