"use client";

import { RefreshCw, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTx } from "@/i18n/phrases";
import {
  listDownloadedLessons,
  listOfflineProgressEvents,
  subscribeOfflineStoreChanges,
} from "@/lib/pwa/offline-store";
import {
  detectInstallPlatform,
  isStandaloneDisplayMode,
  type BeforeInstallPromptEvent,
  type DevicePlatformInfo,
} from "@/lib/pwa/platform";
import {
  flushOfflineProgressQueue,
  type OfflineSyncResult,
} from "@/lib/pwa/sync-engine";

export type InstallOutcome = "accepted" | "dismissed" | "manual" | "installed";

export interface PwaContextValue {
  platformInfo: DevicePlatformInfo;
  isInstalled: boolean;
  canPromptNativeInstall: boolean;
  installOutcome: InstallOutcome | null;
  triggerInstall: () => Promise<InstallOutcome>;
  isOnline: boolean;
  updateAvailable: boolean;
  applyUpdate: () => void;
  dismissUpdate: () => void;
  pendingSyncCount: number;
  failedSyncCount: number;
  downloadedLessonCount: number;
  isSyncing: boolean;
  lastSyncNotice: string | null;
  clearSyncNotice: () => void;
  syncNow: (forceRetryFailed?: boolean) => Promise<OfflineSyncResult>;
}

const DEFAULT_PLATFORM: DevicePlatformInfo = {
  platform: "unknown",
  browser: "other",
  isTouchDevice: false,
};

const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    return {
      platformInfo: DEFAULT_PLATFORM,
      isInstalled: false,
      canPromptNativeInstall: false,
      installOutcome: null,
      triggerInstall: async () => "manual",
      isOnline: true,
      updateAvailable: false,
      applyUpdate: () => {},
      dismissUpdate: () => {},
      pendingSyncCount: 0,
      failedSyncCount: 0,
      downloadedLessonCount: 0,
      isSyncing: false,
      lastSyncNotice: null,
      clearSyncNotice: () => {},
      syncNow: async () => ({
        syncedCount: 0,
        failedCount: 0,
        remainingCount: 0,
      }),
    };
  }
  return ctx;
}

export function clearServiceWorkerRuntimeCache(): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  try {
    navigator.serviceWorker.controller?.postMessage({
      type: "CLEAR_RUNTIME_CACHES",
    });
  } catch {
    // Best-effort cache notification
  }
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const tx = useTx();
  const [platformInfo, setPlatformInfo] =
    useState<DevicePlatformInfo>(DEFAULT_PLATFORM);
  const [isInstalled, setIsInstalled] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installOutcome, setInstallOutcome] = useState<InstallOutcome | null>(
    null,
  );
  const [isOnline, setIsOnline] = useState(true);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(
    null,
  );
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [failedSyncCount, setFailedSyncCount] = useState(0);
  const [downloadedLessonCount, setDownloadedLessonCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncNotice, setLastSyncNotice] = useState<string | null>(null);
  const reloadingRef = useRef(false);

  const refreshOfflineCounts = useCallback(async () => {
    try {
      const [events, lessons] = await Promise.all([
        listOfflineProgressEvents(),
        listDownloadedLessons(),
      ]);
      setPendingSyncCount(events.filter((e) => e.status !== "failed").length);
      setFailedSyncCount(events.filter((e) => e.status === "failed").length);
      setDownloadedLessonCount(lessons.length);
    } catch {
      // IndexedDB unavailable in private/restricted contexts
    }
  }, []);

  const syncNow = useCallback(
    async (forceRetryFailed = false): Promise<OfflineSyncResult> => {
      setIsSyncing(true);
      try {
        const result = await flushOfflineProgressQueue({ forceRetryFailed });
        await refreshOfflineCounts();
        if (result.syncedCount > 0) {
          setLastSyncNotice(
            `Synced ${result.syncedCount} offline learning ${
              result.syncedCount === 1 ? "activity" : "activities"
            }.`,
          );
        } else if (result.failedCount > 0) {
          setLastSyncNotice(
            `${result.failedCount} offline ${
              result.failedCount === 1 ? "update needs" : "updates need"
            } attention.`,
          );
        }
        return result;
      } finally {
        setIsSyncing(false);
      }
    },
    [refreshOfflineCounts],
  );

  // Detect platform, standalone mode, online/offline state, and beforeinstallprompt
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setPlatformInfo(detectInstallPlatform());
      setIsInstalled(isStandaloneDisplayMode());
      setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
      void refreshOfflineCounts();
    });

    const unsubscribeStore = subscribeOfflineStoreChanges(() => {
      void refreshOfflineCounts();
    });

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setInstallOutcome("installed");
    };

    const handleOnline = () => {
      setIsOnline(true);
      void syncNow(false);
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void syncNow(false);
      }
    };

    const standaloneQuery = window.matchMedia?.("(display-mode: standalone)");
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    standaloneQuery?.addEventListener?.("change", handleDisplayModeChange);

    return () => {
      active = false;
      unsubscribeStore();
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      standaloneQuery?.removeEventListener?.("change", handleDisplayModeChange);
    };
  }, [refreshOfflineCounts, syncNow]);

  // Production-aware Service Worker registration & safe update detection
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const shouldRegister =
      process.env.NODE_ENV === "production" ||
      process.env.NEXT_PUBLIC_ENABLE_SW_DEV === "true";

    if (!shouldRegister) {
      return;
    }

    let cancelled = false;
    // Only reload on controllerchange when upgrading an existing Service Worker,
    // NEVER on a user's initial first-visit clients.claim() activation.
    const hadControllerAtMount = Boolean(navigator.serviceWorker.controller);

    const handleControllerChange = () => {
      if (!hadControllerAtMount || reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (
        event.data &&
        typeof event.data === "object" &&
        (event.data as { type?: string }).type === "OFFLINE_SYNC_TRIGGER"
      ) {
        void syncNow(false);
      }
    };

    navigator.serviceWorker.addEventListener(
      "controllerchange",
      handleControllerChange,
    );
    navigator.serviceWorker.addEventListener("message", handleSwMessage);

    const registerWorker = async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });

        if (cancelled) return;

        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(registration.waiting);
        }

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (
              installing.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              setWaitingWorker(installing);
              setUpdateDismissed(false);
            }
          });
        });
      } catch {
        // Service worker registration may fail on non-HTTPS non-localhost origins
      }
    };

    void registerWorker();

    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        handleControllerChange,
      );
      navigator.serviceWorker.removeEventListener("message", handleSwMessage);
    };
  }, [syncNow]);

  const triggerInstall = useCallback(async (): Promise<InstallOutcome> => {
    if (isInstalled) {
      setInstallOutcome("installed");
      return "installed";
    }
    if (!deferredPrompt) {
      return "manual";
    }
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      if (choice.outcome === "accepted") {
        setInstallOutcome("accepted");
        return "accepted";
      }
      setInstallOutcome("dismissed");
      return "dismissed";
    } catch {
      return "manual";
    }
  }, [deferredPrompt, isInstalled]);

  const applyUpdate = useCallback(() => {
    if (!waitingWorker) return;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  }, [waitingWorker]);

  const dismissUpdate = useCallback(() => {
    setUpdateDismissed(true);
  }, []);

  const clearSyncNotice = useCallback(() => {
    setLastSyncNotice(null);
  }, []);

  const value = useMemo<PwaContextValue>(
    () => ({
      platformInfo,
      isInstalled,
      canPromptNativeInstall: Boolean(deferredPrompt),
      installOutcome,
      triggerInstall,
      isOnline,
      updateAvailable: Boolean(waitingWorker) && !updateDismissed,
      applyUpdate,
      dismissUpdate,
      pendingSyncCount,
      failedSyncCount,
      downloadedLessonCount,
      isSyncing,
      lastSyncNotice,
      clearSyncNotice,
      syncNow,
    }),
    [
      platformInfo,
      isInstalled,
      deferredPrompt,
      installOutcome,
      triggerInstall,
      isOnline,
      waitingWorker,
      updateDismissed,
      applyUpdate,
      dismissUpdate,
      pendingSyncCount,
      failedSyncCount,
      downloadedLessonCount,
      isSyncing,
      lastSyncNotice,
      clearSyncNotice,
      syncNow,
    ],
  );

  return (
    <PwaContext.Provider value={value}>
      {children}
      {value.updateAvailable ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-indigo-500/40 bg-[#0b1221] px-4 py-3 text-sm text-white shadow-xl sm:left-auto"
        >
          <div className="min-w-0">
            <p className="font-semibold text-white">{tx("Update ready")}</p>
            <p className="text-xs text-slate-300">
              {tx("A newer version of Think First is ready.")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={applyUpdate}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {tx("Reload")}
            </button>
            <button
              type="button"
              onClick={dismissUpdate}
              aria-label="Dismiss update notification"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </PwaContext.Provider>
  );
}
