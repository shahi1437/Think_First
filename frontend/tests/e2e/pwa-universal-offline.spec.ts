import { expect, test } from "@playwright/test";

test.describe("Universal PWA & Offline Security E2E", () => {
  test("serves valid manifest, icons, and strict service-worker headers", async ({
    request,
  }) => {
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe("Think_First (CodeMentor AI)");
    expect(manifest.short_name).toBe("Think First");
    expect(manifest.display).toBe("standalone");
    expect(manifest.scope).toBe("/");
    expect(manifest.start_url).toBe("/?source=pwa");

    const iconUrls = [
      ...manifest.icons.map((icon: { src: string }) => icon.src),
      "/icons/apple-touch-icon.png",
    ];
    for (const iconUrl of iconUrls) {
      const iconRes = await request.get(iconUrl);
      expect(iconRes.status(), `icon ${iconUrl}`).toBe(200);
      expect(iconRes.headers()["content-type"]).toContain("image/png");
      const body = await iconRes.body();
      expect(body.length).toBeGreaterThan(1000);
    }

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["service-worker-allowed"]).toBe("/");
    expect(swRes.headers()["cache-control"]).toContain("no-store");
    expect(swRes.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("registers service worker, enforces no-private-cache offline fallback, and shows Install Think First across viewports", async ({
    page,
    context,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto("/", { waitUntil: "networkidle" });

    // Verify Install Think First buttons on desktop (hero, navbar, install section)
    await expect(page.getByTestId("install-app-btn-hero")).toBeVisible();
    await expect(page.getByTestId("install-app-btn-navbar")).toBeVisible();
    await expect(page.getByTestId("install-app-btn-section")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Take Think First Everywhere/i }),
    ).toBeVisible();

    // Clicking Install Think First opens accessible instructions modal when native prompt isn't fired
    await page.getByTestId("install-app-btn-hero").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Verify responsive viewports (320px small mobile, 375px standard mobile, 768px tablet, 1440px desktop)
    for (const vp of [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow at ${vp.width}x${vp.height}`,
      ).toBeLessThanOrEqual(overflow.innerWidth);
    }

    // Mobile drawer includes Install Think First
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByRole("button", { name: /Open navigation menu/i }).click();
    await expect(page.getByTestId("install-app-btn-mobile")).toBeVisible();
    await page.getByRole("button", { name: /Close navigation menu/i }).click();

    // Wait for Service Worker registration & activation at root scope
    const swInfo = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return {
        scope: reg.scope,
        state: reg.active?.state ?? null,
        scriptURL: reg.active?.scriptURL ?? null,
      };
    });
    expect(swInfo.state).toBe("activated");
    expect(swInfo.scriptURL).toMatch(/\/sw\.js$/);
    expect(swInfo.scope).toMatch(/\/$/);

    // Reload once under SW control so public shell is cached via Network-First
    await page.reload({ waitUntil: "networkidle" });

    // Confirm CacheStorage NEVER contains protected portal or auth paths
    const cachedUrls = await page.evaluate(async () => {
      const names = await caches.keys();
      const urls: string[] = [];
      for (const name of names) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        urls.push(...keys.map((req) => new URL(req.url).pathname));
      }
      return urls;
    });
    expect(cachedUrls).toContain("/offline");
    expect(cachedUrls).toContain("/manifest.webmanifest");
    for (const forbidden of [
      "/student",
      "/teacher",
      "/admin",
      "/api",
      "/auth",
      "/login",
    ]) {
      expect(
        cachedUrls.some((p) => p === forbidden || p.startsWith(`${forbidden}/`)),
        `Forbidden cached path matching ${forbidden}`,
      ).toBe(false);
    }

    // Go offline and verify:
    // 1. Public homepage still loads offline
    await context.setOffline(true);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /Learn programming/i }),
    ).toBeVisible();

    // 2. Protected route (/student) serves public /offline fallback and NEVER exposes private dashboard
    await page.goto("/student", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /You Are Offline/i }),
    ).toBeVisible();
    await expect(page.getByText(/Requires Internet Connection/i)).toBeVisible();

    // 3. Reconnect cleanly
    await context.setOffline(false);
    await page.goto("/offline", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Connection Restored/i)).toBeVisible();

    // No unexpected console errors while online
    expect(
      consoleErrors.filter((msg) => !msg.includes("ERR_INTERNET_DISCONNECTED")),
    ).toEqual([]);
  });
});
