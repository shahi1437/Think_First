"use client";

import { Award, Download, Lock, Share2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { MilestoneShareCard } from "@/features/growth/milestone-share-card";
import { useI18n } from "@/i18n/provider";
import { fetchEngagementOverview } from "@/lib/api-client";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { useFunPreferences } from "@/lib/fun-preferences";
import type { EngagementOverviewView } from "@/types/growth";

interface BadgeShelfAndShareCardProps {
  accessToken: string;
  displayName: string;
  initialEngagement?: EngagementOverviewView | null;
}

function buildProgressCardPng(
  displayName: string,
  engagement: EngagementOverviewView,
  isBn: boolean,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 500;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      resolve(null);
      return;
    }

    // Clean calm indigo card background (no private email/PII)
    const grad = ctx.createLinearGradient(0, 0, 960, 500);
    grad.addColorStop(0, "#1e1b4b");
    grad.addColorStop(1, "#312e81");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 500);

    // Avatar initials circle
    const initials = displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() ?? "")
      .join("") || "TF";
    ctx.fillStyle = "#6366f1";
    ctx.beginPath();
    ctx.arc(110, 120, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 32px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials, 110, 122);

    // Name & brand
    ctx.textAlign = "left";
    ctx.fillStyle = "#a5b4fc";
    ctx.font = "600 18px system-ui, sans-serif";
    ctx.fillText("Think First · Verified Progress", 184, 96);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 36px system-ui, sans-serif";
    ctx.fillText(displayName.slice(0, 28), 184, 140);

    // Stat boxes
    const stats = [
      {
        label: isBn ? "টানা দিন" : "Days in a row",
        val: `${engagement.current_streak}d`,
      },
      {
        label: isBn ? "মোট পয়েন্ট" : "Verified পয়েন্ট",
        val: `${engagement.total_xp} points`,
      },
      {
        label: isBn ? "লেভেল" : "Level",
        val: `Lv.${engagement.level.level}`,
      },
    ];

    stats.forEach((item, i) => {
      const x = 64 + i * 288;
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.fillRect(x, 224, 256, 150);
      ctx.fillStyle = "#c7d2fe";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(item.label, x + 24, 268);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 44px system-ui, sans-serif";
      ctx.fillText(item.val, x + 24, 330);
    });

    ctx.fillStyle = "#c7d2fe";
    ctx.font = "500 16px system-ui, sans-serif";
    ctx.fillText(
      `Level Title: ${engagement.level.title_en} · Badges Unlocked: ${
        engagement.badges.filter((b) => b.unlocked).length
      }/${engagement.badges.length}`,
      64,
      440,
    );

    canvas.toBlob((blob) => resolve(blob), "image/png");
  });
}

export function BadgeShelfAndShareCard({
  accessToken,
  displayName,
  initialEngagement = null,
}: BadgeShelfAndShareCardProps) {
  const { isBn } = useI18n();
  const { funMode } = useFunPreferences();
  const [engagement, setEngagement] = useState<EngagementOverviewView | null>(
    initialEngagement,
  );
  const [shareNote, setShareNote] = useState<string | null>(null);

  const enabled = isFeatureEnabled("FF_FUN_PACK") && funMode;

  useEffect(() => {
    if (!enabled || !accessToken || initialEngagement) return;
    let active = true;
    fetchEngagementOverview(accessToken)
      .then((data) => {
        if (active) setEngagement(data);
      })
      .catch(() => {
        // Non-blocking enrichment
      });
    return () => {
      active = false;
    };
  }, [accessToken, enabled, initialEngagement]);

  if (!enabled || !engagement) return null;

  async function handleShareCard() {
    if (!engagement) return;
    setShareNote(null);
    const blob = await buildProgressCardPng(displayName, engagement, isBn);
    if (!blob) {
      setShareNote(
        isBn
          ? "কার্ড তৈরি করা যায়নি।"
          : "Could not render progress card in this browser.",
      );
      return;
    }

    const file = new File([blob], "think-first-progress.png", {
      type: "image/png",
    });

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      navigator.canShare?.({ files: [file] })
    ) {
      try {
        await navigator.share({
          title: "Think First Progress",
          text: isBn
            ? `Think First-এ আমার ${engagement.current_streak} দিনের ধারা ও লেভেল ${engagement.level.level}!`
            : `My ${engagement.current_streak}-day coding streak & Level ${engagement.level.level} on Think First!`,
          files: [file],
        });
        setShareNote(isBn ? "শেয়ার সম্পন্ন হয়েছে!" : "Shared!");
        return;
      } catch {
        // Fall through to PNG download
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "think-first-progress.png";
    a.click();
    URL.revokeObjectURL(url);
    setShareNote(
      isBn
        ? "প্রোগ্রেস কার্ড PNG ডাউনলোড হয়েছে (WhatsApp/Facebook-এ শেয়ার করতে পারেন)।"
        : "Progress card PNG downloaded — ready to share on WhatsApp or Facebook.",
    );
  }

  return (
    <section
      data-testid="badge-shelf-section"
      aria-labelledby="badge-shelf-heading"
      className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Award
              className="h-5 w-5 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <h2
              id="badge-shelf-heading"
              className="text-lg font-bold text-slate-950 dark:text-white"
            >
              {isBn ? "ব্যাজ ও অর্জন · Badge Shelf" : "Badge Shelf & Progress Card"}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {isBn
              ? "শুধুমাত্র সার্ভার-যাচাইকৃত অগ্রগতি থেকেই ব্যাজ আনলক হয়।"
              : "Every badge is earned strictly from server-verified learning events."}
          </p>
        </div>

        <button
          type="button"
          onClick={handleShareCard}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
        >
          <Share2 className="h-4 w-4" aria-hidden="true" />
          <span>{isBn ? "প্রোগ্রেস কার্ড শেয়ার" : "Share Progress Card"}</span>
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {shareNote && (
        <p
          role="status"
          className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {shareNote}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {engagement.badges.map((badge) => (
          <div
            key={badge.slug}
            data-unlocked={badge.unlocked ? "true" : "false"}
            className={`rounded-xl border p-3.5 transition ${
              badge.unlocked
                ? "border-indigo-200 bg-indigo-50/50 dark:border-indigo-800 dark:bg-indigo-950/40"
                : "border-slate-200 bg-slate-50/60 opacity-75 dark:border-slate-800 dark:bg-slate-950/40"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isBn ? badge.name_bn : badge.name_en}
              </span>
              {badge.unlocked ? (
                <Sparkles
                  className="h-4 w-4 text-amber-500"
                  aria-label="Unlocked"
                />
              ) : (
                <Lock
                  className="h-4 w-4 text-slate-400"
                  aria-label="Locked"
                />
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {isBn ? badge.description_bn : badge.description_en}
            </p>
          </div>
        ))}
      </div>

      <MilestoneShareCard
        data={{
          kind: "streak",
          displayName,
          streakDays: engagement.current_streak,
        }}
      />
    </section>
  );
}
