// Local cache for the game.
// - three.js (/vendor/), sounds, photo textures and baked light (named by its content) never change between deploys: served straight from the
//   device after the first visit, no network at all.
// - the game's own files (html, js) are always fetched fresh so updates arrive at once;
//   the cached copy is only a fallback when the network is down or slow to fail.
const STATIC = 'arena-static-v1';
const APP = 'arena-app-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== STATIC && k !== APP) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.startsWith('/vendor/') || url.pathname.startsWith('/sounds/') || url.pathname.startsWith('/textures/') || url.pathname.startsWith('/fonts/') || (url.pathname.startsWith('/light/') && url.pathname.endsWith('.png'))) {
    e.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  e.respondWith((async () => {
    const cache = await caches.open(APP);
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req);
      if (hit) return hit;
      throw err;
    }
  })());
});
