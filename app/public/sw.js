/* The whole app is stored on the first visit and every map tile already seen is kept, so a loaded area works without a connection. */
const APP = "homeward-app-__VERSION__"; // filled in by the build
const FILES = "__FILES__";
const TILES = "homeward-tiles";
const TILE_HOSTS = ["tiles.openfreemap.org", "s3.amazonaws.com"];
const TILE_LIMIT = 6000;

self.addEventListener("install", (e) => e.waitUntil((async () => {
  await (await caches.open(APP)).addAll(FILES);
  await self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== APP && key !== TILES) await caches.delete(key);
  await self.clients.claim();
})()));

/* Same key as tileKey in worker.ts: without the build date. */
const keyOf = (url) => url.replace(/\/planet\/[^/]+\//, "/planet/any/");

async function tile(request) {
  const key = keyOf(request.url);
  const cache = await caches.open(TILES);
  const index = request.url.endsWith("/planet");
  if (!index) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  try {
    const res = await fetch(request);
    if (res.ok) {
      await cache.put(key, res.clone());
      if (Math.random() < 0.01) {
        const keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - TILE_LIMIT))) await cache.delete(old);
      }
    }
    return res;
  } catch (error) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw error;
  }
}

async function app(request) {
  const hit = await (await caches.open(APP)).match(request, { ignoreSearch: true });
  return hit ?? fetch(request);
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (TILE_HOSTS.includes(url.host)) e.respondWith(tile(e.request));
  else if (url.origin === location.origin) e.respondWith(app(e.request));
});
