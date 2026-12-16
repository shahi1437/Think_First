"use client";

import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Dna,
  History,
  Timer,
} from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";

interface GrowthAndClassroomLinksProps {
  isBn: boolean;
  activeLanguageLabel: string;
  lessonsTotal: number;
  dnaSummary?: {
    verifiedCount: number;
    totalDimensions: number;
    strengths: string[];
  };
  dailyPlanSummary?: {
    completedTasks: number;
    totalTasks: number;
    availableMinutes: number;
    versionNumber: number;
  };
  retentionSummary?: {
    dueCount: number;
    scheduledCount: number;
    retainedSkillsCount: number;
  };
  classroomSummary?: {
    enrolledCount: number;
    pendingAssignmentsCount: number;
    totalAssignmentsCount: number;
    recentClasses: Array<{
      courseId: string;
      code: string;
      title: string;
      status: string;
    }>;
  };
}

export function GrowthAndClassroomLinks({
  isBn,
  activeLanguageLabel,
  lessonsTotal,
  dnaSummary,
  dailyPlanSummary,
  retentionSummary,
  classroomSummary,
}: GrowthAndClassroomLinksProps) {
  return (
    <>
      <section
        aria-label="Adaptive growth tools"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Link
          href="/student/daily-plan"
          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <Calendar className="h-4 w-4 text-teal-600" aria-hidden="true" />
              <Badge variant="teal">
                {dailyPlanSummary
                  ? `${dailyPlanSummary.completedTasks}/${dailyPlanSummary.totalTasks}`
                  : isBn
                    ? "আজকের প্ল্যান"
                    : "Today"}
              </Badge>
            </div>
            <h3 className="mt-2.5 text-sm font-bold text-slate-900">
              {isBn ? "আজকের কাজ" : "Today’s Tasks"}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {dailyPlanSummary
                ? `${dailyPlanSummary.availableMinutes}m budget · v${dailyPlanSummary.versionNumber}`
                : isBn
                  ? "তোমার সময় ও দক্ষতা অনুযায়ী কাজ"
                  : "Personalized tasks for your time & gaps"}
            </p>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
            {isBn ? "খুলুন" : "Open Plan"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </Link>

        <Link
          href="/student/dna"
          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <Dna className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <Badge variant="indigo">
                {dnaSummary
                  ? `${dnaSummary.verifiedCount}/${dnaSummary.totalDimensions} verified`
                  : "6 Dimensions"}
              </Badge>
            </div>
            <h3 className="mt-2.5 text-sm font-bold text-slate-900">
              {isBn ? "আমার দক্ষতা" : "My Skills"}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {isBn
                ? "ট্রেসিং, কোডিং, ডিবাগিং, টেস্টিং, একা চেষ্টা ও ঝালাই"
                : "Tracing, coding, debugging, testing, solo work & memory"}
            </p>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
            {isBn ? "প্রোফাইল দেখুন" : "View Profile"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </Link>

        <Link
          href="/student/retention"
          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-teal-300"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <Timer className="h-4 w-4 text-teal-600" aria-hidden="true" />
              <Badge
                variant={
                  retentionSummary && retentionSummary.dueCount > 0
                    ? "amber"
                    : "neutral"
                }
              >
                {retentionSummary
                  ? `${retentionSummary.dueCount} due · ${retentionSummary.retainedSkillsCount} remembered`
                  : "24h Spaced"}
              </Badge>
            </div>
            <h3 className="mt-2.5 text-sm font-bold text-slate-900">
              {isBn ? "ঝালাই" : "Quick Review"}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {isBn
                ? "২৪ ঘণ্টা পর আবার দেখো মনে আছে কি না"
                : "Check again after 24 hours to show you still remember"}
            </p>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
            {isBn ? "যাচাই করুন" : "Start review"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </Link>

        <Link
          href="/student/history"
          className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-indigo-300"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <History className="h-4 w-4 text-slate-700" aria-hidden="true" />
              <Badge variant="neutral">{isBn ? "টাইমলাইন" : "Timeline"}</Badge>
            </div>
            <h3 className="mt-2.5 text-sm font-bold text-slate-900">
              {isBn ? "শেখার ইতিহাস" : "Persistent History"}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {isBn
                ? "লেসন, কোড, AI সহকারী, হিন্ট ও একা চেষ্টা অনুসন্ধান"
                : "Search your lessons, code runs and AI help"}
            </p>
          </div>
          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
            {isBn ? "ইতিহাস দেখুন" : "Explore History"}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </Link>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/student/lessons"
          className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300"
        >
          <div className="flex items-center gap-3">
            <BookOpen className="h-5 w-5 text-indigo-600" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isBn
                  ? `${activeLanguageLabel} গাইডেড লেসনসমূহ (${lessonsTotal}টি)`
                  : `${activeLanguageLabel} Guided Lessons (${lessonsTotal} Topics)`}
              </h3>
              <p className="text-xs text-slate-600">
                Bilingual concepts, interactive examples &amp; real code runs
                exercises
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
        </Link>

        <Link
          href="/student/problems"
          className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2
              className="h-5 w-5 text-teal-600"
              aria-hidden="true"
            />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isBn
                  ? "অনুশীলন ও AI সহকারী"
                  : "Practice & AI Helper"}
              </h3>
              <p className="text-xs text-slate-600">
                Real code execution, error diagnosis &amp; Solo Challenges
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
        </Link>
      </section>

      {classroomSummary ? (
        <section
          aria-label="Classes and assignments overview"
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isBn ? "আমার ক্লাস ও অ্যাসাইনমেন্ট" : "My Classes & Assignments"}
              </h2>
              <p className="text-xs text-slate-600">
                {classroomSummary.enrolledCount} active class(es) ·{" "}
                {classroomSummary.totalAssignmentsCount} assignment(s) (
                {classroomSummary.pendingAssignmentsCount} in progress)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/student/classes"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {isBn ? "ক্লাস দেখুন" : "View Classes"}
              </Link>
              <Link
                href="/student/assignments"
                className="rounded-lg bg-[#0b1221] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {isBn ? "অ্যাসাইনমেন্ট" : "Open Assignments"}
              </Link>
            </div>
          </div>

          {classroomSummary.recentClasses.length > 0 ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {classroomSummary.recentClasses.map((cls) => (
                <Link
                  key={cls.courseId}
                  href="/student/classes"
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 transition hover:border-teal-300"
                >
                  <span className="font-mono text-xs font-bold text-indigo-700">
                    {cls.code}
                  </span>
                  <p className="mt-1 truncate text-sm font-semibold text-slate-900">
                    {cls.title}
                  </p>
                  <p className="mt-0.5 text-[11px] capitalize text-slate-500">
                    Status: {cls.status}
                  </p>
                </Link>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
