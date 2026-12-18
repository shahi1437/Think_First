"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useLowData } from "@/lib/low-data";

interface IdleRoutePrefetcherProps {
  routes: readonly string[];
}

export function IdleRoutePrefetcher({ routes }: IdleRoutePrefetcherProps) {
  const router = useRouter();
  const { lowData } = useLowData();
  const routesKey = routes.join("|");

  useEffect(() => {
    if (lowData || typeof window === "undefined") return;
    if (typeof navigator !== "undefined") {
      if (navigator.onLine === false) return;
      const nav = navigator as Navigator & {
        connection?: { saveData?: boolean };
      };
      if (nav.connection?.saveData) return;
    }

    const targets = routesKey ? routesKey.split("|").filter(Boolean) : [];
    if (targets.length === 0) return;

    const runPrefetch = () => {
      for (const href of targets) {
        try {
          router.prefetch(href);
        } catch {
          // Best-effort prefetch
        }
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(runPrefetch, { timeout: 2500 });
      return () => {
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timer = window.setTimeout(runPrefetch, 1200);
    return () => window.clearTimeout(timer);
  }, [lowData, router, routesKey]);

  return null;
}
