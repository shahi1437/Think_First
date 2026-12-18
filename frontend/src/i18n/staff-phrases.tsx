"use client";

import { useI18n } from "@/i18n/provider";
import staffPhrases from "@/i18n/messages/bn-staff-phrases.json";
import { useTx as useSharedTx } from "@/i18n/phrases";

const BANGLA: Readonly<Record<string, string>> = staffPhrases;

/** `useTx` for teacher and admin screens. Kept apart so that learners do not download it. */
export function useTx(): (english: string) => string {
  const isBn = useI18n().locale === "bn";
  const shared = useSharedTx();
  return (english) => (isBn ? (BANGLA[english] ?? shared(english)) : english);
}
