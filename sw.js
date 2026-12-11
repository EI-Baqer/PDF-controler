/* =====================================================================
   Service Worker — مكتبة المحاضرات (PWA / Offline-First)
   - كل المسارات نسبية لتعمل داخل مسار فرعي مثل username.github.io/repo-name/
   - الاستراتيجية: Cache-First (مع تحديث صامت في الخلفية لملفات الموقع نفسه)
   - لتحديث التطبيق عند المستخدمين: غيّر رقم CACHE_VERSION أدناه
   ===================================================================== */
const CACHE_VERSION = 'v2';
const CACHE_NAME = 'pdf-library-' + CACHE_VERSION;

// ملفات أساسية: يفشل التثبيت إن تعذّر تحميل أي منها
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './lib/pdf.min.js',
  './lib/pdf.worker.min.js',
  './lib/lucide.min.js',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/fonts/fonts.css'
];

// ملفات اختيارية (الخطوط المحلية): لا يفشل التثبيت إن غاب بعضها
const OPTIONAL_ASSETS = [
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
    // cache: 'reload' لتجاوز كاش HTTP والحصول على أحدث نسخة عند التثبيت
    await cache.addAll(CORE_ASSETS.map(u => new Request(u, { cache: 'reload' })));
    await Promise.all(OPTIONAL_ASSETS.map(async u => {
      try { await cache.add(new Request(u, { cache: 'reload' })); } catch (e) { /* اختياري */ }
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

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const sameOrigin = url.origin === self.location.origin;

    // 1) Cache-First
    let cached = await cache.match(req, { ignoreSearch: sameOrigin });
    if (!cached && req.mode === 'navigate') {
      cached = await cache.match('./index.html');
    }
    if (cached) {
      if (sameOrigin) {
        // تحديث صامت في الخلفية ليظهر في الزيارة التالية
        event.waitUntil(fetch(req).then(res => {
          if (isCacheable(res)) return cache.put(req, res.clone());
        }).catch(() => { }));
      }
      return cached;
    }

    // 2) غير موجود في الكاش: الشبكة ثم التخزين
    try {
      const res = await fetch(req);
      if (isCacheable(res)) cache.put(req, res.clone()).catch(() => { });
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
