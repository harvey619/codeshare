// Service Worker for harveys (PWA + offline /tools support).
// Version and precache list are stamped at build time in dist/client/sw.js.
const CACHE_NAME = "harveys-__SW_VERSION__";
const PRECACHE_URLS = /*__PRECACHE_URLS__*/ [];

const CORE_SHELL = [
  "/",
  "/tools",
  "/favicon.svg",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  const urls = Array.from(new Set([...CORE_SHELL, ...(Array.isArray(PRECACHE_URLS) ? PRECACHE_URLS : [])]));
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          urls.map((u) =>
            cache.add(new Request(u, { cache: "reload" })).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("harveys-") && k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function isSkippable(url) {
  const p = url.pathname;
  return (
    p.startsWith("/api/") ||
    p.startsWith("/parties/") ||
    p === "/go" ||
    p.startsWith("/go/") ||
    p.startsWith("/admin") ||
    p.startsWith("/@") ||
    p.startsWith("/src/") ||
    p.startsWith("/node_modules/") ||
    p === "/sw.js"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Cache Google Fonts stylesheets & font files with stale-while-revalidate so custom fonts work offline.
  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(request);
        const net = fetch(request)
          .then((res) => {
            if (res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => hit);
        return hit || net;
      }),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (isSkippable(url)) return;

  // HTML navigations: network-first (always fresh when online), fall back to cached SPA shell offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            const shellCopy = res.clone();
            caches.open(CACHE_NAME).then((c) => {
              c.put(request, copy);
              c.put("/", shellCopy);
            });
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(request)) || (await cache.match("/tools")) || (await cache.match("/")) || Response.error();
        }),
    );
    return;
  }

  // Immutable Vite-hashed assets: cache-first, persist every lazy tool chunk as it's visited.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok) cache.put(request, res.clone());
        return res;
      }),
    );
    return;
  }

  // Other same-origin static files (icons, manifest): stale-while-revalidate.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const hit = await cache.match(request);
      const net = fetch(request)
        .then((res) => {
          if (res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
