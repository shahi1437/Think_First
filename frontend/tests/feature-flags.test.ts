import { afterEach, describe, expect, it, vi } from "vitest";
import { getFeatureFlags, isFeatureEnabled } from "@/lib/feature-flags";

describe("V2 feature flags", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults all V2 feature flags to ON", () => {
    const flags = getFeatureFlags();
    expect(flags).toEqual({
      FF_BOTTOM_NAV: true,
      FF_LESSON_PLAYER: true,
      FF_FUN_PACK: true,
      FF_MASCOT: true,
      FF_SOCIAL: true,
      FF_DEMO_TRY: true,
    });
  });

  it("disables individual flags when env var is false, 0, off, or no", () => {
    vi.stubEnv("NEXT_PUBLIC_FF_BOTTOM_NAV", "false");
    vi.stubEnv("NEXT_PUBLIC_FF_LESSON_PLAYER", "0");
    vi.stubEnv("NEXT_PUBLIC_FF_FUN_PACK", "off");
    vi.stubEnv("NEXT_PUBLIC_FF_MASCOT", "NO");
    vi.stubEnv("NEXT_PUBLIC_FF_SOCIAL", "true");
    vi.stubEnv("NEXT_PUBLIC_FF_DEMO_TRY", "");

    expect(isFeatureEnabled("FF_BOTTOM_NAV")).toBe(false);
    expect(isFeatureEnabled("FF_LESSON_PLAYER")).toBe(false);
    expect(isFeatureEnabled("FF_FUN_PACK")).toBe(false);
    expect(isFeatureEnabled("FF_MASCOT")).toBe(false);
    expect(isFeatureEnabled("FF_SOCIAL")).toBe(true);
    expect(isFeatureEnabled("FF_DEMO_TRY")).toBe(true);
  });
});
