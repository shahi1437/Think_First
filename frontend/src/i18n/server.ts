import { cookies, headers } from "next/headers";
import {
  detectLocaleFromHeader,
  parseLocale,
  TF_LANG_COOKIE,
  translate,
  type Locale,
  type MessageKey,
} from "@/i18n";

export async function getServerLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    const fromCookie = parseLocale(cookieStore.get(TF_LANG_COOKIE)?.value);
    if (fromCookie) return fromCookie;
  } catch {
    // Static generation / non-request context
  }

  try {
    const headerStore = await headers();
    const acceptLang = headerStore.get("accept-language");
    return detectLocaleFromHeader(acceptLang);
  } catch {
    return "en";
  }
}

export async function getServerTranslator() {
  const locale = await getServerLocale();
  return {
    locale,
    t: (key: MessageKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
  };
}
