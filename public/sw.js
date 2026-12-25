// The game has no offline cache any more. This file stays only so that a device which still
// has the old one fetches this, drops what it kept and lets the browser's own cache take over.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
  })());
});
