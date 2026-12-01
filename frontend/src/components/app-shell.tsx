import Link from "next/link";
import type { ReactNode } from "react";
import { AuthSessionSync } from "@/components/auth-session-sync";
import { LogoutButton } from "@/components/logout-button";
import { NavLinks } from "@/components/nav-links";
import { NotificationCenter } from "@/components/notification-center";
import { ThemeToggle } from "@/components/theme-toggle";
import { getAuthorizedPortals, PORTAL_LABELS } from "@/lib/auth/roles";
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
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 text-slate-900 backdrop-blur dark:border-slate-800 dark:bg-[#0b1221]/95 dark:text-slate-100">
        <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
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
            <ThemeToggle variant="surface" />
            <NotificationCenter
              accessToken={accessToken}
              activeRole={activeRole}
            />
            <span className="hidden max-w-[180px] truncate text-sm font-medium text-slate-700 dark:text-slate-200 sm:inline">
              {user.full_name || user.email}
            </span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col md:flex-row">
        <NavLinks
          layout="sidebar"
          navLinks={navLinks}
          activeRole={activeRole}
          authorizedPortals={getAuthorizedPortals(user.roles)}
        />

        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
