import { useTx } from "@/i18n/staff-phrases";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  adminFieldClass,
  AdminFeedMessage,
  type AdminFeed,
} from "@/features/admin/admin-console";
import { fetchAdminUsers } from "@/lib/api-client";
import type { AdminUserSummary } from "@/types/admin";
import type { SecurityActionHandlers, SecurityEvent } from "./security-contract";
import { SecurityEventFeed } from "./security-monitoring";

export type SecurityAccount = Pick<AdminUserSummary, "id" | "email" | "full_name">;
const LOOKUP_LIMIT = 10;
const QUERY_MAX_LENGTH = 120;

export function AccountLookup({
  accessToken,
  selected,
  disabled,
  onSelect,
}: {
  accessToken?: string;
  selected: SecurityAccount | null;
  disabled: boolean;
  onSelect: (account: SecurityAccount | null) => void;
}) {
  const tx = useTx();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<AdminFeed<{ accounts: SecurityAccount[]; total: number }> | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = query.trim();
    if (!accessToken || disabled || !q || q.length > QUERY_MAX_LENGTH) return;
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    onSelect(null);
    setResult({ status: "loading" });
    try {
      const { items, total } = await fetchAdminUsers(accessToken, { q, limit: LOOKUP_LIMIT, signal: request.signal });
      if (request.signal.aborted) return;
      setResult({ status: "ready", data: { accounts: items.map(({ id, email, full_name }) => ({ id, email, full_name })), total } });
    } catch {
      if (!request.signal.aborted) setResult({ status: "error" });
    }
  }

  return (
    <div className="space-y-3">
      <form aria-label={tx("Account lookup")} onSubmit={(event) => void search(event)} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="grid min-w-0 gap-1 text-sm font-medium sm:w-full sm:max-w-sm">{tx("Find a user by name or email")}<input
            type="search"
            value={query}
            autoComplete="off"
            maxLength={QUERY_MAX_LENGTH}
            disabled={disabled || !accessToken}
            onChange={(event) => {
              requestRef.current?.abort();
              setQuery(event.target.value);
              setResult(null);
              onSelect(null);
            }}
            className={adminFieldClass}
          />
        </label>
        <Button type="submit" variant="secondary" className="self-start sm:self-end" disabled={disabled || !accessToken || !query.trim()} loading={result?.status === "loading"}>
          {result?.status === "loading" ? tx("Searching…") : tx("Search Accounts")}
        </Button>
      </form>
      {!accessToken || (result && (result.status !== "ready" || !result.data.accounts.length)) ? (
        <AdminFeedMessage
          status={!accessToken ? "not-connected" : result?.status === "ready" ? "empty" : result?.status ?? "empty"}
          notConnected="The admin user directory is unavailable."
          empty="No matching accounts were returned. Try a different name or email."
          error="Could not search the user directory. Try again."
          loading="Searching the admin user directory…"
        />
      ) : null}
      {result?.status === "ready" && result.data.accounts.length > 0 && (
        <div className="space-y-1">
          <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{tx("Showing")}{" "}{result.data.accounts.length}{" "}{tx("of")}{" "}{result.data.total}{" "}{tx("matching accounts. Select the intended account.")}</p>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {result.data.accounts.map((account) => (
              <li key={account.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 text-sm">
                <div className="min-w-0 wrap-break-word">
                  <p className="font-medium">{account.full_name || account.email}</p>
                  {account.full_name && <p>{account.email}</p>}
                  <p className="text-slate-600 dark:text-slate-300">{tx("Account ID:")}{" "}{account.id}</p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Select account ${account.email}`}
                  aria-pressed={account.id === selected?.id}
                  disabled={disabled}
                  onClick={() => onSelect(account)}
                >
                  {account.id === selected?.id ? tx("Selected") : tx("Select account")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function AccountHistory({
  account,
  load,
  busy,
}: {
  account: SecurityAccount | null;
  load?: SecurityActionHandlers["reviewSecurityHistory"];
  busy: boolean;
}) {
  const tx = useTx();
  const [feed, setFeed] = useState<AdminFeed<readonly SecurityEvent[]> | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);
  const reason = !load ? "Account security history is not connected." : !account ? "Select an account to review its history." : undefined;

  async function review() {
    if (!account || !load || busy || feed?.status === "loading") return;
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setFeed({ status: "loading" });
    try {
      const data = await load(account.id, request.signal);
      if (!request.signal.aborted) setFeed({ status: "ready", data });
    } catch {
      if (!request.signal.aborted) setFeed({ status: "error" });
    }
  }

  return (
    <div className="mt-4 space-y-2">
      <Button variant="outline" disabled={Boolean(reason) || busy} loading={feed?.status === "loading"} aria-describedby={reason ? "account-history-availability" : undefined} onClick={() => void review()}>{tx("Review Security History")}</Button>
      {reason && <p id="account-history-availability" className="text-sm font-medium text-slate-600 dark:text-slate-300">{reason}</p>}
      {account && load && feed && (
        <div className="text-slate-600 dark:text-slate-300">
          <h3 className="wrap-break-word text-sm font-semibold text-slate-950 dark:text-slate-50">{tx("Security history for")}{" "}{account.email}</h3>
          <SecurityEventFeed feed={feed} notConnected="Account security history is not connected." empty="No records were returned for this account." />
        </div>
      )}
    </div>
  );
}
