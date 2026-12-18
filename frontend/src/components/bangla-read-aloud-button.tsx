"use client";

import { Square, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/provider";

function findBanglaVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const bnVoices = voices.filter((v) =>
    (v.lang || "").toLowerCase().startsWith("bn"),
  );
  if (bnVoices.length === 0) return null;
  return (
    bnVoices.find((v) => v.lang.toLowerCase() === "bn-bd") ?? bnVoices[0] ?? null
  );
}

export function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]+`/g, " ")
    .replace(/[#*_>~[\]()-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface BanglaReadAloudButtonProps {
  text: string;
}

export function BanglaReadAloudButton({ text }: BanglaReadAloudButtonProps) {
  const { locale } = useI18n();
  const isBn = locale === "bn";
  const [banglaVoice, setBanglaVoice] = useState<SpeechSynthesisVoice | null>(
    () => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        return null;
      }
      return findBanglaVoice(window.speechSynthesis.getVoices());
    },
  );
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const synth = window.speechSynthesis;
    const refresh = () => {
      setBanglaVoice(findBanglaVoice(synth.getVoices()));
    };
    synth.addEventListener?.("voiceschanged", refresh);
    return () => {
      synth.removeEventListener?.("voiceschanged", refresh);
      synth.cancel();
    };
  }, []);

  // Strictly hide the button if the device/browser has no Bangla voice installed
  if (!banglaVoice || !text.trim()) {
    return null;
  }

  function handleToggle() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    const cleaned = stripMarkdownForSpeech(text);
    if (!cleaned) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.voice = banglaVoice;
    utterance.lang = banglaVoice?.lang || "bn-BD";
    utterance.rate = 0.95;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(utterance);
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-pressed={speaking}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
    >
      {speaking ? (
        <>
          <Square className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
          <span>{isBn ? "পড়া থামান" : "Stop Reading"}</span>
        </>
      ) : (
        <>
          <Volume2 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
          <span>{isBn ? "বাংলায় শুনুন" : "Read Aloud (Bangla)"}</span>
        </>
      )}
    </button>
  );
}
