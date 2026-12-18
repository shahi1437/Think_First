import { useTx } from "@/i18n/staff-phrases";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { adminControlClass, adminFieldClass, type AdminFeed } from "@/features/admin/admin-console";
import type {
  SecurityAccessScope,
  SecurityActionHandlers,
  SecuritySession,
  SessionExpirationPolicy,
} from "./security-contract";

export const ACTIONS = {
  revokeSession: { label: "Revoke Session", detail: "Revoke only the selected session." },
  logoutAllDevices: { label: "Log Out All Devices", detail: "End sessions across all devices for the selected account." },
  forceLogout: {
    label: "Force Logout",
    detail: "Require the selected account to sign in again on its next protected request. This is not an immediate disconnect.",
  },
  suspendAccount: { label: "Temporarily Suspend", detail: "Suspend account access until a specified UTC end time." },
  reactivateAccount: { label: "Reactivate", detail: "Restore access for a suspended account without changing its roles." },
  forcePasswordReset: { label: "Force Password Reset", detail: "Require a password reset through the account recovery flow. Never enter a password here." },
  restrictAccountAccess: { label: "Restrict Account Access", detail: "Restrict only the chosen access scope. This does not change account roles." },
  updateExpirationPolicy: { label: "Update Expiration Policy", detail: "Change the platform-wide idle and maximum session durations." },
};

export const SESSION_ACTIONS = ["revokeSession", "logoutAllDevices", "forceLogout"] as const;
export const ACCOUNT_ACTIONS = [
  "suspendAccount", "reactivateAccount", "forcePasswordReset", "restrictAccountAccess",
] as const;

type AccountAction = Exclude<(typeof SESSION_ACTIONS)[number], "revokeSession"> | (typeof ACCOUNT_ACTIONS)[number];

export type SecurityIntent =
  | { kind: AccountAction; userId: string }
  | { kind: "revokeSession"; sessionId: string; userId: string }
  | { kind: "updateExpirationPolicy"; policy: SessionExpirationPolicy; current: SessionExpirationPolicy };

type SecurityReview = { label: string; detail: string; target: string } & (
  | { type: "standard"; submit: (reason: string) => Promise<void> }
  | { type: "suspension"; submit: (reason: string, endsAt: string) => Promise<void> }
  | { type: "restriction"; scopes: readonly SecurityAccessScope[]; submit: (reason: string, scopeId: string) => Promise<void> }
);

export function isRevocableSession(session: SecuritySession) {
  return session.status === "active" || session.status === "idle";
}

export function resolveSecurityReview(
  intent: SecurityIntent,
  session: SecuritySession | undefined,
  account: { id: string; email: string } | null,
  policy: SessionExpirationPolicy | undefined,
  scopes: readonly SecurityAccessScope[],
  handlers: SecurityActionHandlers,
): SecurityReview | null {
  const { kind } = intent;
  const action = ACTIONS[kind];
  if (kind === "revokeSession") {
    const submit = handlers.revokeSession;
    if (!submit || session?.id !== intent.sessionId || session.userId !== intent.userId || !isRevocableSession(session)) {
      return null;
    }
    return {
      ...action,
      type: "standard",
      target: `${session.userEmail} · session ${session.id}`,
      submit: (reason) => submit({ reason, userId: session.userId, sessionId: session.id }),
    };
  }
  if (kind === "updateExpirationPolicy") {
    const submit = handlers.updateExpirationPolicy;
    if (!submit || policy?.idleMinutes !== intent.current.idleMinutes || policy.maximumMinutes !== intent.current.maximumMinutes) {
      return null;
    }
    return {
      ...action,
      type: "standard",
      target: "Platform session policy",
      detail: `Set the idle limit to ${intent.policy.idleMinutes} minutes and the maximum duration to ${intent.policy.maximumMinutes} minutes.`,
      submit: (reason) => submit({ ...intent.policy, reason }),
    };
  }
  if (account?.id !== intent.userId) return null;
  const userId = account.id;
  const base = { ...action, target: `${account.email} · account ${userId}` };
  if (kind === "suspendAccount") {
    const submit = handlers.suspendAccount;
    return submit ? { ...base, type: "suspension", submit: (reason, endsAt) => submit({ userId, reason, endsAt }) } : null;
  }
  if (kind === "restrictAccountAccess") {
    const submit = handlers.restrictAccountAccess;
    return submit && scopes.length
      ? { ...base, type: "restriction", scopes, submit: (reason, scopeId) => submit({ userId, reason, scopeId }) }
      : null;
  }
  if (kind === "forceLogout") {
    const submit = handlers.forceLogout;
    return submit
      ? { ...base, type: "standard", submit: (reason) => submit({ userId, reason, enforceOn: "next-protected-request" }) }
      : null;
  }
  const submit = handlers[kind];
  return submit ? { ...base, type: "standard", submit: (reason) => submit({ userId, reason }) } : null;
}

export function SecurityActionControl({
  label,
  detail,
  reason,
  busy,
  onClick,
}: {
  label: string;
  detail: string;
  reason?: string;
  busy: boolean;
  onClick: (opener: HTMLButtonElement) => void;
}) {
  const reasonId = useId();
  return (
    <li className="grid items-start gap-2 border-b border-slate-200 py-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-4 dark:border-slate-800">
      <Button variant="outline" className="justify-self-start" disabled={Boolean(reason) || busy} aria-describedby={reason ? reasonId : undefined} onClick={(event) => onClick(event.currentTarget)}>
        {label}
      </Button>
      <div className="self-center text-sm text-slate-600 dark:text-slate-300">
        <p>{detail}</p>
        {reason && <p id={reasonId} className="mt-0.5 font-medium">{reason}</p>}
      </div>
    </li>
  );
}

export function SecurityConfirmation({
  review,
  busy,
  onCancel,
  onConfirm,
}: {
  review: SecurityReview;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (submit: () => Promise<void>) => Promise<void>;
}) {
  const tx = useTx();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => heading.current?.focus(), []);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const form = event.currentTarget;
    const fields = new FormData(form);
    const reason = String(fields.get("reason") ?? "").trim();
    function invalid(field: string, message: string) {
      setError(message);
      (form.elements.namedItem(field) as HTMLElement | null)?.focus();
    }

    if (!reason || reason.length > 500) {
      invalid("reason", "Enter a reason of 1–500 characters before confirming.");
      return;
    }
    try {
      if (review.type === "suspension") {
        const value = String(fields.get("endsAt") ?? "");
        const end = new Date(`${value}Z`);
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(end.getTime()) ||
            end.toISOString().slice(0, 16) !== value || end.getTime() <= Date.now()) {
          invalid("endsAt", "Set a valid suspension end time in the future (UTC).");
          return;
        }
        await onConfirm(() => review.submit(reason, end.toISOString()));
      } else if (review.type === "restriction") {
        const scopeId = fields.get("scopeId");
        if (typeof scopeId !== "string" || !scopeId || !review.scopes.some((scope) => scope.id === scopeId)) {
          invalid("scopeId", "Select an access scope before confirming.");
          return;
        }
        await onConfirm(() => review.submit(reason, scopeId));
      } else {
        await onConfirm(() => review.submit(reason));
      }
    } catch {
      setError("The server did not confirm this change. Check the current state before trying again.");
    }
  }

  return (
    <form aria-labelledby={`${id}-title`} noValidate onSubmit={(event) => void confirm(event)} className="mt-4 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
      <h3 ref={heading} tabIndex={-1} id={`${id}-title`} className="font-semibold text-slate-950 dark:text-slate-50">{tx("Confirm:")}{" "}{review.label}
      </h3>
      <p className="wrap-break-word text-sm text-slate-700 dark:text-slate-200"><strong>{tx("Target:")}</strong> {review.target}</p>
      <p className="max-w-[68ch] text-sm text-slate-600 dark:text-slate-300">{review.detail}</p>
      <fieldset disabled={busy} className="space-y-3">
        <legend className="sr-only">{tx("Confirmation details")}</legend>
        {review.type === "suspension" && (
          <label className="grid max-w-sm gap-1 text-sm font-medium">{tx("Suspension ends (UTC)")}<input type="datetime-local" name="endsAt" step={60} required className={adminFieldClass} />
          </label>
        )}
        {review.type === "restriction" && (
          <label className="grid max-w-sm gap-1 text-sm font-medium">{tx("Access scope")}<select name="scopeId" defaultValue="" required className={adminFieldClass}>
              <option value="" disabled>{tx("Choose a scope")}</option>
              {review.scopes.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        )}
        <label className="grid max-w-xl gap-1 text-sm font-medium">{tx("Reason")}<textarea name="reason" rows={2} maxLength={500} required aria-describedby={`${id}-reason-hint`} className={adminFieldClass} />
        </label>
        <p id={`${id}-reason-hint`} className="text-sm text-slate-600 dark:text-slate-300">{tx("Do not include passwords or tokens.")}</p>
        {error && <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">{error}</p>}
      </fieldset>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button variant="danger" type="submit" loading={busy}>{busy ? tx("Submitting…") : `Confirm ${review.label}`}</Button>
        <Button variant="outline" disabled={busy} onClick={onCancel}>{tx("Cancel")}</Button>
      </div>
    </form>
  );
}

function readMinutes(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const minutes = Number(value);
  return Number.isSafeInteger(minutes) && minutes >= 1 ? minutes : null;
}

export function ExpirationPolicyForm({
  feed,
  connected,
  busy,
  onEdit,
  onReview,
}: {
  feed: AdminFeed<SessionExpirationPolicy>;
  connected: boolean;
  busy: boolean;
  onEdit: () => void;
  onReview: (policy: SessionExpirationPolicy, current: SessionExpirationPolicy, opener: HTMLButtonElement | null) => void;
}) {
  const tx = useTx();
  const button = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<string | null>(null);
  const policy = feed.status === "ready" ? feed.data : undefined;
  const blocked = feed.status === "loading" ? "Loading the current policy…"
    : feed.status === "error" ? "Could not load the current session expiration policy."
    : !policy ? "Session expiration policy is not connected."
    : !connected ? "Updating the session expiration policy is not connected."
    : undefined;

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || blocked || busy) return;
    const values = new FormData(event.currentTarget);
    const idleMinutes = readMinutes(values.get("idleMinutes"));
    const maximumMinutes = readMinutes(values.get("maximumMinutes"));
    if (idleMinutes === null || maximumMinutes === null || idleMinutes > maximumMinutes) {
      setError("Enter positive whole minutes. The maximum must be at least the idle limit.");
      return;
    }
    setError(null);
    onReview({ idleMinutes, maximumMinutes }, policy, button.current);
  }

  return (
    <form aria-labelledby="expiration-policy-title" noValidate className="mt-5 space-y-2" onSubmit={review}>
      <h3 id="expiration-policy-title" className="font-semibold text-slate-950 dark:text-slate-50">{tx("Session Expiration Policy")}</h3>
      <p className="text-sm text-slate-600 dark:text-slate-300">{tx("Limits apply platform-wide. Idle time measures inactivity; maximum duration is measured from sign-in.")}</p>
      {policy && <p className="text-sm tabular-nums">{tx("Current policy:")}{" "}{policy.idleMinutes}{" "}{tx("minutes idle;")}{" "}{policy.maximumMinutes}{" "}{tx("minutes maximum.")}</p>}
      {blocked && <p id="expiration-policy-availability" className="text-sm font-medium text-slate-600 dark:text-slate-300">{blocked}</p>}
      <fieldset
        disabled={Boolean(blocked) || busy}
        key={policy ? `${policy.idleMinutes}:${policy.maximumMinutes}` : "unavailable"}
        className="grid max-w-xl gap-3 sm:grid-cols-2"
        onChange={() => {
          setError(null);
          onEdit();
        }}
      >
        <legend className="sr-only">{tx("Expiration limits in minutes")}</legend>
        <label className="grid gap-1 text-sm font-medium">{tx("Idle limit (minutes)")}<input name="idleMinutes" type="number" min={1} step={1} required defaultValue={policy?.idleMinutes} className={adminFieldClass} />
        </label>
        <label className="grid gap-1 text-sm font-medium">{tx("Maximum duration (minutes)")}<input name="maximumMinutes" type="number" min={1} step={1} required defaultValue={policy?.maximumMinutes} className={adminFieldClass} />
        </label>
        {error && <p role="alert" className="text-sm font-medium text-rose-700 sm:col-span-2 dark:text-rose-300">{error}</p>}
        <button
          ref={button}
          type="submit"
          className={`${adminControlClass} justify-self-start sm:col-span-2`}
          aria-describedby={blocked ? "expiration-policy-availability" : undefined}
        >{tx("Review Expiration Policy")}</button>
      </fieldset>
    </form>
  );
}
