import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";
import { InstallAppButton } from "@/components/pwa/install-app-button";
import { PwaProvider } from "@/components/pwa/pwa-provider";
import {
  detectInstallPlatform,
  getInstallInstructions,
} from "@/lib/pwa/platform";

function stubUserAgent(
  ua: string,
  platform = "",
  maxTouchPoints = 0,
): void {
  Object.defineProperty(window.navigator, "userAgent", {
    value: ua,
    configurable: true,
  });
  Object.defineProperty(window.navigator, "platform", {
    value: platform,
    configurable: true,
  });
  Object.defineProperty(window.navigator, "maxTouchPoints", {
    value: maxTouchPoints,
    configurable: true,
  });
}

function stubMatchMedia(standalone: boolean): void {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: standalone && query.includes("standalone"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  stubMatchMedia(false);
  stubUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Win32",
    0,
  );
});

describe("Web App Manifest", () => {
  it("exposes Think_First branding, standalone mode, and required icon sizes", () => {
    const data = manifest();
    expect(data.name).toBe("Think_First (CodeMentor AI)");
    expect(data.short_name).toBe("Think First");
    expect(data.display).toBe("standalone");
    expect(data.scope).toBe("/");
    expect(data.start_url).toBe("/login?source=pwa");

    const icons = data.icons ?? [];
    expect(icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          src: "/icons/icon-192x192.png",
          sizes: "192x192",
          type: "image/png",
        }),
        expect.objectContaining({
          src: "/icons/icon-512x512.png",
          sizes: "512x512",
          type: "image/png",
        }),
        expect.objectContaining({
          src: "/icons/icon-maskable-512x512.png",
          sizes: "512x512",
          purpose: "maskable",
        }),
      ]),
    );
  });
});

describe("Platform Detection & Install Instructions", () => {
  it("detects iPhone Safari and returns Share -> Add to Home Screen instructions", () => {
    const info = detectInstallPlatform(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "iPhone",
      5,
    );
    expect(info.platform).toBe("ios");
    expect(info.browser).toBe("safari");
    const guide = getInstallInstructions(info);
    expect(guide.steps.join(" ")).toContain("Add to Home Screen");
  });

  it("detects iPadOS desktop-mode UA via touch points", () => {
    const info = detectInstallPlatform(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
      "MacIntel",
      5,
    );
    expect(info.platform).toBe("ios");
  });

  it("detects macOS Safari and returns Add to Dock instructions", () => {
    const info = detectInstallPlatform(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      "MacIntel",
      0,
    );
    expect(info.platform).toBe("macos");
    expect(info.browser).toBe("safari");
    const guide = getInstallInstructions(info);
    expect(guide.steps.join(" ")).toContain("Add to Dock");
  });

  it("detects Android Chrome, Windows Edge, and Desktop Firefox accurately", () => {
    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
        "Linux armv81",
        5,
      ),
    ).toMatchObject({ platform: "android", browser: "chrome" });

    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
        "Win32",
        0,
      ),
    ).toMatchObject({ platform: "windows", browser: "edge" });

    expect(
      detectInstallPlatform(
        "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
        "Linux x86_64",
        0,
      ),
    ).toMatchObject({ platform: "linux", browser: "firefox" });
  });
});

describe("InstallAppButton", () => {
  it("invokes beforeinstallprompt when available and handles accepted choice", async () => {
    render(
      <PwaProvider>
        <InstallAppButton variant="hero" />
      </PwaProvider>,
    );

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const bipEvent = Object.assign(new Event("beforeinstallprompt"), {
      platforms: ["web"],
      prompt: promptMock,
      userChoice: Promise.resolve({ outcome: "accepted", platform: "web" }),
    });
    fireEvent(window, bipEvent);

    const button = screen.getByRole("button", { name: /Install Think First/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(promptMock).toHaveBeenCalledOnce();
    });
    expect(
      await screen.findByText(/installation started/i),
    ).toBeInTheDocument();
  });

  it("opens accessible iOS Safari Add to Home Screen modal on iPhone", async () => {
    stubUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "iPhone",
      5,
    );

    render(
      <PwaProvider>
        <InstallAppButton variant="hero" />
      </PwaProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Install Think First/i }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/Add to Home Screen/i);

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("hides install button when running in standalone mode and optionally shows installed badge", async () => {
    stubMatchMedia(true);

    render(
      <PwaProvider>
        <InstallAppButton variant="navbar" />
        <InstallAppButton variant="section" showInstalledBadge />
      </PwaProvider>,
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /Install Think First/i }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("pwa-installed-badge")).toHaveTextContent(
      /installed on this device/i,
    );
  });
});
