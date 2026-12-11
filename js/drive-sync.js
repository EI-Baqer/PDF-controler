/* =====================================================================
   محرك تسجيل الدخول والمزامنة السحابية عبر Google Drive
   - يعمل بأسلوب Offline-First فوق IndexedDB
   - مزامنة ذكية بالاتجاهين مع حفظ سجلات الحذف (Tombstones)
   - رفع ملفات الـ PDF بأسلوب Resumable Upload لدعم الأحجام الكبيرة
   ===================================================================== */
(() => {
  'use strict';

  const LS_USER = 'pdf-drive-user-v1';
  const LS_META = 'pdf-drive-sync-state-v1';
  const LS_TOMBS = 'pdf-drive-tombstones-v1';
  const SS_TOK = 'pdf-drive-token-v1';

  const DRIVE_API = 'https://www.googleapis.com/drive/v3';
  const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const GIS_URL = 'https://accounts.google.com/gsi/client';

  let app = null;
  let initialized = false;
  let tokenClient = null;
  let gisLoading = null;
  let accessToken = null;
  let tokenExpiresAt = 0;

  let user = loadJSON(LS_USER, null);
  let syncState = loadJSON(LS_META, { lastSyncAt: 0, folderId: null, folderEmail: null, pending: false });
  let tombstones = loadJSON(LS_TOMBS, { subjects: {}, lectures: {}, driveDeletes: [] });

  let status = 'idle'; // idle | syncing | synced | pending | needs_auth | error
  let statusText = '';
  let syncing = false;
  let resyncNeeded = false;
  let debounceTimer = null;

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
      const raw = localStorage.getItem(SS_TOK);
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
    tokenExpiresAt = Date.now() + Math.max(60, (Number(expiresInSec) || 3500) - 90) * 1000;
    try {
      localStorage.setItem(SS_TOK, JSON.stringify({ token: accessToken, expiresAt: tokenExpiresAt }));
    } catch (e) {}
  }
  function clearSessionToken() {
    accessToken = null;
    tokenExpiresAt = 0;
    try { localStorage.removeItem(SS_TOK); } catch (e) {}
  }
  function hasValidToken() {
    return !!accessToken && Date.now() < tokenExpiresAt;
  }
  function isConfigured() {
    const c = window.DRIVE_CONFIG;
    return !!(c && c.CLIENT_ID && !c.CLIENT_ID.includes('PASTE_YOUR_GOOGLE_CLIENT_ID'));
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
      .cloud-btn .av{width:24px;height:24px;border:2px solid #000;object-fit:cover;background:#fff;flex:none}
      .cloud-btn .dot{width:10px;height:10px;border:2px solid #000;background:var(--mint);position:absolute;top:-4px;inset-inline-start:-4px}
      .cloud-btn.st-syncing .dot{background:var(--yellow);animation:cblink .6s steps(2,end) infinite}
      .cloud-btn.st-needs_auth .dot,.cloud-btn.st-error .dot{background:var(--coral)}
      .cloud-btn.st-pending .dot{background:var(--purple)}
      @keyframes cblink{50%{opacity:.25}}
      .cloud-profile{display:flex;align-items:center;gap:.8rem;background:var(--bg);border:3px solid #000;box-shadow:4px 4px 0 #000;padding:.8rem}
      .cloud-profile .av-lg{width:54px;height:54px;border:3px solid #000;background:var(--yellow);display:grid;place-items:center;font-weight:900;font-size:1.4rem;flex:none;overflow:hidden}
      .cloud-profile .av-lg img{width:100%;height:100%;object-fit:cover;display:block}
      .cloud-profile .meta{min-width:0;flex:1}
      .cloud-profile .nm{font-weight:900;font-size:1.05rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .cloud-profile .em{font-size:.82rem;font-weight:700;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr;text-align:start}
      .cloud-stat{display:flex;flex-direction:column;gap:.45rem;border:3px solid #000;padding:.75rem;background:#fff}
      .cloud-stat .line{display:flex;justify-content:space-between;align-items:center;gap:.5rem;font-weight:800;font-size:.9rem}
      .cloud-prog{background:var(--yellow);border:3px solid #000;padding:.6rem .75rem;font-weight:800;display:flex;align-items:center;gap:.55rem}
      .cloud-note{background:var(--bg);border:3px dashed #000;padding:.75rem;font-size:.86rem;font-weight:700;line-height:1.55}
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
      btn.innerHTML = `${app.ic('cloud')}<span class="cloud-lbl"> دخول ومزامنة</span>`;
    } else {
      const colorCls = (status === 'needs_auth' || status === 'error') ? 'btn-coral'
        : status === 'syncing' ? 'btn-yellow' : 'btn-mint';
      btn.classList.add(colorCls);
      const firstName = (user.name || user.email || 'حسابي').split(' ')[0];
      const lbl = status === 'syncing' ? 'جاري المزامنة…'
        : status === 'needs_auth' ? 'إعادة ربط'
        : firstName;
      const av = user.picture
        ? `<img class="av" src="${app.esc(user.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
        : app.ic('cloud');
      btn.title = `متصل بحساب ${user.email || ''} — اضغط لإدارة المزامنة`;
      btn.innerHTML = `<span class="dot" aria-hidden="true"></span>${av}<span class="cloud-lbl"> ${app.esc(lbl)}</span>`;
    }
    app.refreshIcons();

    const liveBox = document.getElementById('cloudLiveStatus');
    if (liveBox) liveBox.textContent = statusText || defaultStatusLabel();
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
     تحميل مكتبة Google Identity Services والمصادقة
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
    if (!isConfigured()) throw new Error('لم يتم ضبط GOOGLE CLIENT ID في ملف js/drive-config.js بعد.');
    await loadGIS();

    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (ok, val) => { if (!settled) { settled = true; ok ? resolve(val) : reject(val); } };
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
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    if (!res.ok) throw new Error('تعذّر قراءة بيانات حساب Google.');
    const info = await res.json();
    const prevEmail = user && user.email;
    user = {
      name: info.name || info.email || 'مستخدم Google',
      email: info.email || '',
      picture: info.picture || ''
    };
    saveJSON(LS_USER, user);
    if (prevEmail && prevEmail !== user.email) {
      syncState.folderId = null;
      syncState.folderEmail = null;
      saveJSON(LS_META, syncState);
    }
    return user;
  }

  /* ===================================================================
     عمليات Google Drive API
     =================================================================== */
  async function driveFetch(url, opts = {}) {
    if (!hasValidToken()) {
      status = 'needs_auth';
      updateCloudButton();
      throw new Error('AUTH_REQUIRED');
    }
    const headers = Object.assign({ Authorization: 'Bearer ' + accessToken }, opts.headers || {});
    const res = await fetch(url, Object.assign({}, opts, { headers }));
    if (res.status === 401) {
      clearSessionToken();
      status = 'needs_auth';
      updateCloudButton();
      throw new Error('AUTH_REQUIRED');
    }
    return res;
  }

  async function ensureAppFolder() {
    if (syncState.folderId && syncState.folderEmail === (user && user.email)) {
      const check = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(syncState.folderId)}?fields=id,trashed`);
      if (check.ok) {
        const d = await check.json();
        if (d && d.id && !d.trashed) return d.id;
      }
    }
    const q = `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='app' and value='pdf-controller' } and appProperties has { key='kind' and value='root' }`;
    const searchRes = await driveFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive&pageSize=5`);
    if (!searchRes.ok) throw new Error('فشل البحث عن مجلد المزامنة في Google Drive.');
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
      });
      if (!createRes.ok) throw new Error('تعذّر إنشاء مجلد المزامنة في Google Drive.');
      const created = await createRes.json();
      folderId = created.id;
    }

    syncState.folderId = folderId;
    syncState.folderEmail = user ? user.email : null;
    saveJSON(LS_META, syncState);
    return folderId;
  }

  async function getRemoteMeta(folderId) {
    const fname = (window.DRIVE_CONFIG && window.DRIVE_CONFIG.META_FILENAME) || 'library-meta.json';
    const q = `'${folderId}' in parents and name='${fname}' and trashed=false`;
    const listRes = await driveFetch(`${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,modifiedTime)&spaces=drive&pageSize=5`);
    if (!listRes.ok) throw new Error('تعذّر فحص ملف الفهرس في Google Drive.');
    const list = await listRes.json();
    const file = list.files && list.files[0];
    if (!file) {
      return { metaFileId: null, data: { version: 1, subjects: [], lectures: [], deleted: { subjects: {}, lectures: {} } } };
    }
    const dlRes = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`);
    if (!dlRes.ok) throw new Error('تعذّر تحميل بيانات الفهرس من Google Drive.');
    let data = null;
    try { data = await dlRes.json(); } catch (e) { data = null; }
    if (!data || !Array.isArray(data.subjects) || !Array.isArray(data.lectures)) {
      data = { version: 1, subjects: [], lectures: [], deleted: { subjects: {}, lectures: {} } };
    }
    if (!data.deleted) data.deleted = { subjects: {}, lectures: {} };
    return { metaFileId: file.id, data };
  }

  async function saveRemoteMeta(folderId, metaFileId, metaObj) {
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
      });
      if (!createRes.ok) throw new Error('تعذّر إنشاء ملف الفهرس في Drive.');
      const created = await createRes.json();
      id = created.id;
    }
    const patchRes = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(metaObj)
    });
    if (!patchRes.ok) throw new Error('تعذّر حفظ بيانات الفهرس في Drive.');
    return id;
  }

  async function uploadPdfToDrive(folderId, lecture, blob) {
    const metadata = {
      name: `${lecture.id}.pdf`,
      parents: [folderId],
      mimeType: 'application/pdf',
      appProperties: { app: 'pdf-controller', lectureId: lecture.id }
    };

    // 1) Resumable Upload — يدعم جميع أحجام ملفات الـ PDF بدون استهلاك ذاكرة إضافي
    const initRes = await driveFetch(`${DRIVE_UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/pdf',
        'X-Upload-Content-Length': String(blob.size)
      },
      body: JSON.stringify(metadata)
    });

    if (!initRes.ok) throw new Error(`فشل بدء رفع «${lecture.name}» (${initRes.status}).`);
    const uploadUrl = initRes.headers.get('Location');

    if (uploadUrl) {
      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: blob
      });
      if (!putRes.ok) throw new Error(`فشل رفع «${lecture.name}» (${putRes.status}).`);
      const out = await putRes.json();
      return out.id;
    }

    // 2) خطة بديلة للملفات <= 5MB إذا حجب المتصفح ترويسة Location
    if (blob.size <= 5 * 1024 * 1024) {
      const cRes = await driveFetch(`${DRIVE_API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(metadata)
      });
      if (!cRes.ok) throw new Error('تعذّر إنشاء ملف المحاضرة في Drive.');
      const { id } = await cRes.json();
      const pRes = await driveFetch(`${DRIVE_UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/pdf' },
        body: blob
      });
      if (!pRes.ok) throw new Error('تعذّر رفع محتوى المحاضرة إلى Drive.');
      return id;
    }
    throw new Error('تعذّر الحصول على رابط الرفع من Google Drive.');
  }

  async function downloadPdfFromDrive(driveFileId) {
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}?alt=media`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`تعذّر تنزيل الملف من Drive (${res.status}).`);
    const buf = await res.arrayBuffer();
    return new Blob([buf], { type: 'application/pdf' });
  }

  async function deleteDriveFile(driveFileId) {
    if (!driveFileId) return;
    try {
      await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(driveFileId)}`, { method: 'DELETE' });
    } catch (e) { /* تجاهل إذا كان محذوفاً مسبقاً */ }
  }

  /* ===================================================================
     محرك المزامنة ثنائية الاتجاه (Bidirectional Sync)
     =================================================================== */
  function tsOf(item) {
    return Number(item && (item.updatedAt || item.createdAt)) || 0;
  }

  function pruneOldTombstones(map) {
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    const out = {};
    for (const [k, v] of Object.entries(map || {})) {
      if (Number(v) > cutoff) out[k] = Number(v);
    }
    return out;
  }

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

    syncing = true;
    status = 'syncing';
    statusText = 'جاري الاتصال بـ Google Drive…';
    updateCloudButton();

    try {
      if (!hasValidToken()) {
        if (!interactive) {
          status = 'needs_auth';
          statusText = 'يرجى تجديد تسجيل الدخول للمزامنة';
          updateCloudButton();
          return false;
        }
        await requestToken({ interactive: true });
        if (!user) await fetchUserInfo();
      }

      statusText = 'جاري فحص ملفات السحابة…';
      updateCloudButton();

      const folderId = await ensureAppFolder();
      const { metaFileId, data: remote } = await getRemoteMeta(folderId);

      // 1) دمج سجلات الحذف (Tombstones)
      const delSubjects = Object.assign({}, remote.deleted && remote.deleted.subjects);
      for (const [id, ts] of Object.entries(tombstones.subjects || {})) {
        delSubjects[id] = Math.max(Number(delSubjects[id]) || 0, Number(ts) || 0);
      }
      const delLectures = Object.assign({}, remote.deleted && remote.deleted.lectures);
      for (const [id, ts] of Object.entries(tombstones.lectures || {})) {
        delLectures[id] = Math.max(Number(delLectures[id]) || 0, Number(ts) || 0);
      }

      // 2) دمج المواد
      const localSubMap = new Map(app.state.subjects.map(s => [s.id, s]));
      const remoteSubMap = new Map(remote.subjects.map(s => [s.id, s]));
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

      // 3) دمج المحاضرات
      const localLecMap = new Map(app.state.lectures.map(l => [l.id, l]));
      const remoteLecMap = new Map(remote.lectures.map(l => [l.id, l]));
      const allLecIds = new Set([...localLecMap.keys(), ...remoteLecMap.keys()]);
      const mergedLectures = [];
      const lecturesToDeleteLocal = [];
      const driveFilesToDelete = new Set(tombstones.driveDeletes || []);

      for (const id of allLecIds) {
        const l = localLecMap.get(id);
        const r = remoteLecMap.get(id);
        const chosen = (l && r) ? (tsOf(l) >= tsOf(r) ? l : r) : (l || r);
        const driveFileId = (r && r.driveFileId) || (l && l.driveFileId) || null;
        const delTs = Math.max(delLectures[id] || 0, delSubjects[chosen.subjectId] || 0);

        if (delTs > tsOf(chosen) || !validSubIds.has(chosen.subjectId)) {
          if (l) lecturesToDeleteLocal.push(id);
          if (driveFileId) driveFilesToDelete.add(driveFileId);
        } else {
          mergedLectures.push(Object.assign({}, chosen, {
            updatedAt: tsOf(chosen) || Date.now(),
            driveFileId: driveFileId || undefined
          }));
        }
      }

      // 4) حذف الملفات المحذوفة من Drive ومن الجهاز
      for (const dfId of driveFilesToDelete) {
        await deleteDriveFile(dfId);
      }
      for (const id of lecturesToDeleteLocal) {
        await app.dbDeleteLecture(id);
      }
      for (const id of subjectsToDeleteLocal) {
        await app.dbDeleteSubject(id);
      }

      // 5) رفع المحاضرات المحلية التي لم تُرفع إلى Drive بعد
      let uploaded = 0, downloaded = 0;
      const toUpload = mergedLectures.filter(l => !l.driveFileId);
      for (let i = 0; i < toUpload.length; i++) {
        const lec = toUpload[i];
        const blob = await app.dbGetFile(lec.id);
        if (!blob) continue;
        statusText = `جاري رفع (${i + 1}/${toUpload.length}): ${lec.name}`;
        updateCloudButton();
        lec.driveFileId = await uploadPdfToDrive(folderId, lec, blob);
        uploaded++;
      }

      // 6) تنزيل المحاضرات الموجودة في Drive وغير الموجودة محلياً
      const toDownload = [];
      for (const lec of mergedLectures) {
        if (!lec.driveFileId) continue;
        const exists = await app.dbGetFile(lec.id);
        if (!exists) toDownload.push(lec);
      }
      for (let i = 0; i < toDownload.length; i++) {
        const lec = toDownload[i];
        statusText = `جاري تنزيل (${i + 1}/${toDownload.length}): ${lec.name}`;
        updateCloudButton();
        const blob = await downloadPdfFromDrive(lec.driveFileId);
        if (blob) {
          await app.dbPutLecture(lec, blob);
          downloaded++;
        } else {
          delete lec.driveFileId;
        }
      }

      // 7) حفظ البيانات المدمجة محلياً في IndexedDB
      if (mergedSubjects.length) await app.dbPutSubjects(mergedSubjects);
      for (const lec of mergedLectures) {
        await app.dbPutLecture(lec, null);
      }

      // 8) رفع الفهرس المحدّث إلى Google Drive
      statusText = 'جاري حفظ الفهرس السحابي…';
      updateCloudButton();

      const cleanedDeleted = {
        subjects: pruneOldTombstones(delSubjects),
        lectures: pruneOldTombstones(delLectures)
      };
      await saveRemoteMeta(folderId, metaFileId, {
        version: 1,
        updatedAt: Date.now(),
        subjects: mergedSubjects,
        lectures: mergedLectures,
        deleted: cleanedDeleted
      });

      tombstones = { subjects: cleanedDeleted.subjects, lectures: cleanedDeleted.lectures, driveDeletes: [] };
      saveJSON(LS_TOMBS, tombstones);

      syncState.lastSyncAt = Date.now();
      syncState.pending = false;
      saveJSON(LS_META, syncState);

      await app.loadAll();
      if (app.state.route.name === 'subject' && !app.state.subjects.some(s => s.id === app.state.route.id)) {
        app.state.route = { name: 'home' };
      }
      app.renderAll();
      app.refreshEstimate();

      status = 'synced';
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
      syncing = false;
      if (resyncNeeded) {
        resyncNeeded = false;
        scheduleSync(1200);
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
      const blob = await downloadPdfFromDrive(lec.driveFileId);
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
  function notifyChange() {
    if (!user) return;
    syncState.pending = true;
    saveJSON(LS_META, syncState);
    if (status !== 'syncing') {
      status = 'pending';
      updateCloudButton();
    }
    scheduleSync(2500);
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
    }
    saveJSON(LS_TOMBS, tombstones);
    notifyChange();
  }

  function scheduleSync(delayMs = 2500) {
    if (!user || !navigator.onLine) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (hasValidToken()) syncNow({ interactive: false, silent: true });
      else {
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
      await fetchUserInfo();
      app.closeModal();
      app.toast(`أهلاً ${user.name}! جاري مزامنة محاضراتك…`, 'success', 3500);
      await syncNow({ interactive: true, silent: false });
    } catch (e) {
      app.toast(e.message || 'تعذّر تسجيل الدخول.', 'error', 6000);
    }
  }

  async function signOut(wipeLocal) {
    const tok = accessToken;
    clearSessionToken();
    user = null;
    syncState = { lastSyncAt: 0, folderId: null, folderEmail: null, pending: false };
    tombstones = { subjects: {}, lectures: {}, driveDeletes: [] };
    saveJSON(LS_USER, null);
    saveJSON(LS_META, null);
    saveJSON(LS_TOMBS, null);
    status = 'idle';
    statusText = '';

    try {
      if (tok && window.google && window.google.accounts && window.google.accounts.oauth2) {
        window.google.accounts.oauth2.revoke(tok, () => {});
      }
    } catch (e) {}

    if (wipeLocal && app && app.state.db) {
      const tx = app.state.db.transaction(['subjects', 'lectures', 'files'], 'readwrite');
      tx.objectStore('subjects').clear();
      tx.objectStore('lectures').clear();
      tx.objectStore('files').clear();
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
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
            <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
          </div>
          <div class="modal-body">
            <div class="cloud-note">
              لتفعيل تسجيل الدخول والمزامنة بين الأجهزة، افتح الملف <span class="mono">js/drive-config.js</span> وضع قيمة <span class="mono">CLIENT_ID</span> الخاصة بمشروعك في Google Cloud Console.
            </div>
            <div class="modal-foot"><button class="btn btn-lg btn-yellow grow" data-close>فهمت</button></div>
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
            <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
          </div>
          <div class="modal-body">
            <p style="font-weight:800">اربط حسابك الجامعي أو الشخصي في Google لتبقى محاضراتك متزامنة تلقائياً بين الموبايل واللابتوب.</p>
            <div class="cloud-note">
              • تُحفظ ملفاتك داخل <b>Google Drive الخاص بك</b> (15 GB مجاناً).<br>
              • صلاحية آمنة (<span class="mono">drive.file</span>): التطبيق يرى فقط المجلد الذي ينشئه ولا يمكنه الاطلاع على أي ملفات أخرى بحسابك.<br>
              • تبقى كل المحاضرات محفوظة محلياً للعمل بدون إنترنت.
            </div>
            <div class="modal-foot">
              <button class="btn btn-lg btn-yellow grow" id="btnGoogleSignIn">${app.ic('log-in')} تسجيل الدخول بحساب Google</button>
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

    const m = app.openModal({
      cls: 'modal-sm',
      html: `
        <div class="modal-head" style="background:var(--yellow)">
          ${app.ic('cloud')}<h2>حسابك والمزامنة السحابية</h2>
          <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
        </div>
        <div class="modal-body">
          <div class="cloud-profile">
            <div class="av-lg">${user.picture ? `<img src="${app.esc(user.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : app.esc(initial)}</div>
            <div class="meta">
              <div class="nm">${app.esc(user.name)}</div>
              <div class="em">${app.esc(user.email)}</div>
            </div>
          </div>
          <div class="cloud-stat">
            <div class="line"><span>الحالة</span><span id="cloudLiveStatus" class="badge">${app.esc(defaultStatusLabel())}</span></div>
            <div class="line"><span>آخر مزامنة</span><span class="mono badge">${app.esc(lastStr)}</span></div>
            <div class="line"><span>المحاضرات بالسحابة</span><span class="mono badge">${syncedCount}/${app.state.lectures.length}</span></div>
          </div>
          <button class="btn btn-lg btn-mint btn-block" id="btnSyncNow" ${syncing ? 'disabled' : ''}>
            ${app.ic('refresh-cw')} ${status === 'needs_auth' ? 'تجديد الجلسة ومزامنة الآن' : 'مزامنة الآن'}
          </button>
          <div class="modal-foot">
            <button class="btn btn-sm grow" id="btnSignOutKeep">${app.ic('log-out')} خروج (إبقاء ملفاتي هنا)</button>
            <button class="btn btn-sm btn-coral grow" id="btnSignOutWipe">${app.ic('trash-2')} خروج ومسح الجهاز</button>
          </div>
        </div>`
    });

    m.querySelector('#btnSyncNow').addEventListener('click', async () => {
      app.closeModal();
      await syncNow({ interactive: true, silent: false });
    });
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

    if (user) {
      status = hasValidToken() ? (syncState.pending ? 'pending' : 'synced') : 'needs_auth';
    }
    updateCloudButton();

    window.addEventListener('online', () => {
      if (user && hasValidToken()) syncNow({ interactive: false, silent: true });
      else updateCloudButton();
    });
    window.addEventListener('offline', updateCloudButton);

    if (user && navigator.onLine && hasValidToken()) {
      setTimeout(() => syncNow({ interactive: false, silent: true }), 800);
    }
  }

  window.DriveSync = {
    init,
    openPanel,
    syncNow,
    notifyChange,
    notifyDelete,
    ensureFile
  };
})();
