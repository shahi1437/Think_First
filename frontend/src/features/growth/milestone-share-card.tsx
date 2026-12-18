"use client";

import { Download, Share2 } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/provider";

export type ShareMilestoneCardData =
  | {
      kind: "streak";
      displayName: string;
      streakDays: number;
    }
  | {
      kind: "path";
      displayName: string;
      pathTitle: string;
    };

/**
 * Strips email addresses or empty names so private contact info never appears on a shared PNG.
 */
export function sanitizeShareDisplayName(raw: string, isBn: boolean): string {
  const cleaned = (raw || "").trim();
  if (!cleaned || /\S+@\S+\.\S+/.test(cleaned)) {
    return isBn ? "শিক্ষার্থী" : "Learner";
  }
  return cleaned.slice(0, 40);
}

export function renderShareCardToDataUrl(
  data: ShareMilestoneCardData,
  locale: "en" | "bn",
): string | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const isBn = locale === "bn";
  const safeName = sanitizeShareDisplayName(data.displayName, isBn);

  // Clean dark indigo card background
  const grad = ctx.createLinearGradient(0, 0, 1200, 630);
  grad.addColorStop(0, "#0b1221");
  grad.addColorStop(1, "#1e1b4b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 630);

  // Subtle accent border
  ctx.strokeStyle = "#4f46e5";
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, 1152, 582);

  // Brand header
  ctx.fillStyle = "#a5b4fc";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText("Think First", 72, 96);

  // Milestone headline
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 56px sans-serif";
  const headline =
    data.kind === "streak"
      ? isBn
        ? `${data.streakDays} দিনের ধারাবাহিক অনুশীলন!`
        : `${data.streakDays}-Day Learning Streak!`
      : isBn
        ? `পাথ সম্পন্ন: ${data.pathTitle}`
        : `Completed: ${data.pathTitle}`;
  ctx.fillText(headline.slice(0, 48), 72, 260);

  // Learner display name only (never email/phone/ID)
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 34px sans-serif";
  ctx.fillText(safeName, 72, 340);

  // Footer note
  ctx.fillStyle = "#94a3b8";
  ctx.font = "22px sans-serif";
  ctx.fillText(
    isBn
      ? "কোড লিখে, ভুল খুঁজে, নিজে ভেবে শিখুন — Think First"
      : "Write code, find your mistake, learn by thinking — Think First",
    72,
    540,
  );

  return canvas.toDataURL("image/png");
}

export function MilestoneShareCard({ data }: { data: ShareMilestoneCardData }) {
  const { locale } = useI18n();
  const isBn = locale === "bn";
  const [status, setStatus] = useState<string | null>(null);
  const safeName = sanitizeShareDisplayName(data.displayName, isBn);

  const headline =
    data.kind === "streak"
      ? isBn
        ? `${data.streakDays} দিনের ধারাবাহিক অনুশীলন`
        : `${data.streakDays}-Day Learning Streak`
      : isBn
        ? `সম্পন্ন পাথ: ${data.pathTitle}`
        : `Completed Path: ${data.pathTitle}`;

  function handleDownload() {
    const url = renderShareCardToDataUrl(data, locale);
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download =
      data.kind === "streak"
        ? `think-first-streak-${data.streakDays}d.png`
        : "think-first-path-milestone.png";
    a.click();
    setStatus(isBn ? "শেয়ার কার্ড ডাউনলোড হয়েছে।" : "Share card downloaded.");
  }

  async function handleShare() {
    const url = renderShareCardToDataUrl(data, locale);
    if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], "think-first-milestone.png", {
        type: "image/png",
      });
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({
          title: "Think First",
          text: headline,
          files: [file],
        });
        setStatus(isBn ? "শেয়ার করা হয়েছে।" : "Shared successfully.");
        return;
      }
    } catch {
      // Fallback to download if user cancels or share unsupported
    }
    handleDownload();
  }

  return (
    <div className="rounded-2xl border border-slate-700 bg-[#0b1221] bg-gradient-to-br from-[#0b1221] to-indigo-950 p-5 text-white shadow-sm dark:border-slate-800">
      <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">
        Think First
      </p>
      <h3 className="mt-2 text-lg font-bold leading-snug text-white">{headline}</h3>
      <p className="mt-1 text-sm text-slate-100">{safeName}</p>
      <p className="mt-2 text-xs text-slate-200">
        {isBn
          ? "কোনো ব্যক্তিগত তথ্য (ইমেইল/ফোন) কার্ডে যুক্ত হয় না।"
          : "No private data (email/phone) is ever included on this card."}
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleShare()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
        >
          <Share2 className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? "কার্ড শেয়ার করুন" : "Share Card"}</span>
        </button>
        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-600 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? "PNG ডাউনলোড" : "Download PNG"}</span>
        </button>
      </div>
      {status ? (
        <p role="status" className="mt-2 text-xs text-emerald-200">
          {status}
        </p>
      ) : null}
    </div>
  );
}
