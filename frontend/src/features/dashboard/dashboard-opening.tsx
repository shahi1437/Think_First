import Link from "next/link";
import { DashboardCardsSkeleton } from "@/components/ui/skeleton";
import { DashboardSectionState } from "./dashboard-section-state";

interface DashboardOpeningProps {
  title: string;
  label: string;
  links: ReadonlyArray<{ href: string; label: string }>;
  failed?: boolean;
}

export function DashboardOpening({ title, label, links, failed }: DashboardOpeningProps) {
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-950 sm:p-7">
      <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-100 sm:text-3xl">
        {title}
      </h1>
      <div className="flex flex-wrap gap-2">
        {links.map(({ href, label: linkLabel }) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-900"
          >
            {linkLabel}
          </Link>
        ))}
      </div>
      <DashboardSectionState label={label} failed={failed} />
      {!failed ? <DashboardCardsSkeleton label={`Loading ${label}...`} /> : null}
    </section>
  );
}
