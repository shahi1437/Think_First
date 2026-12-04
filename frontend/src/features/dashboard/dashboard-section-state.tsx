"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function DashboardSectionState({ label, failed = false }: { label: string; failed?: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const loading = !failed || isPending;

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
      {loading ? (
        <p role="status">Loading {label}…</p>
      ) : (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
          <p>Could not load {label}.</p>
          <button
            type="button"
            onClick={() => startTransition(() => router.refresh())}
            className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
}
