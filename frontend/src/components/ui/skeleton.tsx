import type { HTMLAttributes } from "react";

interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  className?: string;
}

export function Skeleton({ className = "", ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={`tf-skeleton rounded-xl ${className}`.trim()}
      {...props}
    />
  );
}

export function CardListSkeleton({
  count = 4,
  label = "Loading items...",
}: {
  count?: number;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="grid gap-4 md:grid-cols-2"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-24 rounded-md" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="mt-3 h-6 w-3/4 rounded-md" />
          <Skeleton className="mt-2.5 h-4 w-full rounded-md" />
          <Skeleton className="mt-1.5 h-4 w-2/3 rounded-md" />
          <div className="mt-4 flex items-center gap-2">
            <Skeleton className="h-6 w-16 rounded-full" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardCardsSkeleton({
  label = "Loading dashboard...",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="space-y-4"
    >
      <span className="sr-only">{label}</span>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <Skeleton className="h-3.5 w-24 rounded-md" />
            <Skeleton className="mt-3 h-7 w-16 rounded-md" />
            <Skeleton className="mt-2 h-3 w-32 rounded-md" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[1, 2].map((i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <Skeleton className="h-4 w-36 rounded-md" />
            <Skeleton className="mt-3 h-5 w-2/3 rounded-md" />
            <Skeleton className="mt-2 h-3.5 w-full rounded-md" />
            <Skeleton className="mt-4 h-10 w-36 rounded-xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProfileSkeleton({
  label = "Loading your profile…",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"
    >
      <span className="sr-only">{label}</span>
      <div className="flex items-center gap-4">
        <Skeleton className="h-14 w-14 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-5 w-48 rounded-md" />
          <Skeleton className="h-3.5 w-64 max-w-full rounded-md" />
        </div>
      </div>
      <div className="grid gap-4 pt-2 sm:grid-cols-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3.5 w-24 rounded-md" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}
