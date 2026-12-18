"use client";

import { Eye, EyeOff, Flag, MessageSquare, ShieldBan, Trash2 } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n/provider";

export interface ProblemCommentView {
  id: string;
  problem_id: string;
  author_user_id: string;
  author_display_name: string;
  body: string;
  is_spoiler: boolean;
  is_own: boolean;
  created_at: string;
}

interface ProblemQaPanelProps {
  comments: ProblemCommentView[];
  onPost: (body: string, isSpoiler: boolean) => Promise<void>;
  onReport: (commentId: string, reason: string) => Promise<void>;
  onBlockUser: (userId: string) => Promise<void>;
  onDelete?: (commentId: string) => Promise<void>;
}

export function ProblemQaPanel({
  comments,
  onPost,
  onReport,
  onBlockUser,
  onDelete,
}: ProblemQaPanelProps) {
  const { locale } = useI18n();
  const isBn = locale === "bn";
  const [body, setBody] = useState("");
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());

  function toggleReveal(id: string) {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = body.trim();
    if (cleaned.length < 3) {
      setError(
        isBn
          ? "কমপক্ষে ৩টি অক্ষর লিখুন।"
          : "Please enter at least 3 characters.",
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onPost(cleaned, isSpoiler);
      setBody("");
      setIsSpoiler(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isBn
            ? "মন্তব্য পোস্ট করা যায়নি।"
            : "Could not post comment.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-label={isBn ? "প্রশ্ন ও আলোচনা" : "Questions and comments"}
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {isBn ? "প্রশ্ন ও আলোচনা" : "Questions & Discussion"}
        </h2>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
        <label htmlFor="qa-comment-input" className="sr-only">
          {isBn ? "আপনার প্রশ্ন বা মন্তব্য লিখুন" : "Write your question or comment"}
        </label>
        <textarea
          id="qa-comment-input"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={3}
          maxLength={1500}
          placeholder={
            isBn
              ? "কোনো অংশ না বুঝলে প্রশ্ন করুন... (সরাসরি উত্তর দিলে স্পয়লার টিক দিন)"
              : "Ask a question about this problem... (mark spoiler if sharing approach/code)"
          }
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={isSpoiler}
              onChange={(e) => setIsSpoiler(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              {isBn ? "স্পয়লার সতর্কতা যোগ করুন" : "Mark as spoiler warning"}
            </span>
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-60"
          >
            {isBn
              ? submitting
                ? "পোস্ট হচ্ছে..."
                : "পোস্ট করুন"
              : submitting
                ? "Posting..."
                : "Post"}
          </button>
        </div>
        {error ? (
          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {error}
          </p>
        ) : null}
      </form>

      {comments.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isBn
            ? "এখনো কোনো প্রশ্ন নেই। প্রথম প্রশ্নটি আপনি করুন!"
            : "No questions yet. Be the first to ask!"}
        </p>
      ) : (
        <ul className="space-y-3">
          {comments.map((c) => {
            const hiddenSpoiler = c.is_spoiler && !revealedIds.has(c.id);
            return (
              <li
                key={c.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {c.author_display_name}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {c.is_spoiler ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                        {isBn ? "স্পয়লার" : "Spoiler"}
                      </span>
                    ) : null}
                    {!c.is_own ? (
                      <>
                        <button
                          type="button"
                          disabled={reportedIds.has(c.id)}
                          onClick={() => {
                            setReportedIds((prev) => new Set(prev).add(c.id));
                            void onReport(c.id, "Inappropriate or unflagged spoiler");
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <Flag className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {reportedIds.has(c.id)
                              ? isBn
                                ? "রিপোর্ট করা হয়েছে"
                                : "Reported"
                              : isBn
                                ? "রিপোর্ট"
                                : "Report"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onBlockUser(c.author_user_id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <ShieldBan className="h-3 w-3" aria-hidden="true" />
                          <span>{isBn ? "ব্লক" : "Block"}</span>
                        </button>
                      </>
                    ) : onDelete ? (
                      <button
                        type="button"
                        onClick={() => void onDelete(c.id)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>{isBn ? "মুছুন" : "Delete"}</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {hiddenSpoiler ? (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <span>
                      {isBn
                        ? "এই মন্তব্যে সমাধানের ইঙ্গিত (স্পয়লার) আছে।"
                        : "This comment is marked as a spoiler."}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleReveal(c.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-500"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isBn ? "স্পয়লার দেখুন" : "Reveal Spoiler"}</span>
                    </button>
                  </div>
                ) : (
                  <div className="mt-2 space-y-1">
                    <p className="whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200">
                      {c.body}
                    </p>
                    {c.is_spoiler ? (
                      <button
                        type="button"
                        onClick={() => toggleReveal(c.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400"
                      >
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                        <span>{isBn ? "স্পয়লার লুকান" : "Hide Spoiler"}</span>
                      </button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
