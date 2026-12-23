// Costra's shell cache. The rule: a person who reloads gets the build that is on
// the server, and a person who is offline gets the last build that worked.
// Pages and the app's own code are network-first with the HTTP cache bypassed, so
// a deploy shows up on the next open instead of waiting for a cache to expire.
const CACHE = 'costra-shell-v2';
const SHELL = ['./', './index.html', './manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// the app's own code: always ask the server, fall back to the cache only when the
// network is gone
const isAppCode = (url, req) =>
  req.mode === 'navigate' || /\.(html|js|css|json)$/i.test(url.pathname) || url.pathname.endsWith('/');

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/v1/') || url.pathname.includes('/functions/')) return;

  if (isAppCode(url, req)) {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(new Request(req, { cache: 'reload' }));
        if (fresh && fresh.ok) {
          const cache = await caches.open(CACHE);
          cache.put(req, fresh.clone());
        }
        return fresh;
      } catch (err) {
        const cache = await caches.open(CACHE);
        return (await cache.match(req)) || (await cache.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // images, fonts and the rest: cache first, refreshed in the background
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const network = fetch(new Request(req, { cache: 'no-cache' })).then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return hit || (await network) || Response.error();
  })());
});
