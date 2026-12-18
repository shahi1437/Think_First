import { useTx } from "@/i18n/staff-phrases";
import { AlertTriangle, Info, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

export const NOT_CONNECTED = { status: "not-connected" } as const;

export type AdminFeed<T> =
  | { status: "ready"; data: T }
  | { status: "loading" }
  | { status: "error" }
  | typeof NOT_CONNECTED;

export const adminControlClass =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-500 dark:hover:bg-slate-800";

export const adminFieldClass =
  "min-h-10 min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400";

export function AdminConsoleHeader({
  title,
  description,
  sections,
  action,
}: {
  title: string;
  description: string;
  sections: readonly { id: string; label: string }[];
  action?: ReactNode;
}) {
  const tx = useTx();
  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-balance text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-slate-50">
            {title}
          </h1>
          <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {description}
          </p>
        </div>
        {action}
      </div>
      <nav aria-label={tx("On this page")} className="border-b border-slate-200 dark:border-slate-800">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 pb-1">
          {sections.map(({ id, label }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="inline-flex min-h-10 items-center rounded-sm text-sm font-semibold text-indigo-700 underline-offset-4 hover:underline dark:text-indigo-300"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

export function AdminConsoleSection({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-heading`} className="text-lg font-semibold text-slate-950 dark:text-slate-50">
            {title}
          </h2>
          {description && (
            <p className="mt-1 max-w-[68ch] text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {description}
            </p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function AdminFeedMessage({
  status,
  notConnected,
  empty = "No records were returned.",
  error = "Could not load this data. Try again later.",
  loading = "Loading…",
}: {
  status: Exclude<AdminFeed<unknown>["status"], "ready"> | "empty";
  notConnected: string;
  empty?: string;
  error?: string;
  loading?: string;
}) {
  const tx = useTx();
  const Icon = status === "loading" ? Loader2 : status === "error" ? AlertTriangle : Info;
  const message = { "not-connected": notConnected, empty, error, loading }[status];

  return (
    <div
      role={status === "error" ? "alert" : "status"}
      className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
    >
      <Icon
        aria-hidden="true"
        className={`mt-0.5 size-4 shrink-0 ${status === "loading" ? "motion-safe:animate-spin" : ""}`}
      />
      <p>
        {status === "not-connected" && <strong className="font-semibold">{tx("Not connected.")}{" "}</strong>}
        {message}
      </p>
    </div>
  );
}
