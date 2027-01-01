const CACHE_NAME = 'sp-director-pwa-v41';
const STATIC_ASSETS = [
  './',
  './index.html',
  './styles.css?v=1.3.8',
  './app.js?v=1.5.1',
  './ai_summary.js?v=1.0.2',
  './info_tooltips.js?v=1.0.2',
  './opex_sheet.js?v=1.0.1',
  './store_switcher.js?v=1.0.1',
  './pin_lock.js?v=1.0.1',
  './manifest.json?v=5',
  './icon.png?v=3',
  './icon-192.png?v=5',
  './icon-512.png?v=5',
  './icon-maskable-192.png?v=4',
  './icon-maskable-512.png?v=4',
  './apple-touch-icon.png?v=4',
  './img/banks/kaspi.png',
  './img/banks/halyk.png',
  './img/banks/bcc.png',
  './img/banks/freedom.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }
  event.respondWith(
    fetch(event.request, event.request.mode === 'navigate' ? { cache: 'no-cache' } : undefined)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});
