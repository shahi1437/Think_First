import { CheckCircle2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { LanguageSwitch } from "@/components/language-switch";
import { PublicFooter } from "@/components/public-footer";
import { Tx } from "@/i18n/phrases";
import { PublicNavbar } from "@/components/public-navbar";
import { AuthStage3DLoader } from "@/components/three-d/auth-stage-3d-loader";

interface AuthPortalShellProps {
  badge: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  accent?: "teal" | "indigo" | "slate";
  highlights?: string[];
  children: ReactNode;
  footerLinks?: Array<{ href: string; label: string }>;
}

const ACCENT_MAP = {
  teal: "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800/60",
  indigo:
    "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800/60",
  slate:
    "bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
};

const PANEL_HEADINGS: Record<"teal" | "indigo" | "slate", { kicker: string; heading: string }> = {
  teal: {
    kicker: "For students",
    heading: "Write code, find your mistake, learn by thinking",
  },
  indigo: {
    kicker: "For teachers",
    heading: "Your classes, assignments and grades",
  },
  slate: {
    kicker: "For admins",
    heading: "Run the platform safely",
  },
};

const DEFAULT_HIGHLIGHTS: Record<"teal" | "indigo" | "slate", string[]> = {
  teal: [
    "Learn Python, JavaScript, C, C++, and Java with real code tests",
    "Find your mistakes with hints in Bangla and English",
    "See My Skills, Today’s Tasks and Quick Reviews in one place",
  ],
  indigo: [
    "Manage classes, class codes and assignments",
    "See every attempt, ask for changes and give marks",
    "See where your class is stuck",
  ],
  slate: [
    "Manage people, teacher invitations and permissions",
    "Create and check problems, lessons, tests and AI sources",
    "Watch the database, code runner, AI and activity log",
  ],
};

export function AuthPortalShell({
  badge,
  title,
  subtitle,
  icon: Icon,
  accent = "indigo",
  highlights,
  children,
  footerLinks = [],
}: AuthPortalShellProps) {
  const panelHighlights = highlights ?? DEFAULT_HIGHLIGHTS[accent];
  const panelCopy = PANEL_HEADINGS[accent];

  return (
    <div className="tf-portal-canvas flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <PublicNavbar />

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full max-w-5xl space-y-6">
          <div className="grid overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-12">
            {/* On a phone the form comes first, so this panel is for wide screens only. */}
            {/* Left Architectural & 3D Brand Panel (distinct copy — zero duplication) */}
            <aside className="hidden flex-col justify-between bg-[#070d1a] p-7 text-white sm:p-9 lg:col-span-5 lg:flex">
              <div>
                <div className="flex items-center gap-3">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-400/30 bg-indigo-500/15 text-indigo-300">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="font-mono text-[11px] font-medium text-indigo-300">
                      <Tx text={panelCopy.kicker} />
                    </p>
                    <p className="text-xs text-slate-400">
                      Think First. Code Better.
                    </p>
                  </div>
                </div>

                <h2 className="mt-5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                  <Tx text={panelCopy.heading} />
                </h2>

                <AuthStage3DLoader accent={accent} />

                <ul className="mt-6 space-y-2.5 text-xs leading-relaxed text-slate-300 sm:text-sm">
                  {panelHighlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400"
                        aria-hidden="true"
                      />
                      <span><Tx text={item} /></span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-7 border-t border-slate-800/90 pt-4 text-xs text-slate-400">
                <Tx text="Your account and work stay private." />
              </div>
            </aside>

            {/* Right Form Area (immediately interactive, never blocked by animation) */}
            <div className="p-6 sm:p-9 lg:col-span-7">
              <div className="mb-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${ACCENT_MAP[accent]}`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span><Tx text={badge} /></span>
                  </span>
                  <div className="flex items-center gap-2">
                    <LanguageSwitch variant="compact" />
                    <span className="hidden font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:inline">
                      Think_First · CodeMentor AI
                    </span>
                  </div>
                </div>

                <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                  <Tx text={title} />
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
                  <Tx text={subtitle} />
                </p>
              </div>

              {children}
            </div>
          </div>

          {footerLinks.length > 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
              {footerLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="font-medium text-slate-700 transition-colors hover:text-indigo-600 hover:underline dark:text-slate-300 dark:hover:text-indigo-300"
                >
                  <Tx text={item.label} />
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
