/**
 * V2 Feature Flags
 *
 * Every V2 surface that changes how a screen looks or behaves is gated behind
 * one of these flags, read from `NEXT_PUBLIC_FF_<NAME>` (default ON).
 * Setting `NEXT_PUBLIC_FF_<NAME>=false` (or `0`/`off`) disables the feature
 * without requiring a code revert.
 */

export type FeatureFlagName =
  | "FF_BOTTOM_NAV"
  | "FF_LESSON_PLAYER"
  | "FF_FUN_PACK"
  | "FF_MASCOT"
  | "FF_SOCIAL"
  | "FF_DEMO_TRY";

export type FeatureFlags = Record<FeatureFlagName, boolean>;

const FALSE_VALUES = new Set(["false", "0", "off", "no"]);

function parseFlag(raw: string | undefined, defaultValue = true): boolean {
  if (raw === undefined || raw === null) return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "") return defaultValue;
  return !FALSE_VALUES.has(normalized);
}

/**
 * Reads all V2 feature flags using explicit `process.env.NEXT_PUBLIC_*`
 * references so Next.js statically inlines them into client bundles while
 * remaining dynamically testable in Vitest.
 */
export function getFeatureFlags(): FeatureFlags {
  return {
    FF_BOTTOM_NAV: parseFlag(process.env.NEXT_PUBLIC_FF_BOTTOM_NAV, true),
    FF_LESSON_PLAYER: parseFlag(process.env.NEXT_PUBLIC_FF_LESSON_PLAYER, true),
    FF_FUN_PACK: parseFlag(process.env.NEXT_PUBLIC_FF_FUN_PACK, true),
    FF_MASCOT: parseFlag(process.env.NEXT_PUBLIC_FF_MASCOT, true),
    FF_SOCIAL: parseFlag(process.env.NEXT_PUBLIC_FF_SOCIAL, true),
    FF_DEMO_TRY: parseFlag(process.env.NEXT_PUBLIC_FF_DEMO_TRY, true),
  };
}

export function isFeatureEnabled(flag: FeatureFlagName): boolean {
  return getFeatureFlags()[flag];
}

export const featureFlags: FeatureFlags = getFeatureFlags();
