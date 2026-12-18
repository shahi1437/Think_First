"use client";

import Link from "next/link";
import { PublicFooter } from "@/components/public-footer";
import { PublicNavbar } from "@/components/public-navbar";
import { useI18n } from "@/i18n/provider";
import { POLICIES, type PolicyName } from "@/features/policies/policy-text";

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();

export function PolicyPage({
  name,
  notice = false,
}: {
  name: PolicyName;
  notice?: boolean;
}) {
  const isBn = useI18n().locale === "bn";
  const policy = POLICIES[name][isBn ? "bn" : "en"];
  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <PublicNavbar />
      <main
        lang={isBn ? "bn" : "en"}
        className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6"
      >
        {notice ? (
          <p
            role="status"
            className="mb-6 rounded-2xl bg-[#d8f5e8] px-4 py-3 text-base font-semibold text-[#0b5d47] dark:border dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200"
          >
            {isBn
              ? "তোমার অ্যাকাউন্ট ও তথ্য মুছে ফেলা হয়েছে।"
              : "Your account and its data have been deleted."}
          </p>
        ) : null}
        <h1 className="text-3xl font-bold leading-tight">{policy.title}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {isBn ? "সর্বশেষ বদল: ১৬ ডিসেম্বর ২০২৬" : "Last changed: 16 December 2026"}
        </p>
        <p className="mt-5 text-base leading-relaxed">{policy.intro}</p>
        {policy.sections.map((section) => (
          <section key={section.heading} className="mt-8">
            <h2 className="text-xl font-bold">{section.heading}</h2>
            {section.body ? (
              <p className="mt-2 text-base leading-relaxed">{section.body}</p>
            ) : null}
            {section.items ? (
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-base leading-relaxed">
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
        <section className="mt-8">
          <h2 className="text-xl font-bold">{isBn ? "যোগাযোগ" : "Contact"}</h2>
          <p className="mt-2 text-base leading-relaxed">
            {CONTACT_EMAIL ? (
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="font-semibold text-indigo-700 underline dark:text-indigo-300"
              >
                {CONTACT_EMAIL}
              </a>
            ) : isBn ? (
              "তোমার ক্লাসের শিক্ষক বা Think First-এর অ্যাডমিনকে জানাও।"
            ) : (
              "Ask your class teacher or the Think First admin."
            )}
          </p>
        </section>
        {name === "deleteAccount" && !notice ? (
          <Link
            href="/student/profile#account-settings"
            className="mt-8 inline-flex min-h-12 items-center rounded-2xl bg-[#17153b] px-5 text-base font-bold text-white dark:bg-indigo-600"
          >
            {isBn ? "অ্যাকাউন্ট সেটিংস খোলো" : "Open account settings"}
          </Link>
        ) : null}
      </main>
      <PublicFooter />
    </div>
  );
}
