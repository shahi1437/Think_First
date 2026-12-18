import { ArrowLeft, KeyRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { PublicFooter } from "@/components/public-footer";
import { PublicNavbar } from "@/components/public-navbar";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <PublicNavbar />
      <main className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex justify-center">
            <Image
              src="/illustrations/error-404.svg"
              alt="Page not found illustration · পাতাটি খুঁজে পাওয়া যায়নি"
              width={200}
              height={128}
              className="h-auto w-48"
            />
          </div>
          <p className="mt-4 font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400">
            HTTP 404
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Page not found · পাতাটি পাওয়া যায়নি
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            The page you requested does not exist or may have moved. Return to
            the Think_First homepage or open your authorized portal.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="tf-btn-press inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to Home
            </Link>
            <Link
              href="/login"
              className="tf-btn-press inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Portal Login
            </Link>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
