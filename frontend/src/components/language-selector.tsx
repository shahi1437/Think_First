"use client";

import { QueryClientContext } from "@tanstack/react-query";
import { CheckCircle2, Code2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useContext, useState, useTransition } from "react";
import { selectActiveLanguage } from "@/lib/api-client";
import { getLanguageShortLabel } from "@/lib/languages";
import type {
  LanguageProgressOverview,
  LanguageSlug,
} from "@/types/learning";

interface LanguageSelectorProps {
  accessToken: string;
  initialOverview: LanguageProgressOverview;
  explanationLanguage?: "en" | "bn";
  compact?: boolean;
  onLanguageChanged?: (nextOverview: LanguageProgressOverview) => void;
}

export function LanguageSelector({
  accessToken,
  initialOverview,
  explanationLanguage = "en",
  compact = false,
  onLanguageChanged,
}: LanguageSelectorProps) {
  const router = useRouter();
  const queryClient = useContext(QueryClientContext);
  const [optimisticState, setOptimisticState] = useState<{
    base: LanguageProgressOverview;
    value: LanguageProgressOverview;
  } | null>(null);
  const [switchingSlug, setSwitchingSlug] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const overview =
    optimisticState && optimisticState.base === initialOverview
      ? optimisticState.value
      : initialOverview;

  const isBn = explanationLanguage === "bn";

  async function handleSelect(slug: string) {
    if (slug === overview.active_language_slug || switchingSlug !== null) return;
    const previousState = optimisticState;
    const optimisticOverview: LanguageProgressOverview = {
      ...overview,
      active_language_slug: slug as LanguageSlug,
    };

    setErrorMsg(null);
    setSwitchingSlug(slug);
    // Apply immediate optimistic UI selection; roll back on server failure
    setOptimisticState({ base: initialOverview, value: optimisticOverview });
    try {
      const updated = await selectActiveLanguage(
        accessToken,
        slug as LanguageSlug,
      );
      setOptimisticState({ base: initialOverview, value: updated });
      onLanguageChanged?.(updated);
      void queryClient?.invalidateQueries({ queryKey: ["problems"] });
      startTransition(() => {
        router.refresh();
      });
    } catch (err) {
      setOptimisticState(previousState);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not switch programming language right now.",
      );
    } finally {
      setSwitchingSlug(null);
    }
  }

  return (
    <section
      aria-label="Programming language selector"
      className={`rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 ${compact ? "p-4" : "p-5"
        }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {isBn
              ? "প্রোগ্রামিং ভাষা নির্বাচন করো (প্রতিটি ভাষার আলাদা অগ্রগতি)"
              : "Active Programming Language (Independent Progress Per Language)"}
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {isPending || switchingSlug
            ? isBn
              ? "ভাষা পরিবর্তন হচ্ছে..."
              : "Updating workspace..."
            : isBn
              ? "একই অ্যাকাউন্টে ৫টি ভাষা শিখতে পারো"
              : "Switch anytime — all progress stays saved per language"}
        </span>
      </div>

      {errorMsg ? (
        <p role="alert" className="mt-2 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </p>
      ) : null}

      <div
        role="tablist"
        aria-label="Supported programming languages"
        className="mt-3 grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5"
      >
        {overview.languages.map((lang) => {
          const isActive = lang.slug === overview.active_language_slug;
          const isBusy = switchingSlug === lang.slug;
          return (
            <button
              key={lang.slug}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`lang-tab-${lang.slug}`}
              disabled={switchingSlug !== null}
              onClick={() => {
                void handleSelect(lang.slug);
              }}
              className={`tf-card-interactive tf-btn-press flex min-h-[68px] flex-col items-start justify-between rounded-xl border px-3.5 py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${isActive
                ? "border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600 dark:border-indigo-400 dark:bg-indigo-950/60 dark:ring-indigo-400"
                : "border-slate-200 bg-slate-50/50 hover:border-indigo-300 hover:bg-white dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-indigo-500/60 dark:hover:bg-slate-800"
                } disabled:cursor-wait disabled:opacity-75`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span
                  className={`text-sm font-bold sm:text-[15px] ${isActive
                    ? "text-indigo-950 dark:text-indigo-200"
                    : "text-slate-900 dark:text-slate-100"
                    }`}
                >
                  {getLanguageShortLabel(lang.slug)}
                </span>
                {isBusy ? (
                  <Loader2
                    className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                ) : isActive ? (
                  <CheckCircle2
                    className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
                    aria-hidden="true"
                  />
                ) : null}
              </div>

              <div className="mt-2 w-full space-y-1.5">
                <div className="flex w-full items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-medium">
                    {lang.lessons_completed}/{lang.lessons_total}{" "}
                    {isBn ? "লেসন" : "lessons"}
                  </span>
                  {lang.diagnostic_sessions_completed > 0 ? (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
                      {isBn ? "ডায়াগনস্টিক ✓" : "Diag ✓"}
                    </span>
                  ) : null}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700">
                  <div
                    className={`tf-progress-fill h-full rounded-full ${isActive ? "bg-indigo-600 dark:bg-indigo-400" : "bg-teal-500 dark:bg-teal-400"
                      }`}
                    style={{
                      width: `${lang.lessons_total > 0
                        ? Math.round(
                          (lang.lessons_completed / lang.lessons_total) * 100,
                        )
                        : 0
                        }%`,
                    }}
                  />
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
