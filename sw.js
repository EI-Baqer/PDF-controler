/* =====================================================================
   Service Worker — مكتبة المحاضرات (PWA / Offline-First + Google Drive)
   ===================================================================== */
const CACHE_VERSION = 'v59';
const CACHE_NAME = 'pdf-library-' + CACHE_VERSION;
const FONT_CACHE = 'pdf-library-std-fonts-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './manifest.json',
  './js/drive-config.js',
  './js/drive-sync.js',
  './js/study-engine.js',
  './js/v6-features.js',
  './js/app.js',
  './js/schedule.js',
  './js/viewer.js',
  './js/backup.js',
  './css/app.css',
  './css/tokens.css',
  './css/v3.css',
  './css/v5.css',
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
  './lib/pdf-lib.min.js',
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
      .filter(k => k.startsWith('pdf-library-') && k !== CACHE_NAME && k !== FONT_CACHE)
      .map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isCacheable = res => res && res.ok && !res.redirected && res.type === 'basic';

self.addEventListener('fetch', event => {
  const req = event.request;
  // استقبال ملفات PDF المشارَكة من النظام (Web Share Target): نحفظها مؤقتاً ثم نعيد التوجيه للتطبيق
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const form = await req.formData();
        const files = form.getAll('files').filter(f => f && typeof f === 'object' && f.size > 0);
        const inbox = await caches.open('pdf-share-inbox');
        for (const k of await inbox.keys()) await inbox.delete(k);
        let i = 0;
        for (const f of files) {
          await inbox.put(new Request(self.registration.scope + 'share-inbox/' + (i++)), new Response(f, {
            headers: { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(f.name || 'shared.pdf') }
          }));
        }
      } catch (e) {}
      return Response.redirect(self.registration.scope + '?shared=1', 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // كاش دائم لخطوط PDF.js القياسية وملفات CMap لتعمل أوفلاين وتمنع تداخل الحروف على Android
  if (url.origin === 'https://cdn.jsdelivr.net' && url.pathname.includes('/pdfjs-dist@') &&
      (url.pathname.includes('/standard_fonts/') || url.pathname.includes('/cmaps/'))) {
    event.respondWith((async () => {
      const fcache = await caches.open(FONT_CACHE);
      const hit = await fcache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok && (res.type === 'cors' || res.type === 'basic')) {
          fcache.put(req, res.clone()).catch(() => {});
        }
        return res;
      } catch (err) {
        return new Response('', { status: 503, statusText: 'Offline' });
      }
    })());
    return;
  }

  // استثناء تام لبقية الطلبات الخارجية (Google Auth / Google Drive API / Worker)
  if (url.origin !== self.location.origin) return;

  // Network-First لملفات التطبيق الأساسية حتى لا يتعارض index.html الجديد مع نسخة قديمة من JS/CSS
  const NETWORK_FIRST = ['/js/drive-sync.js', '/js/drive-config.js', '/js/study-engine.js', '/js/app.js', '/css/app.css', '/css/tokens.css', '/css/v3.css', '/css/v5.css', '/js/holiday-xmas.js'];
  if (NETWORK_FIRST.some(p => url.pathname.endsWith(p))) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const net = await fetch(req, { cache: 'no-cache' });
        if (isCacheable(net)) cache.put(url.origin + url.pathname, net.clone()).catch(() => {});
        return net;
      } catch (err) {
        const fallback = await cache.match(req, { ignoreSearch: true });
        if (fallback) return fallback;
        return new Response('أنت غير متصل بالإنترنت والمورد المطلوب غير محفوظ.', {
          status: 503, statusText: 'Offline',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Network-First لصفحات HTML حتى تصل التحديثات فوراً مع عزل كاش كل صفحة ومنع تسميم index.html
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const isAppShell = url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
      const pageKey = url.origin + url.pathname;
      try {
        const net = await fetch(req, { cache: 'no-cache' });
        if (isCacheable(net)) {
          if (isAppShell) {
            cache.put('./index.html', net.clone()).catch(() => {});
            cache.put('./', net.clone()).catch(() => {});
          } else {
            cache.put(pageKey, net.clone()).catch(() => {});
          }
        }
        return net;
      } catch (err) {
        const fallback = (await cache.match(pageKey))
          || (await cache.match(req, { ignoreSearch: true }))
          || (isAppShell ? await cache.match('./index.html') : null);
        if (fallback) return fallback;
        return new Response('أنت غير متصل بالإنترنت والمورد المطلوب غير محفوظ.', {
          status: 503, statusText: 'Offline',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cacheKey = url.origin + url.pathname;
    const cached = (await cache.match(cacheKey)) || (await cache.match(req, { ignoreSearch: true }));
    if (cached) {
      event.waitUntil(fetch(req).then(res => {
        if (isCacheable(res)) return cache.put(cacheKey, res.clone());
      }).catch(() => {}));
      return cached;
    }
    try {
      const res = await fetch(req);
      if (isCacheable(res)) cache.put(cacheKey, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      return new Response('أنت غير متصل بالإنترنت والمورد المطلوب غير محفوظ.', {
        status: 503, statusText: 'Offline',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
