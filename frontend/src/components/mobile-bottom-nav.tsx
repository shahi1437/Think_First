"use client";

import {
  BookOpen,
  Calendar,
  ClipboardCheck,
  ClipboardList,
  Code2,
  ChartNoAxesColumn,
  GraduationCap,
  History,
  Home,
  Menu,
  RotateCcw,
  Settings,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { isNavLinkActive } from "@/components/nav-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { BottomSheet } from "@/components/ui/sheet";
import type { MessageKey } from "@/i18n";
import { useT } from "@/i18n/provider";
import { PORTAL_LABELS, PORTAL_PATHS } from "@/lib/auth/roles";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { useLowData } from "@/lib/low-data";
import { useOptionalRouter } from "@/lib/use-optional-router";
import type { RoleName } from "@/types/identity";

interface TabDef {
  href: string;
  labelKey: MessageKey;
  icon: LucideIcon;
}

const CLASSES_LINK: TabDef = {
  href: "/student/classes",
  labelKey: "nav.classes",
  icon: GraduationCap,
};

const STUDENT_TABS: readonly TabDef[] = [
  { href: "/student", labelKey: "nav.home", icon: Home },
  { href: "/student/lessons", labelKey: "nav.learn", icon: BookOpen },
  { href: "/student/problems", labelKey: "nav.practice", icon: Code2 },
  { href: "/student/community", labelKey: "nav.community", icon: Users },
];

const TEACHER_TABS: readonly TabDef[] = [
  { href: "/teacher", labelKey: "nav.home", icon: Home },
  { href: "/teacher/classes", labelKey: "nav.classes", icon: Users },
  {
    href: "/teacher/assignments",
    labelKey: "nav.assignments",
    icon: ClipboardList,
  },
  { href: "/teacher/profile", labelKey: "nav.me", icon: User },
];

const STUDENT_MORE_LINKS: readonly TabDef[] = [
  { href: "/student/daily-plan", labelKey: "nav.dailyPlan", icon: Calendar },
  {
    href: "/student/diagnostic",
    labelKey: "nav.diagnostic",
    icon: ClipboardCheck,
  },
  { href: "/student/dna", labelKey: "nav.learningDna", icon: ChartNoAxesColumn },
  { href: "/student/retention", labelKey: "nav.retention", icon: RotateCcw },
  { href: "/student/history", labelKey: "nav.history", icon: History },
  {
    href: "/student/assignments",
    labelKey: "nav.assignments",
    icon: ClipboardList,
  },
  CLASSES_LINK,
  { href: "/student/profile", labelKey: "nav.me", icon: User },
  { href: "/student/settings", labelKey: "nav.settings", icon: Settings },
];

interface MobileBottomNavProps {
  activeRole: RoleName;
  authorizedPortals?: RoleName[];
}

export function MobileBottomNav({
  activeRole,
  authorizedPortals = [],
}: MobileBottomNavProps) {
  const pathname = usePathname() ?? "";
  const router = useOptionalRouter();
  const { lowData } = useLowData();
  const prefetchedRef = useRef<Set<string>>(new Set());
  const { t, tHint, isBn } = useT();
  const [moreOpen, setMoreOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  const handleIntentPrefetch = useCallback(
    (href: string) => {
      if (lowData || typeof window === "undefined") return;
      if (isNavLinkActive(pathname, href) || prefetchedRef.current.has(href)) {
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      prefetchedRef.current.add(href);
      try {
        router?.prefetch(href);
      } catch {
        // Best-effort prefetch
      }
    },
    [lowData, pathname, router],
  );

  const enabled =
    isFeatureEnabled("FF_BOTTOM_NAV") &&
    (activeRole === "student" || activeRole === "teacher");

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const vv = window.visualViewport;
    if (!vv) return;

    const checkKeyboard = () => {
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.isContentEditable);
      const viewportShrunk = vv.height < window.innerHeight * 0.75;
      setKeyboardOpen(isInputFocused && viewportShrunk);
    };

    vv.addEventListener("resize", checkKeyboard);
    window.addEventListener("focusin", checkKeyboard);
    window.addEventListener("focusout", checkKeyboard);
    return () => {
      vv.removeEventListener("resize", checkKeyboard);
      window.removeEventListener("focusin", checkKeyboard);
      window.removeEventListener("focusout", checkKeyboard);
    };
  }, [enabled]);

  if (!enabled || keyboardOpen) {
    return null;
  }

  // With groups turned off, My Classes takes the fourth tab and leaves the menu.
  const social = isFeatureEnabled("FF_SOCIAL");
  const tabs =
    activeRole === "teacher"
      ? TEACHER_TABS
      : social
        ? STUDENT_TABS
        : STUDENT_TABS.map((tab) =>
            tab.href === "/student/community" ? CLASSES_LINK : tab,
          );
  const menuLinks = social
    ? STUDENT_MORE_LINKS
    : STUDENT_MORE_LINKS.filter((item) => item.href !== CLASSES_LINK.href);
  const moreIsActive =
    activeRole === "student" &&
    menuLinks.some((item) => isNavLinkActive(pathname, item.href));

  return (
    <>
      <nav
        aria-label="Mobile bottom navigation"
        data-testid="mobile-bottom-nav"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md dark:border-slate-800 dark:bg-[#0b1221]/95 md:hidden"
      >
        <div className={`mx-auto grid max-w-lg grid-cols-5`}>
          {tabs.map((tab) => {
            const active = isNavLinkActive(pathname, tab.href);
            const Icon = tab.icon;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                prefetch={false}
                onMouseEnter={() => handleIntentPrefetch(tab.href)}
                onTouchStart={() => handleIntentPrefetch(tab.href)}
                aria-current={active ? "page" : undefined}
                className={`tf-btn-press relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
                  active
                    ? "text-indigo-700 dark:text-indigo-300"
                    : "text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-0 h-1 rounded-full bg-indigo-600 transition-all duration-200 dark:bg-indigo-400 ${
                    active ? "w-8 opacity-100" : "w-0 opacity-0"
                  }`}
                />
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate leading-tight">
                  {t(tab.labelKey)}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-label={t("nav.menu")}
            data-testid="mobile-more-button"
            className={`tf-btn-press relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 ${
              moreIsActive || moreOpen
                ? "text-indigo-700 dark:text-indigo-300"
                : "text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-0 h-1 rounded-full bg-indigo-600 transition-all duration-200 dark:bg-indigo-400 ${
                moreIsActive || moreOpen ? "w-8 opacity-100" : "w-0 opacity-0"
              }`}
            />
            <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="max-w-full truncate leading-tight">
              {t("nav.menu")}
            </span>
          </button>
        </div>
      </nav>

      <BottomSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={t("nav.menu")}
        closeLabel={t("common.close")}
        testId="mobile-more-sheet"
      >
        <div className="space-y-4">
          {activeRole === "student" ? (
            <div className="grid grid-cols-2 gap-2">
              {menuLinks.map((item) => {
                const Icon = item.icon;
                const active = isNavLinkActive(pathname, item.href);
                const { primary, hint } = tHint(item.labelKey);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onTouchStart={() => handleIntentPrefetch(item.href)}
                    onClick={() => setMoreOpen(false)}
                    className={`flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors ${
                      active
                        ? "border-indigo-400 bg-indigo-50 text-indigo-900 dark:border-indigo-500/60 dark:bg-indigo-950/60 dark:text-indigo-100"
                        : "border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Icon
                      className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate">
                      {primary}
                      {isBn && hint ? (
                        <span className="block truncate text-[10px] font-normal opacity-65">
                          {hint}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                );
              })}
            </div>
          ) : null}

          {authorizedPortals.length > 1 ? (
            <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t("nav.authorizedPortals")}
              </p>
              <div className="flex flex-wrap gap-2">
                {authorizedPortals.map((portal) => (
                  <Link
                    key={portal}
                    href={PORTAL_PATHS[portal]}
                    onClick={() => setMoreOpen(false)}
                    className={`inline-flex min-h-[44px] items-center rounded-xl px-3.5 text-xs font-semibold ${
                      activeRole === portal
                        ? "bg-indigo-600 text-white"
                        : "border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"
                    }`}
                  >
                    {PORTAL_LABELS[portal]}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t("common.language")}
              </span>
              <LanguageSwitch variant="surface" />
            </div>
            <ThemeToggle variant="surface" />
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
