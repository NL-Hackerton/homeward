/* App files and every map tile already seen are kept, so a loaded area works without a connection. */
const APP = "homeward-app-v1";
const TILES = "homeward-tiles";
const TILE_HOSTS = ["tiles.openfreemap.org", "s3.amazonaws.com"];
const TILE_LIMIT = 6000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key !== APP && key !== TILES) await caches.delete(key);
  await self.clients.claim();
})()));

async function tile(request) {
  const cache = await caches.open(TILES);
  const index = request.url.endsWith("/planet");
  if (!index) {
    const hit = await cache.match(request.url);
    if (hit) return hit;
  }
  try {
    const res = await fetch(request);
    if (res.ok) {
      await cache.put(request.url, res.clone());
      if (Math.random() < 0.01) {
        const keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - TILE_LIMIT))) await cache.delete(old);
      }
    }
    return res;
  } catch (error) {
    const hit = await cache.match(request.url);
    if (hit) return hit;
    throw error;
  }
}

async function app(request) {
  const cache = await caches.open(APP);
  const fixed = /\/assets\//.test(request.url);
  if (fixed) {
    const hit = await cache.match(request);
    if (hit) return hit;
  }
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch (error) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (TILE_HOSTS.includes(url.host)) e.respondWith(tile(e.request));
  else if (url.origin === location.origin) e.respondWith(app(e.request));
});
