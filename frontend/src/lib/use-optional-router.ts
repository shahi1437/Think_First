"use client";

import * as nextNavigation from "next/navigation";

type PrefetchRouter = {
  prefetch: (href: string) => void;
};

function resolveRouterHook(): () => PrefetchRouter | null {
  try {
    const fn = (
      nextNavigation as Partial<{ useRouter: () => PrefetchRouter }>
    ).useRouter;
    if (typeof fn === "function") {
      return fn;
    }
  } catch {
    // Partial test mocks of next/navigation may omit useRouter
  }
  return () => null;
}

const useResolvedRouter = resolveRouterHook();

/**
 * Safe wrapper around Next.js `useRouter()` that tolerates unit-test mocks
 * of `next/navigation` which only stub `usePathname`.
 */
export function useOptionalRouter(): PrefetchRouter | null {
  return useResolvedRouter();
}
