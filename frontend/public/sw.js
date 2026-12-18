/**
 * Think_First (CodeMentor AI) Universal PWA Service Worker
 *
 * SECURITY INVARIANTS (NON-NEGOTIABLE):
 * 1. NEVER cache cross-origin responses (FastAPI backend, Supabase Auth/REST/Storage,
 *    signed avatar URLs, Gemini, or any external origin).
 * 2. NEVER cache protected or auth routes (/student, /teacher, /admin, /api, /auth,
 *    /login, /register, /forgot-password, /reset-password, /accept-teacher-invite).
 * 3. NEVER cache non-GET requests, requests with Authorization headers, Next.js RSC/Action
 *    payloads on private routes, or responses containing Cache-Control: no-store/private
 *    or Set-Cookie headers.
 * 4. Cache ONLY allowlisted public app-shell resources, immutable /_next/static/* assets,
 *    public icons, the public manifest, and the public homepage/offline fallback.
 */

const CACHE_PREFIX = "tf-pwa-";
const SHELL_CACHE = `${CACHE_PREFIX}shell-v1`;
const STATIC_CACHE = `${CACHE_PREFIX}static-v1`;
const MAX_STATIC_CACHE_ENTRIES = 120;
const ACTIVE_CACHES = new Set([SHELL_CACHE, STATIC_CACHE]);

async function trimStaticCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_STATIC_CACHE_ENTRIES) return;
    const excess = keys.length - MAX_STATIC_CACHE_ENTRIES;
    await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
  } catch {
    // Best-effort bounded static cache eviction
  }
}

const PRECACHE_URLS = [
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/icon-maskable-512x512.png",
  "/icons/apple-touch-icon.png",
  "/favicon.ico",
];

const NEVER_CACHE_PATH_PREFIXES = [
  "/api",
  "/auth",
  "/student",
  "/teacher",
  "/admin",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/accept-teacher-invite",
];

function isProtectedOrAuthPath(pathname) {
  return NEVER_CACHE_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isImmutableStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico"
  );
}

function isPublicNavigationPath(pathname) {
  return pathname === "/" || pathname === "/offline";
}

function isSafeToCacheResponse(response) {
  if (!response || !response.ok || response.status !== 200) {
    return false;
  }
  if (response.type !== "basic") {
    return false;
  }
  if (response.headers.has("set-cookie")) {
    return false;
  }
  const cacheControl = (response.headers.get("cache-control") || "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) {
    return false;
  }
  return true;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const [shellCache, staticCache] = await Promise.all([
        caches.open(SHELL_CACHE),
        caches.open(STATIC_CACHE),
      ]);

      // Precaching is best-effort per entry so a single transient blip never bricks install
      const offlineChunks = new Set();
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          const response = await fetch(new Request(url, { cache: "reload" }));
          if (!isSafeToCacheResponse(response)) return;
          await shellCache.put(url, response.clone());
          if (url === "/offline") {
            // Also precache /offline's immutable /_next/static/* JS/CSS chunks so the
            // offline reader hydrates interactively even if /offline was never visited online.
            const html = await response.text();
            const matches = html.match(/\/_next\/static\/[^"'\s<>\\)]+/g) || [];
            for (const assetPath of matches) {
              offlineChunks.add(assetPath);
            }
          }
        }),
      );

      if (offlineChunks.size > 0) {
        await Promise.allSettled(
          Array.from(offlineChunks).map(async (assetPath) => {
            const res = await fetch(new Request(assetPath, { cache: "reload" }));
            if (isSafeToCacheResponse(res)) {
              await staticCache.put(assetPath, res.clone());
            }
          }),
        );
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.has(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "CLEAR_RUNTIME_CACHES") {
    event.waitUntil(
      caches.open(SHELL_CACHE).then(async (cache) => {
        // Keep public /offline fallback and icons, drop any cached public HTML copies
        const keys = await cache.keys();
        await Promise.all(
          keys
            .filter((req) => new URL(req.url).pathname === "/")
            .map((req) => cache.delete(req)),
        );
      }),
    );
  }
});

self.addEventListener("sync", (event) => {
  if (event.tag !== "thinkfirst-offline-sync") {
    return;
  }
  // Security: Service Worker never holds auth tokens. Notify open windows to flush
  // the IndexedDB offline progress queue with their live authenticated session.
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        client.postMessage({ type: "OFFLINE_SYNC_TRIGGER" });
      }
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // 1. Only GET requests are ever considered
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);

  // 2. Same-origin only — NEVER touch Render backend, Supabase, signed URLs, or CDNs
  if (url.origin !== self.location.origin) {
    return;
  }

  // 3. Never intercept requests carrying Authorization headers or Next.js Server Actions
  if (request.headers.has("authorization") || request.headers.has("next-action")) {
    return;
  }

  // 4. Protected & auth paths: NEVER cache. For offline navigations, serve public /offline page.
  if (isProtectedOrAuthPath(url.pathname)) {
    if (request.mode === "navigate") {
      event.respondWith(
        // A private navigation must not fall back to the browser HTTP cache.
        // Firefox can otherwise reuse a cached redirect during offline navigation.
        (self.navigator.onLine === false
          ? Promise.reject(new Error("Offline"))
          : fetch(request, { cache: "no-store" })
        ).catch(async () => {
          // Do not hydrate Next's cached /offline route at a different private URL:
          // its router may redirect to login, particularly in Firefox. Return a
          // standalone, non-cacheable, public fallback for protected navigations.
          return new Response(
            "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Offline · Think_First</title><link rel='icon' href='data:,'><style>body{font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:2rem;line-height:1.6}html.dark body{background:#070d1a;color:#f1f5f9}@media(prefers-color-scheme:dark){html:not(.light) body{background:#070d1a;color:#f1f5f9}}</style><script>(function(){try{var t=localStorage.getItem('tf-theme');if(t==='dark')document.documentElement.classList.add('dark');else if(t==='light')document.documentElement.classList.add('light');}catch(e){}})();</script></head><body><h1>You are offline</h1><h2>Requires Internet Connection</h2><p>Reconnect to access protected Think_First portals.</p><p><a href='/offline'>Open offline lessons</a></p></body></html>",
            {
              status: 503,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
              },
            },
          );
        }),
      );
    }
    return;
  }

  // 5. Immutable versioned static assets & icons -> Cache First
  if (isImmutableStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const networkResponse = await fetch(request);
        if (isSafeToCacheResponse(networkResponse)) {
          await cache.put(request, networkResponse.clone());
          await trimStaticCache(cache);
        }
        return networkResponse;
      }),
    );
    return;
  }

  // 6. Public Web App Manifest -> Stale While Revalidate
  if (url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match("/manifest.webmanifest");
        const networkPromise = fetch(request)
          .then(async (res) => {
            if (isSafeToCacheResponse(res)) {
              await cache.put("/manifest.webmanifest", res.clone());
            }
            return res;
          })
          .catch(() => null);
        return cached || (await networkPromise) || new Response("{}", { status: 503 });
      }),
    );
    return;
  }

  // 7. Public HTML navigations (/ and /offline) -> Network First with offline fallback
  if (
    request.mode === "navigate" &&
    !request.headers.has("rsc") &&
    isPublicNavigationPath(url.pathname)
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const networkResponse = await fetch(request);
          if (isSafeToCacheResponse(networkResponse)) {
            await cache.put(url.pathname, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cachedPage = await cache.match(url.pathname);
          if (cachedPage) {
            return cachedPage;
          }
          const offlineFallback = await cache.match("/offline");
          if (offlineFallback) {
            return offlineFallback;
          }
          return new Response("Offline", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      }),
    );
  }
});

// 8. Free Web Push Notifications (never weakens cache denylist above)
self.addEventListener("push", (event) => {
  let payload = {
    title: "Think First",
    body: "Open Think First to continue learning.",
    href: "/student",
    category: "system",
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          title: typeof parsed.title === "string" ? parsed.title.slice(0, 90) : payload.title,
          body: typeof parsed.body === "string" ? parsed.body.slice(0, 180) : payload.body,
          href:
            typeof parsed.href === "string" &&
            parsed.href.startsWith("/") &&
            !parsed.href.startsWith("//")
              ? parsed.href
              : "/student",
          category: typeof parsed.category === "string" ? parsed.category : "system",
        };
      }
    } catch {
      // Fall back to safe default text if push payload is not JSON
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192x192.png",
      badge: "/icons/icon-192x192.png",
      tag: `tf-${payload.category}`,
      data: { href: payload.href },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawHref =
    event.notification &&
    event.notification.data &&
    typeof event.notification.data.href === "string"
      ? event.notification.data.href
      : "/student";
  const safeHref =
    rawHref.startsWith("/") && !rawHref.startsWith("//") ? rawHref : "/student";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            client.focus();
            if ("navigate" in client) {
              return client.navigate(safeHref);
            }
            return client;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(safeHref);
        }
        return undefined;
      }),
  );
});
