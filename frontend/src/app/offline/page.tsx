import type { Metadata } from "next";
import { PublicFooter } from "@/components/public-footer";
import { PublicNavbar } from "@/components/public-navbar";
import { OfflineWorkspaceClient } from "@/components/pwa/offline-workspace-client";

export const metadata: Metadata = {
  title: "Offline Library & Sync",
  description:
    "Read downloaded Think_First guided lessons and manage offline learning progress synchronization.",
};

export default function OfflinePage() {
  return (
    <div className="tf-portal-canvas flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#070d1a] dark:text-slate-100">
      <PublicNavbar />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:py-10">
        <OfflineWorkspaceClient />
      </main>
      <PublicFooter />
    </div>
  );
}
