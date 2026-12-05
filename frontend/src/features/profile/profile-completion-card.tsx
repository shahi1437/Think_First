"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { requestPrivateProfile } from "@/lib/api-client";

type Portal = "student" | "teacher" | "admin";

export function ProfileCompletionCard({
  accessToken,
  userId,
  portal,
}: {
  accessToken: string;
  userId: string;
  portal: Portal;
}) {
  const [completion, setCompletion] = useState<number | null>(null);
  const [dismissedInMemory, setDismissedInMemory] = useState(false);
  const storageKey = `profile-completion-dismissed:${userId}:${portal}`;
  const dismissedInStorage = useSyncExternalStore(
    (listener) => {
      window.addEventListener("profile-completion-dismissed", listener);
      return () => window.removeEventListener("profile-completion-dismissed", listener);
    },
    () => {
      try {
        return window.localStorage.getItem(storageKey) === "true";
      } catch {
        return false;
      }
    },
    () => false,
  );

  useEffect(() => {
    let active = true;
    if (dismissedInStorage) {
      return () => {
        active = false;
      };
    }
    void requestPrivateProfile(accessToken, portal)
      .then((profile) => {
        if (active) setCompletion(profile.completion_percent);
      })
      .catch(() => {
        if (active) setCompletion(null);
      });
    return () => {
      active = false;
    };
  }, [accessToken, dismissedInStorage, portal]);

  function dismiss() {
    setDismissedInMemory(true);
    try {
      window.localStorage.setItem(storageKey, "true");
    } catch {
      setDismissedInMemory(true);
    }
    window.dispatchEvent(new Event("profile-completion-dismissed"));
  }

  if (dismissedInMemory || dismissedInStorage || completion === null || completion >= 100) return null;

  return (
    <aside
      aria-label="Optional profile completion"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-950 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-100"
    >
      <div>
        <p className="font-semibold">Complete your profile</p>
        <p className="text-sm">
          {completion}% complete. This is optional and does not affect access.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Link className="underline" href={`/${portal}/profile`}>
          Review profile
        </Link>
        <button
          aria-label="Dismiss profile completion reminder"
          className="rounded px-2 py-1 focus-visible:outline focus-visible:outline-indigo-600"
          onClick={dismiss}
          type="button"
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}
