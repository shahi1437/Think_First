"use client";

import {
  CheckCircle2,
  Cpu,
  MessageSquareText,
  Terminal,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

type DemoLang = "python" | "javascript" | "c" | "cpp" | "java";

interface LangSample {
  id: DemoLang;
  label: string;
  file: string;
  runtime: string;
  lines: string[];
  bugLine: number;
  expected: string;
  actual: string;
  diagnosis: string;
  sourceLabel: string;
  socraticQuestion: string;
}

const SAMPLES: LangSample[] = [
  {
    id: "python",
    label: "Python",
    file: "sum_range.py",
    runtime: "Python 3 · Judge0 CE",
    lines: [
      "def sum_up_to(n):",
      "    total = 0",
      "    for i in range(1, n):",
      "        total += i",
      "    return total",
    ],
    bugLine: 3,
    expected: "15",
    actual: "10",
    diagnosis: "Loop Boundary Error",
    sourceLabel: "ML Classifier",
    socraticQuestion:
      "When n = 5, which final integer does range(1, n) stop before reaching?",
  },
  {
    id: "javascript",
    label: "JS",
    file: "sumRange.js",
    runtime: "Node.js · Judge0 CE",
    lines: [
      "function sumUpTo(n) {",
      "  let total = 0;",
      "  for (let i = 1; i < n; i++) {",
      "    total += i;",
      "  }",
      "  return total;",
      "}",
    ],
    bugLine: 3,
    expected: "15",
    actual: "10",
    diagnosis: "Loop Boundary Error",
    sourceLabel: "Rule-Based",
    socraticQuestion:
      "Compare i < n versus i <= n when n = 5. Is 5 added to total on the last pass?",
  },
  {
    id: "c",
    label: "C",
    file: "sum_range.c",
    runtime: "GCC C · Judge0 CE",
    lines: [
      "int sum_up_to(int n) {",
      "    int total = 0;",
      "    for (int i = 1; i < n; i++) {",
      "        total += i;",
      "    }",
      "    return total;",
      "}",
    ],
    bugLine: 3,
    expected: "15",
    actual: "10",
    diagnosis: "Loop Boundary Error",
    sourceLabel: "Rule-Based",
    socraticQuestion:
      "Trace i on the final iteration when n = 5. What condition includes the upper bound?",
  },
  {
    id: "cpp",
    label: "C++",
    file: "sum_range.cpp",
    runtime: "GCC C++ · Judge0 CE",
    lines: [
      "int sumUpTo(int n) {",
      "    int total = 0;",
      "    for (int i = 1; i < n; ++i) {",
      "        total += i;",
      "    }",
      "    return total;",
      "}",
    ],
    bugLine: 3,
    expected: "15",
    actual: "10",
    diagnosis: "Loop Boundary Error",
    sourceLabel: "Rule-Based",
    socraticQuestion:
      "Your loop stops once i equals n. How does that change total for input 5?",
  },
  {
    id: "java",
    label: "Java",
    file: "Main.java",
    runtime: "OpenJDK · Judge0 CE",
    lines: [
      "static int sumUpTo(int n) {",
      "    int total = 0;",
      "    for (int i = 1; i < n; i++) {",
      "        total += i;",
      "    }",
      "    return total;",
      "}",
    ],
    bugLine: 3,
    expected: "15",
    actual: "10",
    diagnosis: "Loop Boundary Error",
    sourceLabel: "Rule-Based",
    socraticQuestion:
      "Walk through i = 1..5 in your for loop. Which value is skipped by i < n?",
  },
];

export function HeroWorkspace3D() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeLang, setActiveLang] = useState<DemoLang>("python");
  const [showMentorHint, setShowMentorHint] = useState(true);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [paused, setPaused] = useState(false);
  const [allowMotion, setAllowMotion] = useState(false);

  const sample = SAMPLES.find((s) => s.id === activeLang) ?? SAMPLES[0];

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hasMatchMedia = typeof window.matchMedia === "function";
    const reduced = hasMatchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    const finePointer = hasMatchMedia
      ? window.matchMedia("(pointer: fine)")
      : null;
    const syncPrefs = () => {
      const lowPower =
        typeof navigator !== "undefined" &&
        typeof navigator.hardwareConcurrency === "number" &&
        navigator.hardwareConcurrency <= 2;
      setAllowMotion(
        Boolean(reduced && finePointer && !reduced.matches && finePointer.matches && !lowPower),
      );
    };
    syncPrefs();
    reduced?.addEventListener?.("change", syncPrefs);
    finePointer?.addEventListener?.("change", syncPrefs);

    const onVisibility = () => {
      setPaused(document.hidden);
    };
    document.addEventListener("visibilitychange", onVisibility);

    let observer: IntersectionObserver | null = null;
    if (containerRef.current && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (entry) {
            setPaused(document.hidden || !entry.isIntersecting);
          }
        },
        { threshold: 0.1 },
      );
      observer.observe(containerRef.current);
    }

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      reduced?.removeEventListener?.("change", syncPrefs);
      finePointer?.removeEventListener?.("change", syncPrefs);
      document.removeEventListener("visibilitychange", onVisibility);
      observer?.disconnect();
    };
  }, []);

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!allowMotion || paused || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const rx = Number((-((e.clientY - rect.top) / rect.height - 0.5) * 7).toFixed(2));
    const ry = Number((((e.clientX - rect.left) / rect.width - 0.5) * 8).toFixed(2));
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setTilt({ rx, ry });
    });
  }

  function handlePointerLeave() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setTilt({ rx: 0, ry: 0 });
  }

  return (
    <div
      ref={containerRef}
      data-paused={paused || !allowMotion ? "true" : "false"}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="tf-scene-3d relative mx-auto w-full max-w-xl select-none"
      aria-label="Interactive multi-language workspace and Socratic AI Mentor preview"
    >
      <div
        className="tf-stage-3d relative min-h-[456px] rounded-2xl border border-slate-700/80 bg-[#0d1629] p-4 shadow-2xl sm:p-5"
        style={
          allowMotion && !paused
            ? {
                transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }
            : undefined
        }
      >
        {/* Top Editor Chrome & 5-Language Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-400" />
            <span className="ml-1 font-mono text-xs font-medium text-slate-300">
              {sample.file}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Preview programming language"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070d1a] p-0.5"
          >
            {SAMPLES.map((lang, idx) => {
              const selected = lang.id === activeLang;
              return (
                <button
                  key={lang.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`hero-lang-tab-${lang.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="hero-lang-tabpanel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveLang(lang.id)}
                  onKeyDown={(e) => {
                    let nextIdx: number | null = null;
                    if (e.key === "ArrowRight") {
                      nextIdx = (idx + 1) % SAMPLES.length;
                    } else if (e.key === "ArrowLeft") {
                      nextIdx = (idx - 1 + SAMPLES.length) % SAMPLES.length;
                    } else if (e.key === "Home") {
                      nextIdx = 0;
                    } else if (e.key === "End") {
                      nextIdx = SAMPLES.length - 1;
                    }
                    if (nextIdx !== null) {
                      e.preventDefault();
                      setActiveLang(SAMPLES[nextIdx].id);
                      tabRefs.current[nextIdx]?.focus();
                    }
                  }}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                    selected
                      ? "bg-indigo-600 text-white"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id="hero-lang-tabpanel"
          role="tabpanel"
          aria-labelledby={`hero-lang-tab-${sample.id}`}
        >
        {/* Code Canvas */}
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-800/90 bg-[#070d1a] p-3.5 font-mono text-xs leading-relaxed">
          {sample.lines.map((line, index) => {
            const lineNum = index + 1;
            const isBug = lineNum === sample.bugLine;
            return (
              <div
                key={`${sample.id}-${lineNum}`}
                className={`flex items-center gap-3 rounded px-2 py-0.5 ${
                  isBug
                    ? "border-l-2 border-amber-400 bg-amber-500/10 text-amber-100"
                    : "text-slate-200"
                }`}
              >
                <span className="w-4 shrink-0 select-none text-right text-[11px] text-slate-400 tabular-nums">
                  {lineNum}
                </span>
                <code className="whitespace-pre">{line}</code>
              </div>
            );
          })}
        </div>

        {/* Layered 3D Mid Depth: Sandbox Execution Trace */}
        <div className="tf-layer-float-mid mt-3.5 grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#111c33] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-slate-300">
                <Terminal className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                {sample.runtime}
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-300">
                <XCircle className="h-3 w-3" aria-hidden="true" />
                1/2 Passed
              </span>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] tabular-nums">
              <p className="flex justify-between text-slate-400">
                <span>Input: n = 5</span>
                <span className="text-emerald-300">Expected: {sample.expected}</span>
              </p>
              <p className="flex justify-between text-slate-400">
                <span>Hidden tests: isolated</span>
                <span className="text-rose-300">Actual: {sample.actual}</span>
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-indigo-500/30 bg-[#131f3b] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-indigo-200">
                <Cpu className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                {sample.sourceLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-200">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                No solution leak
              </span>
            </div>
            <p className="mt-2 text-xs font-semibold text-white">
              {sample.diagnosis}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-300">
              Line {sample.bugLine} boundary check flagged before hinting.
            </p>
          </div>
        </div>

        {/* Layered 3D Front Depth: Socratic AI Mentor Card */}
        <div className="tf-layer-float-front mt-3 rounded-xl border border-blue-500/30 bg-[#0b152b] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-300">
              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
              Socratic AI Mentor (EN / বাংলা)
            </span>
            <button
              type="button"
              aria-expanded={showMentorHint}
              onClick={() => setShowMentorHint((prev) => !prev)}
              className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300 transition-colors hover:border-indigo-400 hover:text-white"
            >
              {showMentorHint ? "Hide hint" : "Show hint"}
            </button>
          </div>
          {showMentorHint ? (
            <p className="mt-2 text-xs leading-relaxed text-slate-200">
              &ldquo;{sample.socraticQuestion}&rdquo;
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-400">
              Predict the trace output first, then reveal a guided question.
            </p>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}
