import {
  CheckCircle2,
  Laptop,
  Monitor,
  Smartphone,
  Tablet,
  WifiOff,
} from "lucide-react";
import { InstallAppButton } from "@/components/pwa/install-app-button";

const supportedDevices = [
  {
    icon: Smartphone,
    title: "Android",
    detail: "One-tap install in Chrome, Edge, or Samsung Internet.",
  },
  {
    icon: Tablet,
    title: "iPhone & iPad",
    detail: "Add to Home Screen via Safari Share for full-screen launch.",
  },
  {
    icon: Monitor,
    title: "Windows Desktop",
    detail: "Install from Chrome or Edge directly to Start Menu & taskbar.",
  },
  {
    icon: Laptop,
    title: "macOS & Linux",
    detail: "Install via Chrome/Edge or Safari File → Add to Dock on macOS.",
  },
];

export function PwaInstallSection() {
  return (
    <section
      id="install-app"
      aria-labelledby="install-app-heading"
      className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0b1221]"
    >
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="grid items-center gap-8 rounded-2xl border border-slate-200 bg-slate-50/80 p-6 dark:border-slate-800 dark:bg-[#0e172a] sm:p-8 lg:grid-cols-12 lg:p-10">
          <div className="lg:col-span-6">
            <p className="font-mono text-xs font-medium text-teal-700 dark:text-teal-300">
              Installable Cross-Platform App
            </p>
            <h2
              id="install-app-heading"
              className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-3xl"
            >
              Take Think First Everywhere
            </h2>
            <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-300">
              Learn, practice, and improve your coding skills from any device.
              Install Think First for a faster, app-like learning experience.
            </p>

            <ul className="mt-5 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span>
                  Launches in its own clean standalone window from your Home
                  Screen, Dock, or Start Menu.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <WifiOff
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  Download guided lessons for offline study and safely sync
                  reading progress once you reconnect.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400"
                  aria-hidden="true"
                />
                <span>
                  Zero app-store friction—same secure account, RBAC portals, and
                  real sandbox execution.
                </span>
              </li>
            </ul>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <InstallAppButton variant="section" showInstalledBadge />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
            {supportedDevices.map((device) => {
              const Icon = device.icon;
              return (
                <div
                  key={device.title}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/90"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-300">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-slate-950 dark:text-white">
                    {device.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {device.detail}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
