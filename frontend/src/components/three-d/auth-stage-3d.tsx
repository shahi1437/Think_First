"use client";

import { CheckCircle2, Code2, Cpu, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLowData } from "@/lib/low-data";

interface AuthStage3DProps {
  accent?: "teal" | "indigo" | "slate";
}

const STAGE_CONTENT = {
  teal: {
    tag: "Student Practice",
    file: "verify_mastery.py",
    lines: [
      "predict_output(code)   # think first",
      "run_sandbox(tests)     # runs your code",
      "diagnose_and_hint()    # AI Helper",
    ],
    badge: "5 Languages · Isolated Tests",
  },
  indigo: {
    tag: "Classroom & Grading",
    file: "assignment_policy.ts",
    lines: [
      "pinProblemVersion(v1)  // immutable",
      "evaluateAttempts()     // runs your code",
      "publishAuditGrade()    // RLS locked",
    ],
    badge: "Verified Roster & Audit Trail",
  },
  slate: {
    tag: "Platform Governance",
    file: "security_policy.sql",
    lines: [
      "FORCE ROW LEVEL SECURITY; -- 58/58",
      "VERIFY ROLE(auth.uid());  -- RBAC",
      "CHECK HEALTH(db, judge0); -- Live",
    ],
    badge: "RBAC · RLS · Observability",
  },
} as const;

export function AuthStage3D({ accent = "indigo" }: AuthStage3DProps) {
  const { lowData } = useLowData();
  const ref = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [paused, setPaused] = useState(false);
  const [allowMotion, setAllowMotion] = useState(false);
  const cfg = STAGE_CONTENT[accent];

  const effectiveAllowMotion = allowMotion && !lowData;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const hasMatchMedia = typeof window.matchMedia === "function";
    const reduced = hasMatchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    const finePointer = hasMatchMedia
      ? window.matchMedia("(pointer: fine)")
      : null;
    const sync = () => {
      const lowPower =
        typeof navigator !== "undefined" &&
        typeof navigator.hardwareConcurrency === "number" &&
        navigator.hardwareConcurrency <= 2;
      setAllowMotion(
        Boolean(reduced && finePointer && !reduced.matches && finePointer.matches && !lowPower),
      );
    };
    sync();
    reduced?.addEventListener?.("change", sync);
    finePointer?.addEventListener?.("change", sync);

    const onVis = () => setPaused(document.hidden);
    document.addEventListener("visibilitychange", onVis);

    let obs: IntersectionObserver | null = null;
    if (ref.current && typeof IntersectionObserver !== "undefined") {
      obs = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (entry) setPaused(document.hidden || !entry.isIntersecting);
        },
        { threshold: 0.1 },
      );
      obs.observe(ref.current);
    }

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      reduced?.removeEventListener?.("change", sync);
      finePointer?.removeEventListener?.("change", sync);
      document.removeEventListener("visibilitychange", onVis);
      obs?.disconnect();
    };
  }, [lowData]);

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!effectiveAllowMotion || paused || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const rx = Number((-((e.clientY - rect.top) / rect.height - 0.5) * 6).toFixed(2));
    const ry = Number((((e.clientX - rect.left) / rect.width - 0.5) * 7).toFixed(2));
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setTilt({ rx, ry });
    });
  }

  function onLeave() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setTilt({ rx: 0, ry: 0 });
  }

  return (
    <div
      ref={ref}
      data-paused={paused || !allowMotion ? "true" : "false"}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className="tf-scene-3d mt-6 hidden sm:block"
      aria-hidden="true"
    >
      <div
        className="tf-stage-3d min-h-[214px] rounded-xl border border-slate-700/80 bg-[#0d1629] p-4 shadow-xl"
        style={
          allowMotion && !paused
            ? { transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)` }
            : undefined
        }
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-indigo-300">
            <Code2 className="h-3.5 w-3.5" />
            {cfg.file}
          </span>
          <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] text-indigo-200">
            {cfg.tag}
          </span>
        </div>

        <div className="mt-3 space-y-1.5 rounded-lg border border-slate-800/90 bg-[#070d1a] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
          {cfg.lines.map((ln, idx) => (
            <div key={ln} className="flex items-center gap-2.5">
              <span className="w-3 text-right text-slate-600 tabular-nums">
                {idx + 1}
              </span>
              <span className="truncate">{ln}</span>
            </div>
          ))}
        </div>

        <div className="tf-layer-float-mid mt-3 flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#111c33] px-3 py-2 text-[11px] text-slate-200">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Cpu className="h-3.5 w-3.5 text-blue-400" />
            {cfg.badge}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            Verified
          </span>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
          <span>Supabase Auth · Server-Verified RBAC</span>
        </div>
      </div>
    </div>
  );
}
