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

const ALLOWED_METRICS = new Set(["LCP", "INP", "CLS", "FCP", "TTFB"]);
const UUID_SEGMENT_RE =
  /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi;
const NUMERIC_SEGMENT_RE = /\/\d+(?=\/|$)/g;

export function sanitizeWebVitalPathname(pathname: string): string {
  const base = (pathname || "/").split("?")[0].split("#")[0];
  return base
    .replace(UUID_SEGMENT_RE, "/:id")
    .replace(NUMERIC_SEGMENT_RE, "/:id")
    .slice(0, 120);
}

export function resolveVitalsEndpoint(
  env: {
    explicitEndpoint?: string;
    apiBaseUrl?: string;
    nodeEnv?: string;
  } = {
    explicitEndpoint: process.env.NEXT_PUBLIC_VITALS_ENDPOINT,
    apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL,
    nodeEnv: process.env.NODE_ENV,
  },
): string | null {
  const explicit = env.explicitEndpoint?.trim();
  if (explicit) return explicit;
  if (env.nodeEnv !== "production") return null;
  // Require an explicitly configured HTTPS API base URL (never the dev localhost fallback)
  // so production CSP connect-src is never violated in offline or local preview builds.
  const apiBase = env.apiBaseUrl?.trim();
  if (!apiBase || !apiBase.startsWith("https://")) return null;
  return `${apiBase.replace(/\/+$/, "")}/api/v1/telemetry/web-vitals`;
}

/**
 * Privacy-conscious Core Web Vitals collector (LCP, INP, CLS, FCP, TTFB).
 * Records aggregate timing metrics in memory (never collects PII, auth tokens,
 * or student code) and beacons sanitized route templates to FastAPI telemetry.
 */
export function WebVitalsReporter() {
  useReportWebVitals((metric) => {
    if (typeof window === "undefined" || !ALLOWED_METRICS.has(metric.name)) {
      return;
    }
    const entry: RecordedWebVital = {
      name: metric.name,
      value:
        Math.round(
          metric.name === "CLS" ? metric.value * 10000 : metric.value,
        ) / (metric.name === "CLS" ? 10000 : 1),
      rating: "rating" in metric ? String(metric.rating) : undefined,
      delta: typeof metric.delta === "number" ? metric.delta : undefined,
      recordedAt: Date.now(),
    };
    window.__tfWebVitals = {
      ...(window.__tfWebVitals ?? {}),
      [metric.name]: entry,
    };

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return;
    }

    const endpoint = resolveVitalsEndpoint();
    if (!endpoint) return;

    const payload = JSON.stringify({
      metric: entry.name,
      value: entry.value,
      rating:
        entry.rating === "good" ||
        entry.rating === "needs-improvement" ||
        entry.rating === "poor"
          ? entry.rating
          : null,
      pathname: sanitizeWebVitalPathname(window.location.pathname),
    });

    try {
      if (typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(
          endpoint,
          new Blob([payload], { type: "application/json" }),
        );
      } else {
        void fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
          credentials: "omit",
        }).catch(() => {});
      }
    } catch {
      // Never impact UX if telemetry delivery fails or user is offline
    }
  });

  return null;
}
