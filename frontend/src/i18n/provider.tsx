"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  detectBrowserLocale,
  formatLocalizedDate,
  formatLocalizedNumber,
  parseLocale,
  TF_BN_DIGITS_STORAGE_KEY,
  TF_EN_HINTS_STORAGE_KEY,
  TF_LANG_COOKIE,
  translate,
  translateErrorCode,
  translateWithHint,
  type Locale,
  type MessageKey,
} from "@/i18n";

interface I18nContextValue {
  locale: Locale;
  isBn: boolean;
  englishHints: boolean;
  banglaDigits: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  setEnglishHints: (enabled: boolean) => void;
  setBanglaDigits: (enabled: boolean) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
  tHint: (
    key: MessageKey,
    params?: Record<string, string | number>,
  ) => { primary: string; hint: string | null };
  tError: (code: string | null | undefined, fallback?: string) => string;
  formatNumber: (value: number) => string;
  formatDate: (value: string | Date) => string;
}

const defaultTranslate = (
  key: MessageKey,
  params?: Record<string, string | number>,
) => translate("en", key, params);

const I18nContext = createContext<I18nContextValue>({
  locale: "en",
  isBn: false,
  englishHints: true,
  banglaDigits: false,
  setLocale: () => {},
  toggleLocale: () => {},
  setEnglishHints: () => {},
  setBanglaDigits: () => {},
  t: defaultTranslate,
  tHint: (key, params) => ({ primary: defaultTranslate(key, params), hint: null }),
  tError: (code, fallback) => translateErrorCode("en", code, fallback),
  formatNumber: (value) => formatLocalizedNumber(value, "en", false),
  formatDate: (value) => formatLocalizedDate(value, "en", false),
});

function readLocaleCookie(): Locale | null {
  if (typeof document === "undefined") return null;
  try {
    const match = document.cookie
      .split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${TF_LANG_COOKIE}=`));
    if (!match) return null;
    return parseLocale(decodeURIComponent(match.slice(TF_LANG_COOKIE.length + 1)));
  } catch {
    return null;
  }
}

function writeLocaleCookie(locale: Locale): void {
  if (typeof document === "undefined") return;
  try {
    const secure =
      typeof window !== "undefined" && window.location.protocol === "https:"
        ? "; Secure"
        : "";
    document.cookie = `${TF_LANG_COOKIE}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie errors in restricted environments
  }
}

function readStoredBool(key: string, defaultValue: boolean): boolean {
  if (typeof window === "undefined") return defaultValue;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true" || raw === "1") return true;
    if (raw === "false" || raw === "0") return false;
  } catch {
    // Ignore storage read errors
  }
  return defaultValue;
}

export function I18nProvider({
  initialLocale = "en",
  children,
}: {
  initialLocale?: Locale;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [englishHints, setEnglishHintsState] = useState<boolean>(true);
  const [banglaDigits, setBanglaDigitsState] = useState<boolean>(false);

  // Hydrate persisted cookie/browser locale & localStorage preferences after mount
  // so static prerendered HTML never hits React hydration mismatch (#418).
  useEffect(() => {
    const fromCookie = readLocaleCookie();
    const detected =
      fromCookie ?? (initialLocale === "bn" ? "bn" : detectBrowserLocale());
    const storedHints = readStoredBool(TF_EN_HINTS_STORAGE_KEY, true);
    const storedDigits = readStoredBool(TF_BN_DIGITS_STORAGE_KEY, false);
    const id = window.setTimeout(() => {
      setLocaleState((prev) => (prev === detected ? prev : detected));
      setEnglishHintsState((prev) =>
        prev === storedHints ? prev : storedHints,
      );
      setBanglaDigitsState((prev) =>
        prev === storedDigits ? prev : storedDigits,
      );
    }, 0);
    return () => window.clearTimeout(id);
  }, [initialLocale]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = locale;
    document.documentElement.dir = "ltr";
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    writeLocaleCookie(next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next;
      document.documentElement.dir = "ltr";
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "bn" ? "en" : "bn");
  }, [locale, setLocale]);

  const setEnglishHints = useCallback((enabled: boolean) => {
    setEnglishHintsState(enabled);
    try {
      window.localStorage.setItem(
        TF_EN_HINTS_STORAGE_KEY,
        enabled ? "true" : "false",
      );
    } catch {
      // Ignore storage failures
    }
  }, []);

  const setBanglaDigits = useCallback((enabled: boolean) => {
    setBanglaDigitsState(enabled);
    try {
      window.localStorage.setItem(
        TF_BN_DIGITS_STORAGE_KEY,
        enabled ? "true" : "false",
      );
    } catch {
      // Ignore storage failures
    }
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isBn: locale === "bn",
      englishHints,
      banglaDigits,
      setLocale,
      toggleLocale,
      setEnglishHints,
      setBanglaDigits,
      t: (key, params) => translate(locale, key, params),
      tHint: (key, params) =>
        translateWithHint(locale, key, englishHints, params),
      tError: (code, fallback) => translateErrorCode(locale, code, fallback),
      formatNumber: (v) => formatLocalizedNumber(v, locale, banglaDigits),
      formatDate: (v) => formatLocalizedDate(v, locale, banglaDigits),
    }),
    [
      locale,
      englishHints,
      banglaDigits,
      setLocale,
      toggleLocale,
      setEnglishHints,
      setBanglaDigits,
    ],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function useT() {
  const ctx = useContext(I18nContext);
  return ctx;
}
