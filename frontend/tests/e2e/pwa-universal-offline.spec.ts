import { createServer, request as forwardRequest } from "node:http";
import { expect, test } from "./support";

// Firefox network emulation may leave service-worker fetches online. Test an
// actual failed origin connection, without modifying application behavior.
async function startOfflineProxy(baseURL: string) {
  const target = new URL(baseURL);
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || target.protocol !== "http:") {
    throw new Error("Offline fault injection only supports the disposable local frontend");
  }
  let offline = false;
  const server = createServer((req, res) => {
    if (offline) { req.socket.destroy(); return; }
    const requested = new URL(req.url || "/", target);
    if (requested.origin !== target.origin) { res.writeHead(400).end(); return; }
    const upstream = forwardRequest(requested, { method: req.method, headers: { ...req.headers, host: target.host } }, (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.pipe(res);
    });
    upstream.on("error", () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Offline test proxy unavailable");
  return {
    origin: `http://127.0.0.1:${addr.port}`,
    setOffline(value: boolean) { offline = value; },
    close() { server.closeAllConnections(); return new Promise<void>((resolve) => server.close(() => resolve())); },
  };
}

test.describe("Universal PWA, Offline IndexedDB & Responsive Security E2E", () => {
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
    expect(manifest.start_url).toBe("/login?source=pwa");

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

  test("registers service worker, enforces no-private-cache offline fallback, and validates all 7 responsive viewports", async ({
    page,
    context,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("Missing local frontend URL");
    const proxy = await startOfflineProxy(baseURL);
    const at = (path: string) => new URL(path, proxy.origin).href;
    try {
    const onlineConsoleErrors: string[] = [];
    const offlineConsoleErrors: string[] = [];
    let intentionallyOffline = false;
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        (intentionallyOffline ? offlineConsoleErrors : onlineConsoleErrors).push(msg.text());
      }
    });

    await page.goto(at("/"), { waitUntil: "networkidle" });

    // Verify Install Think First buttons on desktop (hero, navbar, install section)
    await expect(page.getByTestId("install-app-btn-hero")).toBeVisible();
    await expect(page.getByTestId("install-app-btn-navbar")).toBeVisible();
    await expect(page.getByTestId("install-app-btn-section")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Take Think First Everywhere/i }),
    ).toBeVisible();

    // Clicking Install Think First opens accessible instructions modal
    await page.getByTestId("install-app-btn-hero").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // Verify all 7 required responsive viewports: 320, 360, 375, 390, 768, 1024, 1440
    for (const vp of [
      { width: 320, height: 568 },
      { width: 360, height: 740 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow on / at ${vp.width}x${vp.height}`,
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
      if (reg.active && reg.active.state !== "activated") {
        await new Promise<void>((resolve) => {
          const worker = reg.active!;
          const onChange = () => {
            if (worker.state === "activated") {
              worker.removeEventListener("statechange", onChange);
              resolve();
            }
          };
          worker.addEventListener("statechange", onChange);
          setTimeout(resolve, 5000);
        });
      }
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
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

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
    intentionallyOffline = true;
    proxy.setOffline(true);
    await context.setOffline(true);
    await page.goto(at("/"), { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", {
        name: /Write code, find your mistake, learn by thinking/i,
      }),
    ).toBeVisible();

    // 2. Protected route (/student) serves public /offline fallback and NEVER exposes private dashboard
    const privateFallback = await page.goto(at("/student"), { waitUntil: "domcontentloaded" });
    expect(privateFallback?.status()).toBe(503);
    expect(privateFallback?.headers()["cache-control"]).toContain("no-store");
    await expect(
      page.getByRole("heading", { name: /You Are Offline/i }),
    ).toBeVisible();
    await expect(page.getByText(/Requires Internet Connection/i)).toBeVisible();

    // 3. Reconnect cleanly. Wait until offline resources have settled first.
    await page.waitForLoadState("load");
    proxy.setOffline(false);
    await context.setOffline(false);
    intentionallyOffline = false;
    await page.goto(at("/offline"), { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Connection Restored/i)).toBeVisible();

    // Online console checks remain strict. The deliberate offline phase can
    // emit only browser resource errors or the verified 503 fallback.
    expect(onlineConsoleErrors).toEqual([]);
    expect(offlineConsoleErrors.filter((msg) =>
      !/^Failed to load resource: (?:the server responded with a status of 503(?: \(.*\))?|net::ERR_(?:INTERNET_DISCONNECTED|FAILED))$/.test(msg),
    )).toEqual([]);
    } finally {
      await context.setOffline(false);
      await proxy.close();
    }
  });

  test("persists downloaded lessons and offline progress queue in IndexedDB across offline reloads and cleans up on removal", async ({
    page,
    context,
  }) => {
    await page.goto("/offline", { waitUntil: "load" });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    // Seed an eligible downloaded lesson in real IndexedDB (thinkfirst_offline_v1)
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("thinkfirst_offline_v1", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("downloaded_lessons")) {
            const ls = db.createObjectStore("downloaded_lessons", {
              keyPath: "key",
            });
            ls.createIndex("accountId", "accountId", { unique: false });
            ls.createIndex("downloadedAt", "downloadedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("offline_progress_queue")) {
            const qs = db.createObjectStore("offline_progress_queue", {
              keyPath: "eventId",
            });
            qs.createIndex("accountId", "accountId", { unique: false });
            qs.createIndex("dedupeKey", "dedupeKey", { unique: true });
            qs.createIndex("createdAt", "createdAt", { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("downloaded_lessons", "readwrite");
          tx.objectStore("downloaded_lessons").put({
            key: "acct-e2e:intro-to-python",
            accountId: "acct-e2e",
            lesson_id: "11111111-1111-1111-1111-111111111111",
            version_id: "22222222-2222-2222-2222-222222222222",
            slug: "intro-to-python",
            language_slug: "python",
            skill_slug: "variables_io",
            display_order: 1,
            title_en: "Introduction to Python Variables",
            title_bn: "পাইথন ভেরিয়েবল পরিচিতি",
            summary_en: "Understand variables and basic input/output.",
            summary_bn: "ভেরিয়েবল ও বেসিক ইনপুট-আউটপুট শিখুন।",
            estimated_minutes: 15,
            content_en_md: "Variables store reusable values in memory.",
            content_bn_md: "ভেরিয়েবল মেমরিতে ডেটা সংরক্ষণ করে।",
            learning_objectives: ["Declare variables cleanly"],
            interactive_examples: [
              {
                title: "Simple Print",
                code: "x = 10\nprint(x)",
                input_data: "",
                expected_output: "10",
                explanation_en: "Prints the value stored in x.",
                explanation_bn: "x-এর মান প্রিন্ট করে।",
              },
            ],
            guided_exercise_prompt_en: "Print 42.",
            guided_exercise_prompt_bn: "42 প্রিন্ট করুন।",
            guided_exercise_starter_code: "print(42)",
            reading_completed: false,
            exercise_passed: false,
            progress_status: "not_started",
            downloadedAt: new Date().toISOString(),
            byteSize: 2048,
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    // Disconnect network and reload /offline
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });

    await expect(
      page.getByText("Introduction to Python Variables"),
    ).toBeVisible();
    await expect(page.getByText(/Downloaded Lessons \(1\)/i)).toBeVisible();

    // Open downloaded lesson offline and verify bilingual reading
    await page.getByRole("button", { name: /Read Offline/i }).click();
    await expect(
      page.getByText("Variables store reusable values in memory."),
    ).toBeVisible();
    await page
      .getByRole("group", { name: "Offline lesson language" })
      .getByRole("button", { name: "বাংলা" })
      .click();
    await expect(
      page.getByText("ভেরিয়েবল মেমরিতে ডেটা সংরক্ষণ করে।"),
    ).toBeVisible();

    // Mark reading complete while offline -> queues event in IndexedDB
    await page
      .getByRole("button", { name: /Mark Reading Complete \(Offline Sync\)/i })
      .click();
    await expect(
      page.getByRole("button", { name: /Reading Marked Complete/i }),
    ).toBeVisible();

    // Reload while STILL offline -> verify pending queue survives refresh
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByText(/Pending Synchronization Queue \(1\)/i),
    ).toBeVisible();
    await expect(
      page.getByText(/Lesson reading: Introduction to Python Variables/i),
    ).toBeVisible();

    // Remove downloaded lesson -> verify cleanup in IndexedDB
    await page.getByRole("button", { name: /^Remove$/i }).click();
    await expect(page.getByText(/Downloaded Lessons \(0\)/i)).toBeVisible();
    await expect(page.getByText(/No lessons downloaded yet/i)).toBeVisible();

    await context.setOffline(false);
  });

  test("renders platform-specific iPhone Safari and macOS Safari install guides accurately", async ({
    browser,
  }) => {
    const iosContext = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const iosPage = await iosContext.newPage();
    await iosPage.goto("/", { waitUntil: "networkidle" });
    await iosPage.getByTestId("install-app-btn-hero").click();
    const iosDialog = iosPage.getByRole("dialog");
    await expect(iosDialog).toContainText(/iPhone & iPad/i);
    await expect(iosDialog).toContainText(/Add to Home Screen/i);
    await iosContext.close();

    const macContext = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      viewport: { width: 1280, height: 800 },
    });
    const macPage = await macContext.newPage();
    await macPage.goto("/", { waitUntil: "networkidle" });
    await macPage.getByTestId("install-app-btn-hero").click();
    const macDialog = macPage.getByRole("dialog");
    await expect(macDialog).toContainText(/macOS Safari/i);
    await expect(macDialog).toContainText(/Add to Dock/i);
    await macContext.close();
  });
});
