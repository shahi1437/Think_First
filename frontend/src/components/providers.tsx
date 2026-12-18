"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ColdStartBanner } from "@/components/cold-start-banner";
import { CapacitorRuntimeBridge } from "@/components/pwa/capacitor-runtime-bridge";
import { PwaProvider } from "@/components/pwa/pwa-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/ui/toast";
import { WebVitalsReporter } from "@/components/web-vitals-reporter";
import { I18nProvider } from "@/i18n/provider";
import { ApiClientError } from "@/lib/api-client";
import { LowDataProvider } from "@/lib/low-data";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (failureCount, error) => {
              if (error instanceof ApiClientError && error.status < 500) {
                return false;
              }
              return failureCount < 1;
            },
            staleTime: 60_000,
            gcTime: 10 * 60_000,
            refetchOnWindowFocus: false,
            placeholderData: (previousData: unknown) => previousData,
          },
        },
      }),
  );

  return (
    <ThemeProvider>
      <LowDataProvider>
        <I18nProvider>
          <ToastProvider>
            <QueryClientProvider client={queryClient}>
              <ColdStartBanner />
              <CapacitorRuntimeBridge />
              <WebVitalsReporter />
              <PwaProvider>{children}</PwaProvider>
            </QueryClientProvider>
          </ToastProvider>
        </I18nProvider>
      </LowDataProvider>
    </ThemeProvider>
  );
}
