"use client";

import { QueryClientContext } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useContext, useState } from "react";
import { clearServiceWorkerRuntimeCache } from "@/components/pwa/pwa-provider";
import {
  broadcastLogoutEvent,
  clearClientAuthCaches,
} from "@/lib/auth/auth-helpers";
import { clearApiClientTokenCache } from "@/lib/api-client";
import { clearOfflineStoreForLogout } from "@/lib/pwa/offline-store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function LogoutButton() {
  const router = useRouter();
  const queryClient = useContext(QueryClientContext);
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout() {
    setSigningOut(true);
    try {
      const supabase = createSupabaseBrowserClient();
      try {
        await supabase.auth.signOut({ scope: "global" });
      } catch {
        await supabase.auth.signOut();
      }
    } finally {
      queryClient?.clear();
      clearApiClientTokenCache();
      clearClientAuthCaches();
      clearServiceWorkerRuntimeCache();
      await clearOfflineStoreForLogout();
      broadcastLogoutEvent();
      // Navigate cleanly to /login without calling router.refresh() on the departing
      // protected route (which races proxy.ts and redirects to /login/<portal>?next=...).
      router.replace("/login");
    }
  }

  return (
    <button
      type="button"
      onClick={() => {
        void handleLogout();
      }}
      disabled={signingOut}
      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-700 dark:hover:text-white"
    >
      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
      {signingOut ? "Signing out..." : "Sign out"}
    </button>
  );
}
