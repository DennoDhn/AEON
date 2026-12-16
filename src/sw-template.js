/* AEON service worker – generated at build time from src/sw-template.js. */
const CACHE = '__CACHE__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // add individually so one missing optional file does not break install
      await Promise.all(FILES.map((f) => cache.add(new Request(f, { cache: 'reload' })).catch(() => undefined)));
    }),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // keep the previous version's cache: pages still running old code can load their lazy chunks
    caches.keys().then((keys) => {
      const old = keys.filter((k) => k.startsWith('aeon-') && k !== CACHE);
      return Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
    }).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // navigation: network first (fresh index), fall back to cached shell offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' }).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('./', copy)).catch(() => undefined);
        return res;
      }).catch(() => caches.match('./').then((r) => r || caches.match('index.html'))),
    );
    return;
  }
  // assets: cache first (hashed file names never change)
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined); }
      return res;
    })),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});
