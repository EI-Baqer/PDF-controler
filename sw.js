/* =====================================================================
   Service Worker — مكتبة المحاضرات (PWA / Offline-First + Google Drive)
   ===================================================================== */
const CACHE_VERSION = 'v27';
const CACHE_NAME = 'pdf-library-' + CACHE_VERSION;

const CORE_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './manifest.json',
  './js/drive-config.js',
  './js/drive-sync.js',
  './lib/pdf.min.js',
  './lib/pdf.worker.min.js',
  './lib/lucide.min.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/fonts/fonts.css'
];

const OPTIONAL_ASSETS = [
  './js/holiday-xmas.js',
  './assets/fonts/SLXVc1nY6HkvangtZmpQdkhzfH5lkSscQyyS4J0.woff2',
  './assets/fonts/SLXVc1nY6HkvangtZmpQdkhzfH5lkSscRiyS.woff2',
  './assets/fonts/SLXVc1nY6HkvangtZmpQdkhzfH5lkSscSCyS4J0.woff2',
  './assets/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPx3cwhsk.woff2',
  './assets/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPx7cwhsk.woff2',
  './assets/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxDcwg.woff2',
  './assets/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxPcwhsk.woff2',
  './assets/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPxTcwhsk.woff2',
  './assets/fonts/tDbv2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKwBNntkaToggR7BYRbKPx_cwhsk.woff2'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_ASSETS.map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(OPTIONAL_ASSETS.map(async u => {
      try { await cache.add(new Request(u, { cache: 'reload' })); } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(k => k.startsWith('pdf-library-') && k !== CACHE_NAME)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isCacheable = res => res && res.ok && !res.redirected && res.type === 'basic';

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // استثناء تام للطلبات الخارجية (Google Auth / Google Drive API / الصور)
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);

    let cached = await cache.match(req, { ignoreSearch: true });
    if (!cached && req.mode === 'navigate') {
      cached = await cache.match('./index.html');
    }
    if (cached) {
      event.waitUntil(fetch(req).then(res => {
        if (isCacheable(res)) return cache.put(req, res.clone());
      }).catch(() => {}));
      return cached;
    }

    try {
      const res = await fetch(req);
      if (isCacheable(res)) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      return new Response('أنت غير متصل بالإنترنت والمورد المطلوب غير محفوظ.', {
        status: 503, statusText: 'Offline',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
