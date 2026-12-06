"use client";

import { useReportWebVitals } from "next/web-vitals";

export interface RecordedWebVital {
  name: string;
  value: number;
  rating?: string;
  delta?: number;
  recordedAt: number;
}

declare global {
  interface Window {
    __tfWebVitals?: Record<string, RecordedWebVital>;
  }
}

/**
 * Privacy-conscious Core Web Vitals collector (LCP, INP, CLS, FCP, TTFB).
 * Records aggregate timing metrics in memory (never collects PII, auth tokens,
 * or student code) and optionally beacons to a configured analytics endpoint.
 */
export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    if (typeof window === "undefined") return;
    const entry: RecordedWebVital = {
      name: metric.name,
      value: Math.round(metric.name === "CLS" ? metric.value * 10000 : metric.value) / (metric.name === "CLS" ? 10000 : 1),
      rating: "rating" in metric ? String(metric.rating) : undefined,
      delta: typeof metric.delta === "number" ? metric.delta : undefined,
      recordedAt: Date.now(),
    };
    window.__tfWebVitals = {
      ...(window.__tfWebVitals ?? {}),
      [metric.name]: entry,
    };

    const endpoint = process.env.NEXT_PUBLIC_VITALS_ENDPOINT;
    if (endpoint && typeof navigator.sendBeacon === "function") {
      try {
        const body = JSON.stringify({
          metric: entry.name,
          value: entry.value,
          rating: entry.rating,
          pathname: window.location.pathname,
        });
        navigator.sendBeacon(
          endpoint,
          new Blob([body], { type: "application/json" }),
        );
      } catch {
        // Ignore beacon failures cleanly
      }
    }
  });

  return null;
}
