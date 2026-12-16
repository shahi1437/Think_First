"use client";

import { ArrowRight, Check, Code2, Lock } from "lucide-react";
import Link from "next/link";
import { Firefly } from "@/components/firefly/firefly";
import { LessonOfflineButton } from "@/features/learning/offline-lesson-controls";
import { useT } from "@/i18n/provider";
import { isFeatureEnabled } from "@/lib/feature-flags";
import type { LessonSummaryView } from "@/types/learning";

const ROW = 132;
const CURRENT_ROW = 248;

interface LessonPathProps {
  lessons: LessonSummaryView[];
  accessToken: string;
  currentIndex: number;
}

/** A winding road through the lessons. The finished part of the road is lit. */
export function LessonPath({
  lessons,
  accessToken,
  currentIndex,
}: LessonPathProps) {
  const { isBn } = useT();
  const heightOf = (index: number) =>
    index === currentIndex ? CURRENT_ROW : ROW;

  return (
    <div className="-mx-4 overflow-hidden bg-[#c9f0dc] py-4 sm:mx-0 sm:rounded-3xl">
      <ol
        data-testid="lesson-mission-map"
        className="relative mx-auto max-w-md px-4 text-[#17153b]"
      >
        {lessons.map((lesson, index) => {
          const done = lesson.progress_status === "completed";
          const current = index === currentIndex;
          const locked = !lesson.prerequisites_met && !done;
          const left = index % 2 === 0;
          const height = heightOf(index);
          const title = isBn ? lesson.title_bn : lesson.title_en;
          const status = done
            ? isBn
              ? "শেষ হয়েছে"
              : "Done"
            : locked
              ? isBn
                ? "আগেরটা শেষ করলে খুলবে"
                : "Finish the one before to open"
              : isBn
                ? `${lesson.estimated_minutes} মিনিট`
                : `${lesson.estimated_minutes} min`;
          const next = index + 1 < lessons.length;
          const segment = height / 2 + (next ? heightOf(index + 1) / 2 : 0);
          const from = left ? 13 : 87;
          const to = left ? 87 : 13;
          const road = `M${from} 0C${from} ${segment / 2} ${to} ${segment / 2} ${to} ${segment}`;
          const circle = current ? "h-[68px] w-[68px]" : "h-14 w-14";
          const tone = done
            ? "border-white bg-[#ffd84d] text-[#17153b]"
            : current
              ? "border-white bg-[#4f46e5] text-white"
              : locked
                ? "border-[#9fc9b4] bg-[#ffffff] text-[#504d75]"
                : "border-white bg-[#17153b] text-white";
          const Icon = done ? Check : locked ? Lock : Code2;

          return (
            <li
              key={lesson.lesson_id}
              className={`relative flex items-center gap-3 ${left ? "" : "flex-row-reverse"}`}
              style={{ height }}
            >
              {next ? (
                <svg
                  aria-hidden="true"
                  viewBox={`0 0 100 ${segment}`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-x-0 w-full"
                  style={{ top: height / 2, height: segment }}
                >
                  <path
                    d={road}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="20"
                    vectorEffect="non-scaling-stroke"
                  />
                  {done ? (
                    <path
                      d={road}
                      fill="none"
                      stroke="#ffd84d"
                      strokeWidth="9"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </svg>
              ) : null}

              <div className="relative z-10 flex w-[26%] shrink-0 flex-col items-center">
                {current && isFeatureEnabled("FF_MASCOT") ? (
                  <Firefly mood="think" size={56} className="-mb-1" />
                ) : null}
                <Link
                  href={`/student/lessons/${lesson.slug}`}
                  aria-label={`${title}, ${status}`}
                  aria-current={current ? "step" : undefined}
                  className={`tf-btn-press flex items-center justify-center rounded-full border-[5px] shadow-[0_5px_0_rgba(23,21,59,.16)] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-[#4f46e5] ${circle} ${tone}`}
                >
                  <Icon className="h-6 w-6" strokeWidth={2.6} aria-hidden="true" />
                </Link>
              </div>

              {current ? (
                <div className="relative z-10 min-w-0 flex-1 rounded-3xl bg-[#ffffff] p-4 shadow-[0_6px_0_rgba(23,21,59,.12)]">
                  <h3 className="line-clamp-2 text-lg font-bold leading-snug text-[#17153b]">
                    {title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-[#504d75]">
                    {isBn ? lesson.summary_bn : lesson.summary_en}
                  </p>
                  <Link
                    href={`/student/lessons/${lesson.slug}`}
                    className="tf-btn-press mt-3 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#4f46e5] px-4 text-sm font-bold text-white hover:bg-[#4338ca]"
                  >
                    <span>
                      {isBn
                        ? `শুরু করো · ${status}`
                        : `Open Lesson & Practice · ${status}`}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <div
                  className={`relative z-10 min-w-0 flex-1 ${left ? "text-left" : "text-right"}`}
                >
                  <h3 className="line-clamp-2 text-base font-bold leading-snug text-[#17153b]">
                    {title}
                  </h3>
                  <p className="text-sm leading-snug text-[#35465a]">{status}</p>
                  {done ? (
                    <div className={`mt-1 flex ${left ? "" : "justify-end"}`}>
                      <LessonOfflineButton
                        accessToken={accessToken}
                        slug={lesson.slug}
                        compact
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
