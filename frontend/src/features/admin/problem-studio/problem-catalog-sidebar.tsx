"use client";

import { useTx } from "@/i18n/staff-phrases";
import { Badge } from "@/components/ui/badge";
import { statusVariant } from "@/features/admin/problem-studio/types";
import type { AdminProblemListItem } from "@/types/problems";

interface ProblemCatalogSidebarProps {
  problemsCount: number;
  filteredProblems: AdminProblemListItem[];
  selectedId: string | null;
  statusFilter: string;
  difficultyFilter: string;
  onChangeStatusFilter: (value: string) => void;
  onChangeDifficultyFilter: (value: string) => void;
  onSelectProblem: (problemId: string) => void;
}

export function ProblemCatalogSidebar({
  problemsCount,
  filteredProblems,
  selectedId,
  statusFilter,
  difficultyFilter,
  onChangeStatusFilter,
  onChangeDifficultyFilter,
  onSelectProblem,
}: ProblemCatalogSidebarProps) {
  const tx = useTx();
  return (
    <aside className="space-y-3 lg:col-span-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">{tx("Catalog (")}{filteredProblems.length}/{problemsCount})
        </h2>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label htmlFor="problem-filter-status" className="sr-only">{tx("Filter by status")}</label>
        <select
          id="problem-filter-status"
          name="statusFilter"
          aria-label={tx("Filter by status")}
          value={statusFilter}
          onChange={(e) => onChangeStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
        >
          <option value="all">{tx("All Statuses")}</option>
          <option value="draft">{tx("Draft")}</option>
          <option value="validated">{tx("Validated")}</option>
          <option value="in_review">{tx("In Review")}</option>
          <option value="approved">{tx("Approved")}</option>
          <option value="published">{tx("Published")}</option>
          <option value="archived">{tx("Archived")}</option>
        </select>
        <label htmlFor="problem-filter-difficulty" className="sr-only">{tx("Filter by difficulty")}</label>
        <select
          id="problem-filter-difficulty"
          name="difficultyFilter"
          aria-label={tx("Filter by difficulty")}
          value={difficultyFilter}
          onChange={(e) => onChangeDifficultyFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
        >
          <option value="all">{tx("All Levels")}</option>
          <option value="beginner">{tx("Beginner")}</option>
          <option value="basic">{tx("Basic")}</option>
          <option value="intermediate">{tx("Intermediate")}</option>
          <option value="advanced">{tx("Advanced")}</option>
        </select>
      </div>
      <div className="max-h-[720px] space-y-2 overflow-y-auto pr-1">
        {filteredProblems.map((item) => (
          <button
            key={item.problem_id}
            type="button"
            onClick={() => onSelectProblem(item.problem_id)}
            className={`w-full rounded-xl border p-3.5 text-left transition ${
              selectedId === item.problem_id
                ? "border-indigo-500 bg-indigo-50/50"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={statusVariant[item.status]}>
                  <span className="capitalize">{item.status}</span>
                </Badge>
                <Badge variant="neutral">{item.difficulty}</Badge>
              </div>
              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                v{item.latest_version_number}
              </span>
            </div>
            <p className="mt-2 text-sm font-semibold text-slate-900">
              {item.title}
            </p>
            <p className="mt-0.5 font-mono text-xs text-slate-500">
              {item.slug} · {item.mode}
            </p>
          </button>
        ))}
      </div>
    </aside>
  );
}
