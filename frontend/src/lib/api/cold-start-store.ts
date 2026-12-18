/**
 * Lightweight browser-only store tracking slow (>3s) or cold-start retrying
 * API requests so the UI can display a friendly "server is waking up" banner
 * and hide it automatically once requests settle.
 */

export interface ColdStartSnapshot {
  isWaking: boolean;
  attempt: number;
  maxAttempts: number;
  activeCount: number;
}

interface WakingEntry {
  attempt: number;
  maxAttempts: number;
}

const activeWakingRequests = new Map<string, WakingEntry>();
const listeners = new Set<() => void>();

let cachedSnapshot: ColdStartSnapshot = {
  isWaking: false,
  attempt: 1,
  maxAttempts: 1,
  activeCount: 0,
};

function recomputeSnapshot(): void {
  const activeCount = activeWakingRequests.size;
  if (activeCount === 0) {
    if (!cachedSnapshot.isWaking && cachedSnapshot.activeCount === 0) return;
    cachedSnapshot = {
      isWaking: false,
      attempt: 1,
      maxAttempts: 1,
      activeCount: 0,
    };
    notify();
    return;
  }

  let maxAttempt = 1;
  let maxLimit = 1;
  for (const entry of activeWakingRequests.values()) {
    if (entry.attempt > maxAttempt) maxAttempt = entry.attempt;
    if (entry.maxAttempts > maxLimit) maxLimit = entry.maxAttempts;
  }

  if (
    cachedSnapshot.isWaking &&
    cachedSnapshot.attempt === maxAttempt &&
    cachedSnapshot.maxAttempts === maxLimit &&
    cachedSnapshot.activeCount === activeCount
  ) {
    return;
  }

  cachedSnapshot = {
    isWaking: true,
    attempt: maxAttempt,
    maxAttempts: maxLimit,
    activeCount,
  };
  notify();
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function reportRequestWaking(
  requestId: string,
  attempt = 1,
  maxAttempts = 1,
): void {
  activeWakingRequests.set(requestId, { attempt, maxAttempts });
  recomputeSnapshot();
}

export function clearRequestWaking(requestId: string): void {
  if (!activeWakingRequests.has(requestId)) return;
  activeWakingRequests.delete(requestId);
  recomputeSnapshot();
}

export function getColdStartSnapshot(): ColdStartSnapshot {
  return cachedSnapshot;
}

export function subscribeColdStart(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetColdStartStore(): void {
  activeWakingRequests.clear();
  recomputeSnapshot();
}
