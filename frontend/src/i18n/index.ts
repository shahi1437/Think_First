import bnMessages from "@/i18n/messages/bn.json";
import enMessages from "@/i18n/messages/en.json";

export type Locale = "en" | "bn";
export type MessageKey = keyof typeof enMessages;

export const TF_LANG_COOKIE = "tf_lang";
export const TF_EN_HINTS_STORAGE_KEY = "tf_en_hints";
export const TF_BN_DIGITS_STORAGE_KEY = "tf_bn_digits";

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = {
  en: enMessages,
  bn: bnMessages,
};

const BENGALI_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function parseLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "bn" || normalized.startsWith("bn-")) return "bn";
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  return null;
}

export function detectLocaleFromHeader(
  acceptLanguage: string | null | undefined,
): Locale {
  if (!acceptLanguage) return "en";
  const parts = acceptLanguage.split(",").map((p) => p.trim().toLowerCase());
  for (const part of parts) {
    const code = part.split(";")[0]?.trim();
    if (!code) continue;
    if (code === "bn" || code.startsWith("bn-")) return "bn";
    if (code === "en" || code.startsWith("en-")) return "en";
  }
  return "en";
}

export function detectBrowserLocale(): Locale {
  if (typeof navigator === "undefined") return "en";
  const candidates =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  for (const candidate of candidates) {
    const parsed = parseLocale(candidate);
    if (parsed === "bn") return "bn";
    if (parsed === "en") return "en";
  }
  return "en";
}

export function toBengaliDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
}

export function formatLocalizedNumber(
  value: number,
  locale: Locale,
  useBanglaDigits = false,
): string {
  const formatted = new Intl.NumberFormat(
    locale === "bn" ? "bn-BD" : "en-US",
    { numberingSystem: locale === "bn" && useBanglaDigits ? "beng" : "latn" },
  ).format(value);
  return locale === "bn" && useBanglaDigits
    ? toBengaliDigits(formatted)
    : formatted;
}

export function formatLocalizedDate(
  isoOrDate: string | Date,
  locale: Locale,
  useBanglaDigits = false,
): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return String(isoOrDate);
  const formatted = new Intl.DateTimeFormat(
    locale === "bn" ? "bn-BD" : "en-US",
    {
      year: "numeric",
      month: "short",
      day: "numeric",
      numberingSystem: locale === "bn" && useBanglaDigits ? "beng" : "latn",
    },
  ).format(date);
  return locale === "bn" && useBanglaDigits
    ? toBengaliDigits(formatted)
    : formatted;
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  let template = MESSAGES[locale]?.[key] ?? MESSAGES.en[key] ?? key;
  if (params) {
    for (const [paramKey, paramValue] of Object.entries(params)) {
      template = template.replaceAll(`{${paramKey}}`, String(paramValue));
    }
  }
  return template;
}

/**
 * In Bangla mode with English hints enabled, appends the English term muted
 * for key navigation and technical vocabulary (e.g., "অনুশীলন · Practice").
 */
export function translateWithHint(
  locale: Locale,
  key: MessageKey,
  englishHints: boolean,
  params?: Record<string, string | number>,
): { primary: string; hint: string | null } {
  const primary = translate(locale, key, params);
  if (locale === "bn" && englishHints) {
    const enLabel = translate("en", key, params);
    if (enLabel && enLabel !== primary) {
      return { primary, hint: enLabel };
    }
  }
  return { primary, hint: null };
}

const KNOWN_ERROR_CODE_KEYS: Record<string, MessageKey> = {
  UNAUTHORIZED: "errors.UNAUTHORIZED",
  HTTP_401: "errors.UNAUTHORIZED",
  SESSION_EXPIRED: "errors.SESSION_EXPIRED",
  FORBIDDEN: "errors.FORBIDDEN",
  HTTP_403: "errors.FORBIDDEN",
  NOT_FOUND: "errors.NOT_FOUND",
  HTTP_404: "errors.NOT_FOUND",
  CONFLICT: "errors.CONFLICT",
  HTTP_409: "errors.CONFLICT",
  RATE_LIMITED: "errors.RATE_LIMITED",
  RATE_LIMIT_EXCEEDED: "errors.RATE_LIMITED",
  HTTP_429: "errors.RATE_LIMITED",
  VALIDATION_ERROR: "errors.VALIDATION_ERROR",
  REQUEST_VALIDATION_ERROR: "errors.VALIDATION_ERROR",
  HTTP_400: "errors.VALIDATION_ERROR",
  HTTP_422: "errors.VALIDATION_ERROR",
  BACKEND_UNAVAILABLE: "errors.BACKEND_UNAVAILABLE",
  HTTP_502: "errors.BACKEND_UNAVAILABLE",
  HTTP_503: "errors.BACKEND_UNAVAILABLE",
  HTTP_504: "errors.BACKEND_UNAVAILABLE",
  EXECUTION_SERVICE_UNAVAILABLE: "errors.EXECUTION_SERVICE_UNAVAILABLE",
  EXECUTION_UNAVAILABLE: "errors.EXECUTION_SERVICE_UNAVAILABLE",
  ONLINE_COMPILER_QUOTA_EXCEEDED: "errors.ONLINE_COMPILER_QUOTA_EXCEEDED",
  TRANSFER_LOCKED: "errors.TRANSFER_LOCKED",
  INVITE_INVALID: "errors.INVITE_INVALID",
  INVALID_INVITE_CODE: "errors.INVITE_INVALID",
  STUDY_GROUP_FULL: "errors.STUDY_GROUP_FULL",
  STUDY_GROUP_OWNER_LIMIT_REACHED: "errors.STUDY_GROUP_OWNER_LIMIT_REACHED",
  ALREADY_MEMBER: "errors.ALREADY_MEMBER",
  PROFANITY_REJECTED: "errors.PROFANITY_REJECTED",
  BLOCKED_USER: "errors.BLOCKED_USER",
  UNSUPPORTED_LANGUAGE: "errors.UNSUPPORTED_LANGUAGE",
  HTTP_500: "errors.SERVER_ERROR",
  INTERNAL_SERVER_ERROR: "errors.SERVER_ERROR",
  API_ERROR: "errors.API_ERROR",
};

export function translateErrorCode(
  locale: Locale,
  code: string | null | undefined,
  fallbackMessage?: string,
  httpStatus?: number,
): string {
  const normalized = (code || "").trim().toUpperCase();
  const key =
    KNOWN_ERROR_CODE_KEYS[normalized] ??
    (httpStatus ? KNOWN_ERROR_CODE_KEYS[`HTTP_${httpStatus}`] : undefined);
  if (key) {
    return translate(locale, key);
  }
  if (fallbackMessage && locale === "en") {
    return fallbackMessage;
  }
  return translate(locale, "errors.API_ERROR");
}
