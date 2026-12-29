/* =====================================================================
   محرك تسجيل الدخول والمزامنة السحابية عبر Google Drive
   - يعمل بأسلوب Offline-First فوق IndexedDB
   - يدعم التجديد الصامت التلقائي للجلسة عبر Cloudflare Worker
   - مزامنة ذكية بالاتجاهين مع دمج على مستوى الحقول (حماية الملاحظات والتظليلات)
   - حماية ضد Login CSRF، سباقات تسجيل الخروج، وحلقة المزامنة اللانهائية
   ===================================================================== */
(() => {
  'use strict';

  const LS_USER = 'pdf-drive-user-v1';
  const LS_META = 'pdf-drive-sync-state-v1';
  const LS_TOMBS = 'pdf-drive-tombstones-v1';
  const SS_TOK = 'pdf-drive-token-v1';
  const SS_AUTH_PENDING = 'pdf-drive-auth-pending-v1';
  const LS_SEALED = 'pdf-drive-sealed-v1';

  const DRIVE_API = 'https://www.googleapis.com/drive/v3';
  const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const GIS_URL = 'https://accounts.google.com/gsi/client';

  let app = null;
  let initialized = false;
  let tokenClient = null;
  let gisLoading = null;
  let accessToken = null;
  let tokenExpiresAt = 0;
  let sealedToken = loadRaw(LS_SEALED);
  let refreshPromise = null;

  let user = loadJSON(LS_USER, null);
  let syncState = loadJSON(LS_META, { lastSyncAt: 0, folderId: null, folderEmail: null, metaFileId: null, remoteMetaModifiedTime: null, pending: false });
  let tombstones = loadJSON(LS_TOMBS, { subjects: {}, lectures: {}, scheduleItems: {}, flashcards: {}, voiceNotes: {}, notebookSnaps: {}, glossary: {}, driveDeletes: [] });
  if (!tombstones.scheduleItems) tombstones.scheduleItems = {};
  if (!tombstones.flashcards) tombstones.flashcards = {};
  if (!tombstones.voiceNotes) tombstones.voiceNotes = {};
  if (!tombstones.notebookSnaps) tombstones.notebookSnaps = {};
  if (!tombstones.glossary) tombstones.glossary = {};
  if (!Array.isArray(tombstones.driveDeletes)) tombstones.driveDeletes = [];

  let status = 'idle'; // idle | syncing | synced | pending | needs_auth | error
  let statusText = '';
  let syncing = false;
  let resyncNeeded = false;
  let debounceTimer = null;
  let pollTimer = null;
  let lastQuickCheckAt = 0;
  let syncEpoch = 0;
  let activeSyncAbort = null;
  let folderVerifiedFor = null; // folderId verified during this session

  function loadRaw(key) {
    try { return localStorage.getItem(key) || null; } catch (e) { return null; }
  }
  function saveRaw(key, val) {
    try {
      if (!val) localStorage.removeItem(key);
      else localStorage.setItem(key, String(val));
    } catch (e) {}
  }
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try {
      if (val === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {}
  }
  function loadSessionToken() {
    try {
      // نقل/تنظيف أي توكن قديم من localStorage لتقليل سطح التعرض عبر النطاق المشترك
      let raw = sessionStorage.getItem(SS_TOK);
      if (!raw) {
        const legacy = localStorage.getItem(SS_TOK);
        if (legacy) {
          raw = legacy;
          try { sessionStorage.setItem(SS_TOK, legacy); } catch (e) {}
          try { localStorage.removeItem(SS_TOK); } catch (e) {}
        }
      } else {
        try { localStorage.removeItem(SS_TOK); } catch (e) {}
      }
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d && d.token && d.expiresAt && d.expiresAt > Date.now() + 60000) {
        accessToken = d.token;
        tokenExpiresAt = d.expiresAt;
      }
    } catch (e) {}
  }
  function saveSessionToken(token, expiresInSec) {
    accessToken = token;
    tokenExpiresAt = Date.now() + Math.max(60, (Number(expiresInSec) || 3500) - 120) * 1000;
    try {
      sessionStorage.setItem(SS_TOK, JSON.stringify({ token: accessToken, expiresAt: tokenExpiresAt }));
      localStorage.removeItem(SS_TOK);
    } catch (e) {}
  }
  function clearSessionToken() {
    accessToken = null;
    tokenExpiresAt = 0;
    try { sessionStorage.removeItem(SS_TOK); } catch (e) {}
    try { localStorage.removeItem(SS_TOK); } catch (e) {}
  }
  function saveSealedToken(val) {
    sealedToken = val || null;
    saveRaw(LS_SEALED, sealedToken);
  }
  function clearSealedToken() {
    sealedToken = null;
    saveRaw(LS_SEALED, null);
  }
  function hasValidToken() {
    return !!accessToken && Date.now() < tokenExpiresAt;
  }
  function workerUrl() {
    const u = window.DRIVE_CONFIG && window.DRIVE_CONFIG.WORKER_URL;
    if (!u || typeof u !== 'string') return '';
    return u.trim().replace(/\/+$/, '');
  }
  function hasWorker() {
    const u = workerUrl();
    return /^https?:\/\//.test(u) && !u.includes('PASTE_YOUR_WORKER');
  }
  function canSilentRefresh() {
    return hasWorker() && !!sealedToken;
  }
  function isConfigured() {
    const c = window.DRIVE_CONFIG;
    return !!(c && c.CLIENT_ID && !c.CLIENT_ID.includes('PASTE_YOUR_GOOGLE_CLIENT_ID'));
  }
  function safeAvatarUrl(u) {
    if (!u || typeof u !== 'string') return '';
    const trimmed = u.trim();
    return /^https:\/\//i.test(trimmed) ? trimmed : '';
  }
  function escapeDriveQ(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }
  function makeNonce() {
    try {
      const a = new Uint8Array(16);
      crypto.getRandomValues(a);
      return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {
      return Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
  }
  function markAuthPending() {
    try {
      sessionStorage.setItem(SS_AUTH_PENDING, JSON.stringify({ ts: Date.now(), nonce: makeNonce() }));
    } catch (e) {}
  }
  function consumeAuthPending() {
    try {
      const raw = sessionStorage.getItem(SS_AUTH_PENDING);
      sessionStorage.removeItem(SS_AUTH_PENDING);
      if (!raw) return false;
      const d = JSON.parse(raw);
      return !!(d && typeof d.ts === 'number' && (Date.now() - d.ts) <= 10 * 60 * 1000);
    } catch (e) { return false; }
  }

  /* ===================================================================
     تنسيقات Neo-Brutalism الخاصة بزر ونافذة الحساب والمزامنة
     =================================================================== */
  function injectStyles() {
    if (document.getElementById('drive-sync-css')) return;
    const style = document.createElement('style');
    style.id = 'drive-sync-css';
    style.textContent = `
      .cloud-btn{font-weight:900;min-height:44px;min-width:44px;position:relative;gap:.45rem}
      .cloud-btn .av{width:24px;height:24px;border:2px solid var(--accent-border,#000);object-fit:cover;background:var(--surface,#fff);flex:none}
      .cloud-btn .dot{width:10px;height:10px;border:2px solid var(--accent-border,#000);background:var(--mint);position:absolute;top:-4px;inset-inline-start:-4px}
      .cloud-btn.st-syncing .dot{background:var(--yellow);animation:cblink .6s steps(2,end) infinite}
      .cloud-btn.st-needs_auth .dot,.cloud-btn.st-error .dot{background:var(--coral)}
      .cloud-btn.st-pending .dot{background:var(--purple)}
      :root[data-theme="dark"] .cloud-btn .dot{background:#2DD4BF}
      :root[data-theme="dark"] .cloud-btn.st-syncing .dot{background:#EAB308}
      :root[data-theme="dark"] .cloud-btn.st-needs_auth .dot,:root[data-theme="dark"] .cloud-btn.st-error .dot{background:#F43F5E}
      :root[data-theme="dark"] .cloud-btn.st-pending .dot{background:#A855F7}
      @keyframes cblink{50%{opacity:.25}}
      .cloud-profile{display:flex;align-items:center;gap:.8rem;background:var(--surface-2,var(--bg));color:var(--ink);border:3px solid var(--border,#000);box-shadow:4px 4px 0 var(--shadow,#000);padding:.8rem}
      .cloud-profile .av-lg{width:54px;height:54px;border:3px solid var(--border,#000);background:var(--yellow);color:var(--ink-accent,#000);display:grid;place-items:center;font-weight:900;font-size:1.4rem;flex:none;overflow:hidden}
      .cloud-profile .av-lg img{width:100%;height:100%;object-fit:cover;display:block}
      .cloud-profile .meta{min-width:0;flex:1}
      .cloud-profile .nm{font-weight:900;font-size:1.05rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .cloud-profile .em{font-size:.82rem;font-weight:700;color:var(--muted,inherit);opacity:.9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr;text-align:start}
      .cloud-stat{display:flex;flex-direction:column;gap:.45rem;border:3px solid var(--border,#000);padding:.75rem;background:var(--surface-2,#fff);color:var(--ink)}
      .cloud-stat .line{display:flex;justify-content:space-between;align-items:center;gap:.5rem;font-weight:800;font-size:.9rem}
      .cloud-prog{background:var(--yellow);color:var(--ink-accent,#000);border:3px solid var(--border,#000);padding:.6rem .75rem;font-weight:800;display:flex;align-items:center;gap:.55rem}
      .cloud-note{background:var(--surface-2,var(--bg));color:var(--ink);border:3px dashed var(--border,#000);padding:.75rem;font-size:.86rem;font-weight:700;line-height:1.55}
      @media (max-width:700px){
        .cloud-btn{order:2;width:44px;padding:0}
        .cloud-btn .cloud-lbl{display:none}
      }
    `;
    document.head.appendChild(style);
  }

  function updateCloudButton() {
    const btn = document.getElementById('cloudBtn');
    if (!btn || !app) return;
    btn.classList.remove('btn-mint', 'btn-yellow', 'btn-coral', 'btn-purple', 'st-idle', 'st-syncing', 'st-synced', 'st-pending', 'st-needs_auth', 'st-error');
    btn.classList.add('st-' + status);

    if (!user) {
      btn.classList.add('btn-mint');
      btn.title = 'تسجيل الدخول بـ Google لمزامنة محاضراتك';
      btn.setAttribute('aria-label', btn.title);
      btn.innerHTML = `${app.ic('cloud')}<span class="cloud-lbl"> دخول ومزامنة</span>`;
    } else {
      const colorCls = (status === 'needs_auth' || status === 'error') ? 'btn-coral'
        : status === 'syncing' ? 'btn-yellow' : 'btn-mint';
      btn.classList.add(colorCls);
      const firstName = (user.name || user.email || 'حسابي').split(' ')[0];
      const lbl = status === 'syncing' ? 'جاري المزامنة…'
        : status === 'needs_auth' ? 'إعادة ربط'
        : firstName;
      const pic = safeAvatarUrl(user.picture);
      const av = pic
        ? `<img class="av" src="${app.esc(pic)}" alt="" referrerpolicy="no-referrer">`
        : app.ic('cloud');
      btn.title = `متصل بحساب ${user.email || ''} — ${defaultStatusLabel()}`;
      btn.setAttribute('aria-label', btn.title);
      btn.innerHTML = `<span class="dot" aria-hidden="true"></span>${av}<span class="cloud-lbl"> ${app.esc(lbl)}</span>`;
      const img = btn.querySelector('img.av');
      if (img) img.addEventListener('error', () => { img.style.display = 'none'; }, { once: true });
    }
    app.refreshIcons(btn);

    const liveBox = document.getElementById('cloudLiveStatus');
    if (liveBox) liveBox.textContent = statusText || defaultStatusLabel();
    const syncBtn = document.getElementById('btnSyncNow');
    if (syncBtn) syncBtn.disabled = syncing;
  }

  function defaultStatusLabel() {
    if (!user) return 'غير مسجل الدخول';
    if (!navigator.onLine) return 'بدون إنترنت (ستتم المزامنة عند عودة الاتصال)';
    if (status === 'syncing') return statusText || 'جاري المزامنة مع Google Drive…';
    if (status === 'needs_auth') return 'انتهت جلسة الدخول — اضغط «مزامنة الآن» للتجديد';
    if (status === 'error') return statusText || 'حدث خطأ في آخر مزامنة';
    if (syncState.pending) return 'توجد تعديلات محلية بانتظار المزامنة';
    if (syncState.lastSyncAt) return 'متزامن ✔';
    return 'جاهز للمزامنة';
  }

  /* ===================================================================
     المصادقة عبر Cloudflare Worker (جلسة دائمة + تجديد تلقائي صامت)
     =================================================================== */
  function fromBase64UrlText(str) {
    let b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function applyAuthPayload(payload) {
    if (!payload || !payload.access_token) {
      throw new Error('بيانات تسجيل الدخول غير مكتملة.');
    }
    saveSessionToken(payload.access_token, payload.expires_in);
    if (payload.sealed_token) saveSealedToken(payload.sealed_token);
    if (payload.user && payload.user.email) {
      const prevEmail = user && user.email;
      user = {
        name: String(payload.user.name || payload.user.email || 'مستخدم Google').slice(0, 120),
        email: String(payload.user.email || '').slice(0, 180),
        picture: safeAvatarUrl(payload.user.picture)
      };
      saveJSON(LS_USER, user);
      if (prevEmail && prevEmail !== user.email) {
        syncState.folderId = null;
        syncState.folderEmail = null;
        syncState.metaFileId = null;
        syncState.remoteMetaModifiedTime = null;
        folderVerifiedFor = null;
        saveJSON(LS_META, syncState);
      }
    }
    return payload.access_token;
  }

  function consumeAuthHash() {
    const h = location.hash || '';
    if (!h.startsWith('#pdf_auth=')) return null;
    const raw = decodeURIComponent(h.slice('#pdf_auth='.length));
    try { history.replaceState(null, '', '#/'); } catch (e) { location.hash = '#/'; }

    // حماية ضد Login CSRF: رفض أي رابط #pdf_auth= لم يبدأ من عملية تسجيل دخول فعلية بهذه الجلسة
    if (!consumeAuthPending()) {
      console.warn('Rejected unsolicited #pdf_auth= hash (missing pending OAuth state).');
      return { ok: false, error: 'رابط تسجيل الدخول غير صالح أو منتهي الصلاحية. يرجى تسجيل الدخول من داخل التطبيق.' };
    }

    try {
      const payload = JSON.parse(fromBase64UrlText(raw));
      if (payload && payload.type === 'pdf-auth-ok' && payload.access_token) {
        applyAuthPayload(payload);
        return { ok: true };
      }
      if (payload && payload.type === 'pdf-auth-error') {
        return { ok: false, error: payload.error };
      }
    } catch (e) {
      console.warn('Invalid auth hash payload:', e);
    }
    return null;
  }

  async function fetchWithTimeout(url, opts = {}, timeoutMs = 25000, parentSignal = null) {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
    const onParentAbort = () => ctrl.abort();
    if (parentSignal) {
      if (parentSignal.aborted) { clearTimeout(timer); throw new Error('SYNC_ABORTED'); }
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    try {
      return await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
    } catch (err) {
      if (parentSignal && parentSignal.aborted) throw new Error('SYNC_ABORTED');
      if (timedOut) throw new Error('انتهت مهلة الاتصال بالخادم. تحقّق من سرعة الإنترنت وحاول مجدداً.');
      throw err;
    } finally {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  async function refreshAccessToken() {
    if (!canSilentRefresh()) throw new Error('AUTH_REQUIRED');
    if (!navigator.onLine) throw new Error('أنت غير متصل بالإنترنت.');
    if (refreshPromise) return refreshPromise;

    const myEpoch = syncEpoch;
    refreshPromise = (async () => {
      const res = await fetchWithTimeout(workerUrl() + '/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sealed_token: sealedToken })
      }, 20000);
      if (myEpoch !== syncEpoch) throw new Error('SYNC_ABORTED');
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || data.error === 'invalid_grant') {
        clearSessionToken();
        clearSealedToken();
        status = 'needs_auth';
        updateCloudButton();
        throw new Error('AUTH_REQUIRED');
      }
      if (!res.ok || !data.access_token) {
        throw new Error(data.message || 'تعذّر تجديد جلسة الدخول تلقائياً.');
      }
      saveSessionToken(data.access_token, data.expires_in);
      if (data.sealed_token) saveSealedToken(data.sealed_token);
      return accessToken;
    })();

    try {
      return await refreshPromise;
    } finally {
      refreshPromise = null;
    }
  }

  function openWorkerAuth({ forceSelect = false } = {}) {
    const base = workerUrl();
    const wOrigin = new URL(base).origin;
    const returnTo = location.origin + location.pathname;
    const isIOSStandalone = (window.navigator.standalone === true) ||
      (/iPad|iPhone|iPod/.test(navigator.userAgent || '') && window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

    const buildUrl = mode => {
      const u = new URL(base + '/auth/start');
      u.searchParams.set('return_to', returnTo);
      u.searchParams.set('mode', mode);
      if (forceSelect || !user) u.searchParams.set('select', '1');
      else if (user && user.email) u.searchParams.set('hint', user.email);
      return u.toString();
    };

    if (isIOSStandalone) {
      markAuthPending();
      window.location.href = buildUrl('redirect');
      return new Promise((_, reject) => setTimeout(() => reject(new Error('تعذّر الانتقال لصفحة تسجيل الدخول.')), 15000));
    }

    const w = 500, h = 640;
    const left = Math.max(0, Math.round((screen.width - w) / 2));
    const top = Math.max(0, Math.round((screen.height - h) / 2));
    const popup = window.open(
      buildUrl('popup'),
      'pdf-google-oauth',
      `width=${w},height=${h},left=${left},top=${top},scrollbars=yes,resizable=yes`
    );

    if (!popup) {
      markAuthPending();
      window.location.href = buildUrl('redirect');
      return new Promise((_, reject) => setTimeout(() => reject(new Error('تعذّر الانتقال لصفحة تسجيل الدخول.')), 15000));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let poll = null;
      let timeout = null;
      const cleanup = () => {
        window.removeEventListener('message', onMsg);
        if (poll) clearInterval(poll);
        if (timeout) clearTimeout(timeout);
      };
      const done = (ok, val) => {
        if (settled) return;
        settled = true;
        cleanup();
        ok ? resolve(val) : reject(val);
      };
      const onMsg = ev => {
        if (ev.origin !== wOrigin) return;
        if (ev.source && popup && ev.source !== popup) return;
        const d = ev.data;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'pdf-auth-ok') {
          try {
            const tok = applyAuthPayload(d);
            done(true, tok);
          } catch (err) {
            done(false, err);
          }
        } else if (d.type === 'pdf-auth-error') {
          const msg = d.error === 'access_denied'
            ? 'تم إلغاء منح الصلاحية من حساب Google.'
            : ('تعذّر إكمال تسجيل الدخول: ' + (d.error || ''));
          done(false, new Error(msg));
        }
      };
      window.addEventListener('message', onMsg);
      poll = setInterval(() => {
        try {
          if (popup.closed) done(false, new Error('تم إغلاق نافذة تسجيل الدخول قبل إكمالها.'));
        } catch (e) {}
      }, 450);
      timeout = setTimeout(() => {
        done(false, new Error('انتهت مهلة نافذة تسجيل الدخول. يرجى المحاولة مرة أخرى.'));
      }, 5 * 60 * 1000);
    });
  }

  /* ===================================================================
     المصادقة الاحتياطية عبر GIS (في حال عدم ضبط WORKER_URL بعد)
     =================================================================== */
  function loadGIS() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (!navigator.onLine) return Promise.reject(new Error('أنت غير متصل بالإنترنت.'));
    if (gisLoading) return gisLoading;
    gisLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GIS_URL;
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => { gisLoading = null; reject(new Error('تعذّر تحميل خدمة تسجيل دخول Google.')); };
      document.head.appendChild(s);
    });
    return gisLoading;
  }

  async function requestToken({ interactive = true, forceSelect = false } = {}) {
    if (hasValidToken() && !forceSelect) return accessToken;

    if (!forceSelect && canSilentRefresh()) {
      try {
        return await refreshAccessToken();
      } catch (e) {
        if (!interactive || e.message !== 'AUTH_REQUIRED') throw e;
      }
    }

    if (hasWorker()) {
      if (!interactive) throw new Error('AUTH_REQUIRED');
      return openWorkerAuth({ forceSelect });
    }

    if (!isConfigured()) throw new Error('لم يتم ضبط GOOGLE CLIENT ID في ملف js/drive-config.js بعد.');
    await loadGIS();

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => done(false, new Error('انتهت مهلة تسجيل الدخول عبر Google.')), interactive ? 180000 : 15000);
      const done = (ok, val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          ok ? resolve(val) : reject(val);
        }
      };
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: window.DRIVE_CONFIG.CLIENT_ID,
        scope: window.DRIVE_CONFIG.SCOPES,
        callback: resp => {
          if (resp.error) {
            done(false, new Error(resp.error_description || resp.error));
            return;
          }
          saveSessionToken(resp.access_token, resp.expires_in);
          done(true, resp.access_token);
        },
        error_callback: err => {
          const msg = (err && err.type === 'popup_closed')
            ? 'تم إغلاق نافذة تسجيل الدخول قبل إكمالها.'
            : (err && err.type === 'popup_failed_to_open')
            ? 'المتصفح منع نافذة تسجيل الدخول المنبثقة. اسمح بها لهذا الموقع.'
            : 'تعذّر إكمال تسجيل الدخول.';
          done(false, new Error(msg));
        }
      });

      const opts = {};
      if (forceSelect) opts.prompt = 'select_account';
      else if (!interactive) opts.prompt = '';
      else opts.prompt = user ? '' : 'select_account';
      if (user && user.email && !forceSelect) opts.hint = user.email;

      try {
        tokenClient.requestAccessToken(opts);
      } catch (e) {
        done(false, e);
      }
    });
  }

  async function fetchUserInfo() {
    const res = await fetchWithTimeout('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken }
    }, 15000);
    if (!res.ok) throw new Error('تعذّر قراءة بيانات حساب Google.');
    const info = await res.json();
    const prevEmail = user && user.email;
    user = {
      name: String(info.name || info.email || 'مستخدم Google').slice(0, 120),
      email: String(info.email || '').slice(0, 180),
      picture: safeAvatarUrl(info.picture)
    };
    saveJSON(LS_USER, user);
    if (prevEmail && prevEmail !== user.email) {
      syncState.folderId = null;
      syncState.folderEmail = null;
      syncState.metaFileId = null;
      syncState.remoteMetaModifiedTime = null;
      folderVerifiedFor = null;
      saveJSON(LS_META, syncState);
    }
    return user;
  }

  /* ===================================================================
     عمليات Google Drive API (مع مهلة زمنية وإعادة محاولة ذكية)
     =================================================================== */
  async function parseDriveError(res, fallbackMsg) {
    try {
      const j = await res.json();
      const reason = j && j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason;
      if (reason === 'storageQuotaExceeded') return 'امتلأت مساحة Google Drive في حسابك (15 GB). أفرغ مساحة وحاول مجدداً.';
      if (reason === 'userRateLimitExceeded' || reason === 'rateLimitExceeded' || res.status === 429) {
        return 'طلبات كثيرة مؤقتاً على Google Drive — ستُعاد المحاولة تلقائياً بعد قليل.';
      }
    } catch (e) {}
    return `${fallbackMsg} (${res.status}).`;
  }

  async function driveFetch(url, opts = {}, { retriedAuth = false, attempt = 0, timeoutMs = 30000, signal = null } = {}) {
    if (signal && signal.aborted) throw new Error('SYNC_ABORTED');
    if (!hasValidToken()) {
      if (canSilentRefresh() && navigator.onLine) {
        await refreshAccessToken();
      } else {
        status = 'needs_auth';
        updateCloudButton();
        throw new Error('AUTH_REQUIRED');
      }
    }
    const headers = Object.assign({ Authorization: 'Bearer ' + accessToken }, opts.headers || {});
    const res = await fetchWithTimeout(url, Object.assign({ cache: 'no-store' }, opts, { headers }), timeoutMs, signal);

    if (res.status === 401) {
      clearSessionToken();
      if (!retriedAuth && canSilentRefresh() && navigator.onLine) {
        await refreshAccessToken();
        return driveFetch(url, opts, { retriedAuth: true, attempt, timeoutMs, signal });
      }
      status = 'needs_auth';
      updateCloudButton();
      throw new Error('AUTH_REQUIRED');
    }

    if ((res.status === 429 || (res.status >= 500 && res.status <= 504)) && attempt < 2) {
      const waitMs = (1000 * Math.pow(2, attempt)) + Math.round(Math.random() * 400);
      await new Promise(r => setTimeout(r, waitMs));
      return driveFetch(url, opts, { retriedAuth, attempt: attempt + 1, timeoutMs, signal });
    }
    return res;
  }

  async function ensureAppFolder(signal, forceVerify = false) {
    if (!forceVerify && syncState.folderId && syncState.folderEmail === (user && user.email) && folderVerifiedFor === syncState.folderId) {
      return syncState.folderId;
    }
    if (syncState.folderId && syncState.folderEmail === (user && user.email)) {
      const check = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(syncState.folderId)}?fields=id,trashed`, {}, { signal });
      if (check.ok) {
        const d = await check.json();
        if (d && d.id && !d.trashed) {
          folderVerifiedFor = d.id;
          return d.id;
        }
      }
    }
    const q = `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='app' and value='pdf-controller' } and appProperties has { key='kind' and value='root' }`;
    const searchRes = await driveFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20asc&fields=files(id,name)&spaces=drive&pageSize=5`, {}, { signal });
    if (!searchRes.ok) throw new Error(await parseDriveError(searchRes, 'فشل البحث عن مجلد المزامنة في Google Drive'));
    const found = await searchRes.json();
    let folderId = found.files && found.files[0] && found.files[0].id;

    if (!folderId) {
      const createRes = await driveFetch(`${DRIVE_API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({
          name: (window.DRIVE_CONFIG && window.DRIVE_CONFIG.FOLDER_NAME) || 'مكتبة المحاضرات (PDF Sync)',
          mimeType: 'application/vnd.google-apps.folder',
          appProperties: { app: 'pdf-controller', kind: 'root' }
        })
      }, { signal });
      if (!createRes.ok) throw new Error(await parseDriveError(createRes, 'تعذّر إنشاء مجلد المزامنة في Google Drive'));
      const created = await createRes.json();
      folderId = created.id;
    }

    syncState.folderId = folderId;
    syncState.folderEmail = user ? user.email : null;
    folderVerifiedFor = folderId;
    saveJSON(LS_META, syncState);
    return folderId;
  }

  async function getRemoteMeta(folderId, signal) {
    const fname = (window.DRIVE_CONFIG && window.DRIVE_CONFIG.META_FILENAME) || 'library-meta.json';
    const q = `'${escapeDriveQ(folderId)}' in parents and name='${escapeDriveQ(fname)}' and trashed=false`;
    const listRes = await driveFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20asc&fields=files(id,modifiedTime)&spaces=drive&pageSize=5`, {}, { signal });
    if (!listRes.ok) throw new Error(await parseDriveError(listRes, 'تعذّر فحص ملف الفهرس في Google Drive'));
    const list = await listRes.json();
    const file = list.files && list.files[0];
    if (!file) {
      return { metaFileId: null, modifiedTime: null, data: { version: 1, subjects: [], lectures: [], deleted: { subjects: {}, lectures: {}, scheduleItems: {} } } };
    }
    const dlRes = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`, {}, { signal, timeoutMs: 45000 });
    if (!dlRes.ok) throw new Error(await parseDriveError(dlRes, 'تعذّر تحميل بيانات الفهرس من Google Drive'));
    let data = null;
    try { data = await dlRes.json(); } catch (e) { data = null; }
    if (!data || !Array.isArray(data.subjects) || !Array.isArray(data.lectures)) {
      data = { version: 1, subjects: [], lectures: [], deleted: { subjects: {}, lectures: {}, scheduleItems: {} } };
    }
    if (!data.deleted) data.deleted = { subjects: {}, lectures: {}, scheduleItems: {}, flashcards: {}, voiceNotes: {}, notebookSnaps: {}, glossary: {} };
    if (!data.deleted.scheduleItems) data.deleted.scheduleItems = {};
    if (!data.deleted.flashcards) data.deleted.flashcards = {};
    if (!data.deleted.voiceNotes) data.deleted.voiceNotes = {};
    if (!data.deleted.notebookSnaps) data.deleted.notebookSnaps = {};
    if (!data.deleted.glossary) data.deleted.glossary = {};
    return { metaFileId: file.id, modifiedTime: file.modifiedTime || null, data };
  }

  async function saveRemoteMeta(folderId, metaFileId, metaObj, signal) {
    const fname = (window.DRIVE_CONFIG && window.DRIVE_CONFIG.META_FILENAME) || 'library-meta.json';
    let id = metaFileId;
    if (!id) {
      const createRes = await driveFetch(`${DRIVE_API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify({
          name: fname,
          parents: [folderId],
          mimeType: 'application/json',
          appProperties: { app: 'pdf-controller', kind: 'meta' }
        })
      }, { signal });
      if (!createRes.ok) throw new Error(await parseDriveError(createRes, 'تعذّر إنشاء ملف الفهرس في Drive'));
      const created = await createRes.json();
      id = created.id;
    }
    const patchRes = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=id,modifiedTime`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(metaObj)
    }, { signal, timeoutMs: 45000 });
    if (!patchRes.ok) throw new Error(await parseDriveError(patchRes, 'تعذّر حفظ بيانات الفهرس في Drive'));
    const savedInfo = await patchRes.json().catch(() => ({}));
    return { id: savedInfo.id || id, modifiedTime: savedInfo.modifiedTime || null };
  }

  async function uploadPdfToDrive(folderId, lecture, blob, signal) {
    const metadata = {
      name: `${lecture.id}.pdf`,
      parents: [folderId],
      mimeType: 'application/pdf',
      appProperties: { app: 'pdf-controller', lectureId: lecture.id }
    };

    const initRes = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/pdf',
        'X-Upload-Content-Length': String(blob.size)
      },
      body: JSON.stringify(metadata)
    }, { signal });

    if (!initRes.ok) throw new Error(await parseDriveError(initRes, `فشل بدء رفع «${lecture.name}»`));
    const uploadUrl = initRes.headers.get('Location');

    if (uploadUrl) {
      const putRes = await fetchWithTimeout(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: blob
      }, 180000, signal);
      if (!putRes.ok) throw new Error(await parseDriveError(putRes, `فشل رفع «${lecture.name}»`));
      const out = await putRes.json();
      return out.id;
    }

    if (blob.size <= 5 * 1024 * 1024) {
      const cRes = await driveFetch(`${DRIVE_API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(metadata)
      }, { signal });
      if (!cRes.ok) throw new Error(await parseDriveError(cRes, 'تعذّر إنشاء ملف المحاضرة في Drive'));
      const { id } = await cRes.json();
      const pRes = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/pdf' },
        body: blob
      }, { signal, timeoutMs: 120000 });
      if (!pRes.ok) {
        // تنظيف الملف الفارغ اليتيم عند فشل رفع المحتوى
        deleteDriveFile(id, null).catch(() => {});
        throw new Error(await parseDriveError(pRes, 'تعذّر رفع محتوى المحاضرة إلى Drive'));
      }
      return id;
    }
    throw new Error('تعذّر الحصول على رابط الرفع من Google Drive.');
  }

  async function downloadPdfFromDrive(driveFileId, signal) {
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}?alt=media`, {}, { signal, timeoutMs: 180000 });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(await parseDriveError(res, 'تعذّر تنزيل الملف من Drive'));
    const rawBlob = await res.blob();
    return rawBlob.type === 'application/pdf' ? rawBlob : new Blob([rawBlob], { type: 'application/pdf' });
  }

  async function uploadMediaToDrive(folderId, filename, blob, kind, itemId, signal) {
    const mime = (blob && blob.type) || 'application/octet-stream';
    const metadata = {
      name: filename,
      parents: [folderId],
      mimeType: mime,
      appProperties: { app: 'pdf-controller', kind: String(kind || 'media'), itemId: String(itemId || '') }
    };
    const initRes = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mime,
        'X-Upload-Content-Length': String(blob.size)
      },
      body: JSON.stringify(metadata)
    }, { signal });
    if (!initRes.ok) throw new Error(await parseDriveError(initRes, `فشل رفع مرفق «${filename}»`));
    const uploadUrl = initRes.headers.get('Location');
    if (uploadUrl) {
      const putRes = await fetchWithTimeout(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mime },
        body: blob
      }, 120000, signal);
      if (!putRes.ok) throw new Error(await parseDriveError(putRes, `فشل رفع مرفق «${filename}»`));
      const out = await putRes.json();
      return out.id;
    }
    if (blob.size <= 5 * 1024 * 1024) {
      const cRes = await driveFetch(`${DRIVE_API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(metadata)
      }, { signal });
      if (!cRes.ok) throw new Error(await parseDriveError(cRes, `تعذّر إنشاء مرفق «${filename}»`));
      const { id } = await cRes.json();
      const pRes = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': mime },
        body: blob
      }, { signal, timeoutMs: 90000 });
      if (!pRes.ok) {
        deleteDriveFile(id, null).catch(() => {});
        throw new Error(await parseDriveError(pRes, `تعذّر رفع مرفق «${filename}»`));
      }
      return id;
    }
    throw new Error('تعذّر الحصول على رابط رفع المرفق من Google Drive.');
  }

  async function downloadMediaFromDrive(driveFileId, fallbackMime, signal) {
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}?alt=media`, {}, { signal, timeoutMs: 90000 });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(await parseDriveError(res, 'تعذّر تنزيل المرفق من Drive'));
    const rawBlob = await res.blob();
    if (rawBlob.type && rawBlob.type !== 'application/octet-stream') return rawBlob;
    return fallbackMime ? new Blob([rawBlob], { type: fallbackMime }) : rawBlob;
  }

  async function deleteDriveFile(driveFileId, signal) {
    if (!driveFileId) return true;
    try {
      const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}`, { method: 'DELETE' }, { signal });
      return res.ok || res.status === 404;
    } catch (e) {
      return false;
    }
  }

  /* ===================================================================
     تعقيم ودمج البيانات (دمج ذكي على مستوى الحقول لحماية الملاحظات)
     =================================================================== */
  function tsOf(item) {
    return Number(item && (item.updatedAt || item.createdAt)) || 0;
  }

  function schTs(sch) {
    if (!sch || typeof sch !== 'object') return 0;
    const t = Number(sch.updatedAt) || 0;
    if (t > 0) return t;
    return (Array.isArray(sch.items) && sch.items.length > 0) ? 1 : 0;
  }

  function pruneOldTombstones(map) {
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const out = {};
    for (const [k, v] of Object.entries(map || {})) {
      if (Number(v) > cutoff) out[k] = Number(v);
    }
    return out;
  }

  function sanitizeSubjectRecord(s) {
    if (!s || typeof s !== 'object' || !s.id) return null;
    const id = String(s.id).slice(0, 80);
    const name = String(s.name || 'مادة').trim().slice(0, 120) || 'مادة';
    const color = app && app.safeColor ? app.safeColor(s.color) : '#FFDE00';
    const icon = Array.from(String(s.icon || '📚')).slice(0, 3).join('') || '📚';
    const createdAt = Number(s.createdAt) || Date.now();
    const updatedAt = Math.max(createdAt, Number(s.updatedAt) || createdAt);
    const rec = { id, name, color, icon, createdAt, updatedAt };
    if (typeof s.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.examDate.trim())) {
      rec.examDate = s.examDate.trim();
    }
    if (typeof s.semester === 'string' && s.semester.trim()) {
      rec.semester = s.semester.trim().slice(0, 40);
    }
    return rec;
  }

  function sanitizeLectureRecord(l) {
    if (!l || typeof l !== 'object' || !l.id || !l.subjectId) return null;
    const id = String(l.id).slice(0, 80);
    const subjectId = String(l.subjectId).slice(0, 80);
    const createdAt = Number(l.createdAt) || Date.now();
    const updatedAt = Math.max(createdAt, Number(l.updatedAt) || createdAt);
    const pages = l.pages ? Math.max(1, Math.min(20000, parseInt(l.pages, 10) || 0)) || null : null;
    const lastPage = Math.max(1, Math.min(pages || 20000, parseInt(l.lastPage, 10) || 1));
    const rec = {
      id,
      subjectId,
      name: String(l.name || 'محاضرة').trim().slice(0, 160) || 'محاضرة',
      originalName: String(l.originalName || '').slice(0, 200),
      tag: String(l.tag || '').trim().slice(0, 40),
      size: Math.max(0, Number(l.size) || 0),
      read: !!l.read,
      lastPage,
      pages,
      createdAt,
      updatedAt
    };
    if (l.metaUpdatedAt) rec.metaUpdatedAt = Number(l.metaUpdatedAt) || 0;
    if (typeof l.chapter === 'string' && l.chapter.trim()) rec.chapter = l.chapter.trim().slice(0, 40);
    if (l.difficulty === 'easy' || l.difficulty === 'medium' || l.difficulty === 'hard') rec.difficulty = l.difficulty;
    if (l.important) rec.important = true;
    if (l.progressUpdatedAt) rec.progressUpdatedAt = Number(l.progressUpdatedAt) || 0;
    if (l.annotationsUpdatedAt) rec.annotationsUpdatedAt = Number(l.annotationsUpdatedAt) || 0;
    if (l.bookmarksUpdatedAt) rec.bookmarksUpdatedAt = Number(l.bookmarksUpdatedAt) || 0;
    if (l.lastOpenedAt) rec.lastOpenedAt = Math.max(0, Number(l.lastOpenedAt) || 0);
    const rot = ((Math.round((Number(l.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
    if (rot) rec.rotation = rot;
    if (l.driveFileId && typeof l.driveFileId === 'string') rec.driveFileId = l.driveFileId.slice(0, 160);
    if (l.annotations && typeof l.annotations === 'object') {
      const cleanAnn = app && app.sanitizeAnnotations ? app.sanitizeAnnotations(l.annotations) : l.annotations;
      if (cleanAnn && Object.keys(cleanAnn).length) rec.annotations = cleanAnn;
    }
    if (Array.isArray(l.bookmarks)) {
      const cleanBm = app && app.sanitizeBookmarks ? app.sanitizeBookmarks(l.bookmarks, pages || 20000) : l.bookmarks;
      if (cleanBm && cleanBm.length) rec.bookmarks = cleanBm;
    }
    return rec;
  }

  function mergeLecturePair(l, r) {
    if (!l) return r;
    if (!r) return l;

    const lMetaTs = Number(l.metaUpdatedAt) || tsOf(l);
    const rMetaTs = Number(r.metaUpdatedAt) || tsOf(r);
    const metaSrc = lMetaTs >= rMetaTs ? l : r;

    const lProgTs = Number(l.progressUpdatedAt) || tsOf(l);
    const rProgTs = Number(r.progressUpdatedAt) || tsOf(r);
    const progSrc = lProgTs >= rProgTs ? l : r;

    // حماية الملاحظات والتظليلات: لا يمسحها مجرد قلب صفحة على جهاز آخر
    const lHasAnn = !!(l.annotations && Object.keys(l.annotations).length);
    const rHasAnn = !!(r.annotations && Object.keys(r.annotations).length);
    const lAnnTs = Number(l.annotationsUpdatedAt) || 0;
    const rAnnTs = Number(r.annotationsUpdatedAt) || 0;
    let annSrc = null;
    let nextAnnTs = Math.max(lAnnTs, rAnnTs);
    if (lAnnTs || rAnnTs) {
      annSrc = lAnnTs >= rAnnTs ? l : r;
    } else if (lHasAnn !== rHasAnn) {
      // سجلات قديمة بلا annotationsUpdatedAt: حافظ على النسخة التي تحتوي ملاحظات
      annSrc = lHasAnn ? l : r;
    } else {
      annSrc = tsOf(l) >= tsOf(r) ? l : r;
    }

    const lHasBm = !!(Array.isArray(l.bookmarks) && l.bookmarks.length);
    const rHasBm = !!(Array.isArray(r.bookmarks) && r.bookmarks.length);
    const lBmTs = Number(l.bookmarksUpdatedAt) || 0;
    const rBmTs = Number(r.bookmarksUpdatedAt) || 0;
    let bmSrc = null;
    let nextBmTs = Math.max(lBmTs, rBmTs);
    if (lBmTs || rBmTs) {
      bmSrc = lBmTs >= rBmTs ? l : r;
    } else if (lHasBm !== rHasBm) {
      bmSrc = lHasBm ? l : r;
    } else {
      bmSrc = tsOf(l) >= tsOf(r) ? l : r;
    }

    const driveFileId = (r && r.driveFileId) || (l && l.driveFileId) || undefined;
    const merged = {
      id: metaSrc.id,
      subjectId: metaSrc.subjectId,
      name: metaSrc.name,
      originalName: metaSrc.originalName || l.originalName || r.originalName || '',
      tag: metaSrc.tag,
      size: metaSrc.size || l.size || r.size || 0,
      read: metaSrc.read,
      lastPage: progSrc.lastPage,
      pages: progSrc.pages || l.pages || r.pages || null,
      createdAt: Math.min(l.createdAt || Date.now(), r.createdAt || Date.now()),
      updatedAt: Math.max(tsOf(l), tsOf(r), lMetaTs, rMetaTs, lProgTs, rProgTs, nextAnnTs, nextBmTs) || Date.now()
    };
    if (metaSrc.chapter) merged.chapter = metaSrc.chapter;
    if (metaSrc.difficulty === 'easy' || metaSrc.difficulty === 'medium' || metaSrc.difficulty === 'hard') merged.difficulty = metaSrc.difficulty;
    if (metaSrc.important) merged.important = true;
    if (Math.max(lMetaTs, rMetaTs)) merged.metaUpdatedAt = Math.max(lMetaTs, rMetaTs);
    if (Math.max(lProgTs, rProgTs)) merged.progressUpdatedAt = Math.max(lProgTs, rProgTs);
    if (progSrc.rotation) merged.rotation = progSrc.rotation;
    const maxOpened = Math.max(Number(l.lastOpenedAt) || 0, Number(r.lastOpenedAt) || 0);
    if (maxOpened) merged.lastOpenedAt = maxOpened;
    if (nextAnnTs) merged.annotationsUpdatedAt = nextAnnTs;
    if (nextBmTs) merged.bookmarksUpdatedAt = nextBmTs;
    if (driveFileId) merged.driveFileId = driveFileId;
    if (annSrc && annSrc.annotations && Object.keys(annSrc.annotations).length) merged.annotations = annSrc.annotations;
    if (bmSrc && Array.isArray(bmSrc.bookmarks) && bmSrc.bookmarks.length) merged.bookmarks = bmSrc.bookmarks;
    return merged;
  }

  function canonicalComparable(obj) {
    // مقارنة مستقرة لمنع الرفع غير الضروري وحلقة الـ Ping-Pong
    const norm = v => {
      if (Array.isArray(v)) return v.map(norm);
      if (v && typeof v === 'object') {
        const out = {};
        for (const k of Object.keys(v).sort()) {
          if (v[k] !== undefined) out[k] = norm(v[k]);
        }
        return out;
      }
      return v;
    };
    const sortById = arr => (arr || []).slice().sort((a, b) => String(a.id || a.lectureId || '').localeCompare(String(b.id || b.lectureId || '')));
    return JSON.stringify(norm({
      subjects: sortById(obj.subjects),
      lectures: sortById(obj.lectures),
      deleted: obj.deleted || { subjects: {}, lectures: {}, scheduleItems: {}, flashcards: {}, voiceNotes: {}, notebookSnaps: {}, glossary: {} },
      schedule: obj.schedule ? Object.assign({}, obj.schedule, { items: sortById(obj.schedule.items) }) : null,
      srs: obj.srs || {},
      studyStats: obj.studyStats || { bySubject: {}, byDay: {} },
      flashcards: sortById(obj.flashcards),
      notebooks: sortById(obj.notebooks),
      voiceNotes: sortById(obj.voiceNotes),
      examPlans: obj.examPlans || {},
      glossary: sortById(obj.glossary)
    }));
  }

  function sanitizeGlossaryMeta(g) {
    if (window.V6Features && window.V6Features.sanitizeGlossaryEntry) {
      return window.V6Features.sanitizeGlossaryEntry(g);
    }
    if (!g || typeof g !== 'object' || !g.id || !g.subjectId || !g.term) return null;
    const createdAt = Number(g.createdAt) || Date.now();
    return {
      id: String(g.id).slice(0, 80),
      subjectId: String(g.subjectId).slice(0, 80),
      lectureId: String(g.lectureId || '').slice(0, 80),
      pageNum: Math.max(0, parseInt(g.pageNum, 10) || 0),
      term: String(g.term).trim().slice(0, 140),
      meaning: String(g.meaning || '').trim().slice(0, 400),
      note: String(g.note || '').trim().slice(0, 300),
      cardId: String(g.cardId || '').slice(0, 80),
      createdAt,
      updatedAt: Math.max(createdAt, Number(g.updatedAt) || createdAt)
    };
  }

  function mergeGlossaryLists(localRaw, remoteRaw, delGloss, validSubIds) {
    const lMap = new Map();
    for (const g of (localRaw || [])) { const m = sanitizeGlossaryMeta(g); if (m) lMap.set(m.id, m); }
    const rMap = new Map();
    for (const g of (remoteRaw || [])) { const m = sanitizeGlossaryMeta(g); if (m) rMap.set(m.id, m); }
    const allIds = new Set([...lMap.keys(), ...rMap.keys()]);
    const merged = [];
    for (const id of allIds) {
      const l = lMap.get(id), r = rMap.get(id);
      const chosen = (l && r) ? (tsOf(l) >= tsOf(r) ? Object.assign({}, l) : Object.assign({}, r)) : Object.assign({}, l || r);
      const delTs = Number(delGloss[id]) || 0;
      if (delTs > tsOf(chosen) || (validSubIds && !validSubIds.has(chosen.subjectId))) continue;
      merged.push(chosen);
    }
    return merged;
  }

  /* ----- تعقيم ودمج بيانات V4/V5 (البطاقات، الدفاتر، الصوتيات، وخطط الامتحان) ----- */
  function sanitizeFlashcardMeta(c) {
    if (!c || typeof c !== 'object' || !c.id) return null;
    const id = String(c.id).slice(0, 120);
    const createdAt = Number(c.createdAt) || Date.now();
    const updatedAt = Math.max(createdAt, Number(c.updatedAt) || createdAt);
    const rec = {
      id,
      kind: c.kind === 'occlusion' ? 'occlusion' : 'qa',
      subjectId: String(c.subjectId || '').slice(0, 80),
      lectureId: String(c.lectureId || '').slice(0, 80),
      pageNum: Math.max(0, parseInt(c.pageNum, 10) || 0),
      front: String(c.front || '').slice(0, 600),
      back: String(c.back || '').slice(0, 1200),
      ease: Math.max(1.3, Math.min(3.5, Number(c.ease) || 2.5)),
      interval: Math.max(0, Number(c.interval) || 0),
      reps: Math.max(0, Math.floor(Number(c.reps) || 0)),
      lapses: Math.max(0, Math.floor(Number(c.lapses) || 0)),
      lastAt: Math.max(0, Number(c.lastAt) || 0),
      nextReviewAt: Math.max(0, Number(c.nextReviewAt) || 0),
      createdAt,
      updatedAt
    };
    if (c.tapeId) rec.tapeId = String(c.tapeId).slice(0, 80);
    if (c.tapeRect && typeof c.tapeRect === 'object') {
      rec.tapeRect = {
        x: Math.max(0, Math.min(1, Number(c.tapeRect.x) || 0)),
        y: Math.max(0, Math.min(1, Number(c.tapeRect.y) || 0)),
        w: Math.max(0.01, Math.min(1, Number(c.tapeRect.w) || 0.2)),
        h: Math.max(0.01, Math.min(1, Number(c.tapeRect.h) || 0.1))
      };
    }
    if (c.driveImageId && typeof c.driveImageId === 'string') rec.driveImageId = c.driveImageId.slice(0, 160);
    return rec;
  }

  function mergeFlashcardLists(localRaw, remoteRaw, delFlashcards, validSubIds, validLecIds) {
    const lMap = new Map();
    for (const c of (localRaw || [])) { const m = sanitizeFlashcardMeta(c); if (m) lMap.set(m.id, m); }
    const rMap = new Map();
    for (const c of (remoteRaw || [])) { const m = sanitizeFlashcardMeta(c); if (m) rMap.set(m.id, m); }
    const allIds = new Set([...lMap.keys(), ...rMap.keys()]);
    const merged = [];
    const toDeleteLocal = [];
    const driveDeletes = [];
    for (const id of allIds) {
      const l = lMap.get(id), r = rMap.get(id);
      const chosen = (l && r) ? (tsOf(l) >= tsOf(r) ? Object.assign({}, l) : Object.assign({}, r)) : Object.assign({}, l || r);
      const driveImageId = (r && r.driveImageId) || (l && l.driveImageId) || undefined;
      if (driveImageId) chosen.driveImageId = driveImageId;
      const delTs = Number(delFlashcards[id]) || 0;
      const orphanSub = chosen.subjectId && validSubIds && !validSubIds.has(chosen.subjectId);
      const orphanLec = chosen.lectureId && validLecIds && !validLecIds.has(chosen.lectureId);
      if (delTs > tsOf(chosen) || orphanSub || orphanLec) {
        if (l) toDeleteLocal.push(id);
        if (driveImageId) driveDeletes.push(driveImageId);
      } else {
        merged.push(chosen);
      }
    }
    return { merged, toDeleteLocal, driveDeletes };
  }

  function sanitizeNotebookMeta(nb) {
    if (!nb || typeof nb !== 'object' || !nb.lectureId) return null;
    const lectureId = String(nb.lectureId).slice(0, 80);
    const snaps = Array.isArray(nb.snapshots) ? nb.snapshots.slice(0, 40).filter(s => s && s.id).map(s => {
      const out = {
        id: String(s.id).slice(0, 80),
        pageNum: Math.max(1, parseInt(s.pageNum, 10) || 1),
        caption: String(s.caption || '').slice(0, 140),
        createdAt: Number(s.createdAt) || Date.now()
      };
      if (s.driveImageId && typeof s.driveImageId === 'string') out.driveImageId = s.driveImageId.slice(0, 160);
      return out;
    }) : [];
    const markdown = String(nb.markdown || '').slice(0, 60000);
    if (!markdown.trim() && !snaps.length) return null;
    return { lectureId, markdown, snapshots: snaps, updatedAt: Math.max(0, Number(nb.updatedAt) || 0) };
  }

  function mergeNotebookLists(localRaw, remoteRaw, delSnaps, validLecIds) {
    const lMap = new Map();
    for (const n of (localRaw || [])) { const m = sanitizeNotebookMeta(n); if (m) lMap.set(m.lectureId, m); }
    const rMap = new Map();
    for (const n of (remoteRaw || [])) { const m = sanitizeNotebookMeta(n); if (m) rMap.set(m.lectureId, m); }
    const allIds = new Set([...lMap.keys(), ...rMap.keys()]);
    const merged = [];
    const toDeleteLocal = [];
    const driveDeletes = [];
    for (const lid of allIds) {
      const l = lMap.get(lid), r = rMap.get(lid);
      if (validLecIds && !validLecIds.has(lid)) {
        if (l) toDeleteLocal.push(lid);
        for (const s of ((l && l.snapshots) || []).concat((r && r.snapshots) || [])) {
          if (s && s.driveImageId) driveDeletes.push(s.driveImageId);
        }
        continue;
      }
      const lTs = Number(l && l.updatedAt) || 0;
      const rTs = Number(r && r.updatedAt) || 0;
      const mdSrc = lTs >= rTs ? (l || r) : (r || l);
      const snapMap = new Map();
      for (const s of ((r && r.snapshots) || []).concat((l && l.snapshots) || [])) {
        if (!s || !s.id) continue;
        const prev = snapMap.get(s.id);
        if (!prev) snapMap.set(s.id, Object.assign({}, s));
        else snapMap.set(s.id, Object.assign({}, prev, s, { driveImageId: s.driveImageId || prev.driveImageId }));
      }
      const mergedSnaps = [];
      for (const s of snapMap.values()) {
        const dTs = Number(delSnaps[s.id]) || 0;
        if (dTs > (Number(s.createdAt) || 0)) {
          if (s.driveImageId) driveDeletes.push(s.driveImageId);
        } else {
          mergedSnaps.push(s);
        }
      }
      mergedSnaps.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      const md = mdSrc ? mdSrc.markdown : '';
      if (md.trim() || mergedSnaps.length) {
        merged.push({ lectureId: lid, markdown: md, snapshots: mergedSnaps.slice(0, 40), updatedAt: Math.max(lTs, rTs) || Date.now() });
      } else if (l) {
        toDeleteLocal.push(lid);
      }
    }
    return { merged, toDeleteLocal, driveDeletes };
  }

  function sanitizeVoiceNoteMeta(v) {
    if (!v || typeof v !== 'object' || !v.id || !v.lectureId) return null;
    const createdAt = Number(v.createdAt) || Date.now();
    const updatedAt = Math.max(createdAt, Number(v.updatedAt) || createdAt);
    const rec = {
      id: String(v.id).slice(0, 80),
      lectureId: String(v.lectureId).slice(0, 80),
      pageNum: Math.max(1, parseInt(v.pageNum, 10) || 1),
      title: String(v.title || 'ملاحظة صوتية').slice(0, 80),
      durationSec: Math.max(1, Math.round(Number(v.durationSec) || 1)),
      mimeType: String(v.mimeType || 'audio/webm').slice(0, 60),
      createdAt,
      updatedAt
    };
    if (v.driveFileId && typeof v.driveFileId === 'string') rec.driveFileId = v.driveFileId.slice(0, 160);
    return rec;
  }

  function mergeVoiceNoteLists(localRaw, remoteRaw, delVoices, validLecIds) {
    const lMap = new Map();
    for (const v of (localRaw || [])) { const m = sanitizeVoiceNoteMeta(v); if (m) lMap.set(m.id, m); }
    const rMap = new Map();
    for (const v of (remoteRaw || [])) { const m = sanitizeVoiceNoteMeta(v); if (m) rMap.set(m.id, m); }
    const allIds = new Set([...lMap.keys(), ...rMap.keys()]);
    const merged = [];
    const toDeleteLocal = [];
    const driveDeletes = [];
    for (const id of allIds) {
      const l = lMap.get(id), r = rMap.get(id);
      const chosen = (l && r) ? (tsOf(l) >= tsOf(r) ? Object.assign({}, l) : Object.assign({}, r)) : Object.assign({}, l || r);
      const driveFileId = (r && r.driveFileId) || (l && l.driveFileId) || undefined;
      if (driveFileId) chosen.driveFileId = driveFileId;
      const delTs = Number(delVoices[id]) || 0;
      if (delTs > tsOf(chosen) || (validLecIds && !validLecIds.has(chosen.lectureId))) {
        if (l) toDeleteLocal.push(id);
        if (driveFileId) driveDeletes.push(driveFileId);
      } else {
        merged.push(chosen);
      }
    }
    return { merged, toDeleteLocal, driveDeletes };
  }

  function sanitizeExamPlansBundle(raw, validSubIds) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [sid, p] of Object.entries(raw)) {
      if (validSubIds && !validSubIds.has(sid)) continue;
      if (!p || typeof p !== 'object' || !Array.isArray(p.tasks)) continue;
      const generatedAt = Math.max(0, Number(p.generatedAt) || 0);
      const updatedAt = Math.max(generatedAt, Number(p.updatedAt) || generatedAt);
      const tasks = p.tasks.filter(t => t && t.id && t.date).slice(0, 120).map(t => ({
        id: String(t.id).slice(0, 120),
        date: String(t.date).slice(0, 16),
        kind: t.kind === 'revision' ? 'revision' : 'lecture',
        lectureId: String(t.lectureId || '').slice(0, 80),
        title: String(t.title || '').slice(0, 160),
        tag: String(t.tag || '').slice(0, 40),
        done: !!t.done
      }));
      out[sid] = {
        subjectId: String(sid).slice(0, 80),
        examDate: String(p.examDate || '').slice(0, 16),
        generatedAt,
        updatedAt,
        tasks
      };
    }
    return out;
  }

  function mergeExamPlansBundles(localRaw, remoteRaw, validSubIds) {
    const l = sanitizeExamPlansBundle(localRaw, validSubIds);
    const r = sanitizeExamPlansBundle(remoteRaw, validSubIds);
    const out = {};
    const allSids = new Set([...Object.keys(l), ...Object.keys(r)]);
    for (const sid of allSids) {
      const a = l[sid], b = r[sid];
      if (!a) { out[sid] = b; continue; }
      if (!b) { out[sid] = a; continue; }
      out[sid] = (a.updatedAt >= b.updatedAt) ? a : b;
    }
    return out;
  }

  function sanitizeSrsBundle(raw, validLecIds) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [lid, map] of Object.entries(raw)) {
      if (validLecIds && !validLecIds.has(lid)) continue;
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      const clean = {};
      for (const [tid, rec] of Object.entries(map)) {
        if (!rec || typeof rec !== 'object') continue;
        clean[tid] = {
          box: Math.max(0, Math.min(5, Math.floor(Number(rec.box) || 0))),
          reps: Math.max(0, Math.floor(Number(rec.reps) || 0)),
          nextReviewAt: Math.max(0, Number(rec.nextReviewAt) || 0),
          lastAt: Math.max(0, Number(rec.lastAt) || 0)
        };
      }
      if (Object.keys(clean).length) out[lid] = clean;
    }
    return out;
  }

  function mergeSrsBundles(localRaw, remoteRaw, validLecIds) {
    const lSrs = sanitizeSrsBundle(localRaw, validLecIds);
    const rSrs = sanitizeSrsBundle(remoteRaw, validLecIds);
    const out = {};
    const allLids = new Set([...Object.keys(lSrs), ...Object.keys(rSrs)]);
    for (const lid of allLids) {
      const lm = lSrs[lid] || {}, rm = rSrs[lid] || {};
      const allTids = new Set([...Object.keys(lm), ...Object.keys(rm)]);
      const merged = {};
      for (const tid of allTids) {
        const a = lm[tid], b = rm[tid];
        if (a && b) merged[tid] = (a.lastAt >= b.lastAt) ? a : b;
        else merged[tid] = a || b;
      }
      if (Object.keys(merged).length) out[lid] = merged;
    }
    return out;
  }

  function sanitizeStudyBundle(raw) {
    const out = { bySubject: {}, byDay: {} };
    if (!raw || typeof raw !== 'object') return out;
    if (raw.bySubject && typeof raw.bySubject === 'object' && !Array.isArray(raw.bySubject)) {
      for (const [k, v] of Object.entries(raw.bySubject)) {
        const n = Math.round((Number(v) || 0) * 10) / 10;
        if (n > 0) out.bySubject[String(k).slice(0, 80)] = n;
      }
    }
    if (raw.byDay && typeof raw.byDay === 'object' && !Array.isArray(raw.byDay)) {
      for (const [k, v] of Object.entries(raw.byDay)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
        const n = Math.round((Number(v) || 0) * 10) / 10;
        if (n > 0) out.byDay[k] = n;
      }
    }
    return out;
  }

  function mergeStudyBundles(localRaw, remoteRaw) {
    const a = sanitizeStudyBundle(localRaw);
    const b = sanitizeStudyBundle(remoteRaw);
    const bySubject = Object.assign({}, b.bySubject);
    for (const [k, v] of Object.entries(a.bySubject)) {
      bySubject[k] = Math.max(bySubject[k] || 0, v);
    }
    const byDay = Object.assign({}, b.byDay);
    for (const [k, v] of Object.entries(a.byDay)) {
      byDay[k] = Math.max(byDay[k] || 0, v);
    }
    return { bySubject, byDay };
  }

  function computeMergedState(localSubjectsRaw, localLecturesRaw, localScheduleRaw, localTombs, remoteData) {
    const delSubjects = Object.assign({}, remoteData.deleted && remoteData.deleted.subjects);
    for (const [id, ts] of Object.entries(localTombs.subjects || {})) {
      delSubjects[id] = Math.max(Number(delSubjects[id]) || 0, Number(ts) || 0);
    }
    const delLectures = Object.assign({}, remoteData.deleted && remoteData.deleted.lectures);
    for (const [id, ts] of Object.entries(localTombs.lectures || {})) {
      delLectures[id] = Math.max(Number(delLectures[id]) || 0, Number(ts) || 0);
    }
    const delSchItems = Object.assign({}, remoteData.deleted && remoteData.deleted.scheduleItems);
    for (const [id, ts] of Object.entries(localTombs.scheduleItems || {})) {
      delSchItems[id] = Math.max(Number(delSchItems[id]) || 0, Number(ts) || 0);
    }

    const localSubMap = new Map();
    for (const s of (localSubjectsRaw || [])) { const c = sanitizeSubjectRecord(s); if (c) localSubMap.set(c.id, c); }
    const remoteSubMap = new Map();
    for (const s of (remoteData.subjects || [])) { const c = sanitizeSubjectRecord(s); if (c) remoteSubMap.set(c.id, c); }

    const allSubIds = new Set([...localSubMap.keys(), ...remoteSubMap.keys()]);
    const mergedSubjects = [];
    const subjectsToDeleteLocal = [];

    for (const id of allSubIds) {
      const l = localSubMap.get(id);
      const r = remoteSubMap.get(id);
      const chosen = (l && r) ? (tsOf(l) >= tsOf(r) ? l : r) : (l || r);
      const delTs = delSubjects[id] || 0;
      if (delTs > tsOf(chosen)) {
        if (l) subjectsToDeleteLocal.push(id);
      } else {
        mergedSubjects.push(Object.assign({}, chosen, { updatedAt: tsOf(chosen) || Date.now() }));
      }
    }
    const validSubIds = new Set(mergedSubjects.map(s => s.id));

    const localLecMap = new Map();
    for (const l of (localLecturesRaw || [])) { const c = sanitizeLectureRecord(l); if (c) localLecMap.set(c.id, c); }
    const remoteLecMap = new Map();
    for (const l of (remoteData.lectures || [])) { const c = sanitizeLectureRecord(l); if (c) remoteLecMap.set(c.id, c); }

    const allLecIds = new Set([...localLecMap.keys(), ...remoteLecMap.keys()]);
    const mergedLectures = [];
    const lecturesToDeleteLocal = [];
    const driveFilesToDelete = new Set(localTombs.driveDeletes || []);

    for (const id of allLecIds) {
      const l = localLecMap.get(id);
      const r = remoteLecMap.get(id);
      const chosen = mergeLecturePair(l, r);
      const driveFileId = chosen.driveFileId || null;
      const delTs = Math.max(delLectures[id] || 0, delSubjects[chosen.subjectId] || 0);

      if (delTs > tsOf(chosen) || !validSubIds.has(chosen.subjectId)) {
        if (l) lecturesToDeleteLocal.push(id);
        if (driveFileId) driveFilesToDelete.add(driveFileId);
      } else {
        mergedLectures.push(chosen);
      }
    }

    let mergedSchedule = null;
    if (localScheduleRaw || (remoteData && remoteData.schedule)) {
      const cleanSch = s => (app.sanitizeSchedule ? app.sanitizeSchedule(s) : s);
      const localSch = localScheduleRaw ? cleanSch(localScheduleRaw) : null;
      const remoteSch = (remoteData && remoteData.schedule && typeof remoteData.schedule === 'object')
        ? cleanSch(remoteData.schedule) : null;

      const lItemMap = new Map(((localSch && localSch.items) || []).map(x => [x.id, x]));
      const rItemMap = new Map(((remoteSch && remoteSch.items) || []).map(x => [x.id, x]));
      const allSchIds = new Set([...lItemMap.keys(), ...rItemMap.keys()]);
      const mergedSchItems = [];
      for (const sid of allSchIds) {
        const li = lItemMap.get(sid);
        const ri = rItemMap.get(sid);
        const lItTs = Number(li && li.updatedAt) || 0;
        const rItTs = Number(ri && ri.updatedAt) || 0;
        const chosen = (li && ri) ? (lItTs >= rItTs ? li : ri) : (li || ri);
        const chosenTs = (li && ri) ? Math.max(lItTs, rItTs) : (li ? lItTs : rItTs);
        const dTs = Number(delSchItems[sid]) || 0;
        if (dTs > chosenTs) continue;
        mergedSchItems.push(Object.assign({}, chosen, { updatedAt: chosenTs || 1 }));
      }

      const lSetTs = Number(localSch && localSch.settingsUpdatedAt) || 0;
      const rSetTs = Number(remoteSch && remoteSch.settingsUpdatedAt) || 0;
      const setSrc = (rSetTs > lSetTs && remoteSch)
        ? remoteSch
        : (lSetTs > 0 && localSch)
        ? localSch
        : ((schTs(remoteSch) > schTs(localSch) && remoteSch) ? remoteSch : (localSch || remoteSch));

      const maxItemTs = mergedSchItems.reduce((mx, x) => Math.max(mx, Number(x.updatedAt) || 0), 0);
      const nextUpdatedAt = Math.max(schTs(localSch), schTs(remoteSch), maxItemTs, lSetTs, rSetTs);
      mergedSchedule = cleanSch({
        version: 1,
        title: setSrc ? setSrc.title : 'الجدول الدراسي الأسبوعي',
        subtitle: setSrc ? setSrc.subtitle : '',
        days: setSrc ? setSrc.days : [0, 1, 2, 3, 4],
        timeFormat: setSrc ? setSrc.timeFormat : '12',
        items: mergedSchItems,
        updatedAt: nextUpdatedAt,
        settingsUpdatedAt: Math.max(lSetTs, rSetTs)
      });
    }

    return {
      delSubjects, delLectures, delSchItems,
      mergedSubjects, subjectsToDeleteLocal,
      mergedLectures, lecturesToDeleteLocal,
      driveFilesToDelete, mergedSchedule
    };
  }

  /* ===================================================================
     محرك المزامنة ثنائية الاتجاه (Bidirectional Sync)
     =================================================================== */
  async function syncNow({ interactive = false, silent = false } = {}) {
    if (!app || !app.state.db) return false;
    if (!user && !interactive) return false;
    if (!navigator.onLine) {
      if (!silent) app.toast('أنت غير متصل بالإنترنت — ستتم المزامنة عند عودة الاتصال.', 'warn');
      updateCloudButton();
      return false;
    }
    if (syncing) {
      resyncNeeded = true;
      return false;
    }

    const myEpoch = syncEpoch;
    const ctrl = new AbortController();
    activeSyncAbort = ctrl;
    syncing = true;
    status = 'syncing';
    statusText = 'جاري الاتصال بـ Google Drive…';
    updateCloudButton();

    const checkAlive = () => {
      if (myEpoch !== syncEpoch || ctrl.signal.aborted || !user) throw new Error('SYNC_ABORTED');
    };

    try {
      if (!hasValidToken()) {
        if (canSilentRefresh()) {
          statusText = 'جاري تجديد الجلسة تلقائياً…';
          updateCloudButton();
          try {
            await refreshAccessToken();
          } catch (e) {
            if (!interactive || e.message !== 'AUTH_REQUIRED') throw e;
            await requestToken({ interactive: true });
            if (!user) await fetchUserInfo();
          }
        } else if (!interactive) {
          status = 'needs_auth';
          statusText = 'يرجى تجديد تسجيل الدخول للمزامنة';
          updateCloudButton();
          return false;
        } else {
          await requestToken({ interactive: true });
          if (!user) await fetchUserInfo();
        }
      }
      checkAlive();

      statusText = 'جاري فحص ملفات السحابة…';
      updateCloudButton();

      const folderId = await ensureAppFolder(ctrl.signal);
      checkAlive();
      let { metaFileId, modifiedTime: remoteModTime, data: remote } = await getRemoteMeta(folderId, ctrl.signal);
      checkAlive();

      // 1) دمج مبدئي لتحديد الملفات المطلوب حذفها أو رفعها أو تنزيلها
      const initial = computeMergedState(app.state.subjects, app.state.lectures, app.state.schedule, tombstones, remote);

      // 2) حذف الملفات المحذوفة من Drive (مع الإبقاء على الفاشلة لإعادة المحاولة لاحقاً)
      const deletedDriveIds = new Set();
      for (const dfId of initial.driveFilesToDelete) {
        checkAlive();
        const ok = await deleteDriveFile(dfId, ctrl.signal);
        if (ok) deletedDriveIds.add(dfId);
      }

      // 3) رفع المحاضرات المحلية التي لم تُرفع إلى Drive بعد (مع حفظ فوري لـ driveFileId لمنع التكرار)
      let uploaded = 0, downloaded = 0;
      const uploadedIds = new Map();
      const missingDriveIds = new Set();
      const toUpload = initial.mergedLectures.filter(l => !l.driveFileId);
      for (let i = 0; i < toUpload.length; i++) {
        checkAlive();
        const lec = toUpload[i];
        const blob = await app.dbGetFile(lec.id);
        if (!blob) continue;
        statusText = `جاري رفع (${i + 1}/${toUpload.length}): ${lec.name}`;
        updateCloudButton();
        const newDriveId = await uploadPdfToDrive(folderId, lec, blob, ctrl.signal);
        checkAlive();
        lec.driveFileId = newDriveId;
        uploadedIds.set(lec.id, newDriveId);
        // حفظ فوري لـ driveFileId محلياً حتى لا يتكرر الرفع لو انقطع الاتصال بالملف التالي
        const liveLec = app.state.lectures.find(x => x.id === lec.id);
        if (liveLec) {
          liveLec.driveFileId = newDriveId;
          await app.dbPutLecture(liveLec, null);
        }
        uploaded++;
      }

      // 4) تنزيل المحاضرات الموجودة في Drive وغير الموجودة محلياً (عبر getAllKeys بدون قراءة الـ Blobs للذاكرة!)
      const localFileKeys = app.dbGetAllFileKeys
        ? new Set(await app.dbGetAllFileKeys())
        : null;
      const toDownload = [];
      for (const lec of initial.mergedLectures) {
        if (!lec.driveFileId) continue;
        const exists = localFileKeys ? localFileKeys.has(lec.id) : !!(await app.dbGetFile(lec.id));
        if (!exists) toDownload.push(lec);
      }
      for (let i = 0; i < toDownload.length; i++) {
        checkAlive();
        const lec = toDownload[i];
        statusText = `جاري تنزيل (${i + 1}/${toDownload.length}): ${lec.name}`;
        updateCloudButton();
        const blob = await downloadPdfFromDrive(lec.driveFileId, ctrl.signal);
        checkAlive();
        if (blob) {
          try {
            await app.dbPutLecture(lec, blob);
          } catch (dbErr) {
            if (dbErr && dbErr.name === 'QuotaExceededError') {
              throw new Error('مساحة التخزين في المتصفح ممتلئة. احذف بعض الملفات القديمة أو وسّع المساحة.');
            }
            throw dbErr;
          }
          downloaded++;
        } else {
          missingDriveIds.add(lec.id);
          delete lec.driveFileId;
        }
      }

      // 4-ب) مزامنة مرفقات V4/V5 الثنائية (صور البطاقات، لقطات الدفتر، والتسجيلات الصوتية)
      const se = window.StudyEngine;
      const uploadedCardImgIds = new Map();
      const uploadedSnapImgIds = new Map();
      const uploadedVoiceIds = new Map();
      const missingMediaIds = new Set();
      const delFlashcardsInit = Object.assign({}, remote.deleted && remote.deleted.flashcards);
      for (const [k, v] of Object.entries(tombstones.flashcards || {})) delFlashcardsInit[k] = Math.max(Number(delFlashcardsInit[k]) || 0, Number(v) || 0);
      const delVoicesInit = Object.assign({}, remote.deleted && remote.deleted.voiceNotes);
      for (const [k, v] of Object.entries(tombstones.voiceNotes || {})) delVoicesInit[k] = Math.max(Number(delVoicesInit[k]) || 0, Number(v) || 0);
      const delSnapsInit = Object.assign({}, remote.deleted && remote.deleted.notebookSnaps);
      for (const [k, v] of Object.entries(tombstones.notebookSnaps || {})) delSnapsInit[k] = Math.max(Number(delSnapsInit[k]) || 0, Number(v) || 0);

      if (se) {
        const initValidSubIds = new Set(initial.mergedSubjects.map(x => x.id));
        const initValidLecIds = new Set(initial.mergedLectures.map(x => x.id));
        const [localCardsInit, localNbsInit, localVoicesInit] = await Promise.all([
          se.getAllCards ? se.getAllCards() : [],
          se.getAllNotebooks ? se.getAllNotebooks() : [],
          se.getAllVoiceNotes ? se.getAllVoiceNotes() : []
        ]);
        const localCardFullMap = new Map(localCardsInit.map(c => [c.id, c]));
        const localNbFullMap = new Map(localNbsInit.map(n => [n.lectureId, n]));
        const localVoiceFullMap = new Map(localVoicesInit.map(v => [v.id, v]));

        const initFc = mergeFlashcardLists(localCardsInit, remote.flashcards, delFlashcardsInit, initValidSubIds, initValidLecIds);
        const initNb = mergeNotebookLists(localNbsInit, remote.notebooks, delSnapsInit, initValidLecIds);
        const initVc = mergeVoiceNoteLists(localVoicesInit, remote.voiceNotes, delVoicesInit, initValidLecIds);

        for (const dfId of initFc.driveDeletes.concat(initNb.driveDeletes, initVc.driveDeletes)) {
          checkAlive();
          if (await deleteDriveFile(dfId, ctrl.signal)) deletedDriveIds.add(dfId);
        }

        for (const fc of initFc.merged) {
          checkAlive();
          const loc = localCardFullMap.get(fc.id);
          if (loc && loc.imageBlob && !fc.driveImageId) {
            statusText = 'جاري رفع صور بطاقات المراجعة…';
            updateCloudButton();
            const dId = await uploadMediaToDrive(folderId, `fc_${fc.id}.jpg`, loc.imageBlob, 'fc-img', fc.id, ctrl.signal);
            checkAlive();
            fc.driveImageId = dId;
            uploadedCardImgIds.set(fc.id, dId);
            loc.driveImageId = dId;
            await se.putCardRecord(loc);
            uploaded++;
          } else if (fc.driveImageId && (!loc || !loc.imageBlob)) {
            statusText = 'جاري تنزيل صور بطاقات المراجعة…';
            updateCloudButton();
            const blob = await downloadMediaFromDrive(fc.driveImageId, 'image/jpeg', ctrl.signal);
            checkAlive();
            if (blob) {
              const rec = Object.assign({}, loc || fc, fc, { imageBlob: blob });
              await se.putCardRecord(rec);
              localCardFullMap.set(fc.id, rec);
              downloaded++;
            } else {
              missingMediaIds.add('fc:' + fc.id);
            }
          }
        }

        for (const nb of initNb.merged) {
          checkAlive();
          const locNb = localNbFullMap.get(nb.lectureId);
          const locSnapMap = new Map(((locNb && locNb.snapshots) || []).map(s => [s.id, s]));
          let nbTouched = false;
          for (const sn of (nb.snapshots || [])) {
            checkAlive();
            const locSn = locSnapMap.get(sn.id);
            if (locSn && locSn.blob && !sn.driveImageId) {
              statusText = 'جاري رفع لقطات الدفتر…';
              updateCloudButton();
              const dId = await uploadMediaToDrive(folderId, `snap_${sn.id}.jpg`, locSn.blob, 'nb-snap', sn.id, ctrl.signal);
              checkAlive();
              sn.driveImageId = dId;
              uploadedSnapImgIds.set(sn.id, dId);
              locSn.driveImageId = dId;
              nbTouched = true;
              uploaded++;
            } else if (sn.driveImageId && (!locSn || !locSn.blob)) {
              statusText = 'جاري تنزيل لقطات الدفتر…';
              updateCloudButton();
              const blob = await downloadMediaFromDrive(sn.driveImageId, 'image/jpeg', ctrl.signal);
              checkAlive();
              if (blob) {
                locSnapMap.set(sn.id, Object.assign({}, sn, { blob }));
                nbTouched = true;
                downloaded++;
              } else {
                missingMediaIds.add('snap:' + sn.id);
              }
            }
          }
          if (nbTouched) {
            const updatedNb = {
              lectureId: nb.lectureId,
              markdown: locNb ? locNb.markdown : nb.markdown,
              snapshots: Array.from(locSnapMap.values()),
              updatedAt: Math.max((locNb && locNb.updatedAt) || 0, nb.updatedAt || 0) || Date.now()
            };
            await se.putNotebookRecord(updatedNb);
            localNbFullMap.set(nb.lectureId, updatedNb);
          }
        }

        for (const vc of initVc.merged) {
          checkAlive();
          const loc = localVoiceFullMap.get(vc.id);
          if (loc && loc.blob && !vc.driveFileId) {
            statusText = `جاري رفع تسجيل صوتي: ${vc.title}`;
            updateCloudButton();
            const ext = (vc.mimeType || '').includes('mp4') ? 'm4a' : ((vc.mimeType || '').includes('ogg') ? 'ogg' : 'webm');
            const dId = await uploadMediaToDrive(folderId, `vc_${vc.id}.${ext}`, loc.blob, 'voice', vc.id, ctrl.signal);
            checkAlive();
            vc.driveFileId = dId;
            uploadedVoiceIds.set(vc.id, dId);
            loc.driveFileId = dId;
            await se.putVoiceNoteRecord(loc);
            uploaded++;
          } else if (vc.driveFileId && (!loc || !loc.blob)) {
            statusText = `جاري تنزيل تسجيل صوتي: ${vc.title}`;
            updateCloudButton();
            const blob = await downloadMediaFromDrive(vc.driveFileId, vc.mimeType || 'audio/webm', ctrl.signal);
            checkAlive();
            if (blob) {
              const rec = Object.assign({}, loc || vc, vc, { blob });
              await se.putVoiceNoteRecord(rec);
              localVoiceFullMap.set(vc.id, rec);
              downloaded++;
            } else {
              missingMediaIds.add('vc:' + vc.id);
            }
          }
        }
      }

      checkAlive();

      // 5) فحص القفل التفاؤلي وإعادة الدمج الطازج (حماية ضد أي تعديل محلي أو سحابي حصل أثناء الرفع/التنزيل)
      if ((uploaded > 0 || downloaded > 0) && metaFileId) {
        try {
          const checkMeta = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(metaFileId)}?fields=id,modifiedTime,trashed`, {}, { signal: ctrl.signal });
          if (checkMeta.ok) {
            const cm = await checkMeta.json();
            if (cm && cm.modifiedTime && cm.modifiedTime !== remoteModTime) {
              const fresh = await getRemoteMeta(folderId, ctrl.signal);
              metaFileId = fresh.metaFileId;
              remoteModTime = fresh.modifiedTime;
              remote = fresh.data;
            }
          }
        } catch (e) {}
      }
      checkAlive();

      // تطبيق أي driveFileId جديدة أو محذوفة على الحالة المحلية الحالية قبل الدمج النهائي
      const freshLocalLectures = app.state.lectures.map(l => {
        const copy = Object.assign({}, l);
        if (uploadedIds.has(copy.id)) copy.driveFileId = uploadedIds.get(copy.id);
        if (missingDriveIds.has(copy.id)) delete copy.driveFileId;
        return copy;
      });
      const finalMerge = computeMergedState(app.state.subjects, freshLocalLectures, app.state.schedule, tombstones, remote);
      for (const lec of finalMerge.mergedLectures) {
        if (uploadedIds.has(lec.id)) lec.driveFileId = uploadedIds.get(lec.id);
        if (missingDriveIds.has(lec.id)) delete lec.driveFileId;
      }

      // 6) تطبيق الحذف والدمج النهائي على IndexedDB والجدول المحلي وبيانات V4/V5
      for (const id of finalMerge.lecturesToDeleteLocal) {
        checkAlive();
        await app.dbDeleteLecture(id, true);
      }
      for (const id of finalMerge.subjectsToDeleteLocal) {
        checkAlive();
        await app.dbDeleteSubject(id, true);
      }
      if (finalMerge.mergedSchedule && app.saveSchedule) {
        app.saveSchedule(finalMerge.mergedSchedule, true, true);
      }
      const validSubIds = new Set(finalMerge.mergedSubjects.map(x => x.id));
      const validLecIds = new Set(finalMerge.mergedLectures.map(x => x.id));
      const mergedSrs = mergeSrsBundles(app.getSrsBundle ? app.getSrsBundle() : {}, remote.srs, validLecIds);
      const mergedStudy = mergeStudyBundles(app.getStudyBundle ? app.getStudyBundle() : {}, remote.studyStats);
      if (app.applySyncedSrsBundle) app.applySyncedSrsBundle(mergedSrs);
      if (app.applySyncedStudyBundle) app.applySyncedStudyBundle(mergedStudy);
      if (finalMerge.mergedSubjects.length) {
        checkAlive();
        await app.dbPutSubjects(finalMerge.mergedSubjects);
      }
      for (const lec of finalMerge.mergedLectures) {
        checkAlive();
        await app.dbPutLecture(lec, null);
      }

      const delFlashcardsFinal = Object.assign({}, remote.deleted && remote.deleted.flashcards);
      for (const [k, v] of Object.entries(tombstones.flashcards || {})) delFlashcardsFinal[k] = Math.max(Number(delFlashcardsFinal[k]) || 0, Number(v) || 0);
      const delVoicesFinal = Object.assign({}, remote.deleted && remote.deleted.voiceNotes);
      for (const [k, v] of Object.entries(tombstones.voiceNotes || {})) delVoicesFinal[k] = Math.max(Number(delVoicesFinal[k]) || 0, Number(v) || 0);
      const delSnapsFinal = Object.assign({}, remote.deleted && remote.deleted.notebookSnaps);
      for (const [k, v] of Object.entries(tombstones.notebookSnaps || {})) delSnapsFinal[k] = Math.max(Number(delSnapsFinal[k]) || 0, Number(v) || 0);
      const delGlossFinal = Object.assign({}, remote.deleted && remote.deleted.glossary);
      for (const [k, v] of Object.entries(tombstones.glossary || {})) delGlossFinal[k] = Math.max(Number(delGlossFinal[k]) || 0, Number(v) || 0);

      let finalFcMeta = [], finalNbMeta = [], finalVcMeta = [], mergedExamPlans = {}, finalGlossMeta = [];
      if (se) {
        const [freshCards, freshNbs, freshVoices] = await Promise.all([
          se.getAllCards ? se.getAllCards() : [],
          se.getAllNotebooks ? se.getAllNotebooks() : [],
          se.getAllVoiceNotes ? se.getAllVoiceNotes() : []
        ]);
        const freshCardMap = new Map(freshCards.map(c => [c.id, c]));
        const freshNbMap = new Map(freshNbs.map(n => [n.lectureId, n]));
        const freshVoiceMap = new Map(freshVoices.map(v => [v.id, v]));

        const finalFc = mergeFlashcardLists(freshCards, remote.flashcards, delFlashcardsFinal, validSubIds, validLecIds);
        for (const id of finalFc.toDeleteLocal) await se.deleteCard(id, true);
        for (const fc of finalFc.merged) {
          if (uploadedCardImgIds.has(fc.id)) fc.driveImageId = uploadedCardImgIds.get(fc.id);
          if (missingMediaIds.has('fc:' + fc.id)) delete fc.driveImageId;
          const loc = freshCardMap.get(fc.id);
          const fullRec = Object.assign({}, fc);
          if (loc && loc.imageBlob) fullRec.imageBlob = loc.imageBlob;
          await se.putCardRecord(fullRec);
        }
        finalFcMeta = finalFc.merged;

        const finalNb = mergeNotebookLists(freshNbs, remote.notebooks, delSnapsFinal, validLecIds);
        for (const lid of finalNb.toDeleteLocal) await se.deleteNotebookRecord(lid);
        for (const nb of finalNb.merged) {
          const locNb = freshNbMap.get(nb.lectureId);
          const locSnMap = new Map(((locNb && locNb.snapshots) || []).map(s => [s.id, s]));
          const fullSnaps = (nb.snapshots || []).map(sn => {
            if (uploadedSnapImgIds.has(sn.id)) sn.driveImageId = uploadedSnapImgIds.get(sn.id);
            if (missingMediaIds.has('snap:' + sn.id)) delete sn.driveImageId;
            const locSn = locSnMap.get(sn.id);
            return locSn && locSn.blob ? Object.assign({}, sn, { blob: locSn.blob }) : Object.assign({}, sn);
          });
          await se.putNotebookRecord({ lectureId: nb.lectureId, markdown: nb.markdown, snapshots: fullSnaps, updatedAt: nb.updatedAt });
        }
        finalNbMeta = finalNb.merged;

        const finalVc = mergeVoiceNoteLists(freshVoices, remote.voiceNotes, delVoicesFinal, validLecIds);
        for (const id of finalVc.toDeleteLocal) await se.deleteVoiceNote(id, true);
        for (const vc of finalVc.merged) {
          if (uploadedVoiceIds.has(vc.id)) vc.driveFileId = uploadedVoiceIds.get(vc.id);
          if (missingMediaIds.has('vc:' + vc.id)) delete vc.driveFileId;
          const loc = freshVoiceMap.get(vc.id);
          const fullRec = Object.assign({}, vc);
          if (loc && loc.blob) fullRec.blob = loc.blob;
          await se.putVoiceNoteRecord(fullRec);
        }
        finalVcMeta = finalVc.merged;

        mergedExamPlans = mergeExamPlansBundles(se.getExamPlansBundle ? se.getExamPlansBundle() : {}, remote.examPlans, validSubIds);
        if (se.applySyncedExamPlansBundle) se.applySyncedExamPlansBundle(mergedExamPlans);
      }
      if (window.V6Features) {
        finalGlossMeta = mergeGlossaryLists(window.V6Features.getGlossary ? window.V6Features.getGlossary() : [], remote.glossary, delGlossFinal, validSubIds);
        if (window.V6Features.applySyncedGlossary) window.V6Features.applySyncedGlossary(finalGlossMeta);
      }

      // 7) رفع الفهرس فقط إذا تغيّر شيء فعلياً مقارنة بالسحابة (يمنع حلقة الـ Ping-Pong تماماً)
      const cleanedDeleted = {
        subjects: pruneOldTombstones(finalMerge.delSubjects),
        lectures: pruneOldTombstones(finalMerge.delLectures),
        scheduleItems: pruneOldTombstones(finalMerge.delSchItems),
        flashcards: pruneOldTombstones(delFlashcardsFinal),
        voiceNotes: pruneOldTombstones(delVoicesFinal),
        notebookSnaps: pruneOldTombstones(delSnapsFinal),
        glossary: pruneOldTombstones(delGlossFinal)
      };
      const includeSchedule = !!(finalMerge.mergedSchedule && (
        finalMerge.mergedSchedule.items.length > 0 ||
        schTs(finalMerge.mergedSchedule) > 0 ||
        Object.keys(cleanedDeleted.scheduleItems).length > 0
      ));
      const nextPayload = {
        version: 2,
        updatedAt: Date.now(),
        subjects: finalMerge.mergedSubjects,
        lectures: finalMerge.mergedLectures,
        deleted: cleanedDeleted
      };
      if (includeSchedule) nextPayload.schedule = finalMerge.mergedSchedule;
      if (Object.keys(mergedSrs).length) nextPayload.srs = mergedSrs;
      if (Object.keys(mergedStudy.bySubject).length || Object.keys(mergedStudy.byDay).length) nextPayload.studyStats = mergedStudy;
      if (finalFcMeta.length) nextPayload.flashcards = finalFcMeta;
      if (finalNbMeta.length) nextPayload.notebooks = finalNbMeta;
      if (finalVcMeta.length) nextPayload.voiceNotes = finalVcMeta;
      if (Object.keys(mergedExamPlans).length) nextPayload.examPlans = mergedExamPlans;
      if (finalGlossMeta.length) nextPayload.glossary = finalGlossMeta;

      const remoteNorm = {
        subjects: (remote.subjects || []).map(sanitizeSubjectRecord).filter(Boolean),
        lectures: (remote.lectures || []).map(sanitizeLectureRecord).filter(Boolean),
        deleted: {
          subjects: pruneOldTombstones(remote.deleted && remote.deleted.subjects),
          lectures: pruneOldTombstones(remote.deleted && remote.deleted.lectures),
          scheduleItems: pruneOldTombstones(remote.deleted && remote.deleted.scheduleItems),
          flashcards: pruneOldTombstones(remote.deleted && remote.deleted.flashcards),
          voiceNotes: pruneOldTombstones(remote.deleted && remote.deleted.voiceNotes),
          notebookSnaps: pruneOldTombstones(remote.deleted && remote.deleted.notebookSnaps),
          glossary: pruneOldTombstones(remote.deleted && remote.deleted.glossary)
        },
        schedule: (remote.schedule && app.sanitizeSchedule) ? app.sanitizeSchedule(remote.schedule) : (remote.schedule || null),
        srs: sanitizeSrsBundle(remote.srs, null),
        studyStats: sanitizeStudyBundle(remote.studyStats),
        flashcards: (remote.flashcards || []).map(sanitizeFlashcardMeta).filter(Boolean),
        notebooks: (remote.notebooks || []).map(sanitizeNotebookMeta).filter(Boolean),
        voiceNotes: (remote.voiceNotes || []).map(sanitizeVoiceNoteMeta).filter(Boolean),
        examPlans: sanitizeExamPlansBundle(remote.examPlans, null),
        glossary: (remote.glossary || []).map(sanitizeGlossaryMeta).filter(Boolean)
      };
      const needsRemoteWrite = !metaFileId || uploaded > 0 || missingDriveIds.size > 0 || missingMediaIds.size > 0 ||
        canonicalComparable(nextPayload) !== canonicalComparable(remoteNorm);

      let savedMeta = { id: metaFileId, modifiedTime: remoteModTime };
      if (needsRemoteWrite) {
        statusText = 'جاري حفظ الفهرس السحابي…';
        updateCloudButton();
        savedMeta = await saveRemoteMeta(folderId, metaFileId, nextPayload, ctrl.signal);
        checkAlive();
      }

      // الحفاظ على أي driveDeletes فشلت أو أضيفت أثناء المزامنة
      const remainingDriveDeletes = (tombstones.driveDeletes || []).filter(dfId => !deletedDriveIds.has(dfId));
      tombstones = {
        subjects: Object.assign({}, cleanedDeleted.subjects, tombstones.subjects),
        lectures: Object.assign({}, cleanedDeleted.lectures, tombstones.lectures),
        scheduleItems: Object.assign({}, cleanedDeleted.scheduleItems, tombstones.scheduleItems),
        flashcards: Object.assign({}, cleanedDeleted.flashcards, tombstones.flashcards),
        voiceNotes: Object.assign({}, cleanedDeleted.voiceNotes, tombstones.voiceNotes),
        notebookSnaps: Object.assign({}, cleanedDeleted.notebookSnaps, tombstones.notebookSnaps),
        glossary: Object.assign({}, cleanedDeleted.glossary, tombstones.glossary),
        driveDeletes: Array.from(new Set(remainingDriveDeletes))
      };
      tombstones.subjects = pruneOldTombstones(tombstones.subjects);
      tombstones.lectures = pruneOldTombstones(tombstones.lectures);
      tombstones.scheduleItems = pruneOldTombstones(tombstones.scheduleItems);
      tombstones.flashcards = pruneOldTombstones(tombstones.flashcards);
      tombstones.voiceNotes = pruneOldTombstones(tombstones.voiceNotes);
      tombstones.notebookSnaps = pruneOldTombstones(tombstones.notebookSnaps);
      tombstones.glossary = pruneOldTombstones(tombstones.glossary);
      saveJSON(LS_TOMBS, tombstones);

      syncState.metaFileId = savedMeta.id || metaFileId;
      if (savedMeta.modifiedTime) syncState.remoteMetaModifiedTime = savedMeta.modifiedTime;
      syncState.lastSyncAt = Date.now();
      syncState.pending = resyncNeeded;
      saveJSON(LS_META, syncState);

      await app.loadAll();
      if (app.state.route.name === 'subject' && !app.state.subjects.some(s => s.id === app.state.route.id)) {
        app.state.route = { name: 'home' };
      }
      app.renderAll();
      app.refreshEstimate();

      status = resyncNeeded ? 'pending' : 'synced';
      statusText = 'تمت المزامنة بنجاح ✔';
      updateCloudButton();

      if (!silent) {
        const parts = [];
        if (uploaded) parts.push(`رُفع ${uploaded}`);
        if (downloaded) parts.push(`نُزّل ${downloaded}`);
        const detail = parts.length ? ` (${parts.join(' • ')})` : '';
        app.toast('تمت المزامنة مع Google Drive بنجاح ✔' + detail, 'success', 4500);
      }
      return true;
    } catch (err) {
      if (err && err.message === 'SYNC_ABORTED') return false;
      console.error('DriveSync error:', err);
      if (err && err.message === 'AUTH_REQUIRED') {
        status = 'needs_auth';
        statusText = 'انتهت جلسة الدخول — اضغط مزامنة للتجديد';
      } else {
        status = 'error';
        statusText = (err && err.message) ? err.message : 'فشلت المزامنة.';
        if (!silent) app.toast('تعذّرت المزامنة: ' + statusText, 'error', 6500);
      }
      updateCloudButton();
      return false;
    } finally {
      if (activeSyncAbort === ctrl) activeSyncAbort = null;
      syncing = false;
      updateCloudButton();
      if (resyncNeeded && user && myEpoch === syncEpoch) {
        resyncNeeded = false;
        scheduleSync(1200);
      } else {
        resyncNeeded = false;
      }
    }
  }

  /* ===================================================================
     تنزيل ملف محاضرة عند الطلب (إذا لم يُحمّل بعد)
     =================================================================== */
  async function ensureFile(lectureId) {
    if (!app) return null;
    const lec = app.state.lectures.find(x => x.id === lectureId);
    if (!lec || !lec.driveFileId) return null;
    if (!navigator.onLine) {
      app.toast('هذه المحاضرة لم تُحمّل محلياً بعد وتحتاج للإنترنت لفتحها أول مرة.', 'warn', 5000);
      return null;
    }
    try {
      if (!hasValidToken()) await requestToken({ interactive: true });
      app.toast('جاري تحميل المحاضرة من Google Drive…', 'info', 2500);
      const blob = await downloadPdfFromDrive(lec.driveFileId, null);
      if (blob) await app.dbPutLecture(lec, blob);
      return blob;
    } catch (e) {
      app.toast('تعذّر تحميل المحاضرة من السحابة: ' + (e.message || ''), 'error');
      return null;
    }
  }

  /* ===================================================================
     إشعارات التغيير التلقائية من index.html
     =================================================================== */
  function notifyChange(delayMs = 2500) {
    if (!user) return;
    syncState.pending = true;
    saveJSON(LS_META, syncState);
    if (syncing) {
      resyncNeeded = true;
      return;
    }
    status = 'pending';
    updateCloudButton();
    scheduleSync(delayMs);
  }

  function notifyDelete(kind, id, extra) {
    const now = Date.now();
    if (kind === 'subject') {
      tombstones.subjects[id] = now;
      if (Array.isArray(extra)) {
        extra.forEach(item => {
          const lid = typeof item === 'string' ? item : item.id;
          tombstones.lectures[lid] = now;
          if (item && item.driveFileId) tombstones.driveDeletes.push(item.driveFileId);
        });
      }
    } else if (kind === 'lecture') {
      tombstones.lectures[id] = now;
      if (extra) tombstones.driveDeletes.push(extra);
    } else if (kind === 'scheduleItems') {
      if (!tombstones.scheduleItems) tombstones.scheduleItems = {};
      const ids = Array.isArray(id) ? id : [id];
      ids.forEach(sid => { if (sid) tombstones.scheduleItems[sid] = now; });
    } else if (kind === 'flashcard') {
      if (!tombstones.flashcards) tombstones.flashcards = {};
      if (id) tombstones.flashcards[id] = now;
      if (extra) tombstones.driveDeletes.push(extra);
    } else if (kind === 'voiceNote') {
      if (!tombstones.voiceNotes) tombstones.voiceNotes = {};
      if (id) tombstones.voiceNotes[id] = now;
      if (extra) tombstones.driveDeletes.push(extra);
    } else if (kind === 'notebookSnap') {
      if (!tombstones.notebookSnaps) tombstones.notebookSnaps = {};
      if (id) tombstones.notebookSnaps[id] = now;
      if (extra) tombstones.driveDeletes.push(extra);
    } else if (kind === 'glossary') {
      if (!tombstones.glossary) tombstones.glossary = {};
      if (id) tombstones.glossary[id] = now;
    } else if (kind === 'driveFile') {
      if (extra) tombstones.driveDeletes.push(extra);
    }
    saveJSON(LS_TOMBS, tombstones);
    notifyChange();
  }

  function scheduleSync(delayMs = 2500) {
    if (!user || !navigator.onLine) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (!user || !navigator.onLine) return;
      if (hasValidToken() || canSilentRefresh()) {
        syncNow({ interactive: false, silent: true });
      } else {
        status = 'needs_auth';
        updateCloudButton();
      }
    }, delayMs);
  }

  /* ===================================================================
     تسجيل الدخول والخروج ونافذة الحساب (Neo-Brutalism Modal)
     =================================================================== */
  async function signIn() {
    if (!isConfigured()) {
      app.toast('أضف Google Client ID داخل ملف js/drive-config.js أولاً.', 'error', 7000);
      return;
    }
    if (!navigator.onLine) {
      app.toast('تحتاج اتصالاً بالإنترنت لتسجيل الدخول.', 'warn');
      return;
    }
    try {
      await requestToken({ interactive: true, forceSelect: !user });
      if (!user) await fetchUserInfo();
      app.closeModal();
      app.toast(`أهلاً ${user.name}! جاري مزامنة محاضراتك…`, 'success', 3500);
      await syncNow({ interactive: true, silent: false });
    } catch (e) {
      app.toast(e.message || 'تعذّر تسجيل الدخول.', 'error', 6000);
    }
  }

  async function signOut(wipeLocal) {
    // إبطال وإلغاء أي مزامنة جارية فوراً لمنع إعادة كتابة البيانات بعد المسح
    syncEpoch++;
    resyncNeeded = false;
    clearTimeout(debounceTimer);
    if (activeSyncAbort) {
      try { activeSyncAbort.abort(); } catch (e) {}
      activeSyncAbort = null;
    }
    syncing = false;
    folderVerifiedFor = null;

    const tok = accessToken;
    const oldSealed = sealedToken;
    clearSessionToken();
    clearSealedToken();
    user = null;
    syncState = { lastSyncAt: 0, folderId: null, folderEmail: null, metaFileId: null, remoteMetaModifiedTime: null, pending: false };
    tombstones = { subjects: {}, lectures: {}, scheduleItems: {}, flashcards: {}, voiceNotes: {}, notebookSnaps: {}, glossary: {}, driveDeletes: [] };
    saveJSON(LS_USER, null);
    saveJSON(LS_META, null);
    saveJSON(LS_TOMBS, null);
    status = 'idle';
    statusText = '';

    try {
      if (oldSealed && hasWorker() && navigator.onLine) {
        fetch(workerUrl() + '/auth/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sealed_token: oldSealed })
        }).catch(() => {});
      } else if (tok && window.google && window.google.accounts && window.google.accounts.oauth2) {
        window.google.accounts.oauth2.revoke(tok, () => {});
      }
    } catch (e) {}

    if (wipeLocal && app && app.state.db) {
      const storeNames = ['subjects', 'lectures', 'files'];
      ['thumbnails', 'search_index', 'flashcards', 'voice_notes', 'notebooks'].forEach(sn => {
        if (app.state.db.objectStoreNames.contains(sn)) storeNames.push(sn);
      });
      const tx = app.state.db.transaction(storeNames, 'readwrite');
      storeNames.forEach(sn => tx.objectStore(sn).clear());
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      if (app.defaultSchedule && app.saveSchedule) {
        app.saveSchedule(app.defaultSchedule(), true, true);
      }
      try {
        if (app.SCH_KEY) localStorage.removeItem(app.SCH_KEY);
        localStorage.removeItem('pdf-exam-plans-v1');
      } catch (e) {}
      if (app.applySyncedSrsBundle) app.applySyncedSrsBundle({});
      if (app.applySyncedStudyBundle) app.applySyncedStudyBundle({ bySubject: {}, byDay: {} });
      await app.loadAll();
      app.state.route = { name: 'home' };
      app.renderAll();
      app.refreshEstimate();
    }

    app.closeModal();
    updateCloudButton();
    app.toast(wipeLocal ? 'تم تسجيل الخروج ومسح البيانات المحلية من هذا الجهاز.' : 'تم تسجيل الخروج بنجاح (بقيت ملفاتك محفوظة على هذا الجهاز).', 'info', 4500);
  }

  function openPanel() {
    if (!app) return;
    if (!isConfigured()) {
      app.openModal({
        cls: 'modal-sm',
        html: `
          <div class="modal-head" style="background:var(--coral)">
            ${app.ic('settings')}<h2>إعداد Google Drive مطلوب</h2>
            <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
          </div>
          <div class="modal-body">
            <div class="cloud-note">
              لتفعيل تسجيل الدخول والمزامنة بين الأجهزة، افتح الملف <span class="mono">js/drive-config.js</span> وضع قيمة <span class="mono">CLIENT_ID</span> الخاصة بمشروعك في Google Cloud Console.
            </div>
            <div class="modal-foot"><button type="button" class="btn btn-lg btn-yellow grow" data-close>فهمت</button></div>
          </div>`
      });
      return;
    }

    if (!user) {
      const m = app.openModal({
        cls: 'modal-sm',
        html: `
          <div class="modal-head" style="background:var(--mint)">
            ${app.ic('cloud')}<h2>المزامنة عبر Google Drive</h2>
            <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
          </div>
          <div class="modal-body">
            <p style="font-weight:800">اربط حسابك الجامعي أو الشخصي في Google لتبقى محاضراتك وملاحظاتك وجدولك الدراسي متزامنة تلقائياً بين الموبايل واللابتوب.</p>
            <div class="cloud-note">
              • تُحفظ ملفاتك داخل <b>Google Drive الخاص بك</b> (15 GB مجاناً).<br>
              • صلاحية آمنة (<span class="mono">drive.file</span>): التطبيق يرى فقط المجلد الذي ينشئه ولا يمكنه الاطلاع على أي ملفات أخرى بحسابك.<br>
              • تبقى كل المحاضرات محفوظة محلياً للعمل بدون إنترنت.${hasWorker() ? '<br>• <b>جلسة دائمة:</b> تتجدد تلقائياً بالخلفية دون الحاجة لإعادة الدخول.' : ''}
            </div>
            <div class="modal-foot">
              <button type="button" class="btn btn-lg btn-yellow grow" id="btnGoogleSignIn">${app.ic('log-in')} تسجيل الدخول بحساب Google</button>
              <a class="btn btn-sm btn-block" href="./privacy.html" target="_blank" rel="noopener">${app.ic('shield-check')} الاطلاع على سياسة الخصوصية</a>
            </div>
          </div>`
      });
      m.querySelector('#btnGoogleSignIn').addEventListener('click', signIn);
      return;
    }

    const lastStr = syncState.lastSyncAt
      ? new Date(syncState.lastSyncAt).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })
      : 'لم تتم بعد';
    const syncedCount = app.state.lectures.filter(l => l.driveFileId).length;
    const initial = (user.name || user.email || 'U').trim().charAt(0).toUpperCase();
    const pic = safeAvatarUrl(user.picture);
    const sessionType = canSilentRefresh()
      ? 'دائمة (تجديد تلقائي ✔)'
      : hasWorker()
      ? 'تحتاج تفعيل الجلسة الدائمة'
      : 'مؤقتة (ساعة واحدة)';

    const m = app.openModal({
      cls: 'modal-sm',
      html: `
        <div class="modal-head" style="background:var(--yellow)">
          ${app.ic('cloud')}<h2>حسابك والمزامنة السحابية</h2>
          <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
        </div>
        <div class="modal-body">
          <div class="cloud-profile">
            <div class="av-lg" id="cloudProfileAv">${pic ? `<img src="${app.esc(pic)}" alt="" referrerpolicy="no-referrer">` : app.esc(initial)}</div>
            <div class="meta">
              <div class="nm">${app.esc(user.name)}</div>
              <div class="em">${app.esc(user.email)}</div>
            </div>
          </div>
          <div class="cloud-stat">
            <div class="line"><span>الحالة</span><span id="cloudLiveStatus" class="badge">${app.esc(defaultStatusLabel())}</span></div>
            <div class="line"><span>الجلسة</span><span class="badge">${app.esc(sessionType)}</span></div>
            <div class="line"><span>آخر مزامنة</span><span class="mono badge">${app.esc(lastStr)}</span></div>
            <div class="line"><span>المحاضرات بالسحابة</span><span class="mono badge">${syncedCount}/${app.state.lectures.length}</span></div>
            <div class="line"><span>بطاقات الاستذكار</span><span class="mono badge">${(app.state.cardsCache || []).length} بطاقة متزامنة</span></div>
            <div class="line"><span>الدفاتر والصوتيات والخطط</span><span class="badge">متزامنة تلقائياً ✔</span></div>
            <div class="line"><span>الجدول الدراسي</span><span class="badge">${(() => { const n = (app.state.schedule && Array.isArray(app.state.schedule.items)) ? app.state.schedule.items.length : 0; return n ? `<span class="mono">${n}</span> حصة متزامنة` : 'متزامن (فارغ)'; })()}</span></div>
          </div>
          <button type="button" class="btn btn-lg btn-mint btn-block" id="btnSyncNow" ${syncing ? 'disabled' : ''}>
            ${app.ic('refresh-cw')} ${status === 'needs_auth' ? 'تجديد الجلسة ومزامنة الآن' : 'مزامنة الآن'}
          </button>
          ${hasWorker() && !sealedToken ? `<button type="button" class="btn btn-sm btn-yellow btn-block" id="btnUpgradePermanent">${app.ic('shield-check')} تفعيل الدخول الدائم (مرة واحدة فقط)</button>` : ''}
          <div class="modal-foot">
            <button type="button" class="btn btn-sm grow" id="btnSignOutKeep">${app.ic('log-out')} خروج (إبقاء ملفاتي هنا)</button>
            <button type="button" class="btn btn-sm btn-coral grow" id="btnSignOutWipe">${app.ic('trash-2')} خروج ومسح الجهاز</button>
          </div>
        </div>`
    });

    const profImg = m.querySelector('#cloudProfileAv img');
    if (profImg) {
      profImg.addEventListener('error', () => {
        const box = m.querySelector('#cloudProfileAv');
        if (box) box.textContent = initial;
      }, { once: true });
    }

    m.querySelector('#btnSyncNow').addEventListener('click', async () => {
      await syncNow({ interactive: true, silent: false });
    });
    const upgBtn = m.querySelector('#btnUpgradePermanent');
    if (upgBtn) {
      upgBtn.addEventListener('click', async () => {
        app.closeModal();
        try {
          await openWorkerAuth({ forceSelect: false });
          app.toast('تم تفعيل الجلسة الدائمة بنجاح ✔', 'success', 3500);
          await syncNow({ interactive: false, silent: true });
        } catch (e) {
          app.toast(e.message || 'تعذّر تفعيل الجلسة الدائمة.', 'error', 6000);
        }
      });
    }
    m.querySelector('#btnSignOutKeep').addEventListener('click', () => signOut(false));
    m.querySelector('#btnSignOutWipe').addEventListener('click', async () => {
      const ok = await app.confirmDialog({
        title: 'تسجيل الخروج ومسح البيانات المحلية؟',
        message: 'ستُحذف المحاضرات من هذا المتصفح فقط (مفيد لأجهزة المختبر المشتركة)، بينما تبقى نسخك محفوظة في Google Drive.',
        confirmText: 'نعم، اخرج وامسح من الجهاز'
      });
      if (ok) await signOut(true);
    });
  }

  /* ===================================================================
     التهيئة
     =================================================================== */
  function init() {
    if (initialized) return;
    app = window.__PDF_APP__;
    if (!app) return;
    initialized = true;
    injectStyles();
    loadSessionToken();

    let loggedInViaHash = false;
    const hashRes = consumeAuthHash();
    if (hashRes && hashRes.ok && user) {
      loggedInViaHash = true;
      app.toast(`أهلاً ${user.name}! تم تفعيل المزامنة الدائمة ✔`, 'success', 4000);
      status = 'synced';
    } else if (hashRes && !hashRes.ok) {
      app.toast('تعذّر إكمال تسجيل الدخول: ' + (hashRes.error || ''), 'error', 6000);
    }

    if (user && !loggedInViaHash) {
      status = (hasValidToken() || canSilentRefresh())
        ? (syncState.pending ? 'pending' : 'synced')
        : 'needs_auth';
    }
    updateCloudButton();

    window.addEventListener('online', () => {
      if (user && (hasValidToken() || canSilentRefresh())) syncNow({ interactive: false, silent: true });
      else updateCloudButton();
    });
    window.addEventListener('offline', updateCloudButton);

    // مزامنة حالة الحساب والتوكنات بين التبويبات المفتوحة
    window.addEventListener('storage', e => {
      if (e.key === LS_USER) {
        user = loadJSON(LS_USER, null);
        if (!user) {
          syncEpoch++;
          clearSessionToken();
          sealedToken = null;
          folderVerifiedFor = null;
          status = 'idle';
          statusText = '';
        }
        updateCloudButton();
      } else if (e.key === LS_SEALED) {
        sealedToken = loadRaw(LS_SEALED);
      } else if (e.key === LS_META) {
        syncState = loadJSON(LS_META, syncState);
        updateCloudButton();
      } else if (e.key === LS_TOMBS) {
        tombstones = loadJSON(LS_TOMBS, tombstones);
      }
    });

    async function quickCheckRemoteUpdates() {
      if (!user || !navigator.onLine || document.hidden || syncing) return;
      if (!hasValidToken() && !canSilentRefresh()) return;
      const now = Date.now();
      if (now - lastQuickCheckAt < 10000) return;
      lastQuickCheckAt = now;

      if (syncState.pending) {
        syncNow({ interactive: false, silent: true });
        return;
      }
      try {
        let remoteMod = null;
        if (syncState.metaFileId && syncState.folderEmail === user.email) {
          const r = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(syncState.metaFileId)}?fields=id,modifiedTime,trashed`);
          if (r.ok) {
            const d = await r.json();
            if (d && d.id && !d.trashed) remoteMod = d.modifiedTime || null;
            else { syncState.metaFileId = null; saveJSON(LS_META, syncState); }
          } else if (r.status === 404) {
            syncState.metaFileId = null;
            saveJSON(LS_META, syncState);
          }
        }
        if (!remoteMod) {
          const folderId = await ensureAppFolder(null);
          const fname = (window.DRIVE_CONFIG && window.DRIVE_CONFIG.META_FILENAME) || 'library-meta.json';
          const q = `'${escapeDriveQ(folderId)}' in parents and name='${escapeDriveQ(fname)}' and trashed=false`;
          const lr = await driveFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20asc&fields=files(id,modifiedTime)&spaces=drive&pageSize=5`);
          if (lr.ok) {
            const lj = await lr.json();
            const f0 = lj.files && lj.files[0];
            if (f0) {
              syncState.metaFileId = f0.id;
              remoteMod = f0.modifiedTime || null;
              saveJSON(LS_META, syncState);
            }
          }
        }
        if (remoteMod && remoteMod !== syncState.remoteMetaModifiedTime) {
          syncNow({ interactive: false, silent: true });
        }
      } catch (e) {
        // فحص خلفي صامت — لا نزعج المستخدم
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !user || !navigator.onLine) return;
      if (syncState.pending || (canSilentRefresh() && !hasValidToken())) {
        syncNow({ interactive: false, silent: true });
      } else {
        quickCheckRemoteUpdates();
      }
    });

    window.addEventListener('focus', () => {
      if (user && navigator.onLine) quickCheckRemoteUpdates();
    });

    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!document.hidden && user && navigator.onLine) quickCheckRemoteUpdates();
    }, 60000);

    if (loggedInViaHash) {
      setTimeout(() => syncNow({ interactive: false, silent: false }), 400);
    } else if (user && navigator.onLine && (hasValidToken() || canSilentRefresh())) {
      setTimeout(() => syncNow({ interactive: false, silent: true }), 800);
    }
  }

  window.DriveSync = {
    init,
    openPanel,
    syncNow,
    notifyChange,
    notifyDelete,
    ensureFile,
    isSyncing: () => syncing,
    getStatus: () => ({
      user,
      status,
      statusText,
      syncState,
      syncing,
      canSilentRefresh: canSilentRefresh(),
      hasWorker: hasWorker(),
      label: defaultStatusLabel()
    })
  };
})();
