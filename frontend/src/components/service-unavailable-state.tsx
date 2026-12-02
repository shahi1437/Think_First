"use client";

import { QueryClientContext } from "@tanstack/react-query";
import { AlertTriangle, Home, LogOut, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useState } from "react";
import {
  broadcastLogoutEvent,
  clearClientAuthCaches,
} from "@/lib/auth/auth-helpers";

interface ServiceUnavailableStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  showSignOut?: boolean;
}

export function ServiceUnavailableState({
  title = "Learning Service Temporarily Unavailable",
  message = "We could not reach the Think_First server to load your workspace right now. Please wait a moment and try again.",
  onRetry,
  showSignOut = true,
}: ServiceUnavailableStateProps) {
  const router = useRouter();
  const queryClient = useContext(QueryClientContext);
  const [signingOut, setSigningOut] = useState(false);

  function handleRetry() {
    if (onRetry) {
      onRetry();
      return;
    }
    router.refresh();
    window.location.reload();
  }

  async function handleSignOut() {
    setSigningOut(true);
    let confirmedSignOut = false;
    try {
      const { createSupabaseBrowserClient } = await import(
        "@/lib/supabase/client"
      );
      const supabase = createSupabaseBrowserClient();
      const globalResult = await supabase.auth.signOut({ scope: "global" });
      if (!globalResult.error) {
        confirmedSignOut = true;
      } else {
        const localResult = await supabase.auth.signOut({ scope: "local" });
        confirmedSignOut = !localResult.error;
      }
    } catch {
      // If Supabase client is unconfigured, allow local cleanup/redirect
      confirmedSignOut = true;
    } finally {
      if (confirmedSignOut) {
        queryClient?.clear();
        const { clearApiClientTokenCache } = await import("@/lib/api-client");
        clearApiClientTokenCache();
        clearClientAuthCaches();
        broadcastLogoutEvent();
        router.replace("/login");
      } else {
        setSigningOut(false);
      }
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>

        <h1 className="mt-5 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {message}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRetry}
            className="tf-btn-press inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try Again
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            Return Home
          </Link>

          {showSignOut ? (
            <button
              type="button"
              disabled={signingOut}
              onClick={() => {
                void handleSignOut();
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {signingOut ? "Signing out..." : "Sign out"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
