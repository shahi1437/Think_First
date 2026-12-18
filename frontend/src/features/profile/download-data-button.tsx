"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/provider";
import { downloadMyData } from "@/lib/api-client";
import { useHydrated } from "@/lib/use-hydrated";

export function DownloadDataButton({ accessToken }: { accessToken: string }) {
  const isBn = useI18n().locale === "bn";
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleDownload() {
    setBusy(true);
    setFailed(false);
    try {
      const url = URL.createObjectURL(await downloadMyData(accessToken));
      const link = document.createElement("a");
      link.href = url;
      link.download = "think-first-my-data.json";
      // Firefox reliably initiates the download from a connected anchor.
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Safari reads the file after the click returns.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const idleLabel = isBn ? "আমার তথ্য ডাউনলোড করো" : "Download my data";
  return (
    <div>
      <button
        type="button"
        disabled={!hydrated || busy}
        onClick={() => void handleDownload()}
        className="inline-flex min-h-11 items-center text-sm underline disabled:opacity-60"
      >
        {busy ? (isBn ? "তৈরি হচ্ছে…" : "Preparing…") : idleLabel}
      </button>
      {failed && (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
          {isBn
            ? "এখন ডাউনলোড করা গেল না। একটু পরে আবার চেষ্টা করো।"
            : "Your data could not be downloaded. Please try again later."}
        </p>
      )}
    </div>
  );
}
