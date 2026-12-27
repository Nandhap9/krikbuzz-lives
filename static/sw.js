const cacheId = 'krikbuzz-v2';
const shell = [
  '/',
  '/index.html',
  '/style.css',
  '/client.js',
  '/mark.svg',
  '/inter.woff2',
  '/stadium.webp',
  '/ind.svg',
  '/aus.svg',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
];
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(cacheId)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('krikbuzz-') && k !== cacheId).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || event.request.method !== 'GET' || !shell.includes(url.pathname))
    return;
  event.respondWith(
    fetch(event.request)
      .then(async (r) => {
        if (r.ok) await (await caches.open(cacheId)).put(url.pathname, r.clone());
        return r;
      })
      .catch(() => caches.match(url.pathname)),
  );
});
self.addEventListener('push', (event) => {
  const data = event.data.json();
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: 'krik-' + data.seq,
      icon: '/icon-192.png',
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window' }).then((list) => list[0]?.focus() || clients.openWindow('/')),
  );
});
