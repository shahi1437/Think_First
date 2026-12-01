"use client";

import dynamic from "next/dynamic";

interface AuthStage3DLoaderProps {
  accent?: "teal" | "indigo" | "slate";
}

function AuthStageFallback() {
  return (
    <div
      className="mt-6 hidden min-h-[214px] rounded-xl border border-slate-800 bg-[#0d1629] p-4 sm:block"
      aria-hidden="true"
    >
      <div className="h-3 w-28 rounded bg-slate-800" />
      <div className="mt-3 space-y-2 rounded-lg bg-[#070d1a] p-3">
        <div className="h-2.5 w-4/5 rounded bg-slate-800" />
        <div className="h-2.5 w-3/4 rounded bg-slate-800" />
        <div className="h-2.5 w-2/3 rounded bg-slate-800" />
      </div>
    </div>
  );
}

const LazyAuthStage3D = dynamic(
  () =>
    import("@/components/three-d/auth-stage-3d").then((mod) => mod.AuthStage3D),
  {
    ssr: false,
    loading: () => <AuthStageFallback />,
  },
);

export function AuthStage3DLoader({ accent }: AuthStage3DLoaderProps) {
  return <LazyAuthStage3D accent={accent} />;
}
