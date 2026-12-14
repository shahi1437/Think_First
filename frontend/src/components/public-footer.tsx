"use client";

import Link from "next/link";
import { useT } from "@/i18n/provider";

export function PublicFooter() {
  const { t, isBn } = useT();

  return (
    <footer className="border-t border-slate-800 bg-[#070d1a] text-slate-300">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div className="lg:col-span-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 font-mono text-xs font-semibold text-white ring-1 ring-inset ring-white/15">
              TF
            </span>
            <span className="text-base font-semibold tracking-tight text-white">
              Think_First · CodeMentor AI
            </span>
          </div>
          <p className="mt-3 text-sm font-medium text-indigo-300">
            Think First. Code Better.
          </p>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-400">
            {isBn
              ? "Python, JavaScript, C, C++ ও Java শেখার জন্য একটি সম্পূর্ণ ফ্রি বাংলা-ইংরেজি প্রোগ্রামিং ও ডিবাগিং প্ল্যাটফর্ম।"
              : "A multi-language programming and debugging learning platform supporting Python, JavaScript, C, C++, and Java with isolated code execution, error diagnosis, and guided academic classrooms."}
          </p>
        </div>

        <div>
          <h2 className="text-xs font-semibold text-slate-200">
            {isBn ? "প্ল্যাটফর্ম" : "Platform"}
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href="/" className="transition-colors hover:text-white">
                {t("nav.home")}
              </Link>
            </li>
            <li>
              <Link
                href="/#features"
                className="transition-colors hover:text-white"
              >
                {t("nav.features")}
              </Link>
            </li>
            <li>
              <Link
                href="/#how-it-works"
                className="transition-colors hover:text-white"
              >
                {t("nav.howItWorks")}
              </Link>
            </li>
            <li>
              <Link
                href="/#about"
                className="transition-colors hover:text-white"
              >
                {t("nav.about")}
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-xs font-semibold text-slate-200">
            {t("nav.authorizedPortals")}
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link
                href="/login/student"
                prefetch={false}
                className="transition-colors hover:text-indigo-300"
              >
                {t("auth.studentLogin")}
              </Link>
            </li>
            <li>
              <Link
                href="/login/teacher"
                prefetch={false}
                className="transition-colors hover:text-indigo-300"
              >
                {t("auth.teacherLogin")}
              </Link>
            </li>
            <li>
              <Link
                href="/login/admin"
                prefetch={false}
                className="transition-colors hover:text-indigo-300"
              >
                {t("auth.adminLogin")}
              </Link>
            </li>
            <li>
              <Link
                href="/register"
                prefetch={false}
                className="transition-colors hover:text-indigo-300"
              >
                {t("auth.createStudentAccount")}
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-800/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-slate-400 sm:px-6">
          <p>© {new Date().getUTCFullYear()} Think_First · CodeMentor AI.</p>
          <p className="font-mono text-[11px] text-slate-400">
            Python · JavaScript · C · C++ · Java
          </p>
        </div>
      </div>
    </footer>
  );
}
