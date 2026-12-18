"use client";

import {
  ArrowLeft,
  ArrowRight,
  BookCheck,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BanglaReadAloudButton } from "@/components/bangla-read-aloud-button";
import {
  parseLessonSteps,
  type LessonMarkdownStep,
} from "@/features/learning/lesson-parser";
import {
  PredictOutputCard,
  type LessonInteractiveExample,
} from "@/features/learning/predict-output-card";
import { getVisualForSkillSlug } from "@/features/learning/visuals/registry";
import { VisualExplainerPlayer } from "@/features/learning/visuals/visual-player";

interface LessonPlayerProps {
  skillSlug: string;
  contentEnMd: string;
  contentBnMd: string;
  learningObjectives: string[];
  interactiveExamples: LessonInteractiveExample[];
  estimatedMinutes: number;
  lang: "en" | "bn";
  readingCompleted: boolean;
  markingRead?: boolean;
  onCompleteReading: () => void | Promise<void>;
  onStartTest?: () => void;
  offlineMode?: boolean;
}

type CardKind =
  | { type: "objectives" }
  | { type: "section"; step: LessonMarkdownStep; sectionIndex: number }
  | { type: "predict" }
  | { type: "summary" };

export function LessonPlayer({
  skillSlug,
  contentEnMd,
  contentBnMd,
  learningObjectives,
  interactiveExamples,
  estimatedMinutes,
  lang,
  readingCompleted,
  markingRead = false,
  onCompleteReading,
  onStartTest,
  offlineMode = false,
}: LessonPlayerProps) {
  const isBn = lang === "bn";
  const markdown = isBn ? contentBnMd : contentEnMd;
  const parsed = useMemo(
    () => parseLessonSteps(markdown, estimatedMinutes),
    [markdown, estimatedMinutes],
  );
  const visualSpec = useMemo(() => getVisualForSkillSlug(skillSlug), [skillSlug]);

  const cards = useMemo<CardKind[]>(() => {
    const list: CardKind[] = [];
    if (learningObjectives.length > 0) {
      list.push({ type: "objectives" });
    }
    parsed.steps.forEach((step, idx) => {
      list.push({ type: "section", step, sectionIndex: idx });
    });
    if (interactiveExamples.length > 0) {
      list.push({ type: "predict" });
    }
    list.push({ type: "summary" });
    return list;
  }, [learningObjectives.length, parsed.steps, interactiveExamples.length]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [checkedObjectives, setCheckedObjectives] = useState<Record<number, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  const safeIndex = Math.min(currentIndex, Math.max(0, cards.length - 1));
  const activeCard = cards[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === cards.length - 1;
  const progressPct = Math.round(((safeIndex + 1) / Math.max(1, cards.length)) * 100);
  const remainingMinutes = Math.max(
    1,
    Math.ceil(
      ((cards.length - 1 - safeIndex) / Math.max(1, cards.length - 1)) *
        Math.max(2, estimatedMinutes),
    ),
  );

  // Keyboard arrow navigation (ignored when typing inside inputs/textareas)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowRight") {
        setCurrentIndex((i) => Math.min(cards.length - 1, i + 1));
      } else if (event.key === "ArrowLeft") {
        setCurrentIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cards.length]);

  const checkYourselfItems = useMemo(() => {
    const items: Array<{ prompt: string; hint: string }> = [];
    for (const obj of learningObjectives.slice(0, 2)) {
      items.push({
        prompt: obj,
        hint: isBn
          ? "আপনি কি এই ধারণাটি নিজের ভাষায় ব্যাখ্যা করতে পারছেন?"
          : "Can you explain this concept in your own words?",
      });
    }
    if (interactiveExamples[0]) {
      items.push({
        prompt: isBn
          ? `"${interactiveExamples[0].title}" উদাহরণের আউটপুট (${interactiveExamples[0].expected_output}) কেন এসেছে?`
          : `Why does "${interactiveExamples[0].title}" output ${interactiveExamples[0].expected_output}?`,
        hint: isBn
          ? interactiveExamples[0].explanation_bn
          : interactiveExamples[0].explanation_en,
      });
    }
    return items.slice(0, 3);
  }, [learningObjectives, interactiveExamples, isBn]);

  if (!parsed.useStepPlayer) {
    return null;
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const diff = endX - touchStartX.current;
    touchStartX.current = null;
    if (diff < -55) {
      setCurrentIndex((i) => Math.min(cards.length - 1, i + 1));
    } else if (diff > 55) {
      setCurrentIndex((i) => Math.max(0, i - 1));
    }
  }

  return (
    <div
      data-testid="lesson-step-player"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="space-y-4"
    >
      {/* Screen-reader step announcement */}
      <div role="status" aria-live="polite" className="sr-only">
        {isBn
          ? `ধাপ ${safeIndex + 1} / ${cards.length}`
          : `Step ${safeIndex + 1} of ${cards.length}`}
      </div>

      {/* Progress Bar & Remaining Time */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>
            {isBn
              ? `ধাপ ${safeIndex + 1} / ${cards.length}`
              : `Step ${safeIndex + 1} of ${cards.length}`}
          </span>
          <span className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <BanglaReadAloudButton
              text={
                activeCard.type === "section"
                  ? `${activeCard.step.heading}. ${activeCard.step.bodyMd}`
                  : contentBnMd
              }
            />
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isLast
                ? isBn
                  ? "শেষ ধাপ"
                  : "Final step"
                : isBn
                  ? `প্রায় ${remainingMinutes} মিনিট বাকি`
                  : `~${remainingMinutes} min left`}
            </span>
          </span>
        </div>

        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="tf-progress-fill h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-500"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Progress Dots */}
        <div
          role="tablist"
          aria-label={isBn ? "পাঠের ধাপসমূহ" : "Lesson steps"}
          className="flex flex-wrap items-center gap-1.5 pt-0.5"
        >
          {cards.map((_, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={idx === safeIndex}
              aria-label={isBn ? `ধাপ ${idx + 1}` : `Go to step ${idx + 1}`}
              onClick={() => setCurrentIndex(idx)}
              className={`h-2.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                idx === safeIndex
                  ? "w-7 bg-indigo-600 dark:bg-indigo-400"
                  : idx < safeIndex
                    ? "w-2.5 bg-teal-500"
                    : "w-2.5 bg-slate-300 dark:bg-slate-700"
              }`}
            />
          ))}
        </div>
      </div>

      {/* Animated Active Step Card */}
      <div
        key={`${lang}-${safeIndex}`}
        className="tf-animate-enter space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        {activeCard.type === "objectives" ? (
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isBn ? "এই পাঠে যা শিখবেন" : "What you will learn"}
              </span>
            </span>
            <ul className="space-y-2 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
              {learningObjectives.map((obj) => (
                <li key={obj} className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400"
                    aria-hidden="true"
                  />
                  <span>{obj}</span>
                </li>
              ))}
            </ul>
            {visualSpec ? (
              <VisualExplainerPlayer spec={visualSpec} lang={lang} />
            ) : null}
          </div>
        ) : null}

        {activeCard.type === "section" ? (
          <div className="space-y-4">
            <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
              {activeCard.step.heading}
            </h2>
            <div className="whitespace-pre-line text-sm leading-relaxed text-slate-800 dark:text-slate-200 sm:text-[15px]">
              {activeCard.step.bodyMd}
            </div>
            {activeCard.sectionIndex === 0 &&
            learningObjectives.length === 0 &&
            visualSpec ? (
              <VisualExplainerPlayer spec={visualSpec} lang={lang} />
            ) : null}
          </div>
        ) : null}

        {activeCard.type === "predict" ? (
          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              {isBn
                ? "আউটপুট বলো"
                : "Guess the Output Before Running"}
            </h2>
            {interactiveExamples.map((ex, idx) => (
              <PredictOutputCard key={idx} example={ex} lang={lang} index={idx} />
            ))}
          </div>
        ) : null}

        {activeCard.type === "summary" ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                  {isBn
                    ? "নিজেকে যাচাই করুন ও পরের ধাপে যান"
                    : "Check Yourself & Move to Verification"}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isBn
                    ? "কোনো নম্বর কাটা যাবে না — শুধু নিজেকে ঝালিয়ে নিন।"
                    : "No penalties — just a gentle confidence check before coding."}
                </p>
              </div>
            </div>

            {checkYourselfItems.length > 0 ? (
              <div className="space-y-2">
                {checkYourselfItems.map((item, idx) => {
                  const checked = Boolean(checkedObjectives[idx]);
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                    >
                      <label className="flex cursor-pointer items-start gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setCheckedObjectives((prev) => ({
                              ...prev,
                              [idx]: e.target.checked,
                            }))
                          }
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        <span>{item.prompt}</span>
                      </label>
                      <p className="mt-1 pl-6 text-[11px] text-slate-600 dark:text-slate-400">
                        {item.hint}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                disabled={markingRead || readingCompleted}
                onClick={() => {
                  void onCompleteReading();
                }}
                data-testid="lesson-player-mark-reading"
                className="tf-btn-press inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-200"
              >
                {markingRead ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <BookCheck className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {readingCompleted
                    ? isBn
                      ? "পড়া সম্পন্ন হয়েছে ✓"
                      : "Reading Completed ✓"
                    : offlineMode
                      ? isBn
                        ? "অফলাইনে পড়া সম্পন্ন সংরক্ষণ করুন"
                        : "Save Reading Complete Offline"
                      : isBn
                        ? "পড়া সম্পন্ন হিসেবে সংরক্ষণ করুন"
                        : "Mark Reading Complete"}
                </span>
              </button>

              {onStartTest ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!readingCompleted) {
                      void onCompleteReading();
                    }
                    onStartTest();
                  }}
                  data-testid="lesson-take-test-cta"
                  className="tf-btn-press inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-500"
                >
                  <FlaskConical className="h-4 w-4" aria-hidden="true" />
                  <span>{isBn ? "পরীক্ষা দিন · Take the test" : "Take the test"}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Step Controls */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={isFirst}
          onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          className="tf-btn-press inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? "আগের ধাপ" : "Back"}</span>
        </button>

        {!isLast ? (
          <button
            type="button"
            onClick={() =>
              setCurrentIndex((i) => Math.min(cards.length - 1, i + 1))
            }
            className="tf-btn-press inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <span>{isBn ? "পরের ধাপ" : "Next"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
