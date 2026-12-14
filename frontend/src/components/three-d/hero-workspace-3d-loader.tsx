"use client";

import dynamic from "next/dynamic";
import { useLowData } from "@/lib/low-data";

function HeroWorkspaceStaticFallback() {
  return (
    <div
      className="mx-auto min-h-[456px] w-full max-w-xl rounded-2xl border border-slate-700/80 bg-[#0d1629] p-4 shadow-2xl sm:p-5"
      aria-label="Multi-language coding workspace preview"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
          <span className="h-2.5 w-2.5 rounded-full bg-slate-600" />
          <span className="h-2.5 w-2.5 rounded-full bg-indigo-400" />
          <span className="ml-1 font-mono text-xs text-slate-300">
            sum_range.py
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          Python · JS · C · C++ · Java
        </span>
      </div>
      <pre className="mt-3 overflow-x-auto rounded-xl border border-slate-800 bg-[#070d1a] p-3.5 font-mono text-xs leading-relaxed text-slate-200">
{`1  def sum_up_to(n):
2      total = 0
3      for i in range(1, n):
4          total += i
5      return total`}
      </pre>
      <div className="mt-3 rounded-xl border border-indigo-500/30 bg-[#131f3b] p-3.5 text-xs text-slate-200">
        <p className="font-semibold text-indigo-200">
          Socratic AI Mentor · Loop Boundary Error
        </p>
        <p className="mt-1 text-slate-300">
          When n = 5, which final integer does range(1, n) stop before reaching?
        </p>
      </div>
    </div>
  );
}

const LazyHeroWorkspace3D = dynamic(
  () =>
    import("@/components/three-d/hero-workspace-3d").then(
      (mod) => mod.HeroWorkspace3D,
    ),
  {
    ssr: false,
    loading: () => <HeroWorkspaceStaticFallback />,
  },
);

export function HeroWorkspace3DLoader() {
  const { lowData } = useLowData();
  if (lowData) {
    return <HeroWorkspaceStaticFallback />;
  }
  return <LazyHeroWorkspace3D />;
}
