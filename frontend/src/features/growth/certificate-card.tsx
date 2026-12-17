"use client";

import { Award, Check, Copy, Globe, Lock } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/provider";

export interface CertificateCardData {
  id: string;
  verification_code: string;
  track_slug: string;
  language_slug: string;
  recipient_display_name: string;
  is_public: boolean;
  issued_at: string;
}

interface CertificateCardProps {
  certificate: CertificateCardData;
  baseUrl?: string;
  onTogglePublic: (certificateId: string, nextPublic: boolean) => Promise<void>;
}

export function CertificateCard({
  certificate,
  baseUrl = "",
  onTogglePublic,
}: CertificateCardProps) {
  const { locale } = useI18n();
  const isBn = locale === "bn";
  const [updating, setUpdating] = useState(false);
  const [copied, setCopied] = useState(false);

  const verifyUrl = `${baseUrl}/verify/${certificate.verification_code}`;

  async function handleToggle() {
    setUpdating(true);
    try {
      await onTogglePublic(certificate.id, !certificate.is_public);
    } finally {
      setUpdating(false);
    }
  }

  async function handleCopy() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Award className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {certificate.track_slug.replaceAll("_", " ")} ({certificate.language_slug})
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {certificate.recipient_display_name}
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {certificate.is_public ? (
            <>
              <Globe className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              <span>{isBn ? "পাবলিক" : "Public"}</span>
            </>
          ) : (
            <>
              <Lock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              <span>{isBn ? "প্রাইভেট" : "Private"}</span>
            </>
          )}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={updating}
          onClick={() => void handleToggle()}
          className="inline-flex min-h-[44px] items-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          {certificate.is_public
            ? isBn
              ? "প্রাইভেট করুন"
              : "Make Private"
            : isBn
              ? "পাবলিক ভেরিফিকেশন চালু করুন"
              : "Enable Public Verification Link"}
        </button>

        {certificate.is_public ? (
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {copied
                ? isBn
                  ? "লিংক কপি হয়েছে"
                  : "Link Copied"
                : isBn
                  ? "ভেরিফিকেশন লিংক কপি"
                  : "Copy Verification Link"}
            </span>
          </button>
        ) : null}
      </div>
    </article>
  );
}
