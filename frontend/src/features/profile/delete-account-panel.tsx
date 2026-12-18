"use client";

import { useState, type FormEvent } from "react";
import { clearServiceWorkerRuntimeCache } from "@/components/pwa/pwa-provider";
import { useI18n } from "@/i18n/provider";
import {
  ApiClientError,
  clearApiClientTokenCache,
  deleteMyAccount,
} from "@/lib/api-client";
import {
  broadcastLogoutEvent,
  clearClientAuthCaches,
  setAccountDeletionRedirectPending,
} from "@/lib/auth/auth-helpers";
import { clearOfflineStoreForLogout } from "@/lib/pwa/offline-store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function DeleteAccountPanel({ accessToken }: { accessToken: string }) {
  const isBn = useI18n().locale === "bn";
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await deleteMyAccount(accessToken, password);
    } catch (err) {
      const wrongPassword =
        err instanceof ApiClientError && err.code === "WRONG_PASSWORD";
      setError(
        wrongPassword && isBn
          ? "পাসওয়ার্ড ঠিক হয়নি। তোমার অ্যাকাউন্ট মোছা হয়নি।"
          : err instanceof Error
            ? err.message
            : "Could not delete the account.",
      );
      setBusy(false);
      return;
    }
    // The server has deleted the account. Do not race the receipt navigation
    // against the generic SIGNED_OUT redirect in this same tab.
    setAccountDeletionRedirectPending(true);
    try {
      await createSupabaseBrowserClient()
        .auth.signOut({ scope: "local" })
        .catch(() => undefined);
      clearApiClientTokenCache();
      clearClientAuthCaches();
      clearServiceWorkerRuntimeCache();
      await clearOfflineStoreForLogout();
    } finally {
      broadcastLogoutEvent();
      window.location.replace("/delete-account?done=1");
    }
  }

  if (!open) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-rose-700 underline dark:text-rose-300"
        >
          {isBn ? "অ্যাকাউন্ট মুছে ফেলো" : "Delete my account"}
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void handleDelete(event)}
      className="max-w-lg space-y-3 rounded-2xl border border-rose-300 bg-white p-4 dark:border-rose-800 dark:bg-slate-900"
    >
      <h3 className="text-base font-bold text-slate-950 dark:text-white">
        {isBn ? "অ্যাকাউন্ট চিরতরে মুছবে?" : "Delete your account for good?"}
      </h3>
      <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
        {isBn
          ? "তোমার প্রোফাইল, ছবি, কোড, লেসনের অগ্রগতি, পয়েন্ট, ব্যাজ, জমা দেওয়া অ্যাসাইনমেন্ট ও নম্বর মুছে যাবে। এটা আর ফেরানো যাবে না।"
          : "This removes your profile, photo, code, lesson progress, points, badges, submitted assignments and grades. It cannot be undone."}
      </p>
      <label
        htmlFor="delete-account-password"
        className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
      >
        {isBn ? "নিশ্চিত করতে পাসওয়ার্ড লেখো" : "Type your password to confirm"}
      </label>
      <input
        id="delete-account-password"
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        className="min-h-12 w-full rounded-xl border border-slate-400 bg-white px-3 text-base text-slate-950 dark:border-slate-600 dark:bg-slate-950 dark:text-white"
      />
      {error ? (
        <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || password.length === 0}
          className="inline-flex min-h-11 items-center rounded-xl bg-rose-700 px-4 text-sm font-bold text-white hover:bg-rose-800 disabled:opacity-60"
        >
          {busy
            ? isBn
              ? "মোছা হচ্ছে..."
              : "Deleting..."
            : isBn
              ? "চিরতরে মুছে ফেলো"
              : "Delete for good"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setPassword("");
            setError(null);
          }}
          className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-800 dark:border-slate-600 dark:text-slate-100"
        >
          {isBn ? "থাক, মুছব না" : "Keep my account"}
        </button>
      </div>
    </form>
  );
}
