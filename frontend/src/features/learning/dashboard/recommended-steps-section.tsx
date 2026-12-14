"use client";

import { ArrowRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { LearningDashboardView } from "@/types/learning";

interface RecommendedStepsSectionProps {
  recommendations: LearningDashboardView["recommendations"];
  lessonsTotal: number;
  isBn: boolean;
}

export function RecommendedStepsSection({
  recommendations,
  lessonsTotal,
  isBn,
}: RecommendedStepsSectionProps) {
  return (
    <section
      aria-label="Recommended next steps"
      className="space-y-4 rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-5 w-5 text-indigo-600" aria-hidden="true" />
          <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            {isBn
              ? "তোমার পরবর্তী প্রস্তাবিত ধাপ (Recommended Next)"
              : "Recommended Next Steps"}
          </h2>
        </div>
        <Link
          href="/student/lessons"
          className="text-sm font-semibold text-indigo-700 hover:underline"
        >
          {isBn
            ? `সব ${lessonsTotal}টি লেসন দেখো →`
            : `Browse all ${lessonsTotal} lessons →`}
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {recommendations.map((rec) => (
          <article
            key={`${rec.recommendation_type}-${rec.target_id}`}
            className="tf-card-interactive flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-5 hover:border-indigo-300 hover:bg-white hover:shadow-md"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge
                  variant={
                    rec.recommendation_type === "diagnostic_assessment"
                      ? "amber"
                      : rec.recommendation_type === "transfer_challenge"
                        ? "emerald"
                        : "indigo"
                  }
                >
                  <span className="capitalize">
                    {rec.recommendation_type.replaceAll("_", " ")}
                  </span>
                </Badge>
                <span className="text-xs font-medium text-slate-500">
                  Priority #{rec.priority}
                </span>
              </div>
              <h3 className="mt-2.5 text-lg font-bold text-slate-900">
                {rec.title}
              </h3>
              <p className="mt-1.5 text-base leading-relaxed text-slate-700">
                {isBn ? rec.reason_bn : rec.reason_en}
              </p>
              {rec.evidence_factors.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {rec.evidence_factors.map((f) => (
                    <code
                      key={f}
                      className="rounded-md bg-white px-2 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200"
                    >
                      {f}
                    </code>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="mt-4 pt-2">
              <Link
                href={rec.href}
                className="tf-btn-press inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0b1221] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 sm:text-[15px]"
              >
                <span>{isBn ? "শুরু করো" : "Open Next Step"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
