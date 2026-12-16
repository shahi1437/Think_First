"use client";

import { useEffect, useState } from "react";
import { useLowData } from "@/lib/low-data";

interface CountUpNumberProps {
  value: number;
  suffix?: string;
  className?: string;
}

export function CountUpNumber({
  value,
  suffix = "",
  className = "",
}: CountUpNumberProps) {
  const { lowData } = useLowData();
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (
      lowData ||
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      const id = window.setTimeout(() => setShown(value), 0);
      return () => window.clearTimeout(id);
    }

    const start = 0;
    const duration = 380;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setShown(Math.round(start + (value - start) * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, lowData]);

  return (
    <span className={className}>
      {shown}
      {suffix}
    </span>
  );
}
