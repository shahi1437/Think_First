"use client";

import { useI18n } from "@/i18n/provider";
import phrases from "@/i18n/messages/bn-phrases.json";

const BANGLA: Readonly<Record<string, string>> = phrases;

/** Returns a function that shows an English phrase in Bangla when Bangla is on. */
export function useTx(): (english: string) => string {
  const isBn = useI18n().locale === "bn";
  return (english) => (isBn ? (BANGLA[english] ?? english) : english);
}

/** The same for server components, which cannot call a hook. */
export function Tx({ text }: { text: string }) {
  return useTx()(text);
}
