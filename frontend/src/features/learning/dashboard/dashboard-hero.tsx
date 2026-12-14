"use client";

import { ArrowRight, ClipboardCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import type {
  LearningDashboardView,
  StudentTrackStatus,
} from "@/types/learning";

interface DashboardHeroProps {
  studentName: string;
  activeLanguageLabel: string;
  lang: "en" | "bn";
  onChangeLang: (lang: "en" | "bn") => void;
  dashboard: LearningDashboardView;
  trackStatus: StudentTrackStatus;
  lessonPct: number;
  observedSkills: number;
  verifiedSkills: number;
}

export function DashboardHero({
  studentName,
  activeLanguageLabel,
  lang,
  onChangeLang,
  dashboard,
  trackStatus,
  lessonPct,
  observedSkills,
  verifiedSkills,
}: DashboardHeroProps) {
  const isBn = lang === "bn";
  const journey = dashboard.journey ?? null;
  const primaryAction = journey?.primary_action ?? null;
  const resumeActivity =
    journey?.resume_activity &&
    primaryAction &&
    journey.resume_activity.href !== primaryAction.href
      ? journey.resume_activity
      : null;
  const fallbackRec = dashboard.recommendations[0] ?? null;
  const continueHref =
    primaryAction?.href ?? fallbackRec?.href ?? "/student/lessons";
  const continueTitle = primaryAction
    ? isBn
      ? primaryAction.title_bn
      : primaryAction.title_en
    : (fallbackRec?.title ?? `Continue ${activeLanguageLabel} Learning`);
  const continueReason = primaryAction
    ? isBn
      ? primaryAction.reason_bn
      : primaryAction.reason_en
    : fallbackRec
      ? isBn
        ? fallbackRec.reason_bn
        : fallbackRec.reason_en
      : `Continue your structured ${activeLanguageLabel} learning track.`;
  const continueCtaLabel = primaryAction
    ? isBn
      ? primaryAction.cta_label_bn
      : primaryAction.cta_label_en
    : isBn
      ? "শেখা চালিয়ে যাও"
      : "Continue Learning";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-7">
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
              {isBn
                ? "অ্যাডাপ্টিভ লার্নিং ড্যাশবোর্ড"
                : "Student Learning Workspace"}{" "}
              · {activeLanguageLabel}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
              {isBn ? `স্বাগতম, ${studentName}` : `Welcome back, ${studentName}`}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-[15px]">
              {isBn
                ? "তোমার ডায়াগনস্টিক ফলাফল, লেসন অগ্রগতি, বাস্তব কোড অনুশীলন এবং Skill Graph অনুযায়ী পরবর্তী সেরা ধাপ নির্ধারিত হয়েছে।"
                : "Your next step is computed directly from real code execution, lesson progress, class deadlines, and your Skill Graph."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Dashboard language"
              className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-xs"
            >
              <button
                type="button"
                onClick={() => onChangeLang("en")}
                aria-pressed={lang === "en"}
                className={`rounded-md px-2.5 py-1.5 font-semibold transition-colors ${
                  lang === "en"
                    ? "bg-[#0b1221] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => onChangeLang("bn")}
                aria-pressed={lang === "bn"}
                className={`rounded-md px-2.5 py-1.5 font-semibold transition-colors ${
                  lang === "bn"
                    ? "bg-[#0b1221] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                বাংলা
              </button>
            </div>

            <Link
              href="/student/diagnostic"
              className="tf-btn-press inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-slate-400 hover:bg-slate-50"
            >
              <ClipboardCheck
                className="h-4 w-4 text-teal-700"
                aria-hidden="true"
              />
              <span>
                {trackStatus.diagnostic_completed
                  ? isBn
                    ? "নতুন ডায়াগনস্টিক"
                    : "Retake Diagnostic"
                  : isBn
                    ? "৮-ডোমেইন ডায়াগনস্টিক শুরু করো"
                    : "Start 8-Domain Diagnostic"}
              </span>
            </Link>
          </div>
        </div>

        {/* Primary Authoritative Action: CONTINUE LEARNING */}
        <div
          data-testid="continue-learning-card"
          className={`rounded-xl border p-5 sm:p-6 ${
            primaryAction?.urgency === "urgent"
              ? "border-amber-300 bg-amber-50/70"
              : "border-slate-800 bg-[#0b1221] text-white"
          }`}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold ${
                    primaryAction?.urgency === "urgent"
                      ? "bg-amber-600 text-white"
                      : "border border-blue-400/30 bg-blue-500/15 text-blue-300"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {primaryAction?.urgency === "urgent"
                      ? isBn
                        ? "জরুরি পরবর্তী ধাপ · Continue Learning"
                        : "Priority Deadline · Continue Learning"
                      : isBn
                        ? "এখন কী শিখবে? · Continue Learning"
                        : "Recommended Next · Continue Learning"}
                  </span>
                </span>
                {primaryAction?.estimated_minutes ? (
                  <span
                    className={`text-xs font-medium tabular-nums ${
                      primaryAction.urgency === "urgent"
                        ? "text-amber-900"
                        : "text-slate-300"
                    }`}
                  >
                    ~{primaryAction.estimated_minutes} min
                  </span>
                ) : null}
              </div>
              <h2
                className={`text-lg font-bold sm:text-xl ${
                  primaryAction?.urgency === "urgent"
                    ? "text-slate-950"
                    : "text-white"
                }`}
              >
                {continueTitle}
              </h2>
              <p
                className={`max-w-2xl text-sm leading-relaxed ${
                  primaryAction?.urgency === "urgent"
                    ? "text-slate-700"
                    : "text-slate-300"
                }`}
              >
                {continueReason}
              </p>
              {primaryAction && primaryAction.evidence_factors.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {primaryAction.evidence_factors.map((factor) => (
                    <code
                      key={factor}
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        primaryAction.urgency === "urgent"
                          ? "border border-amber-200 bg-white text-amber-900"
                          : "border border-slate-700 bg-slate-900 text-teal-200"
                      }`}
                    >
                      {factor}
                    </code>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Link
                href={continueHref}
                data-testid="continue-learning-cta"
                className={`tf-btn-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors ${
                  primaryAction?.urgency === "urgent"
                    ? "bg-amber-700 text-white hover:bg-amber-800"
                    : "bg-blue-600 text-white hover:bg-blue-500"
                }`}
              >
                <span>{continueCtaLabel}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {journey &&
          (journey.journey_stage === "foundation_lessons" ||
            journey.journey_stage === "readiness_check") ? (
            <div
              className={`mt-4 border-t pt-4 ${
                primaryAction?.urgency === "urgent"
                  ? "border-amber-200"
                  : "border-slate-800"
              }`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 text-xs font-medium tabular-nums ${
                  primaryAction?.urgency === "urgent"
                    ? "text-amber-900"
                    : "text-slate-300"
                }`}
              >
                <span>
                  {isBn
                    ? `নতুনদের ফাউন্ডেশন ধাপ: ${journey.foundation_lessons_completed}/${journey.foundation_lessons_target} প্রাথমিক লেসন → সংক্ষিপ্ত প্রস্তুতি যাচাই`
                    : `Beginner Foundation Path: ${journey.foundation_lessons_completed}/${journey.foundation_lessons_target} intro lessons → Short Readiness Check`}
                </span>
                <span
                  className={
                    primaryAction?.urgency === "urgent"
                      ? "font-semibold text-amber-800"
                      : "font-semibold text-teal-300"
                  }
                >
                  {journey.readiness_check_unlocked
                    ? isBn
                      ? "প্রস্তুতি যাচাই আনলকড ✓"
                      : "Readiness Check Unlocked ✓"
                    : isBn
                      ? "ধাপে ধাপে এগোও"
                      : "Step-by-step gentle start"}
                </span>
              </div>
              <div
                className={`mt-2 h-1.5 w-full overflow-hidden rounded-full ${
                  primaryAction?.urgency === "urgent"
                    ? "bg-amber-200"
                    : "bg-slate-800"
                }`}
              >
                <div
                  className="tf-progress-fill h-full rounded-full bg-teal-400"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (journey.foundation_lessons_completed /
                          Math.max(journey.foundation_lessons_target, 1)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          {resumeActivity ? (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${
                primaryAction?.urgency === "urgent"
                  ? "border-amber-200 bg-white"
                  : "border-slate-800 bg-slate-900/80"
              }`}
            >
              <div>
                <p
                  className={`text-xs font-medium ${
                    primaryAction?.urgency === "urgent"
                      ? "text-slate-500"
                      : "text-teal-300"
                  }`}
                >
                  {isBn ? "আগের অসমাপ্ত কাজ চালিয়ে যাও" : "Resume Last Activity"}
                </p>
                <p
                  className={`text-sm font-semibold ${
                    primaryAction?.urgency === "urgent"
                      ? "text-slate-900"
                      : "text-white"
                  }`}
                >
                  {isBn ? resumeActivity.title_bn : resumeActivity.title_en}
                </p>
              </div>
              <Link
                href={resumeActivity.href}
                data-testid="resume-activity-cta"
                className={`tf-btn-press inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  primaryAction?.urgency === "urgent"
                    ? "border-slate-300 bg-slate-50 text-slate-900 hover:bg-slate-100"
                    : "border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700"
                }`}
              >
                <span>
                  {isBn
                    ? resumeActivity.cta_label_bn
                    : resumeActivity.cta_label_en}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>

        {/* Factual Evidence Counters (Zero Fabricated Percentages) */}
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <p className="text-xs font-medium text-slate-500">Active Track</p>
            <p className="mt-1 text-base font-bold capitalize text-teal-800">
              {trackStatus.selected_track_slug.replaceAll("_", " ")}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {trackStatus.recommendation_source === "diagnostic_evidence"
                ? "Backed by diagnostic evidence"
                : "Initial onboarding selection"}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <p className="text-xs font-medium text-slate-500">
              Guided Lessons Passed
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-950 tabular-nums">
              {dashboard.lessons_completed} / {dashboard.lessons_total}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="tf-progress-fill h-full rounded-full bg-teal-600"
                style={{ width: `${lessonPct}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              Requires exercise verification
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <p className="text-xs font-medium text-slate-500">
              Diagnostics Completed
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-950 tabular-nums">
              {dashboard.diagnostic_sessions_completed}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Across {activeLanguageLabel} skill domains
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#f7f8fa] p-4">
            <p className="text-xs font-medium text-slate-500">
              Skill Nodes Observed
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-950 tabular-nums">
              {observedSkills} / {dashboard.skill_graph.nodes.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {verifiedSkills} independently verified
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
