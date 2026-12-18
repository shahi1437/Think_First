"use client";

import { Award, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CertificateCard,
  type CertificateCardData,
} from "@/features/growth/certificate-card";
import { useI18n } from "@/i18n/provider";
import {
  fetchMyCertificates,
  updateCertificateVisibility,
} from "@/lib/api/stage6";

interface StudentCertificatesSectionProps {
  accessToken: string;
  initialCertificates?: CertificateCardData[];
}

export function StudentCertificatesSection({
  accessToken,
  initialCertificates,
}: StudentCertificatesSectionProps) {
  const { isBn } = useI18n();
  const [certificates, setCertificates] = useState<CertificateCardData[]>(
    initialCertificates ?? [],
  );
  const [loading, setLoading] = useState(initialCertificates === undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialCertificates !== undefined) return;
    let cancelled = false;
    fetchMyCertificates(accessToken)
      .then((rows) => {
        if (!cancelled) {
          setCertificates(rows);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            isBn
              ? "সার্টিফিকেট লোড করা যায়নি।"
              : "Could not load your certificates right now.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken, initialCertificates, isBn]);

  async function handleTogglePublic(certificateId: string, nextPublic: boolean) {
    const updated = await updateCertificateVisibility(
      accessToken,
      certificateId,
      nextPublic,
    );
    setCertificates((prev) =>
      prev.map((c) => (c.id === certificateId ? updated : c)),
    );
  }

  const baseUrl =
    typeof window !== "undefined" ? window.location.origin : "";

  return (
    <section
      aria-labelledby="certificates-heading"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center gap-2">
        <Award
          className="h-5 w-5 text-indigo-600 dark:text-indigo-400"
          aria-hidden="true"
        />
        <div>
          <h2
            id="certificates-heading"
            className="text-lg font-bold text-slate-950 dark:text-white"
          >
            {isBn ? "অর্জিত সার্টিফিকেট" : "Completion Certificates"}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {isBn
              ? "ডিফল্টভাবে প্রাইভেট থাকে — আপনি চাইলে পাবলিক যাচাই লিংক চালু করতে পারবেন।"
              : "Private by default — you choose whether to share a public verification link."}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>{isBn ? "লোড হচ্ছে..." : "Loading certificates..."}</span>
        </div>
      ) : error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
        >
          {error}
        </p>
      ) : certificates.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-400">
          {isBn
            ? "এখনো কোনো সার্টিফিকেট অর্জিত হয়নি। একটি লার্নিং পাথের সব পাঠ সম্পন্ন করলে আপনার সার্টিফিকেট এখানে দেখা যাবে।"
            : "No certificates earned yet. Complete all published lessons in a learning track to unlock your verifiable certificate."}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {certificates.map((cert) => (
            <CertificateCard
              key={cert.id}
              certificate={cert}
              baseUrl={baseUrl}
              onTogglePublic={handleTogglePublic}
            />
          ))}
        </div>
      )}
    </section>
  );
}
