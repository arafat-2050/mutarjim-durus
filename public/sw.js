// Opens the app fast and offline-safe; always prefers the newest files when online.
const C = 'v2', F = ['/', '/app.js', '/daily.js', '/text.js', '/langs.js', '/speech.js', '/mic.js', '/qrcode.js', '/font-arabic.woff2', '/font-latin.woff2'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(F))); });
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|ws)\//.test(u.pathname)) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
