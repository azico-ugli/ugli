// Azi&Co Угли — работа без интернета и уведомления.
const CACHE = 'azi-v19';
const SHELL = ['./', './index.html', './style.css', './app.js', './logic.js', './fb.js', './demo.js', './push.js', './push-config.js',
  './firebase-config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png', './bg.jpg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // курс валют всегда свежий
  if (url.pathname.includes('currency-api') || url.hostname.includes('er-api.com')) return;
  // база Firebase сама хранит данные на устройстве
  if (url.hostname.includes('googleapis.com') && !url.hostname.includes('gstatic')) return;
  // библиотеки (Firebase SDK, QR): сначала из памяти
  if (url.hostname.includes('gstatic.com') || url.hostname.includes('jsdelivr.net')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // свои файлы: сначала сеть (чтобы обновления приходили), без интернета — из памяти
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))));
  }
});

// Уведомления о заказах
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Azi&Co Угли', {
    body: d.body || '', tag: d.tag || undefined, icon: './icon-192.png', badge: './icon-192.png', data: { tab: d.tab || 'orders' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const tab = e.notification.data && e.notification.data.tab;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.postMessage({ tab }); return c.focus(); } }
    return self.clients.openWindow('./');
  }));
});
