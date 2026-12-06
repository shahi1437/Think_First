import {
  ArrowRight,
  BookOpen,
  Bug,
  CheckCircle2,
  ClipboardList,
  Code2,
  Compass,
  GraduationCap,
  Layers,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  TrendingUp,
  Users,
} from "lucide-react";
import Link from "next/link";
import { PublicFooter } from "@/components/public-footer";
import { PublicNavbar } from "@/components/public-navbar";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { PwaInstallSection } from "@/components/pwa/pwa-install-section";
import { HeroWorkspace3DLoader } from "@/components/three-d/hero-workspace-3d-loader";

const supportedLanguages = [
  {
    name: "Python 3",
    runtime: "ML Error Classifier + Sandbox",
    detail: "24 guided lessons, diagnostics, and adaptive problems",
  },
  {
    name: "JavaScript",
    runtime: "Node.js Isolated Sandbox",
    detail: "Independent lesson track and rule-based error diagnosis",
  },
  {
    name: "C (GCC)",
    runtime: "Compiled Native Sandbox",
    detail: "Compiler diagnostics, memory safety, and test verification",
  },
  {
    name: "C++ (GCC)",
    runtime: "Modern STL Sandbox",
    detail: "Algorithmic practice with hidden test-case verification",
  },
  {
    name: "Java",
    runtime: "OpenJDK Sandbox",
    detail: "Object-oriented coursework with full compile/runtime checks",
  },
];

const portalCards = [
  {
    role: "STUDENT LOGIN",
    href: "/login/student",
    icon: GraduationCap,
    description:
      "Access multi-language lessons, adaptive problems, AI debugging timelines, class assignments, and spaced retention checks.",
    buttonStyle:
      "bg-indigo-600 text-white hover:bg-indigo-500 focus-visible:outline-indigo-400",
    cardBorder:
      "border-indigo-500/35 bg-[#0e172a] hover:border-indigo-400/70",
    iconBg: "bg-indigo-500/15 text-indigo-300",
  },
  {
    role: "TEACHER LOGIN",
    href: "/login/teacher",
    icon: Users,
    description:
      "Manage classes and invite codes, publish version-pinned coding assignments, review Judge0 attempts, and publish audited grades.",
    buttonStyle:
      "bg-white text-slate-950 hover:bg-slate-100 focus-visible:outline-white",
    cardBorder: "border-slate-800 bg-[#0e172a] hover:border-slate-600",
    iconBg: "bg-blue-500/15 text-blue-300",
  },
  {
    role: "ADMIN LOGIN",
    href: "/login/admin",
    icon: ShieldCheck,
    description:
      "Oversee users and role permissions, validate problems and lessons against Judge0, manage RAG documents, and inspect live health.",
    buttonStyle:
      "border border-slate-600 bg-slate-800 text-white hover:bg-slate-700 focus-visible:outline-slate-400",
    cardBorder: "border-slate-800 bg-[#0e172a] hover:border-slate-600",
    iconBg: "bg-slate-700/80 text-slate-200",
  },
];

const features = [
  {
    icon: TerminalSquare,
    title: "Isolated Sandbox Execution",
    description:
      "Run and submit Python, JavaScript, C, C++, and Java code against real public and hidden test cases with deterministic verdicts.",
  },
  {
    icon: Bug,
    title: "Error Diagnosis & Timelines",
    description:
      "Classify syntax, runtime, indexing, loop, and logic mistakes clearly and inspect chronological debugging journeys per problem.",
  },
  {
    icon: Sparkles,
    title: "Socratic AI Mentoring (EN & বাংলা)",
    description:
      "Receive progressive guiding questions grounded in approved RAG curriculum without leaking full solutions or hidden tests.",
  },
  {
    icon: BookOpen,
    title: "Adaptive Lessons & Diagnostics",
    description:
      "Start with structured foundation lessons or take an 8-domain adaptive diagnostic to personalize your daily study plan.",
  },
  {
    icon: TrendingUp,
    title: "Verified Learning Progress",
    description:
      "Separate execution-verified mastery from estimates using Learning DNA, independent transfer tasks, and 24-hour spaced retention.",
  },
  {
    icon: ClipboardList,
    title: "Academic Classrooms & Grading",
    description:
      "Enroll via rate-limited class codes, submit version-pinned assignments, handle revision requests, and review teacher feedback.",
  },
];

const steps = [
  {
    step: "01",
    title: "Create Your Account",
    description:
      "Register with email verification, choose your programming language, and set your daily practice target.",
  },
  {
    step: "02",
    title: "Calibrate Starting Track",
    description:
      "Begin guided beginner lessons or complete an adaptive diagnostic to map your initial Skill Graph.",
  },
  {
    step: "03",
    title: "Execute, Diagnose & Reason",
    description:
      "Write code in Monaco, run isolated sandbox tests, review error diagnosis, and work through Socratic hints.",
  },
  {
    step: "04",
    title: "Prove Independent Retention",
    description:
      "Solve zero-hint transfer problems, pass 24-hour delayed retention checks, and complete graded coursework.",
  },
];

export default function LandingPage() {
  return (
    <div className="tf-portal-canvas flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <PublicNavbar />

      {/* Hero Section — Immediate LCP (no opacity-0 delay on above-the-fold text) */}
      <section className="border-b border-slate-800/90 bg-[#070d1a] text-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-md border border-indigo-400/30 bg-indigo-500/10 px-3 py-1 font-mono text-xs font-medium text-indigo-200">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                Think First. Code Better.
              </div>

              <h1 className="mt-5 text-3xl font-semibold tracking-tight text-white sm:text-5xl sm:leading-[1.1]">
                Learn programming through real execution, error diagnosis, and
                Socratic reasoning
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300">
                Think_First (CodeMentor AI) guides learners across Python,
                JavaScript, C, C++, and Java—combining isolated sandbox tests,
                ML error classification, bilingual Socratic hints, and academic
                classrooms in one focused workspace.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  href="/register"
                  prefetch={false}
                  className="tf-btn-press inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 sm:text-base"
                >
                  <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  Create Student Account
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#how-it-works"
                  className="tf-btn-press inline-flex min-h-[46px] items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/80 px-5 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:border-slate-500 hover:bg-slate-800 sm:text-base"
                >
                  <Compass
                    className="h-4 w-4 text-indigo-300"
                    aria-hidden="true"
                  />
                  See How It Works
                </a>
                <InstallAppButton variant="hero" />
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-5 font-mono text-xs text-slate-400">
                <Code2 className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                <span>Isolated sandbox:</span>
                {["Python", "JavaScript", "C", "C++", "Java"].map((lang) => (
                  <span
                    key={lang}
                    className="rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-[11px] text-slate-200"
                  >
                    {lang}
                  </span>
                ))}
              </div>
            </div>

            {/* Interactive Lightweight 3D Workspace & Socratic Mentor Showcase */}
            <div className="lg:col-span-6">
              <HeroWorkspace3DLoader />
            </div>
          </div>

          {/* Three Dedicated Role Login Portals */}
          <div id="portals" className="mt-14 border-t border-slate-800/90 pt-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-400">
                Choose Your Authorized Portal
              </p>
              <p className="font-mono text-[11px] text-slate-400">
                Server-verified RBAC · Isolated Role Workspaces
              </p>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {portalCards.map((portal) => {
                const Icon = portal.icon;
                return (
                  <div
                    key={portal.role}
                    className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${portal.cardBorder}`}
                  >
                    <div>
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-lg ${portal.iconBg}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <h2 className="text-sm font-semibold tracking-tight text-white">
                          {portal.role}
                        </h2>
                      </div>
                      <p className="mt-3 text-sm leading-relaxed text-slate-300">
                        {portal.description}
                      </p>
                    </div>

                    <Link
                      href={portal.href}
                      prefetch={false}
                      className={`tf-btn-press mt-5 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${portal.buttonStyle}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span>{portal.role}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <main className="flex-1">
        {/* Supported Languages Strip */}
        <section
          aria-labelledby="languages-heading"
          className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0b1221]"
        >
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  Five Supported Runtimes
                </p>
                <h2
                  id="languages-heading"
                  className="mt-1.5 text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl"
                >
                  Independent progress per programming language
                </h2>
              </div>
              <p className="max-w-md text-sm text-slate-600 dark:text-slate-400">
                Switch languages at any time without losing lessons, Skill Graph
                nodes, or submission history in another language.
              </p>
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {supportedLanguages.map((lang) => (
                <div
                  key={lang.name}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/70"
                >
                  <p className="font-mono text-sm font-semibold text-slate-950 dark:text-white">
                    {lang.name}
                  </p>
                  <p className="mt-1 font-mono text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                    {lang.runtime}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {lang.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Platform Capabilities Section */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20"
        >
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400">
              Platform Capabilities
            </p>
            <h2
              id="features-heading"
              className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-3xl"
            >
              Everything learners and instructors need for coding mastery
            </h2>
            <p className="mt-3 text-base text-slate-600 dark:text-slate-400">
              Built around verifiable code execution rather than passive reading
              or copy-paste answer generation.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className="tf-card-interactive group rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-indigo-600 transition-colors group-hover:border-indigo-200 group-hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-300 dark:group-hover:border-indigo-700 dark:group-hover:bg-indigo-950/60">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-slate-950 dark:text-white">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {feature.description}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* How It Works Section */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="border-y border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0b1221]"
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400">
                Learning Workflow
              </p>
              <h2
                id="how-it-works-heading"
                className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-3xl"
              >
                A four-step path from first program to verified retention
              </h2>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 dark:border-slate-800 dark:bg-slate-900/70"
                >
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-mono text-xs font-semibold text-white tabular-nums">
                    {item.step}
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-slate-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Verified Learning Progress & Academic Role Separation Section */}
        <section
          id="about"
          aria-labelledby="about-heading"
          className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20"
        >
          <div className="grid items-stretch gap-8 rounded-2xl border border-slate-200 bg-white p-7 dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-12 lg:p-10">
            <div className="flex flex-col justify-between lg:col-span-7">
              <div>
                <p className="font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  Verified Learning Progress
                </p>
                <h2
                  id="about-heading"
                  className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-3xl"
                >
                  Built for deep comprehension, not shortcut copying
                </h2>
                <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300">
                  Think_First separates execution-verified mastery from
                  early-stage practice. Skills advance to{" "}
                  <span className="font-medium text-slate-900 dark:text-white">
                    Independent
                  </span>{" "}
                  only after passing real hidden sandbox tests without hints,
                  and reach{" "}
                  <span className="font-medium text-slate-900 dark:text-white">
                    Retained
                  </span>{" "}
                  only after passing a delayed check at least 24 hours later.
                </p>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                    <Layers className="h-4 w-4" aria-hidden="true" />
                    Strict Hint Policy
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Teachers configure per-assignment hint limits enforced
                    server-side against persisted Mentor records.
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-300">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Database-Enforced Isolation
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    PostgreSQL Row-Level Security isolates student submissions,
                    grades, class rosters, and teacher feedback.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-6 dark:border-slate-800 dark:bg-[#0b1221] lg:col-span-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                  Role-Separated Academic Experience
                </h3>
                <ul className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Students</strong> learn across 5 languages,
                      practice debugging, and prove long-term retention.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Teachers</strong> create classes, publish
                      version-pinned assignments, and grade with audit trails.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-slate-700 dark:text-slate-400"
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Administrators</strong> govern users, validate
                      curriculum on Judge0, and monitor system health.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <Link
                  href="/register"
                  prefetch={false}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 transition-colors hover:text-indigo-600 hover:underline dark:text-indigo-300 dark:hover:text-indigo-200"
                >
                  Start as a Student
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Cross-Platform PWA Install Section */}
        <PwaInstallSection />
      </main>

      <PublicFooter />
    </div>
  );
}
