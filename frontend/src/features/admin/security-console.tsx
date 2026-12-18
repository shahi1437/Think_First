"use client";

import { useTx } from "@/i18n/staff-phrases";
import { useEffect, useRef, useState } from "react";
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
import { AccountHistory, AccountLookup, type SecurityAccount } from "./security-account-lookup";
import {
  ACCOUNT_ACTIONS,
  ACTIONS,
  ExpirationPolicyForm,
  SESSION_ACTIONS,
  SecurityActionControl,
  SecurityConfirmation,
  isRevocableSession,
  resolveSecurityReview,
  type SecurityIntent,
} from "./security-actions";
import type {
  PortalDenial,
  SecurityAccessScope,
  SecurityActionHandlers,
  SecurityMonitoringFeeds,
  SecuritySession,
  SessionExpirationPolicy,
} from "./security-contract";
import { SecurityMonitoring } from "./security-monitoring";

const SECTIONS = [
  { id: "active-sessions", label: "Active Sessions" },
  { id: "session-controls", label: "Session Controls" },
  { id: "account-actions", label: "Account Actions" },
  { id: "security-monitoring", label: "Security Monitoring" },
] as const;

const SESSION_STATUS = {
  active: { label: "Active", variant: "emerald" },
  idle: { label: "Idle", variant: "amber" },
  expired: { label: "Expired", variant: "neutral" },
  revoked: { label: "Revoked", variant: "neutral" },
  unknown: { label: "Not reported", variant: "neutral" },
} as const;

interface SecurityConsoleProps {
  accessToken?: string;
  portalDenials?: AdminFeed<readonly PortalDenial[]>;
  sessions?: AdminFeed<readonly SecuritySession[]>;
  expirationPolicy?: AdminFeed<SessionExpirationPolicy>;
  monitoring?: SecurityMonitoringFeeds;
  restrictionScopes?: AdminFeed<readonly SecurityAccessScope[]>;
  handlers?: SecurityActionHandlers;
}

function SessionTable({ feed, selectedId, busy, onSelect }: {
  feed: AdminFeed<readonly SecuritySession[]>;
  selectedId: string | null;
  busy: boolean;
  onSelect: (session: SecuritySession) => void;
}) {
  const tx = useTx();
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const sessions = feed.status === "ready" ? feed.data : [];
  const matches = !term ? sessions : sessions.filter((session) => [
    session.userEmail, session.userName, session.id, session.loginMethod,
    session.device, session.browser, SESSION_STATUS[session.status].label,
    ...(session.suspicion?.reasons ?? []),
  ].some((value) => value?.toLowerCase().includes(term)));

  return (
    <AdminConsoleSection
      id="active-sessions"
      title={tx("Active User Sessions")}
      description={tx("Inspect the last activity reported by the session feed, including any flags and their reasons.")}
      action={(
        <label className="grid w-full gap-1 text-sm font-medium sm:w-60">{tx("Search sessions")}<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} disabled={feed.status !== "ready"} placeholder={tx("User, device, or session")} className={adminFieldClass} />
        </label>
      )}
    >
      <div className="overflow-x-auto" role="region" aria-label={tx("Session table")} tabIndex={0}>
        <table className="w-full min-w-[53rem] text-left text-sm">
          <caption className="sr-only">{tx("Active user sessions and their reported security flags")}</caption>
          <thead className="border-b border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300">
            <tr>
              {['User', 'Login', 'Last observed active', 'Device / browser', 'Status', 'Suspicious activity', 'Selection'].map((label) => (
                <th key={label} scope="col" className="px-2 py-2 font-semibold first:pl-0 last:pr-0">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {matches.map((session) => {
              const status = SESSION_STATUS[session.status];
              const selected = session.id === selectedId;
              const suspicion = session.suspicion;
              return (
                <tr key={session.id} className={selected ? "bg-indigo-50 dark:bg-indigo-950/40" : undefined}>
                  <th scope="row" className="max-w-48 wrap-break-word py-2.5 pr-2 align-top font-normal">
                    <span className="block font-medium">{session.userName || session.userEmail}</span>
                    {session.userName && <span className="block text-slate-600 dark:text-slate-300">{session.userEmail}</span>}
                    <span className="block text-xs text-slate-600 dark:text-slate-300">{tx("Session:")}{" "}{session.id}</span>
                  </th>
                  <td className="px-2 py-2.5 align-top tabular-nums">
                    <time dateTime={session.loggedInAt}>{formatUtcDateTime(session.loggedInAt) || tx("Not reported")}</time>
                    {session.loginMethod && <span className="block text-slate-600 dark:text-slate-300">{session.loginMethod}</span>}
                  </td>
                  <td className="px-2 py-2.5 align-top tabular-nums">
                    {session.lastActiveAt ? (
                      <time dateTime={session.lastActiveAt}>{formatUtcDateTime(session.lastActiveAt) || tx("Not observed")}</time>
                    ) : tx("Not observed")}
                  </td>
                  <td className="max-w-44 wrap-break-word px-2 py-2.5 align-top">
                    <span className="block">{session.device || tx("Device not reported")}</span>
                    <span className="block text-slate-600 dark:text-slate-300">{session.browser || tx("Browser not reported")}</span>
                  </td>
                  <td className="px-2 py-2.5 align-top"><Badge variant={status.variant}>{status.label}</Badge></td>
                  <td className="max-w-52 wrap-break-word px-2 py-2.5 align-top">
                    <Badge variant={suspicion?.flagged ? "amber" : "neutral"}>
                      {suspicion ? (suspicion.flagged ? tx("Flagged") : tx("Not flagged")) : tx("Not reported")}
                    </Badge>
                    {suspicion?.flagged && (
                      <ul className="mt-1 space-y-0.5 text-slate-600 dark:text-slate-300">
                        {suspicion.reasons.length ? suspicion.reasons.map((reason) => <li key={reason}>{reason}</li>) : <li>{tx("No reason supplied")}</li>}
                      </ul>
                    )}
                  </td>
                  <td className="py-2.5 pl-2 align-top">
                    <button type="button" className={adminControlClass} aria-label={`Select session ${session.id} for ${session.userEmail}`} aria-pressed={selected} disabled={busy} onClick={() => onSelect(session)}>
                      {selected ? tx("Selected") : tx("Select")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!matches.length && (
        <div className="mt-3">
          <AdminFeedMessage
            status={feed.status === "ready" ? "empty" : feed.status}
            notConnected="The active-session feed is unavailable. Search and session selection require live records."
            empty={term ? "No sessions match this search. Try a different search term." : "No active sessions were returned."}
            error="Could not load active sessions. Try again later."
            loading="Loading active sessions…"
          />
        </div>
      )}
    </AdminConsoleSection>
  );
}

function AcceptedNotice({ message }: { message: string }) {
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => status.current?.focus(), []);
  return (
    <p ref={status} role="status" tabIndex={-1} className="mt-4 wrap-break-word text-sm font-medium text-emerald-700 dark:text-emerald-300">
      {message}
    </p>
  );
}

export function SecurityConsole({
  accessToken,
  portalDenials = NOT_CONNECTED,
  sessions = NOT_CONNECTED,
  expirationPolicy = NOT_CONNECTED,
  monitoring = {},
  restrictionScopes = NOT_CONNECTED,
  handlers = {},
}: SecurityConsoleProps) {
  const tx = useTx();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [account, setAccount] = useState<SecurityAccount | null>(null);
  const [intent, setIntent] = useState<SecurityIntent | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ area: "session" | "account"; message: string } | null>(null);
  const submitting = useRef(false);
  const reviewOpener = useRef<HTMLButtonElement | null>(null);

  const session = sessions.status === "ready" ? sessions.data.find(({ id }) => id === selectedSessionId) : undefined;
  const policy = expirationPolicy.status === "ready" ? expirationPolicy.data : undefined;
  const scopes = restrictionScopes.status === "ready" ? restrictionScopes.data : [];
  const review = intent ? resolveSecurityReview(intent, session, account, policy, scopes, handlers) : null;
  const reviewArea = intent && (intent.kind === "updateExpirationPolicy" || SESSION_ACTIONS.some((action) => action === intent.kind)) ? "session" : "account";

  function openReview(next: SecurityIntent, opener: HTMLButtonElement | null) {
    if (submitting.current) return;
    reviewOpener.current = opener;
    setNotice(null);
    setIntent(next);
  }

  function selectSession(next: SecuritySession) {
    if (submitting.current || next.id === selectedSessionId) return;
    setSelectedSessionId(next.id);
    setIntent((pending) => pending?.kind === "revokeSession" ? null : pending);
  }

  function selectAccount(next: SecurityAccount | null) {
    if (submitting.current || next?.id === account?.id) return;
    setAccount(next);
    setIntent((pending) => pending && pending.kind !== "revokeSession" && pending.kind !== "updateExpirationPolicy" ? null : pending);
  }

  async function confirm(submit: () => Promise<void>) {
    if (submitting.current || !review) return;
    submitting.current = true;
    setBusy(true);
    try {
      await submit();
      setIntent(null);
      setNotice({ area: reviewArea, message: `${review.label}: request accepted for ${review.target}.` });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const confirmation = review && (
    <SecurityConfirmation
      key={`${review.label}:${review.target}:${review.detail}`}
      review={review}
      busy={busy}
      onConfirm={confirm}
      onCancel={() => {
        setIntent(null);
        reviewOpener.current?.focus();
      }}
    />
  );

  const blockedSession = {
    revokeSession: !handlers.revokeSession ? "Session revocation is not connected."
      : !session ? "Select a session from the table." : !isRevocableSession(session) ? "The selected session is not reported as active or idle." : undefined,
    logoutAllDevices: !handlers.logoutAllDevices ? "All-device logout is not connected." : !account ? "Select an account first." : undefined,
    forceLogout: !handlers.forceLogout ? "Next-request logout enforcement is not connected." : !account ? "Select an account first." : undefined,
  };
  const blockedAccount = {
    suspendAccount: !handlers.suspendAccount ? "Account suspension is not connected." : !account ? "Select an account first." : undefined,
    reactivateAccount: !handlers.reactivateAccount ? "Account reactivation is not connected." : !account ? "Select an account first." : undefined,
    forcePasswordReset: !handlers.forcePasswordReset ? "Password reset enforcement is not connected." : !account ? "Select an account first." : undefined,
    restrictAccountAccess: !handlers.restrictAccountAccess ? "Scoped access restrictions are not connected."
      : restrictionScopes.status === "loading" ? "Loading access scopes…"
      : restrictionScopes.status === "error" ? "Could not load valid access scopes."
      : restrictionScopes.status === "not-connected" ? "The access-scope feed is not connected."
      : !scopes.length ? "No access scopes were supplied."
      : !account ? "Select an account first." : undefined,
  };

  return (
    <div className="min-w-0 space-y-6 text-slate-900 dark:text-slate-100">
      <AdminConsoleHeader
        title={tx("Security & Session Management")}
        description={tx("Review available session and security evidence, look up accounts, and manage access where the required services are connected.")}
        sections={SECTIONS}
      />

      <SessionTable feed={sessions} selectedId={session?.id ?? null} busy={busy} onSelect={selectSession} />

      <AdminConsoleSection id="session-controls" title={tx("Session Controls")} description={tx("Revoke a single session or sign out the selected account. All-device logout never applies to other accounts.")}>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="font-semibold">{tx("Single-session target")}</dt>
            <dd className="wrap-break-word text-slate-600 dark:text-slate-300">{session ? `${session.userEmail} · session ${session.id}` : tx("No session selected")}</dd>
          </div>
          <div className="min-w-0">
            <dt className="font-semibold">{tx("Account-wide target")}</dt>
            <dd className="wrap-break-word text-slate-600 dark:text-slate-300">
              {account ? `${account.email} · account ${account.id}` : <a href="#account-actions" className="text-indigo-700 underline underline-offset-4 dark:text-indigo-300">{tx("Select an account")}</a>}
            </dd>
          </div>
        </dl>
        <ul className="mt-2">
          {SESSION_ACTIONS.map((kind) => (
            <SecurityActionControl key={kind} {...ACTIONS[kind]} reason={blockedSession[kind]} busy={busy} onClick={(opener) => {
              if (kind === "revokeSession") {
                if (session && !blockedSession[kind]) openReview({ kind, userId: session.userId, sessionId: session.id }, opener);
              } else if (account && !blockedSession[kind]) openReview({ kind, userId: account.id }, opener);
            }} />
          ))}
        </ul>
        <ExpirationPolicyForm
          feed={expirationPolicy}
          connected={Boolean(handlers.updateExpirationPolicy)}
          busy={busy}
          onEdit={() => setIntent((pending) => pending?.kind === "updateExpirationPolicy" ? null : pending)}
          onReview={(next, current, opener) => openReview({ kind: "updateExpirationPolicy", policy: next, current }, opener)}
        />
        {reviewArea === "session" && confirmation}
        {notice?.area === "session" && <AcceptedNotice message={notice.message} />}
      </AdminConsoleSection>

      <AdminConsoleSection id="account-actions" title={tx("Account Security Actions")} description={tx("Verify the email and account ID before taking action. Admin permissions and last-admin protections must be enforced by the backend.")}>
        <AccountLookup accessToken={accessToken} selected={account} disabled={busy} onSelect={selectAccount} />
        {account && (
          <p role="status" className="mt-3 wrap-break-word text-sm text-slate-700 dark:text-slate-200">
            <strong>{tx("Selected account:")}</strong> {account.email} · {account.id}
          </p>
        )}
        <ul className="mt-2">
          {ACCOUNT_ACTIONS.map((kind) => (
            <SecurityActionControl key={kind} {...ACTIONS[kind]} reason={blockedAccount[kind]} busy={busy} onClick={(opener) => {
              if (account && !blockedAccount[kind]) openReview({ kind, userId: account.id }, opener);
            }} />
          ))}
        </ul>
        {reviewArea === "account" && confirmation}
        {notice?.area === "account" && <AcceptedNotice message={notice.message} />}
        <AccountHistory key={account?.id ?? "no-account"} account={account} load={handlers.reviewSecurityHistory} busy={busy} />
      </AdminConsoleSection>

      <SecurityMonitoring feeds={monitoring} portalDenials={portalDenials} />
    </div>
  );
}
