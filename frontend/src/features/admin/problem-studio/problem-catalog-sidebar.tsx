"use client";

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
  return (
    <aside className="space-y-3 lg:col-span-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Catalog ({filteredProblems.length}/{problemsCount})
        </h2>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label htmlFor="problem-filter-status" className="sr-only">
          Filter by status
        </label>
        <select
          id="problem-filter-status"
          name="statusFilter"
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => onChangeStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
        >
          <option value="all">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="validated">Validated</option>
          <option value="in_review">In Review</option>
          <option value="approved">Approved</option>
          <option value="published">Published</option>
          <option value="archived">Archived</option>
        </select>
        <label htmlFor="problem-filter-difficulty" className="sr-only">
          Filter by difficulty
        </label>
        <select
          id="problem-filter-difficulty"
          name="difficultyFilter"
          aria-label="Filter by difficulty"
          value={difficultyFilter}
          onChange={(e) => onChangeDifficultyFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
        >
          <option value="all">All Levels</option>
          <option value="beginner">Beginner</option>
          <option value="basic">Basic</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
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
