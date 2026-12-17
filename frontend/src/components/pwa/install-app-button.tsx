"use client";

import {
  CheckCircle2,
  Download,
  Laptop,
  Share,
  Smartphone,
  X,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTx } from "@/i18n/phrases";
import { usePwa } from "@/components/pwa/pwa-provider";
import { isCapacitorNative } from "@/lib/pwa/capacitor-bridge";
import { getInstallInstructions } from "@/lib/pwa/platform";

export type InstallButtonVariant = "hero" | "navbar" | "mobile" | "section";

interface InstallAppButtonProps {
  variant?: InstallButtonVariant;
  className?: string;
  onActionComplete?: () => void;
  showInstalledBadge?: boolean;
}

const VARIANT_CLASSES: Record<InstallButtonVariant, string> = {
  hero: "tf-btn-press inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-teal-600/40 bg-teal-50 px-5 py-2.5 text-sm font-semibold text-teal-900 transition-colors hover:border-teal-600 hover:bg-teal-100 dark:border-teal-400/40 dark:bg-teal-500/15 dark:text-teal-100 dark:hover:border-teal-300/70 dark:hover:bg-teal-500/25 sm:text-base",
  navbar:
    "tf-btn-press inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-teal-400/35 bg-teal-500/10 px-3 py-1.5 text-sm font-medium text-teal-200 transition-colors hover:border-teal-300/60 hover:bg-teal-500/20 hover:text-white",
  mobile:
    "inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-teal-400/40 bg-teal-500/15 px-3 py-2 text-sm font-semibold text-teal-100 transition-colors hover:bg-teal-500/25",
  section:
    "tf-btn-press inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 sm:text-base",
};

export function InstallAppButton({
  variant = "hero",
  className = "",
  onActionComplete,
  showInstalledBadge = false,
}: InstallAppButtonProps) {
  const {
    platformInfo,
    isInstalled,
    canPromptNativeInstall,
    installOutcome,
    triggerInstall,
  } = usePwa();
  const [modalOpen, setModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const titleId = useId();
  const tx = useTx();

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen]);

  if (isCapacitorNative()) {
    return null;
  }

  if (isInstalled) {
    if (!showInstalledBadge) {
      return null;
    }
    return (
      <span
        data-testid="pwa-installed-badge"
        className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        Think First is installed on this device
      </span>
    );
  }

  const instructions = getInstallInstructions(platformInfo);

  async function handleClick() {
    setStatusMessage(null);
    if (canPromptNativeInstall) {
      const outcome = await triggerInstall();
      if (outcome === "accepted" || outcome === "installed") {
        setStatusMessage(
          "Think First installation started. Launch it from your home screen or apps menu.",
        );
        onActionComplete?.();
        return;
      }
      if (outcome === "dismissed") {
        setStatusMessage(
          "Installation dismissed. You can install Think First anytime from this button or your browser menu.",
        );
        return;
      }
    }
    setModalOpen(true);
  }

  return (
    <>
      <div
        className={
          variant === "mobile" ? "w-full" : "inline-flex flex-col items-start"
        }
      >
        <button
          type="button"
          onClick={() => {
            void handleClick();
          }}
          aria-haspopup={canPromptNativeInstall ? undefined : "dialog"}
          data-testid={`install-app-btn-${variant}`}
          className={`${VARIANT_CLASSES[variant]} ${className}`.trim()}
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{tx("Install Think First")}</span>
        </button>

        {statusMessage && (variant === "hero" || variant === "section") ? (
          <p
            role="status"
            aria-live="polite"
            className="mt-2 max-w-md text-xs text-slate-500 dark:text-slate-300"
          >
            {statusMessage}
          </p>
        ) : null}

        {!statusMessage &&
        installOutcome === "dismissed" &&
        variant === "section" ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Prompt dismissed earlier? Click above to view manual browser install
            steps.
          </p>
        ) : null}
      </div>

      {modalOpen ? createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setModalOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-[#0b1221] dark:text-slate-100 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0f172a] font-mono text-sm font-bold text-white ring-1 ring-teal-400/40">
                  <span className="text-slate-50">T</span>
                  <span className="text-teal-400">F</span>
                </span>
                <div>
                  <h2
                    id={titleId}
                    className="text-base font-semibold tracking-tight text-slate-950 dark:text-white"
                  >
                    {tx(instructions.title)}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {tx(instructions.subtitle)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tx("Close installation instructions")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <ol className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-200">
              {instructions.steps.map((step, index) => (
                <li
                  key={step}
                  className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/70"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 font-mono text-xs font-semibold text-white">
                    {index + 1}
                  </span>
                  <span className="leading-relaxed">{tx(step)}</span>
                </li>
              ))}
            </ol>

            {platformInfo.platform === "ios" ? (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2.5 text-xs text-indigo-900 dark:border-indigo-800/60 dark:bg-indigo-950/50 dark:text-indigo-200">
                <Share className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {tx(
                    "Share is at the bottom of Safari. On newer iPhones it can be inside the ••• button.",
                  )}
                </span>
              </div>
            ) : null}

            {instructions.note ? (
              <p className="mt-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {tx(instructions.note)}
              </p>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                {platformInfo.isTouchDevice ? (
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{tx("Opens like an app, full screen")}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  onActionComplete?.();
                }}
                className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-500"
              >
                {tx("Got it")}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
