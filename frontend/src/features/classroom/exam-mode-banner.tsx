"use client";

import { Clock, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/provider";

interface ExamModeBannerProps {
  startsAtIso: string;
  endsAtIso: string;
  nowMs?: number;
}

export function ExamModeBanner({
  startsAtIso,
  endsAtIso,
  nowMs,
}: ExamModeBannerProps) {
  const { locale } = useI18n();
  const isBn = locale === "bn";
  const [liveNow, setLiveNow] = useState<number>(() => nowMs ?? Date.now());

  useEffect(() => {
    if (nowMs !== undefined) return;
    const id = setInterval(() => setLiveNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [nowMs]);

  const now = nowMs ?? liveNow;
  const start = new Date(startsAtIso).getTime();
  const end = new Date(endsAtIso).getTime();

  const phase: "upcoming" | "active" | "ended" =
    now < start ? "upcoming" : now > end ? "ended" : "active";
  const remainingMin = Math.max(0, Math.ceil((end - now) / 60_000));

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-xs text-rose-950 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-100"
    >
      <div className="flex items-center gap-2 font-semibold">
        <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        <span>
          {isBn
            ? "পরীক্ষা মোড চালু — এআই সহকারী বন্ধ"
            : "Exam Mode Active — AI Helper Disabled"}
        </span>
      </div>
      <div className="flex items-center gap-1.5 font-medium">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {phase === "upcoming"
            ? isBn
              ? "পরীক্ষা এখনো শুরু হয়নি"
              : "Exam has not started yet"
            : phase === "ended"
              ? isBn
                ? "পরীক্ষার সময় শেষ"
                : "Exam window ended"
              : isBn
                ? `বাকি সময়: ~${remainingMin} মিনিট`
                : `Time left: ~${remainingMin} min`}
        </span>
      </div>
    </div>
  );
}
