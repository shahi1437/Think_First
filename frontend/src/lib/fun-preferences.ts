"use client";

import { useCallback, useSyncExternalStore } from "react";

const FUN_MODE_KEY = "tf_fun_mode";
const SOUNDS_KEY = "tf_micro_sounds";

const listeners = new Set<() => void>();
const memoryFallback = new Map<string, string>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return memoryFallback.get(key) ?? null;
  try {
    const val = window.localStorage?.getItem?.(key);
    if (typeof val === "string") return val;
  } catch {
    // ignore storage access errors
  }
  return memoryFallback.get(key) ?? null;
}

function writeStorage(key: string, value: string): void {
  memoryFallback.set(key, value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage?.setItem?.(key, value);
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }
  notify();
}

function getFunModeSnapshot(): boolean {
  const val = readStorage(FUN_MODE_KEY);
  return val === null ? true : val !== "0";
}

function getSoundsSnapshot(): boolean {
  const val = readStorage(SOUNDS_KEY);
  return val === "1"; // Default OFF
}

export function useFunPreferences() {
  const funMode = useSyncExternalStore(subscribe, getFunModeSnapshot, () => true);
  const soundsEnabled = useSyncExternalStore(
    subscribe,
    getSoundsSnapshot,
    () => false,
  );

  const setFunMode = useCallback((enabled: boolean) => {
    writeStorage(FUN_MODE_KEY, enabled ? "1" : "0");
  }, []);

  const setSoundsEnabled = useCallback((enabled: boolean) => {
    writeStorage(SOUNDS_KEY, enabled ? "1" : "0");
  }, []);

  return { funMode, soundsEnabled, setFunMode, setSoundsEnabled };
}

/**
 * Optional synthesized WebAudio micro-sounds (no external audio files, default OFF).
 */
export function playMicroSound(kind: "success" | "tap" | "level_up"): void {
  if (typeof window === "undefined") return;
  if (!getSoundsSnapshot() || !getFunModeSnapshot()) return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.06, now);

    if (kind === "tap") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.07);
    } else if (kind === "success") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.26);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.09);
      osc.frequency.setValueAtTime(783.99, now + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.start(now);
      osc.stop(now + 0.38);
    }
  } catch {
    // Ignore autoplay restriction errors
  }
}
