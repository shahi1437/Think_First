"use client";

import { RefreshCw } from "lucide-react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { useContext, useRef, useState, type ReactNode } from "react";
import { useT } from "@/i18n/provider";
import { useLowData } from "@/lib/low-data";

const PULL_THRESHOLD_PX = 72;

interface PullToRefreshProps {
  children: ReactNode;
  onRefresh?: () => Promise<void> | void;
}

export function PullToRefresh({ children, onRefresh }: PullToRefreshProps) {
  const router = useContext(AppRouterContext);
  const { t } = useT();
  const { lowData } = useLowData();
  const startYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return Boolean(
      target.closest(".monaco-editor, textarea, input, select, [contenteditable]"),
    );
  }

  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (refreshing || window.scrollY > 0 || isInteractiveTarget(e.target)) {
      startYRef.current = null;
      return;
    }
    startYRef.current = e.touches[0]?.clientY ?? null;
  }

  function handleTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (startYRef.current === null || refreshing) return;
    if (window.scrollY > 0) {
      startYRef.current = null;
      setPullDistance(0);
      return;
    }
    const currentY = e.touches[0]?.clientY ?? startYRef.current;
    const delta = currentY - startYRef.current;
    if (delta > 0) {
      setPullDistance(Math.min(110, delta * 0.55));
    } else {
      setPullDistance(0);
    }
  }

  async function handleTouchEnd() {
    if (startYRef.current === null) return;
    startYRef.current = null;
    if (pullDistance >= PULL_THRESHOLD_PX && !refreshing) {
      setRefreshing(true);
      setPullDistance(48);
      try {
        if (onRefresh) {
          await onRefresh();
        } else {
          router?.refresh();
        }
      } finally {
        window.setTimeout(() => {
          setRefreshing(false);
          setPullDistance(0);
        }, 450);
      }
    } else {
      setPullDistance(0);
    }
  }

  const showIndicator = pullDistance > 16 || refreshing;

  return (
    <div
      data-testid="pull-to-refresh"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => {
        void handleTouchEnd();
      }}
    >
      {showIndicator ? (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-indigo-200/80 bg-indigo-50/90 px-3 py-2 text-xs font-semibold text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-950/60 dark:text-indigo-200"
          style={
            lowData
              ? undefined
              : {
                  transform: `translateY(${Math.min(12, pullDistance * 0.12)}px)`,
                }
          }
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              refreshing ? "motion-safe:animate-spin" : ""
            }`}
            aria-hidden="true"
          />
          <span>
            {refreshing ? t("common.refreshing") : t("common.pullToRefresh")}
          </span>
        </div>
      ) : null}
      {children}
    </div>
  );
}
