import { Award, CheckCircle2, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { PublicFooter } from "@/components/public-footer";
import { PublicNavbar } from "@/components/public-navbar";
import { verifyPublicCertificate } from "@/lib/api/stage6";

export const dynamic = "force-dynamic";

export default async function VerifyCertificatePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  let cert = null;
  try {
    cert = await verifyPublicCertificate(code);
  } catch {
    cert = null;
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <PublicNavbar />
      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 py-12 sm:px-6">
        {cert ? (
          <article className="w-full space-y-5 rounded-3xl border border-indigo-200 bg-white p-6 shadow-sm dark:border-indigo-800/70 dark:bg-slate-900 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white">
                <Award className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Verified Think First Certificate · যাচাইকৃত সার্টিফিকেট</span>
                </p>
                <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">
                  {cert.recipient_display_name}
                </h1>
              </div>
            </div>

            <div className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-800 dark:bg-slate-950/60 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Completed Path / সম্পন্ন পাথ
                </p>
                <p className="font-bold capitalize text-slate-900 dark:text-slate-100">
                  {cert.track_slug.replaceAll("_", " ")} ({cert.language_slug})
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Verification Code / যাচাই কোড
                </p>
                <p className="font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                  {cert.verification_code}
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Issued on {new Date(cert.issued_at).toISOString().slice(0, 10)} · Server-verified completion on Think First.
            </p>
          </article>
        ) : (
          <div className="w-full space-y-4 rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
            <ShieldAlert
              className="mx-auto h-10 w-10 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <h1 className="text-xl font-bold text-slate-950 dark:text-white">
              Certificate Not Found or Private · সার্টিফিকেট পাওয়া যায়নি
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              This verification link is either invalid or set to private by the learner.
            </p>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500"
            >
              Back to Think First
            </Link>
          </div>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
