import Link from "next/link";
import type { ReactNode } from "react";
import { AuthSessionSync } from "@/components/auth-session-sync";
import { LanguageSwitch } from "@/components/language-switch";
import { LogoutButton } from "@/components/logout-button";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { NavLinks } from "@/components/nav-links";
import { NotificationCenter } from "@/components/notification-center";
import { ProfileAvatar, ProfileDisplayName } from "@/components/profile-avatar";
import { OfflineStatusBanner } from "@/components/pwa/offline-status-banner";
import { ThemeToggle } from "@/components/theme-toggle";
import { getAuthorizedPortals, PORTAL_LABELS } from "@/lib/auth/roles";
import { isFeatureEnabled } from "@/lib/feature-flags";
import type { RoleName, UserMeResponse } from "@/types/identity";

interface NavLink {
  href: string;
  label: string;
}

interface AppShellProps {
  user: UserMeResponse;
  accessToken?: string;
  activeRole: RoleName;
  navLinks: NavLink[];
  children: ReactNode;
}

const PORTAL_BADGE_STYLE: Record<RoleName, string> = {
  student:
    "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-200",
  teacher:
    "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/60 dark:bg-indigo-950/60 dark:text-indigo-200",
  admin:
    "border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",
};

export function AppShell({
  user,
  accessToken,
  activeRole,
  navLinks,
  children,
}: AppShellProps) {
  return (
    <div className="tf-portal-canvas flex min-h-screen flex-col overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <AuthSessionSync activeRole={activeRole} />
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top,0px)] text-slate-900 backdrop-blur dark:border-slate-800 dark:bg-[#0b1221]/95 dark:text-slate-100">
        <div className="flex h-16 items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 font-mono text-xs font-semibold tracking-tight text-white ring-1 ring-inset ring-indigo-500/20">
              TF
            </span>
            <div className="leading-tight">
              <span className="block text-sm font-semibold tracking-tight text-slate-950 dark:text-white sm:text-base">
                Think_First
              </span>
              <span className="hidden text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:block">
                CodeMentor AI · {PORTAL_LABELS[activeRole]} Portal
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <span
              className={`hidden rounded-md border px-2.5 py-1 text-xs font-medium md:inline-flex ${PORTAL_BADGE_STYLE[activeRole]}`}
            >
              {PORTAL_LABELS[activeRole]} Portal
            </span>
            <div className="hidden sm:inline-flex">
              <LanguageSwitch variant="surface" />
            </div>
            <ThemeToggle variant="surface" />
            <NotificationCenter
              accessToken={accessToken}
              activeRole={activeRole}
            />
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1 focus-visible:outline focus-visible:outline-indigo-500">
                {accessToken ? (
                  <ProfileAvatar
                    key={user.id}
                    accessToken={accessToken}
                    name={user.full_name || ""}
                    email={user.email}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white"
                  >
                    {(user.full_name || user.email)
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((word) => word[0])
                      .join("")
                      .toUpperCase()}
                  </span>
                )}
                <span className="sr-only sm:not-sr-only sm:max-w-32 sm:truncate">
                  <ProfileDisplayName
                    accessToken={accessToken}
                    name={user.full_name || user.email}
                  />
                </span>
              </summary>
              <div className="absolute right-0 mt-1 grid w-52 max-w-[calc(100vw-1.5rem)] gap-1 rounded-xl border border-slate-200 bg-white p-2.5 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <p className="px-2 py-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {PORTAL_LABELS[activeRole]} account
                </p>
                <Link
                  href={`/${activeRole}/profile`}
                  className="rounded-lg px-2 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  My profile
                </Link>
                <Link
                  href={`/${activeRole}/profile?edit=1`}
                  className="rounded-lg px-2 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  Edit profile
                </Link>
                <Link
                  href={`/${activeRole}/profile#account-settings`}
                  className="rounded-lg px-2 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  Account settings
                </Link>
                {activeRole === "student" && (
                  <Link
                    href="/student/settings"
                    className="rounded-lg px-2 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                  >
                    Learning preferences
                  </Link>
                )}
                <Link
                  href={`/forgot-password?portal=${activeRole}`}
                  className="rounded-lg px-2 py-1.5 font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  Password recovery
                </Link>
                <div className="mt-1 border-t border-slate-200 pt-1.5 dark:border-slate-700">
                  <LogoutButton />
                </div>
              </div>
            </details>
          </div>
        </div>
      </header>

      <OfflineStatusBanner />

      <div className="flex flex-1 flex-col md:flex-row">
        <NavLinks
          layout="sidebar"
          navLinks={navLinks}
          activeRole={activeRole}
          authorizedPortals={getAuthorizedPortals(user.roles)}
        />

        <main
          className={`min-w-0 flex-1 ${
            isFeatureEnabled("FF_BOTTOM_NAV") &&
            (activeRole === "student" || activeRole === "teacher")
              ? "pb-20 md:pb-0"
              : ""
          }`}
        >
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {children}
          </div>
        </main>
      </div>

      <MobileBottomNav
        activeRole={activeRole}
        authorizedPortals={getAuthorizedPortals(user.roles)}
      />
    </div>
  );
}
