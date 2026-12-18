/**
 * Account-scoped sessionStorage stale-while-revalidate helper for non-sensitive
 * UI snapshots (never persisted in Service Worker cache, always cleared on
 * logout/account switch).
 */

const SWR_PREFIX = "tf_swr_v1:";
const DEFAULT_MAX_AGE_MS = 5 * 60_000;

interface CachedEnvelope<T> {
  savedAt: number;
  data: T;
}

function buildKey(accountId: string, scope: string): string {
  return `${SWR_PREFIX}${accountId}:${scope}`;
}

export function readSwrSnapshot<T>(
  accountId: string | null | undefined,
  scope: string,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
): T | undefined {
  if (typeof window === "undefined" || !accountId) return undefined;
  try {
    const raw = window.sessionStorage.getItem(buildKey(accountId, scope));
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as CachedEnvelope<T>;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > maxAgeMs
    ) {
      window.sessionStorage.removeItem(buildKey(accountId, scope));
      return undefined;
    }
    return parsed.data;
  } catch {
    return undefined;
  }
}

export function writeSwrSnapshot<T>(
  accountId: string | null | undefined,
  scope: string,
  data: T,
): void {
  if (typeof window === "undefined" || !accountId) return;
  try {
    const payload: CachedEnvelope<T> = { savedAt: Date.now(), data };
    window.sessionStorage.setItem(
      buildKey(accountId, scope),
      JSON.stringify(payload),
    );
  } catch {
    // Ignore quota or restricted-storage failures
  }
}

export function clearSwrSnapshots(): void {
  if (typeof window === "undefined") return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(SWR_PREFIX)) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage failures
  }
}
