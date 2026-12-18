"use client";

import { ArrowRight, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { Firefly, LanternString } from "@/components/firefly/firefly";
import { isFeatureEnabled } from "@/lib/feature-flags";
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

  const inFoundation =
    journey !== null &&
    (journey.journey_stage === "foundation_lessons" ||
      journey.journey_stage === "readiness_check");
  // One lantern per intro lesson at first; later each lantern is a share of the course.
  const lanternTotal = inFoundation
    ? Math.max(journey.foundation_lessons_target, 1)
    : Math.min(Math.max(dashboard.lessons_total, 1), 8);
  const lanternLit = inFoundation
    ? journey.foundation_lessons_completed
    : Math.floor(
        (dashboard.lessons_completed / Math.max(dashboard.lessons_total, 1)) *
          lanternTotal,
      );
  const urgent = primaryAction?.urgency === "urgent";
  const counter = "rounded-2xl p-4";

  return (
    <section className="space-y-3">
      <div
        data-testid="continue-learning-card"
        className="relative -mx-4 -mt-6 overflow-hidden bg-[#17153b] px-4 pb-6 pt-5 text-white sm:mx-0 sm:mt-0 sm:rounded-3xl sm:px-7 sm:py-7"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 800 160"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 h-36 w-full"
        >
          <path d="M0 70q160-70 380-20t420-34v144H0z" fill="#272363" />
          <path d="M0 116q220-58 440-16t360-22v82H0z" fill="#312c79" />
        </svg>

        <div className="relative">
          <div className="flex items-center justify-between gap-3">
            <h1 className="min-w-0 truncate text-base font-semibold text-[#e4e2ff]">
              {isBn ? `স্বাগতম, ${studentName}` : `Welcome back, ${studentName}`}
            </h1>
            <div
              role="group"
              aria-label="Dashboard language"
              className="inline-flex shrink-0 rounded-full bg-[#2d2970] p-1 text-xs"
            >
              {(["bn", "en"] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onChangeLang(code)}
                  aria-pressed={lang === code}
                  className={`min-h-9 rounded-full px-3 font-semibold transition-colors ${
                    lang === code ? "bg-[#ffd84d] text-[#17153b]" : "text-[#e4e2ff]"
                  }`}
                >
                  {code === "bn" ? "বাংলা" : "English"}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-5 text-sm font-medium text-[#ffd84d]">
            {urgent
              ? isBn
                ? "আগে এটা করো, সময় কম"
                : "Do this first, time is short"
              : isBn
                ? "এখন এটা করো"
                : "Your next step"}
            {primaryAction?.estimated_minutes
              ? isBn
                ? ` · ${primaryAction.estimated_minutes} মিনিট`
                : ` · ${primaryAction.estimated_minutes} min`
              : null}
          </p>
          <h2 className="mt-1 max-w-2xl text-2xl font-bold leading-snug text-white sm:text-3xl">
            {continueTitle}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#d5d2f5]">
            {continueReason}
          </p>

          <div className="mt-4">
            <LanternString
              lit={lanternLit}
              total={lanternTotal}
              label={
                isBn
                  ? `${lanternTotal}টির মধ্যে ${lanternLit}টি আলো জ্বলেছে`
                  : `${lanternLit} of ${lanternTotal} lanterns lit`
              }
            />
          </div>

          <div className="mt-1 flex items-end justify-between gap-3">
            <div className="min-w-0">
              {inFoundation ? (
                <p className="text-sm text-white">
                  {isBn
                    ? `শুরুর লেসন: ${journey.foundation_lessons_completed}/${journey.foundation_lessons_target} শেষ, তারপর ছোট যাচাই`
                    : `Beginner Foundation Path: ${journey.foundation_lessons_completed}/${journey.foundation_lessons_target} intro lessons, then a Quick Check`}
                  {journey.readiness_check_unlocked ? (
                    <span className="mt-0.5 block font-semibold text-[#ffd84d]">
                      {isBn ? "ছোট যাচাই খুলেছে ✓" : "Quick Check Unlocked ✓"}
                    </span>
                  ) : null}
                </p>
              ) : null}
              <Link
                href={continueHref}
                data-testid="continue-learning-cta"
                className="tf-btn-press mt-3 inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-[#ffd84d] px-6 py-2.5 text-base font-bold text-[#17153b] hover:bg-[#ffe27a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span>{continueCtaLabel}</span>
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Link>
            </div>
            {isFeatureEnabled("FF_MASCOT") ? (
              <Firefly mood="think" size={112} className="-mb-2 hidden min-[340px]:block" />
            ) : null}
          </div>

          {resumeActivity ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#221f55] px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#d5d2f5]">
                  {isBn ? "আগে যেটা শুরু করেছিলে" : "Resume Last Activity"}
                </p>
                <p className="text-sm font-semibold text-white">
                  {isBn ? resumeActivity.title_bn : resumeActivity.title_en}
                </p>
              </div>
              <Link
                href={resumeActivity.href}
                data-testid="resume-activity-cta"
                className="tf-btn-press inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#ffffff] px-4 py-2 text-sm font-semibold text-[#17153b]"
              >
                <span>
                  {isBn
                    ? resumeActivity.cta_label_bn
                    : resumeActivity.cta_label_en}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className={`${counter} bg-[#e6e5ff] text-[#37309c]`}>
          <p className="text-2xl font-bold tabular-nums">
            {dashboard.lessons_completed} / {dashboard.lessons_total}
          </p>
          <p className="mt-0.5 text-sm">{isBn ? "লেসন শেষ" : "Lessons done"}</p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#ffffff]">
            <div
              className="tf-progress-fill h-full rounded-full bg-[#4f46e5]"
              style={{ width: `${lessonPct}%` }}
            />
          </div>
        </div>
        <div className={`${counter} bg-[#d8f5e8] text-[#0b5d47]`}>
          <p className="text-2xl font-bold tabular-nums">
            {observedSkills} / {dashboard.skill_graph.nodes.length}
          </p>
          <p className="mt-0.5 text-sm">
            {isBn
              ? `দক্ষতা শুরু, ${verifiedSkills}টি একা পারো`
              : `Skills started, ${verifiedSkills} on your own`}
          </p>
        </div>
        <div className={`${counter} bg-[#fff1bf] text-[#6b4100]`}>
          <p className="text-lg font-bold capitalize leading-8">
            {trackStatus.selected_track_slug.replaceAll("_", " ")}
          </p>
          <p className="mt-0.5 text-sm">
            {trackStatus.recommendation_source === "diagnostic_evidence"
              ? isBn
                ? "শেখার পথ, লেভেল টেস্ট থেকে"
                : "Learning Path, from your Level Test"
              : isBn
                ? "শেখার পথ, তোমার বাছাই"
                : "Learning Path, your choice"}
          </p>
        </div>
        <Link
          href="/student/diagnostic"
          className={`${counter} tf-btn-press flex flex-col justify-between bg-[#ffe0d6] text-[#7a2413] hover:bg-[#ffd3c5]`}
        >
          <ClipboardCheck className="h-6 w-6" aria-hidden="true" />
          <span className="mt-2 text-sm font-bold">
            {trackStatus.diagnostic_completed
              ? isBn
                ? "আবার লেভেল টেস্ট দাও"
                : "Retake Level Test"
              : isBn
                ? "লেভেল টেস্ট শুরু করো"
                : "Start Level Test"}
          </span>
        </Link>
      </div>
    </section>
  );
}
