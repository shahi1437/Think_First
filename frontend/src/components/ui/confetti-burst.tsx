"use client";

import { useEffect, useState } from "react";
import { useLowData } from "@/lib/low-data";

const CONFETTI_DOTS = [
  { left: "12%", color: "#6366f1", delay: "0ms" },
  { left: "26%", color: "#10b981", delay: "70ms" },
  { left: "40%", color: "#f59e0b", delay: "120ms" },
  { left: "54%", color: "#ec4899", delay: "40ms" },
  { left: "68%", color: "#14b8a6", delay: "90ms" },
  { left: "82%", color: "#818cf8", delay: "150ms" },
] as const;

export function ConfettiBurst({ active }: { active: boolean }) {
  const { lowData } = useLowData();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!active || lowData) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const startTimer = window.setTimeout(() => setVisible(true), 0);
    const stopTimer = window.setTimeout(() => setVisible(false), 1400);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(stopTimer);
    };
  }, [active, lowData]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-20 overflow-hidden"
    >
      {CONFETTI_DOTS.map((dot, idx) => (
        <span
          key={idx}
          style={{
            left: dot.left,
            backgroundColor: dot.color,
            animationDelay: dot.delay,
          }}
          className="absolute top-1 h-2.5 w-2.5 animate-ping rounded-full opacity-80"
        />
      ))}
    </div>
  );
}
