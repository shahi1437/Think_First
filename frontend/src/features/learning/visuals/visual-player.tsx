"use client";

import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { VisualSpec } from "@/features/learning/visuals/types";
import { useLowData } from "@/lib/low-data";

interface VisualExplainerPlayerProps {
  spec: VisualSpec;
  lang: "en" | "bn";
}

const SPEEDS = [
  { label: "0.75x", ms: 2600 },
  { label: "1x", ms: 1900 },
  { label: "1.5x", ms: 1200 },
] as const;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function VisualExplainerPlayer({
  spec,
  lang,
}: VisualExplainerPlayerProps) {
  const { lowData } = useLowData();
  const isBn = lang === "bn";
  const totalSteps = spec.steps.length;
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);

  const safeIdx = Math.min(stepIdx, Math.max(0, totalSteps - 1));
  const currentStep = spec.steps[safeIdx];

  useEffect(() => {
    if (!playing || totalSteps <= 1) return;
    if (lowData || prefersReducedMotion()) return;

    const handleVisibility = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const timer = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1 >= totalSteps ? 0 : prev + 1));
    }, SPEEDS[speedIdx]?.ms ?? 1900);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [playing, speedIdx, totalSteps, lowData]);

  function renderVisualStage() {
    switch (spec.kind) {
      case "variable_boxes": {
        const s = spec.steps[safeIdx];
        return (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-900 px-3 py-2 font-mono text-xs text-teal-300">
              {s.codeLine}
            </div>
            <div className="flex flex-wrap gap-3">
              {s.boxes.map((box) => (
                <div
                  key={box.name}
                  className={`min-w-[120px] rounded-xl border-2 p-3 transition-all duration-300 ${
                    box.changed
                      ? "border-indigo-500 bg-indigo-50 shadow-sm dark:bg-indigo-950/60"
                      : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span className="font-mono text-indigo-700 dark:text-indigo-300">
                      {box.name}
                    </span>
                    <span>{box.type}</span>
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold text-slate-950 dark:text-white">
                    {box.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "loop_stepper": {
        const s = spec.steps[safeIdx];
        return (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-200">
              {spec.codeLines.map((line, i) => (
                <div
                  key={i}
                  className={`rounded px-2 py-1 transition-colors ${
                    i === s.activeLine
                      ? "bg-indigo-600/80 font-semibold text-white"
                      : "text-slate-400"
                  }`}
                >
                  <span className="mr-2 select-none opacity-60">{i + 1}</span>
                  {line}
                </div>
              ))}
            </div>
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {isBn ? "আবর্তন (Iteration)" : "Iteration"}
                </span>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-mono font-bold text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200">
                  #{s.iteration}
                </span>
              </div>
              <table className="w-full text-left font-mono text-xs">
                <tbody>
                  {s.vars.map((v) => (
                    <tr
                      key={v.name}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="py-1 font-semibold text-indigo-700 dark:text-indigo-300">
                        {v.name}
                      </td>
                      <td className="py-1 text-right font-bold text-slate-900 dark:text-white">
                        {v.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {s.output ? (
                <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                  Output: {s.output}
                </div>
              ) : null}
            </div>
          </div>
        );
      }

      case "condition_flow": {
        const s = spec.steps[safeIdx];
        return (
          <div className="space-y-3 text-center">
            <div className="inline-block rounded-xl border-2 border-indigo-500 bg-indigo-50 px-4 py-2 font-mono text-xs font-bold text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-100">
              {s.inputValue} · if ({s.condition})
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div
                className={`rounded-xl border-2 p-3 text-xs font-semibold transition-all ${
                  s.branchTaken === "true"
                    ? "border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-100"
                    : "border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                True Branch (if)
              </div>
              <div
                className={`rounded-xl border-2 p-3 text-xs font-semibold transition-all ${
                  s.branchTaken === "false"
                    ? "border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-950/60 dark:text-amber-100"
                    : "border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900"
                }`}
              >
                False Branch (else)
              </div>
            </div>
            <p className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
              {s.resultText}
            </p>
          </div>
        );
      }

      case "function_machine": {
        const s = spec.steps[safeIdx];
        return (
          <div className="grid items-center gap-2 sm:grid-cols-3">
            <div
              className={`rounded-xl border-2 p-3 text-center font-mono text-xs transition-all ${
                s.stage === "input"
                  ? "border-indigo-500 bg-indigo-50 font-bold text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-100"
                  : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              <div className="text-[10px] uppercase opacity-70">Input</div>
              <div className="mt-1 text-sm">{s.inputLabel}</div>
            </div>
            <div
              className={`rounded-xl border-2 p-3 text-center font-mono text-xs transition-all ${
                s.stage === "process"
                  ? "border-teal-500 bg-teal-50 font-bold text-teal-950 dark:bg-teal-950/60 dark:text-teal-100"
                  : "border-slate-200 bg-slate-900 text-slate-200 dark:border-slate-700"
              }`}
            >
              <div className="text-[11px] font-bold">{s.fnName}</div>
              <div className="mt-1">{s.bodyText}</div>
            </div>
            <div
              className={`rounded-xl border-2 p-3 text-center font-mono text-xs transition-all ${
                s.stage === "output"
                  ? "border-emerald-500 bg-emerald-50 font-bold text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-100"
                  : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900"
              }`}
            >
              <div className="text-[10px] uppercase opacity-70">Output</div>
              <div className="mt-1 text-sm">{s.outputLabel}</div>
            </div>
          </div>
        );
      }

      case "list_index_strip": {
        const s = spec.steps[safeIdx];
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              {s.items.map((val, idx) => (
                <div key={idx} className="text-center">
                  <span className="block font-mono text-[10px] text-slate-500">
                    [{idx}]
                  </span>
                  <div
                    className={`mt-1 flex h-12 w-12 items-center justify-center rounded-xl border-2 font-mono text-sm font-bold transition-all ${
                      s.activeIndex === idx && !s.isOutOfBounds
                        ? "border-indigo-500 bg-indigo-600 text-white"
                        : "border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    }`}
                  >
                    {val}
                  </div>
                </div>
              ))}
              {s.isOutOfBounds ? (
                <div className="text-center">
                  <span className="block font-mono text-[10px] font-bold text-rose-600">
                    [{s.activeIndex}]
                  </span>
                  <div className="mt-1 flex h-12 w-12 items-center justify-center rounded-xl border-2 border-dashed border-rose-500 bg-rose-50 font-mono text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-200">
                    ERR
                  </div>
                </div>
              ) : null}
            </div>
            <p className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
              {s.expression}
            </p>
          </div>
        );
      }

      case "call_stack": {
        const s = spec.steps[safeIdx];
        return (
          <div className="mx-auto max-w-xs space-y-1.5">
            {s.frames.map((frame, i) => (
              <div
                key={`${frame.fn}-${i}`}
                className={`flex items-center justify-between rounded-xl border-2 px-3 py-2 font-mono text-xs font-semibold ${
                  frame.state === "returning"
                    ? "border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-100"
                    : frame.state === "active"
                      ? "border-indigo-500 bg-indigo-50 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-100"
                      : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900"
                }`}
              >
                <span>{frame.fn}</span>
                <span>{frame.ret ? `-> ${frame.ret}` : frame.state}</span>
              </div>
            ))}
          </div>
        );
      }

      case "string_slicer": {
        const s = spec.steps[safeIdx];
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {s.text.split("").map((ch, idx) => {
                const inside = idx >= s.start && idx < s.end;
                return (
                  <div key={idx} className="text-center">
                    <span className="block font-mono text-[10px] text-slate-500">
                      {idx}
                    </span>
                    <div
                      className={`mt-0.5 flex h-10 w-10 items-center justify-center rounded-lg border-2 font-mono text-sm font-bold ${
                        inside
                          ? "border-indigo-500 bg-indigo-600 text-white"
                          : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900"
                      }`}
                    >
                      {ch}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
              {s.expression}
            </p>
          </div>
        );
      }

      case "data_type_cards": {
        const s = spec.steps[safeIdx];
        return (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {s.cards.map((card) => (
              <div
                key={card.kind}
                className={`rounded-xl border-2 p-2.5 transition-all ${
                  card.highlighted
                    ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60"
                    : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
                }`}
              >
                <span className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-300">
                  {card.kind}
                </span>
                <p className="mt-1 font-mono text-xs font-bold text-slate-900 dark:text-white">
                  {card.example}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {card.label}
                </p>
              </div>
            ))}
          </div>
        );
      }

      case "error_anatomy": {
        const s = spec.steps[safeIdx];
        return (
          <div className="space-y-1.5 rounded-xl bg-slate-950 p-3 font-mono text-xs">
            {s.lines.map((line, i) => (
              <div
                key={i}
                className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                  line.active
                    ? line.role === "error"
                      ? "bg-rose-600/90 font-semibold text-white"
                      : "bg-indigo-600/80 font-semibold text-white"
                    : "text-slate-400"
                }`}
              >
                {line.text}
              </div>
            ))}
          </div>
        );
      }
    }
  }

  return (
    <section
      data-testid="visual-explainer"
      data-visual-kind={spec.kind}
      aria-label={isBn ? spec.titleBn : spec.titleEn}
      className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 dark:border-indigo-500/30 dark:bg-indigo-950/20"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>{isBn ? "চিত্র · Illustration" : "Illustration · চিত্র"}</span>
          </span>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isBn ? spec.titleBn : spec.titleEn}
          </h3>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={isBn ? "আগের ফ্রেম" : "Previous visual step"}
            onClick={() => {
              setPlaying(false);
              setStepIdx((prev) => (prev - 1 + totalSteps) % totalSteps);
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={
              playing
                ? isBn
                  ? "বিরতি"
                  : "Pause visual"
                : isBn
                  ? "চালু করুন"
                  : "Play visual"
            }
            disabled={lowData || prefersReducedMotion()}
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {playing ? (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {safeIdx + 1}/{totalSteps}
            </span>
          </button>
          <button
            type="button"
            aria-label={isBn ? "পরের ফ্রেম" : "Next visual step"}
            onClick={() => {
              setPlaying(false);
              setStepIdx((prev) => (prev + 1) % totalSteps);
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Animation speed"
            onClick={() => setSpeedIdx((prev) => (prev + 1) % SPEEDS.length)}
            className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-2 font-mono text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {SPEEDS[speedIdx]?.label}
          </button>
        </div>
      </div>

      <div className="mt-3">{renderVisualStage()}</div>

      <p
        role="status"
        aria-live="polite"
        className="mt-3 rounded-xl bg-white/90 px-3 py-2 text-xs leading-relaxed font-medium text-slate-800 dark:bg-slate-900/90 dark:text-slate-200"
      >
        {isBn ? currentStep.captionBn : currentStep.captionEn}
      </p>
    </section>
  );
}
