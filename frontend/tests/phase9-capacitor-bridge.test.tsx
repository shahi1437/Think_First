import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import {
  isCapacitorNative,
  registerCapacitorBackButton,
  syncCapacitorStatusBar,
} from "@/lib/pwa/capacitor-bridge";

describe("Phase 9 Capacitor Native Bridge", () => {
  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    vi.restoreAllMocks();
  });

  it("returns false in standard web browsers and detects native Capacitor shells", () => {
    expect(isCapacitorNative()).toBe(false);

    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android",
    };
    expect(isCapacitorNative()).toBe(true);
  });

  it("hides PWA InstallAppButton inside Capacitor and wires StatusBar + Android back button", () => {
    const setStyle = vi.fn().mockResolvedValue(undefined);
    const setBackgroundColor = vi.fn().mockResolvedValue(undefined);
    const remove = vi.fn();
    const addListener = vi.fn().mockReturnValue({ remove });

    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        StatusBar: { setStyle, setBackgroundColor },
        App: { addListener, exitApp: vi.fn() },
      },
    };

    render(<InstallAppButton showInstalledBadge />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    syncCapacitorStatusBar("dark");
    expect(setStyle).toHaveBeenCalledWith({ style: "DARK" });
    expect(setBackgroundColor).toHaveBeenCalledWith({ color: "#0B1120" });

    const cleanup = registerCapacitorBackButton();
    expect(addListener).toHaveBeenCalledWith("backButton", expect.any(Function));
    cleanup();
  });
});
