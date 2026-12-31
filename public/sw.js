/* Black Rose Lounge — Progressive Web App Service Worker */
// Refresh the offline contact shell when its landmark wording changes.
const STATIC_CACHE = "br-static-v5";
const PAGES_CACHE = "br-pages-v8";

const PRECACHE_URLS = [
  "/offline",
  // Keep the face-only mark for the footer/admin and previously saved pages.
  "/favicon/favicon-192.png",
  "/favicon/favicon-512.png",
  "/favicon/icon-maskable-192.png",
  // New paths avoid stale installed/browser icons while preserving saved pages.
  "/favicon/full-logo.ico",
  "/favicon/full-logo-16.png",
  "/favicon/full-logo-32.png",
  "/favicon/full-logo-48.png",
  "/favicon/full-logo-192.png",
  "/favicon/full-logo-512.png",
  "/favicon/app-icon-180.png",
  "/favicon/app-icon-192.png",
  "/favicon/app-icon-512.png",
  "/favicon/app-icon-maskable-192.png",
  "/favicon/app-icon-maskable-512.png",
  "/img/room.jpg",
  "/img/watermark.jpg",
  "/img/profile.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      // Refresh the offline shell without discarding saved pages or their assets.
      .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" }))))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

function isVisit(url) {
  return new URL(url).pathname.replace(/\/+$/, "") === "/visit";
}

function isWeek(url) {
  return new URL(url).pathname.replace(/\/+$/, "") === "/week";
}

function isHome(url) {
  return new URL(url).pathname === "/";
}

function discardOldPage(url) {
  // Earlier /week and homepage copies contained a fixed programme. Old /visit
  // copies contain outdated forms, including one with an unsafe no-JS fallback.
  // Keep other saved pages when upgrading.
  return isVisit(url) || isWeek(url) || isHome(url);
}

async function matchOlderCache(prefix, current, request) {
  const keys = (await caches.keys()).filter((key) => key.startsWith(prefix) && key !== current).sort().reverse();
  for (const key of keys) {
    const match = await (await caches.open(key)).match(request);
    if (match) return match;
  }
  return undefined;
}

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const keep = new Set([STATIC_CACHE, PAGES_CACHE]);
    // Keep saved pages and their static assets, newest cache first. Do not
    // carry forward old booking forms or the former fixed event programme.
    // /offline still has contact details.
    for (const [prefix, current] of [["br-pages-", PAGES_CACHE], ["br-static-", STATIC_CACHE]]) {
      const target = await caches.open(current);
      const previous = keys.filter((key) => key.startsWith(prefix) && key !== current).sort().reverse();
      for (const key of previous) {
        try {
          const old = await caches.open(key);
          for (const req of await old.keys()) {
            if ((prefix === "br-pages-" && discardOldPage(req.url)) || await target.match(req)) continue;
            const response = await old.match(req);
            if (response) await target.put(req, response);
          }
        } catch {
          // A quota/storage failure must not delete the only saved copy.
          // Fetch fallback below can still read this old cache, except /visit.
          keep.add(key);
        }
      }
    }
    await Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache admin screens, API endpoints, or dev HMR streams.
  if (
    url.pathname.startsWith("/admin") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/_next/webpack-hmr")
  ) {
    return;
  }

  // Page navigations are network-first. The Week is never cached: a saved
  // event could have ended or been switched off while the visitor was offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === "basic" && !isWeek(url.href)) {
            const copy = res.clone();
            const cacheKey = url.pathname === "/" ? "/" : req;
            caches.open(PAGES_CACHE).then((c) => c.put(cacheKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const pages = await caches.open(PAGES_CACHE);
          // Do not fall back to old /week, /visit or homepage copies even if
          // a failed cache migration had to retain them for other assets.
          const direct = isWeek(url.href) ? undefined : await pages.match(req)
            || (!discardOldPage(url.href) && await matchOlderCache("br-pages-", PAGES_CACHE, req));
          if (direct) return direct;
          if (isHome(url.href)) {
            const home = await pages.match("/");
            if (home) return home;
          }
          const staticCache = await caches.open(STATIC_CACHE);
          const offline = await staticCache.match("/offline") || await matchOlderCache("br-static-", STATIC_CACHE, "/offline");
          return offline || new Response("Offline", { status: 503, statusText: "Offline" });
        }),
    );
    return;
  }

  // Static images, favicons, fonts, and Next immutable static chunks:
  // stale-while-revalidate for fast repeat loads on mobile networks.
  if (
    url.pathname.startsWith("/img/") ||
    url.pathname.startsWith("/favicon/") ||
    url.pathname.startsWith("/_next/static/")
  ) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(req) || await matchOlderCache("br-static-", STATIC_CACHE, req);
        const networkFetch = fetch(req)
          .then((res) => {
            if (res.ok && res.type === "basic") {
              cache.put(req, res.clone()).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
  }
});
