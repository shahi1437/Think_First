"use client";

import { Bell, BellOff, Clock, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import {
  isCapacitorNative,
  registerNativeFcmPush,
} from "@/lib/pwa/capacitor-bridge";
import { usePwa } from "@/components/pwa/pwa-provider";
import { useI18n } from "@/i18n/provider";
import {
  deletePushSubscription,
  fetchNotificationPreferences,
  fetchPushPublicConfig,
  registerPushSubscription,
  updateNotificationPreferences,
} from "@/lib/api-client";
import type { NotificationPreferencesView } from "@/types/notifications";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/** The account setting covers every device, so ask this browser whether it is signed up itself. */
async function findDeviceSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager?.getSubscription()) ?? null;
}

export function PushNotificationCard({
  accessToken,
}: {
  accessToken: string;
}) {
  const { isBn, locale } = useI18n();
  const [prefs, setPrefs] = useState<NotificationPreferencesView | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { platformInfo, isInstalled } = usePwa();
  const [onThisDevice, setOnThisDevice] = useState(false);
  const iosNeedsHomeScreen = platformInfo.platform === "ios" && !isInstalled;
  const isOn = Boolean(prefs?.push_enabled) && onThisDevice;

  useEffect(() => {
    let active = true;
    fetchNotificationPreferences(accessToken)
      .then((data) => {
        if (active) setPrefs(data);
      })
      .catch(() => {
        // Offline or backend unavailable
      });
    // The Android app has no browser subscription to look at; there the account setting decides.
    Promise.resolve(isCapacitorNative() || findDeviceSubscription().then(Boolean))
      .then((found) => {
        if (active) setOnThisDevice(found);
      })
      .catch(() => {
        // Push is not available in this browser
      });
    fetchPushPublicConfig()
      .then((cfg) => {
        if (active && cfg.web_push_enabled) {
          setVapidPublicKey(cfg.vapid_public_key);
        }
      })
      .catch(() => {
        // Optional
      });
    return () => {
      active = false;
    };
  }, [accessToken]);

  async function handleTogglePush() {
    if (busy) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      if (isOn) {
        const existing = await findDeviceSubscription().catch(() => null);
        if (existing) {
          await deletePushSubscription(accessToken, existing.endpoint);
          await existing.unsubscribe().catch(() => undefined);
          setOnThisDevice(false);
          const others = await fetchNotificationPreferences(accessToken);
          if (others.active_subscriptions_count > 0) {
            setPrefs(others);
            setStatusMsg(
              isBn
                ? "এই ডিভাইসে বন্ধ হয়েছে। তোমার অন্য ডিভাইসে চালু আছে।"
                : "Turned off on this device. Your other devices still get reminders.",
            );
            return;
          }
        }
        const next = await updateNotificationPreferences(accessToken, {
          push_enabled: false,
        });
        setPrefs(next);
        setOnThisDevice(false);
        setStatusMsg(
          isBn
            ? "পুশ নোটিফিকেশন বন্ধ করা হয়েছে।"
            : "Push notifications turned off.",
        );
        return;
      }

      if (isCapacitorNative()) {
        if (!(await registerNativeFcmPush(accessToken, locale))) {
          setStatusMsg(
            isBn
              ? "ফোনের অ্যাপে রিমাইন্ডার চালু করা যায়নি। ফোনের সেটিংসে নোটিফিকেশনের অনুমতি দেখো।"
              : "Reminders could not be turned on in the app. Check the notification permission in your phone settings.",
          );
          return;
        }
        setPrefs(
          await updateNotificationPreferences(accessToken, {
            push_enabled: true,
          }),
        );
        setOnThisDevice(true);
        setStatusMsg(
          isBn ? "রিমাইন্ডার চালু হয়েছে!" : "Push reminders enabled!",
        );
        return;
      }

      if (!vapidPublicKey) {
        setStatusMsg(
          isBn
            ? "এই সাইটে রিমাইন্ডার এখনো চালু করা হয়নি।"
            : "Reminders are not set up on this site yet.",
        );
        return;
      }

      if (
        typeof Notification === "undefined" ||
        !("serviceWorker" in navigator) ||
        !("PushManager" in window)
      ) {
        if (iosNeedsHomeScreen) {
          setStatusMsg(
            isBn
              ? "iPhone-এ আগে Share থেকে Add to Home Screen করো। তারপর Home Screen-এর আইকন দিয়ে খুলে এখানে এসে চালু করো।"
              : "On iPhone, use Share > Add to Home Screen first. Then open Think First from its icon and turn this on there.",
          );
          return;
        }
        setStatusMsg(
          isBn
            ? "এই ব্রাউজারটি ওয়েব পুশ নোটিফিকেশন সমর্থন করে না।"
            : "This browser does not support Web Push notifications.",
        );
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatusMsg(
          isBn
            ? "ব্রাউজার অনুমতি দেয়নি। ব্রাউজার সেটিংস থেকে অনুমতি চালু করতে পারো।"
            : "Notification permission was not granted. You can enable it in browser settings anytime.",
        );
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
      const json = sub.toJSON();
      await registerPushSubscription(accessToken, {
        platform: "web",
        endpoint_or_token: sub.endpoint,
        keys: {
          p256dh: json.keys?.p256dh ?? "",
          auth: json.keys?.auth ?? "",
        },
        locale,
      });

      const next = await updateNotificationPreferences(accessToken, {
        push_enabled: true,
      });
      setPrefs(next);
      setOnThisDevice(true);
      setStatusMsg(
        isBn
          ? "পুশ রিমাইন্ডার চালু হয়েছে!"
          : "Push reminders enabled!",
      );
    } catch {
      setStatusMsg(
        isBn
          ? "পুশ নোটিফিকেশন আপডেট করা যায়নি।"
          : "Could not update push notification settings right now.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCategoryToggle(
    field:
      | "streak_reminders"
      | "retention_reminders"
      | "assignment_reminders"
      | "announcement_alerts",
  ) {
    if (!prefs) return;
    try {
      const updated = await updateNotificationPreferences(accessToken, {
        [field]: !prefs[field],
      });
      setPrefs(updated);
    } catch {
      // Ignore transient errors
    }
  }

  return (
    <section
      data-testid="push-notification-card"
      aria-labelledby="push-settings-heading"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Bell
              className="h-4 w-4 text-indigo-600 dark:text-indigo-400"
              aria-hidden="true"
            />
            <h2
              id="push-settings-heading"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {isBn
                ? "পুশ নোটিফিকেশন ও রিমাইন্ডার · Push Notifications"
                : "Push Notifications & Reminders"}
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {isBn
              ? "টানা দিন, স্মরণ পরীক্ষা ও অ্যাসাইনমেন্টের জন্য বিনামূল্যে রিমাইন্ডার পাও। নিরব সময় (রাত ১০টা–সকাল ৭টা) মেনে চলে।"
              : "Get free opt-in reminders for streaks, reviews, and assignments. Quiet hours (22:00–07:00) are always respected."}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label="Toggle Push notifications"
          disabled={busy}
          onClick={handleTogglePush}
          className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
            isOn
              ? "border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700"
              : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          }`}
        >
          {isOn ? (
            <Bell className="h-4 w-4" aria-hidden="true" />
          ) : (
            <BellOff className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {isOn
              ? isBn
                ? "চালু · On"
                : "On"
              : isBn
                ? "বন্ধ · Off"
                : "Off"}
          </span>
        </button>
      </div>

      {iosNeedsHomeScreen && (
        <div
          data-testid="ios-pwa-push-hint"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            {isBn
              ? "iPhone/iPad Safari-তে পুশ নোটিফিকেশন পেতে প্রথমে Share বোতাম থেকে “Add to Home Screen” করে অ্যাপটি বসাও, তারপর আইকন দিয়ে খোলো।"
              : "On iOS Safari, tap Share → “Add to Home Screen” first to enable push notifications."}
          </p>
        </div>
      )}

      {prefs?.push_enabled && !onThisDevice && !statusMsg && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {isBn
            ? "তোমার অন্য একটি ডিভাইসে রিমাইন্ডার চালু আছে, এটাতে নয়।"
            : "Reminders are on for another device of yours, not for this one."}
        </p>
      )}

      {statusMsg && (
        <p
          role="status"
          className="rounded-xl bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200"
        >
          {statusMsg}
        </p>
      )}

      {prefs && (
        <div className="grid gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 sm:grid-cols-2">
          {(
            [
              {
                key: "streak_reminders",
                en: "Days-in-a-row reminders",
                bn: "টানা দিন রিমাইন্ডার",
              },
              {
                key: "retention_reminders",
                en: "Quick Review alerts",
                bn: "স্মরণ পরীক্ষা অ্যালার্ট",
              },
              {
                key: "assignment_reminders",
                en: "Classroom assignments",
                bn: "ক্লাস অ্যাসাইনমেন্ট",
              },
              {
                key: "announcement_alerts",
                en: "Teacher announcements",
                bn: "শিক্ষকের ঘোষণা",
              },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              role="switch"
              aria-checked={prefs[item.key]}
              onClick={() => handleCategoryToggle(item.key)}
              className="flex min-h-[44px] items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/60"
            >
              <span>{isBn ? item.bn : item.en}</span>
              <span
                className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                  prefs[item.key]
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                }`}
              >
                {prefs[item.key] ? (isBn ? "চালু" : "On") : isBn ? "বন্ধ" : "Off"}
              </span>
            </button>
          ))}
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isBn
                ? `নিরব সময়: ${prefs.quiet_hours_start}:00 – ${prefs.quiet_hours_end}:00 (${prefs.timezone}) · দিনে সর্বোচ্চ ${prefs.daily_push_limit}টি`
                : `Quiet hours: ${prefs.quiet_hours_start}:00 – ${prefs.quiet_hours_end}:00 (${prefs.timezone}) · Max ${prefs.daily_push_limit}/day`}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
