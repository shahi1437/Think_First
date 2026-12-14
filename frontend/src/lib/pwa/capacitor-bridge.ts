"use client";

import { registerPushSubscription } from "@/lib/api-client";

interface CapacitorPluginHandle {
  remove?: () => Promise<void> | void;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      App?: {
        addListener?: (
          event: string,
          cb: (data: { canGoBack?: boolean; url?: string }) => void,
        ) => Promise<CapacitorPluginHandle> | CapacitorPluginHandle;
        exitApp?: () => void;
      };
      StatusBar?: {
        setStyle?: (opts: { style: "DARK" | "LIGHT" }) => Promise<void>;
        setBackgroundColor?: (opts: { color: string }) => Promise<void>;
      };
      PushNotifications?: {
        requestPermissions?: () => Promise<{ receive: string }>;
        register?: () => Promise<void>;
        addListener?: (
          event: string,
          cb: (data: { value?: string }) => void,
        ) => Promise<CapacitorPluginHandle> | CapacitorPluginHandle;
      };
    };
  };
}

/**
 * Returns true when running inside the Capacitor Android/iOS native shell.
 * Safe to call in SSR and normal browsers (returns false without bundling Capacitor).
 */
export function isCapacitorNative(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap) return false;
  if (typeof cap.isNativePlatform === "function") {
    return Boolean(cap.isNativePlatform());
  }
  const platform = typeof cap.getPlatform === "function" ? cap.getPlatform() : "web";
  return platform === "android" || platform === "ios";
}

export function syncCapacitorStatusBar(theme: "light" | "dark"): void {
  if (!isCapacitorNative()) return;
  const statusBar = (window as CapacitorWindow).Capacitor?.Plugins?.StatusBar;
  if (!statusBar) return;
  void statusBar.setStyle?.({ style: theme === "dark" ? "DARK" : "LIGHT" });
  void statusBar.setBackgroundColor?.({
    color: theme === "dark" ? "#0B1120" : "#F8FAFC",
  });
}

export function registerCapacitorBackButton(): () => void {
  if (!isCapacitorNative()) return () => {};
  const appPlugin = (window as CapacitorWindow).Capacitor?.Plugins?.App;
  if (!appPlugin?.addListener) return () => {};

  const maybeHandle = appPlugin.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack && window.history.length > 1) {
      window.history.back();
    } else if (window.location.pathname !== "/" && window.location.pathname !== "/student") {
      window.history.back();
    } else {
      appPlugin.exitApp?.();
    }
  });

  return () => {
    Promise.resolve(maybeHandle)
      .then((h) => h?.remove?.())
      .catch(() => undefined);
  };
}

export async function registerNativeFcmPush(
  accessToken: string,
  locale: "en" | "bn",
): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  const push = (window as CapacitorWindow).Capacitor?.Plugins?.PushNotifications;
  if (!push?.requestPermissions || !push.register || !push.addListener) {
    return false;
  }

  const perm = await push.requestPermissions();
  if (perm.receive !== "granted") return false;

  await push.addListener("registration", (tokenData) => {
    if (!tokenData.value) return;
    void registerPushSubscription(accessToken, {
      platform: "fcm",
      endpoint_or_token: tokenData.value,
      locale,
    }).catch(() => undefined);
  });

  await push.register();
  return true;
}
