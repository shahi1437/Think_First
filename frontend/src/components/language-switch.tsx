"use client";

import { useI18n } from "@/i18n/provider";

interface LanguageSwitchProps {
  variant?: "dark-bar" | "surface" | "compact";
  className?: string;
}

export function LanguageSwitch({
  variant = "surface",
  className = "",
}: LanguageSwitchProps) {
  const { locale, setLocale } = useI18n();

  const wrapperClass =
    variant === "dark-bar"
      ? "inline-flex items-center rounded-lg border border-slate-700 bg-slate-900/90 p-0.5 text-xs"
      : "inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/90 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800/90";

  const activeClass =
    variant === "dark-bar"
      ? "bg-indigo-600 text-white shadow-xs"
      : "bg-indigo-600 text-white shadow-xs dark:bg-indigo-500";

  const inactiveClass =
    variant === "dark-bar"
      ? "text-slate-300 hover:text-white"
      : "text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white";

  const btnPadding = variant === "compact" ? "px-2 py-1" : "px-2.5 py-1.5";

  return (
    <div
      role="group"
      aria-label="Language switch"
      data-testid="language-switch"
      className={`${wrapperClass} ${className}`.trim()}
    >
      <button
        type="button"
        onClick={() => setLocale("bn")}
        aria-pressed={locale === "bn"}
        className={`font-bengali rounded-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${btnPadding} ${
          locale === "bn" ? activeClass : inactiveClass
        }`}
      >
        বাংলা
      </button>
      <button
        type="button"
        onClick={() => setLocale("en")}
        aria-pressed={locale === "en"}
        className={`rounded-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${btnPadding} ${
          locale === "en" ? activeClass : inactiveClass
        }`}
      >
        English
      </button>
    </div>
  );
}
