(() => {
'use strict';

/* =====================================================================
   ثوابت وأدوات مساعدة
   ===================================================================== */
const DB_NAME = 'pdf-controller-db';
const DB_VERSION = 3;
const ACCENT_THEMES = [
  { id: 'pink', name: 'فلامنجو (افتراضي)', hex: '#FF90E8' },
  { id: 'lime', name: 'ليموني حيوي', hex: '#D4FF33' },
  { id: 'cobalt', name: 'كوبالت أزرق', hex: '#3870FF' },
  { id: 'peach', name: 'خوخي دافئ', hex: '#FF8A3D' },
  { id: 'lavender', name: 'بنفسجي ناعم', hex: '#C084FC' }
];
const haptic = (ms = 10) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };
function withViewTransition(fn) {
  if (document.startViewTransition && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    try { document.startViewTransition(fn); return; } catch (e) {}
  }
  fn();
}
const COLORS = [
  { hex: '#FF90E8', name: 'فلامنجو بوب', pat: 'dots' },
  { hex: '#D4FF33', name: 'ليموني مشرق', pat: 'checker' },
  { hex: '#3870FF', name: 'كوبالت أزرق', pat: 'hatch' },
  { hex: '#34E8C0', name: 'نعناعي حيوي', pat: 'grid' },
  { hex: '#FF6B6B', name: 'مرجاني دافئ', pat: 'diag' },
  { hex: '#C084FC', name: 'بنفسجي عصري', pat: 'cross' },
  { hex: '#FF8A3D', name: 'برتقالي خوخي', pat: 'wave' }
];
const EMOJIS = ['📘','📚','🧮','🔬','💻','⚖️','🧬','🏛️','📐','🩺','🌍','🎨','⚡','🧠','⚙️','💊'];

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const ic = (name, cls = '') => `<i data-lucide="${name}" class="ic ${cls}"></i>`;
const safeColor = c => (typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c)) ? c : COLORS[0].hex;
const patternForColor = c => {
  const hex = safeColor(c).toUpperCase();
  const hit = COLORS.find(x => x.hex.toUpperCase() === hex);
  if (hit && hit.pat) return hit.pat;
  const idx = Math.abs(parseInt(hex.slice(1), 16) || 0) % COLORS.length;
  return COLORS[idx].pat || 'dots';
};
const refreshIcons = () => { try { if (window.lucide && window.lucide.createIcons && document.querySelector('[data-lucide]')) window.lucide.createIcons(); } catch (e) { /* الأيقونات اختيارية */ } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function formatSize(bytes) {
  bytes = Number(bytes) || 0;
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { bytes /= 1024; i++; } while (bytes >= 1024 && i < units.length - 1);
  return bytes.toFixed(bytes >= 100 ? 0 : 1) + ' ' + units[i];
}
function formatDate(ts) {
  try { return new Date(ts).toLocaleDateString('en-GB'); } catch (e) { return '—'; }
}
function normalize(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
}
function stripExt(name) { return String(name || '').replace(/\.pdf$/i, '').replace(/_/g, ' ').trim(); }
function friendlyError(e) {
  const n = e && (e.name || '');
  if (n === 'QuotaExceededError') return 'المساحة المتاحة في المتصفح ممتلئة. احذف بعض الملفات أو حرّر مساحة.';
  if (n === 'InvalidStateError') return 'قاعدة البيانات غير متاحة (قد يكون التصفح الخاص مفعّلاً).';
  if (n === 'SecurityError') return 'المتصفح يمنع الوصول إلى التخزين الدائم في هذا الوضع.';
  return (e && e.message) ? e.message : 'حدث خطأ غير متوقع.';
}

/* =====================================================================
   الحالة العامة
   ===================================================================== */
const state = {
  db: null, dbError: null,
  subjects: [], lectures: [],
  route: { name: 'home' },
  query: '', scope: 'current', filter: 'all', sort: 'newest',
  busy: false, estimate: null,
  selectMode: false, selected: new Set(),
  viewMode: (function () { try { return localStorage.getItem('pdf-view-mode-v1') === 'list' ? 'list' : 'grid'; } catch (e) { return 'grid'; } })(),
  semester: (function () { try { return localStorage.getItem('pdf-semester-v1') || 'all'; } catch (e) { return 'all'; } })(),
  collapsedChaps: new Set(),
  cardsCache: [],
  reviewDeck: 'all',
  fcSession: null
};

/* =====================================================================
   Toasts
   ===================================================================== */
function toast(message, type = 'info', ttl = 4800) {
  const box = $('#toasts');
  while (box.children.length >= 4) box.firstElementChild.remove();
  const icons = { success: 'check-circle-2', error: 'alert-octagon', info: 'info', warn: 'alert-triangle' };
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `${ic(icons[type] || 'info')}<div class="tx">${esc(message)}</div><button class="x" aria-label="إغلاق التنبيه">${ic('x')}</button>`;
  const remove = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 160); };
  el.querySelector('.x').addEventListener('click', remove);
  box.appendChild(el);
  refreshIcons();
  if (ttl) setTimeout(remove, ttl);
}

/* =====================================================================
   IndexedDB
   ===================================================================== */
function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window) || !window.indexedDB) return reject(new Error('المتصفح لا يدعم IndexedDB.'));
    let req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { return reject(e); }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('subjects')) db.createObjectStore('subjects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('lectures')) {
        const st = db.createObjectStore('lectures', { keyPath: 'id' });
        st.createIndex('subjectId', 'subjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
      if (!db.objectStoreNames.contains('thumbnails')) db.createObjectStore('thumbnails');
      if (!db.objectStoreNames.contains('search_index')) db.createObjectStore('search_index', { keyPath: 'lectureId' });
      if (!db.objectStoreNames.contains('flashcards')) {
        const fc = db.createObjectStore('flashcards', { keyPath: 'id' });
        fc.createIndex('subjectId', 'subjectId', { unique: false });
        fc.createIndex('lectureId', 'lectureId', { unique: false });
      }
      if (!db.objectStoreNames.contains('voice_notes')) {
        const vn = db.createObjectStore('voice_notes', { keyPath: 'id' });
        vn.createIndex('lectureId', 'lectureId', { unique: false });
      }
      if (!db.objectStoreNames.contains('notebooks')) db.createObjectStore('notebooks', { keyPath: 'lectureId' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        if (state.db === db) state.db = null;
        toast('تم تحديث قاعدة البيانات من تبويب آخر. أعد تحميل الصفحة.', 'warn', 8000);
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('فشل فتح قاعدة البيانات.'));
    req.onblocked = () => reject(new Error('فتح قاعدة البيانات محجوب بسبب تبويب آخر. أغلق التبويبات الأخرى وأعد المحاولة.'));
  });
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = tx => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error || new Error('تم إلغاء العملية.'));
});
const dbGetAll = store => reqP(state.db.transaction(store, 'readonly').objectStore(store).getAll());
async function dbPutSubjects(list) {
  const tx = state.db.transaction('subjects', 'readwrite');
  list.forEach(s => tx.objectStore('subjects').put(s));
  await txDone(tx);
}
async function dbPutLecture(meta, blob) {
  const stores = blob ? ['lectures', 'files'] : ['lectures'];
  const tx = state.db.transaction(stores, 'readwrite');
  tx.objectStore('lectures').put(meta);
  if (blob) tx.objectStore('files').put(blob, meta.id);
  await txDone(tx);
}
const thumbUrlCache = new Map();
function revokeThumbUrl(id) {
  const u = thumbUrlCache.get(id);
  if (u) { try { URL.revokeObjectURL(u); } catch (e) {} thumbUrlCache.delete(id); }
}
async function dbPutThumb(id, blob) {
  if (!state.db || !blob || !state.db.objectStoreNames.contains('thumbnails')) return;
  try {
    const tx = state.db.transaction('thumbnails', 'readwrite');
    tx.objectStore('thumbnails').put(blob, id);
    await txDone(tx);
    revokeThumbUrl(id);
    thumbUrlCache.set(id, URL.createObjectURL(blob));
  } catch (e) {}
}
async function dbGetThumb(id) {
  if (!state.db || !state.db.objectStoreNames.contains('thumbnails')) return null;
  try { return await reqP(state.db.transaction('thumbnails', 'readonly').objectStore('thumbnails').get(id)); } catch (e) { return null; }
}
function captureThumbFromCanvas(lectureId, srcCanvas) {
  if (!lectureId || !srcCanvas || !srcCanvas.width || !srcCanvas.height) return;
  try {
    const maxW = 340;
    const scale = Math.min(1, maxW / srcCanvas.width);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(srcCanvas.width * scale));
    c.height = Math.max(1, Math.round(srcCanvas.height * scale));
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(srcCanvas, 0, 0, c.width, c.height);
    c.toBlob(b => {
      c.width = 0; c.height = 0;
      if (b) dbPutThumb(lectureId, b);
    }, 'image/jpeg', 0.72);
  } catch (e) {}
}
async function generateThumbnailForLecture(lectureId, blob, rotation = 0) {
  if (!lectureId || !blob || !state.db) return;
  try {
    await loadPdfJs();
    if (!window.pdfjsLib) return;
    const data = new Uint8Array(await blob.arrayBuffer());
    const task = pdfjsLib.getDocument({ data, isEvalSupported: false });
    const doc = await task.promise;
    const pg = await doc.getPage(1);
    const unit = pg.getViewport({ scale: 1, rotation: ((pg.rotate || 0) + rotation) % 360 });
    const sc = Math.min(1.5, 340 / Math.max(1, unit.width));
    const vp = pg.getViewport({ scale: sc, rotation: ((pg.rotate || 0) + rotation) % 360 });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width));
    c.height = Math.max(1, Math.round(vp.height));
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise;
    const jpg = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.74));
    c.width = 0; c.height = 0;
    try { pg.cleanup(); doc.destroy(); } catch (e) {}
    if (jpg) {
      await dbPutThumb(lectureId, jpg);
      hydrateThumbnails($('#view'));
    }
  } catch (e) {}
}
function hydrateThumbnails(root) {
  if (!root || !state.db) return;
  const imgs = Array.from(root.querySelectorAll('img[data-thumb-id]'));
  imgs.forEach(img => {
    const lid = img.dataset.thumbId;
    if (!lid || img.dataset.thumbLoaded === '1') return;
    const cached = thumbUrlCache.get(lid);
    if (cached) {
      img.src = cached;
      img.hidden = false;
      img.dataset.thumbLoaded = '1';
      const ph = img.parentElement && img.parentElement.querySelector('.lec-thumb-ph, .th-fallback');
      if (ph) ph.hidden = true;
      return;
    }
    dbGetThumb(lid).then(b => {
      if (!b || !img.isConnected) return;
      const u = thumbUrlCache.get(lid) || URL.createObjectURL(b);
      thumbUrlCache.set(lid, u);
      img.src = u;
      img.hidden = false;
      img.dataset.thumbLoaded = '1';
      const ph = img.parentElement && img.parentElement.querySelector('.lec-thumb-ph, .th-fallback');
      if (ph) ph.hidden = true;
    }).catch(() => {});
  });
}

async function dbDeleteLecture(id, fromSync = false) {
  const stores = state.db.objectStoreNames.contains('thumbnails') ? ['lectures', 'files', 'thumbnails'] : ['lectures', 'files'];
  const tx = state.db.transaction(stores, 'readwrite');
  tx.objectStore('lectures').delete(id);
  tx.objectStore('files').delete(id);
  if (stores.includes('thumbnails')) tx.objectStore('thumbnails').delete(id);
  await txDone(tx);
  revokeThumbUrl(id);
  if (window.StudyEngine) {
    await window.StudyEngine.cleanupForLecture(id, fromSync);
    try { state.cardsCache = await window.StudyEngine.getAllCards(); } catch (e) {}
  }
}
async function dbDeleteSubject(id, fromSync = false) {
  let ids = [];
  try {
    const idxTx = state.db.transaction('lectures', 'readonly');
    const idx = idxTx.objectStore('lectures').index('subjectId');
    ids = await reqP(idx.getAllKeys(IDBKeyRange.only(id)));
  } catch (e) {
    ids = state.lectures.filter(l => l.subjectId === id).map(l => l.id);
  }
  const hasTh = state.db.objectStoreNames.contains('thumbnails');
  const stores = hasTh ? ['subjects', 'lectures', 'files', 'thumbnails'] : ['subjects', 'lectures', 'files'];
  const tx = state.db.transaction(stores, 'readwrite');
  tx.objectStore('subjects').delete(id);
  ids.forEach(lid => {
    tx.objectStore('lectures').delete(lid);
    tx.objectStore('files').delete(lid);
    if (hasTh) tx.objectStore('thumbnails').delete(lid);
    revokeThumbUrl(lid);
  });
  await txDone(tx);
  if (window.StudyEngine) {
    await window.StudyEngine.cleanupForSubject(id, ids, fromSync);
    try { state.cardsCache = await window.StudyEngine.getAllCards(); } catch (e) {}
  }
  if (state.reviewDeck === id) state.reviewDeck = 'all';
  state.fcSession = null;
}
const dbGetFile = id => reqP(state.db.transaction('files', 'readonly').objectStore('files').get(id));
const dbGetAllFileKeys = () => reqP(state.db.transaction('files', 'readonly').objectStore('files').getAllKeys());
async function loadAll() {
  state.subjects = await dbGetAll('subjects');
  state.lectures = await dbGetAll('lectures');
  if (window.StudyEngine) {
    try { state.cardsCache = await window.StudyEngine.getAllCards(); } catch (e) { state.cardsCache = []; }
  }
}
function requireDB() {
  if (state.db) return true;
  toast('قاعدة البيانات غير متاحة حالياً، لا يمكن تنفيذ هذا الإجراء.', 'error');
  return false;
}
async function refreshEstimate() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      state.estimate = await navigator.storage.estimate();
    }
    if (navigator.storage && navigator.storage.persisted) {
      state.persisted = await navigator.storage.persisted();
    }
    renderStorage();
    if (state.route.name === 'me' && !state.query) renderMain();
  } catch (e) { /* غير مهم */ }
}
function renderStorage() {
  const mine = totalSize();
  $('#sideUsage').textContent = formatSize(mine);
  const e = state.estimate;
  const bar = $('#storageBar'), meter = $('#storageMeter'), lines = $('#storageLines');
  if (e && e.quota) {
    const used = e.usage || 0, free = Math.max(0, e.quota - used);
    const pct = Math.min(100, used / e.quota * 100);
    bar.style.width = (used > 0 ? Math.max(pct, 2) : 0) + '%';
    meter.classList.toggle('high', pct >= 85);
    meter.setAttribute('aria-valuenow', Math.round(pct));
    lines.innerHTML =
      `<div><span>المستخدم (التطبيق كاملاً)</span><span class="mono">${esc(formatSize(used))}</span></div>` +
      `<div><span>المتبقي</span><span class="mono">${esc(formatSize(free))}</span></div>` +
      `<div><span>الحصة الكلية</span><span class="mono">${esc(formatSize(e.quota))}</span></div>` +
      (state.persisted === true ? `<span class="note">✔ تخزين دائم: لن يحذفه المتصفح تلقائياً.</span>`
        : state.persisted === false ? `<span class="note">⚠ قد يحذف المتصفح البيانات عند نقص المساحة. ثبّت التطبيق وصدّر نسخة احتياطية.</span>` : '');
  } else {
    bar.style.width = '0%';
    meter.setAttribute('aria-valuenow', 0);
    lines.innerHTML = `<span class="note">تقدير المساحة المتبقية غير مدعوم في هذا المتصفح.</span>`;
  }
}

/* =====================================================================
   بيانات مشتقة
   ===================================================================== */
const subjectById = id => state.subjects.find(s => s.id === id);
const totalSize = () => state.lectures.reduce((a, l) => a + (l.size || 0), 0);
function counts() {
  const m = {};
  state.lectures.forEach(l => { m[l.subjectId] = (m[l.subjectId] || 0) + 1; });
  return m;
}
function matchesQuery(l, q, withSubject) {
  if (!q) return true;
  const n = normalize(q);
  let hay = normalize(l.name) + ' ' + normalize(l.tag) + ' ' + normalize(l.originalName);
  if (withSubject) { const s = subjectById(l.subjectId); if (s) hay += ' ' + normalize(s.name); }
  return n.split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}
const AR_COLLATOR = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });
const STUDY_LOG_KEY = 'pdf-study-mins-v1';
const STUDY_DAYS_KEY = 'pdf-study-days-v1';
const TAPE_SRS_KEY = 'pdf-tape-srs-v1';
const SRS_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];

function todayKey(d = new Date()) {
  const p2 = v => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
function loadJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}
function saveJsonLS(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
}

/* ----- سجل دقائق المذاكرة اليومية وسلسلة الأيام (متزامنة مع Google Drive) ----- */
function addStudyMinutes(subjectId, mins) {
  if (!(mins > 0)) return;
  if (subjectId) {
    const log = loadJsonLS(STUDY_LOG_KEY, {});
    const cur = (log && typeof log === 'object' && !Array.isArray(log)) ? log : {};
    cur[subjectId] = Math.round(((Number(cur[subjectId]) || 0) + mins) * 10) / 10;
    saveJsonLS(STUDY_LOG_KEY, cur);
  }
  const days = loadJsonLS(STUDY_DAYS_KEY, {});
  const dMap = (days && typeof days === 'object' && !Array.isArray(days)) ? days : {};
  const tk = todayKey();
  dMap[tk] = Math.round(((Number(dMap[tk]) || 0) + mins) * 10) / 10;
  saveJsonLS(STUDY_DAYS_KEY, dMap);
  window.DriveSync && window.DriveSync.notifyChange(6000);
}
function touchTodayActivity() {
  const days = loadJsonLS(STUDY_DAYS_KEY, {});
  const dMap = (days && typeof days === 'object' && !Array.isArray(days)) ? days : {};
  const tk = todayKey();
  if (!dMap[tk]) { dMap[tk] = 1; saveJsonLS(STUDY_DAYS_KEY, dMap); }
}
function getStudyBundle() {
  const bySubject = loadJsonLS(STUDY_LOG_KEY, {});
  const byDay = loadJsonLS(STUDY_DAYS_KEY, {});
  return {
    bySubject: (bySubject && typeof bySubject === 'object' && !Array.isArray(bySubject)) ? bySubject : {},
    byDay: (byDay && typeof byDay === 'object' && !Array.isArray(byDay)) ? byDay : {}
  };
}
function applySyncedStudyBundle(bundle) {
  if (!bundle || typeof bundle !== 'object') return;
  saveJsonLS(STUDY_LOG_KEY, bundle.bySubject || {});
  saveJsonLS(STUDY_DAYS_KEY, bundle.byDay || {});
}
function getSrsBundle() { return loadAllTapeSrs(); }
function applySyncedSrsBundle(bundle) {
  saveJsonLS(TAPE_SRS_KEY, (bundle && typeof bundle === 'object' && !Array.isArray(bundle)) ? bundle : {});
}
function getStudyStreak() {
  const days = loadJsonLS(STUDY_DAYS_KEY, {});
  if (!days || typeof days !== 'object') return 0;
  let streak = 0;
  const d = new Date();
  if (!(Number(days[todayKey(d)]) > 0)) d.setDate(d.getDate() - 1);
  while (Number(days[todayKey(d)]) > 0) {
    streak++;
    d.setDate(d.getDate() - 1);
    if (streak > 3650) break;
  }
  return streak;
}
function getLast7DaysActivity() {
  const days = loadJsonLS(STUDY_DAYS_KEY, {});
  const names = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
  const out = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const k = todayKey(d);
    const mins = Math.max(0, Math.round(Number(days && days[k]) || 0));
    out.push({ key: k, label: names[d.getDay()], mins, isToday: i === 0 });
  }
  return out;
}
function getAllDueReviewLectures() {
  const out = [];
  for (const l of state.lectures) {
    const st = getLectureTapeStats(l);
    if (st.total > 0) out.push({ lecture: l, subject: subjectById(l.subjectId), stats: st });
  }
  out.sort((a, b) => (b.stats.due - a.stats.due) || (b.stats.total - a.stats.total));
  return out;
}
function getAllDueReviewCount() {
  const tapeDue = state.lectures.reduce((sum, l) => sum + getLectureTapeStats(l).due, 0);
  const now = Date.now();
  const qaDue = (state.cardsCache || []).filter(c => c && c.kind !== 'occlusion' && (!c.nextReviewAt || c.nextReviewAt <= now)).length;
  return tapeDue + qaDue;
}
function getStudyMinutes(subjectId) {
  const log = loadJsonLS(STUDY_LOG_KEY, {});
  return Math.max(0, Math.round(Number(log && log[subjectId]) || 0));
}
function getTotalStudyMinutes() {
  const log = loadJsonLS(STUDY_LOG_KEY, {});
  if (!log || typeof log !== 'object') return 0;
  return Math.round(Object.values(log).reduce((a, v) => a + (Number(v) || 0), 0));
}
function fmtStudyTime(mins) {
  mins = Math.max(0, Math.round(Number(mins) || 0));
  if (mins < 60) return `${mins} د`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h} س ${m} د` : `${h} س`;
}

/* ----- التكرار المتباعد الدائم لأشرطة الحفظ (Leitner Boxes) ----- */
function loadAllTapeSrs() {
  const d = loadJsonLS(TAPE_SRS_KEY, {});
  return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
}
function getLectureTapeSrs(lectureId) {
  const all = loadAllTapeSrs();
  const map = all[lectureId];
  return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
}
function recordTapeReview(lectureId, tapeId, mastered) {
  const all = loadAllTapeSrs();
  const map = (all[lectureId] && typeof all[lectureId] === 'object') ? { ...all[lectureId] } : {};
  const prev = map[tapeId] || { box: 0, reps: 0, nextReviewAt: 0 };
  const now = Date.now();
  if (mastered) {
    const nextBox = Math.min(SRS_INTERVAL_DAYS.length - 1, (Number(prev.box) || 0) + 1);
    const days = SRS_INTERVAL_DAYS[nextBox];
    map[tapeId] = { box: nextBox, reps: (Number(prev.reps) || 0) + 1, nextReviewAt: now + days * 86400000, lastAt: now };
    all[lectureId] = map;
    saveJsonLS(TAPE_SRS_KEY, all);
    touchTodayActivity();
    window.DriveSync && window.DriveSync.notifyChange(6000);
    return { box: nextBox, days };
  }
  map[tapeId] = { box: 0, reps: Number(prev.reps) || 0, nextReviewAt: 0, lastAt: now };
  all[lectureId] = map;
  saveJsonLS(TAPE_SRS_KEY, all);
  touchTodayActivity();
  window.DriveSync && window.DriveSync.notifyChange(6000);
  return { box: 0, days: 0 };
}
function deleteLectureTapeSrs(lectureId) {
  const all = loadAllTapeSrs();
  if (all[lectureId]) { delete all[lectureId]; saveJsonLS(TAPE_SRS_KEY, all); }
}
function pruneLectureTapeSrs(lectureId, validIds) {
  const all = loadAllTapeSrs();
  const map = all[lectureId];
  if (!map || typeof map !== 'object') return;
  let changed = false;
  for (const tid of Object.keys(map)) {
    if (!validIds.has(tid)) { delete map[tid]; changed = true; }
  }
  if (changed) {
    if (Object.keys(map).length) all[lectureId] = map;
    else delete all[lectureId];
    saveJsonLS(TAPE_SRS_KEY, all);
  }
}
function getLectureTapeStats(lecture) {
  const total = countLectureTapes(lecture && lecture.annotations);
  if (!total) return { total: 0, mastered: 0, due: 0 };
  const map = getLectureTapeSrs(lecture.id);
  const now = Date.now();
  let mastered = 0;
  for (const arr of Object.values(lecture.annotations || {})) {
    if (!Array.isArray(arr)) continue;
    for (const it of arr) {
      if (it && it.t === 'tape') {
        const rec = map[it.id];
        if (rec && Number(rec.nextReviewAt) > now) mastered++;
      }
    }
  }
  return { total, mastered, due: Math.max(0, total - mastered) };
}

/* ----- عدّاد الامتحانات ووتيرة المذاكرة اليومية ----- */
function validExamDate(str) {
  return (typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str.trim())) ? str.trim() : '';
}
function getExamCountdown(examDate, unreadCount) {
  const clean = validExamDate(examDate);
  if (!clean) return null;
  const parts = clean.split('-').map(Number);
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  if (isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (days < 0) return { days, expired: true, label: 'انتهى الامتحان', pace: '', cls: 'is-done' };
  if (days === 0) return { days: 0, label: 'الامتحان اليوم!', pace: unreadCount > 0 ? `متبقٍ ${unreadCount}` : 'جاهز ✔', cls: 'is-urgent' };
  if (days === 1) return { days: 1, label: 'الامتحان غداً!', pace: unreadCount > 0 ? `${unreadCount} محاضرة` : 'مكتمل ✔', cls: 'is-urgent' };
  const dayLbl = days === 2 ? 'بعد يومين' : (days <= 10 ? `بعد ${days} أيام` : `بعد ${days} يوماً`);
  const paceNum = unreadCount > 0 ? Math.ceil(unreadCount / days) : 0;
  const pace = unreadCount > 0 ? `${paceNum} محاضرة/يوم` : 'مكتمل ✔';
  return { days, label: dayLbl, pace, cls: days <= 5 ? 'is-soon' : 'is-normal' };
}

function sortLectures(list) {
  const col = AR_COLLATOR;
  const a = list.slice();
  switch (state.sort) {
    case 'oldest': a.sort((x, y) => x.createdAt - y.createdAt); break;
    case 'name': a.sort((x, y) => col.compare(x.name, y.name)); break;
    case 'tag': a.sort((x, y) => {
      if (!x.tag && !y.tag) return x.createdAt - y.createdAt;
      if (!x.tag) return 1; if (!y.tag) return -1;
      return col.compare(x.tag, y.tag);
    }); break;
    case 'priority': {
      const wOf = l => (window.V6Features && window.V6Features.getLectureWeight) ? window.V6Features.getLectureWeight(l) : 1;
      a.sort((x, y) => (wOf(y) - wOf(x)) || ((x.read ? 1 : 0) - (y.read ? 1 : 0)) || (y.createdAt - x.createdAt));
      break;
    }
    default: a.sort((x, y) => y.createdAt - x.createdAt);
  }
  return a;
}

/* =====================================================================
   النوافذ المنبثقة
   ===================================================================== */
let current = null;
const modalStack = [];
function openModal({ html, cls = '', overlayCls = '', onClose, locked = false, stack = false }) {
  if (stack && current) {
    modalStack.push(current);
    current = null;
  } else {
    closeModal();
  }
  const overlay = document.createElement('div');
  overlay.className = 'overlay ' + overlayCls;
  if (modalStack.length) overlay.style.zIndex = String(100 + modalStack.length * 5);
  overlay.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  const dlgEl = overlay.firstElementChild;
  const dlgTitle = dlgEl.querySelector('h2,h3');
  if (dlgTitle && !dlgEl.hasAttribute('aria-labelledby') && !dlgEl.hasAttribute('aria-label')) {
    if (!dlgTitle.id) dlgTitle.id = 'dlg-' + Math.random().toString(36).slice(2, 8);
    dlgEl.setAttribute('aria-labelledby', dlgTitle.id);
  }
  $('#modalRoot').appendChild(overlay);
  document.body.classList.add('no-scroll');
  const appEl = $('.app');
  if (appEl) appEl.inert = true;
  const entry = { overlay, onClose, locked, prevFocus: document.activeElement };
  current = entry;
  overlay.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || current !== entry) return;
    const focusables = Array.from(overlay.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'))
      .filter(el => !el.hidden && el.getClientRects().length);
    if (!focusables.length) { e.preventDefault(); return; }
    const first = focusables[0], last = focusables[focusables.length - 1];
    const ae = document.activeElement;
    if (e.shiftKey && (ae === first || !overlay.contains(ae))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (ae === last || !overlay.contains(ae))) { e.preventDefault(); first.focus(); }
  });
  overlay.addEventListener('mousedown', e => { if (e.target === overlay && current === entry && !entry.locked) closeModal(); });
  overlay.addEventListener('click', e => { if (e.target.closest('[data-close]') && current === entry) closeModal(); });
  refreshIcons();
  const f = overlay.querySelector('[autofocus]') || overlay.querySelector('input:not([type=hidden]),textarea,select,button');
  if (f) setTimeout(() => { try { f.focus(); if (f.select) f.select(); } catch (e) {} }, 40);
  return overlay.firstElementChild;
}
function closeModal() {
  if (!current) return;
  const c = current;
  current = modalStack.length ? modalStack.pop() : null;
  c.overlay.remove();
  if (!current) {
    document.body.classList.remove('no-scroll');
    const appEl = $('.app');
    if (appEl) appEl.inert = false;
  }
  try { if (c.prevFocus && c.prevFocus.isConnected) c.prevFocus.focus(); } catch (e) {}
  try { if (c.onClose) c.onClose(); } catch (e) { console.error(e); }
}
function confirmDialog({ title, message, confirmText = 'تأكيد', danger = true, icon = 'alert-triangle' }) {
  return new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done) { done = true; resolve(v); } };
    const m = openModal({
      cls: 'modal-sm', stack: true, onClose: () => fin(false),
      html: `
        <div class="modal-head" style="background:${danger ? 'var(--coral)' : 'var(--mint)'}">
          ${ic(icon)}<h2>${esc(title)}</h2>
          <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
        </div>
        <div class="modal-body">
          <p style="font-weight:700;overflow-wrap:anywhere">${esc(message)}</p>
          <div class="modal-foot">
            <button type="button" class="btn grow ${danger ? 'btn-coral' : 'btn-mint'} btn-lg" data-ok autofocus>${esc(confirmText)}</button>
            <button type="button" class="btn grow btn-lg" data-close>إلغاء</button>
          </div>
        </div>`
    });
    m.querySelector('[data-ok]').addEventListener('click', () => { fin(true); closeModal(); });
  });
}
function progressModal(title) {
  const m = openModal({
    locked: true, cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--purple)">${ic('loader')}<h2>${esc(title)}</h2></div>
      <div class="modal-body prog-wrap">
        <div class="progress"><i id="pgBar" style="width:0%"></i></div>
        <div class="row"><span id="pgLabel" style="font-weight:800">يرجى الانتظار…</span><span class="mono badge" id="pgNum">0/0</span></div>
        <div class="warn-box">${ic('alert-triangle')}<span>لا تغلق الصفحة أثناء تنفيذ العملية.</span></div>
      </div>`
  });
  return {
    update(done, total, label) {
      const pct = total ? Math.round(done / total * 100) : 0;
      m.querySelector('#pgBar').style.width = pct + '%';
      m.querySelector('#pgNum').textContent = done + '/' + total;
      if (label) m.querySelector('#pgLabel').textContent = label;
    },
    close: closeModal
  };
}

/* =====================================================================
   التوجيه
   ===================================================================== */
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const qIdx = raw.indexOf('?');
  const path = qIdx >= 0 ? raw.slice(0, qIdx) : raw;
  const qs = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
  const [a, b] = path.split('/');
  if (a === 'schedule') {
    let share = '';
    try { share = new URLSearchParams(qs).get('share') || ''; } catch (e) {}
    return { name: 'schedule', share };
  }
  if (a === 'library') return { name: 'library' };
  if (a === 'review') return { name: 'review' };
  if (a === 'me') return { name: 'me' };
  if (a === 'subject' && b) {
    let id = b; try { id = decodeURIComponent(b); } catch (e) {}
    if (subjectById(id)) return { name: 'subject', id };
  }
  return { name: 'home' };
}
const isMobileLayout = () => window.matchMedia('(max-width:960px)').matches;
function isSidebarOpen() { return false; }
function closeSidebar() {
  const sb = $('#sidebar');
  if (sb) sb.classList.remove('open');
  const bd = $('#backdrop');
  if (bd) bd.classList.remove('show');
  const ap = $('.app');
  if (ap) ap.classList.remove('sidebar-open');
}
function openSidebar() { closeSidebar(); }
function initDesktopSidebar() { closeSidebar(); }
function toggleSidebar() { closeSidebar(); }
function syncSidebarA11y() { closeSidebar(); }

/* =====================================================================
   العرض (Rendering)
   ===================================================================== */
function renderAll() { renderSidebar(); renderMain(); }

function renderSidebar() {
  const c = counts();
  const list = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  $('#subjCountBadge').textContent = list.length;
  $('#subjectList').innerHTML = list.length ? list.map(s => {
    const active = state.route.name === 'subject' && state.route.id === s.id;
    return `<a class="subj ${active ? 'active' : ''}" href="#/subject/${encodeURIComponent(s.id)}" data-pat="${patternForColor(s.color)}" style="--c:${safeColor(s.color)}" ${active ? 'aria-current="page"' : ''}>
      <span class="subj-ic" aria-hidden="true">${esc(s.icon || '📘')}</span>
      <span class="subj-name" title="${esc(s.name)}">${esc(s.name)}</span>
      <span class="subj-count mono" title="عدد المحاضرات">${c[s.id] || 0}</span>
    </a>`;
  }).join('') : `<div class="side-empty">لا توجد مواد بعد.<br>أضف أول مادة للبدء 👆</div>`;

  const routeMap = { home: '#navHome', library: '#navLibrary', schedule: '#navSchedule', review: '#navReview', me: '#navMe' };
  Object.entries(routeMap).forEach(([rName, sel]) => {
    const el = $(sel);
    if (!el) return;
    const isAct = state.route.name === rName;
    el.classList.toggle('active', isAct);
    if (isAct) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });

  const tCnt = getTodayScheduleItems().length;
  const dueCnt = getAllDueReviewCount();
  const stb = $('#sideTodayBadge');
  if (stb) { stb.textContent = String(tCnt); stb.hidden = tCnt === 0; }
  const srb = $('#sideRevBadge');
  if (srb) { srb.textContent = String(dueCnt); srb.hidden = dueCnt === 0; }

  // تحديث شريط الأيقونات الصناعي 68px (Plan A Hardware Rail)
  const activeTab = state.route.name === 'subject' ? 'library' : state.route.name;
  $$('#hardwareRail .v5-rail-key[data-tab]').forEach(a => {
    const on = a.dataset.tab === activeTab;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const rSch = $('#railSchBadge');
  if (rSch) { rSch.textContent = String(tCnt); rSch.hidden = tCnt === 0; }
  const rRev = $('#railRevBadge');
  if (rRev) { rRev.textContent = dueCnt > 99 ? '99+' : String(dueCnt); rRev.hidden = dueCnt === 0; }

  // تحديث شريط التبويبات السفلي للموبايل وشاراته
  $$('#bottomNav .bnav-item').forEach(a => {
    const on = a.dataset.tab === activeTab;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const bSch = $('#bnavSchBadge');
  if (bSch) { bSch.textContent = String(tCnt); bSch.hidden = tCnt === 0; }
  const bRev = $('#bnavRevBadge');
  if (bRev) { bRev.textContent = dueCnt > 99 ? '99+' : String(dueCnt); bRev.hidden = dueCnt === 0; }

  renderStorage();
  refreshIcons();
}

function updateTopbar() {
  const inSubject = state.route.name === 'subject';
  $('#scopeSeg').hidden = !(inSubject && state.query);
  $$('#scopeSeg button').forEach(b => {
    const onScope = b.dataset.value === state.scope;
    b.classList.toggle('on', onScope);
    b.setAttribute('aria-pressed', onScope ? 'true' : 'false');
  });
  $('#clearSearch').hidden = !state.query;
  const sb = $('#searchBox');
  if (sb) sb.classList.toggle('has-q', !!state.query);
}

function renderMain() {
  const el = $('#view');
  const q = state.query;
  const isBroadsheet = !state.dbError && !q && state.route.name === 'home' && state.subjects.length > 0;
  el.classList.toggle('is-v5-broadsheet', isBroadsheet);
  let html;
  if (state.dbError) html = dbErrorView();
  else if (q && (state.route.name !== 'subject' || state.scope === 'all')) html = searchView();
  else if (state.route.name === 'library') html = libraryView();
  else if (state.route.name === 'schedule') html = scheduleView();
  else if (state.route.name === 'review') html = reviewView();
  else if (state.route.name === 'me') html = meView();
  else if (state.route.name === 'subject') html = subjectView();
  else html = todayView();
  el.innerHTML = html;
  updateTopbar();
  refreshIcons();
  hydrateThumbnails(el);
  if (q && (state.route.name !== 'subject' || state.scope === 'all')) hydrateFullTextSearch(q, null);
  else if (q && state.route.name === 'subject') hydrateFullTextSearch(q, state.route.id);
  if (state.route.name === 'review') hydrateFlashcardImages(el);
  syncScheduleLiveTicker();
}

function emptyView({ title, text, actions = '' }) {
  return `<div class="empty"><div class="art" aria-hidden="true"><i></i><i></i><i></i></div><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="acts">${actions}</div></div>`;
}
function dbErrorView() {
  return `<div class="empty is-error">
    <div style="font-size:3rem">⚠️</div><h3>تعذّر فتح قاعدة البيانات</h3>
    <p>${esc(friendlyError(state.dbError))}</p>
    <p style="font-weight:700">يحتاج التطبيق إلى IndexedDB لحفظ الملفات. تأكد من عدم استخدام وضع التصفح الخاص ومن السماح بالتخزين للموقع.</p>
    <div class="acts"><button class="btn btn-lg btn-yellow" data-action="retry-db">${ic('refresh-cw')} إعادة المحاولة</button></div></div>`;
}

function v5SegBarHtml(pct, col, total = 10) {
  const safePct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const filled = Math.round((safePct / 100) * total);
  const styleCol = col ? `style="--seg-c:${col}"` : '';
  let cells = '';
  for (let i = 0; i < total; i++) cells += `<i class="${i < filled ? 'on' : ''}"></i>`;
  return `<div class="v5-seg-bar" ${styleCol} role="progressbar" aria-valuenow="${safePct}" aria-valuemin="0" aria-valuemax="100">${cells}</div>`;
}

function v5AnalogDialSvg(pct, size = 86) {
  const safePct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const arcLen = 141.37; // 270 deg of r=30 circle (2*pi*30*0.75)
  const fillLen = ((safePct / 100) * arcLen).toFixed(1);
  const strokeCol = safePct >= 75 ? 'var(--yellow)' : (safePct >= 40 ? 'var(--accent)' : 'var(--coral)');
  return `<div class="v5-dial" style="width:${size}px;height:${size}px" aria-label="الجاهزية ${safePct}%">
    <svg viewBox="0 0 80 80" style="width:${size}px;height:${size}px" aria-hidden="true">
      <circle cx="40" cy="40" r="30" fill="none" stroke="var(--surface-3)" stroke-width="10" stroke-dasharray="141.37 188.5" transform="rotate(135 40 40)"/>
      <circle cx="40" cy="40" r="30" fill="none" stroke="${strokeCol}" stroke-width="10" stroke-dasharray="${fillLen} 188.5" transform="rotate(135 40 40)"/>
    </svg>
    <span class="v5-dial-val mono" style="font-size:${size < 70 ? '.9rem' : '1.15rem'}">${safePct}%</span>
  </div>`;
}

function renderHeatmapHtml() {
  const days = getLast7DaysActivity();
  const maxM = Math.max(20, ...days.map(d => d.mins));
  const weekTotal = days.reduce((a, d) => a + d.mins, 0);
  const shortDay = lbl => ({ 'أحد': 'أح', 'إثنين': 'إث', 'ثلاثاء': 'ث', 'أربعاء': 'أر', 'خميس': 'خ', 'جمعة': 'ج', 'سبت': 'س' }[lbl] || lbl);
  const cols = days.map(d => {
    const lit = d.mins > 0 ? Math.max(1, Math.min(8, Math.round((d.mins / maxM) * 8))) : 0;
    let dots = '';
    for (let k = 0; k < 8; k++) dots += `<i class="${k < lit ? 'on' : ''}"></i>`;
    return `<div class="v5-mcol ${d.isToday ? 'is-today' : ''}" title="${esc(d.label)}: ${d.mins} دقيقة">
      <span class="v5-mval mono">${d.mins ? d.mins : '·'}</span>
      <div class="v5-mstack" aria-hidden="true">${dots}</div>
      <span class="v5-mday">${d.isToday ? 'اليوم' : shortDay(d.label)}</span>
    </div>`;
  }).join('');
  return { html: `<div class="v5-matrix">${cols}</div>`, weekTotal };
}

function subjectCardHtml(s, c) {
  const total = c[s.id] || 0;
  const lecs = state.lectures.filter(l => l.subjectId === s.id);
  const read = lecs.filter(l => l.read).length;
  const dueTapes = lecs.reduce((sum, l) => sum + getLectureTapeStats(l).due, 0);
  const pct = total ? Math.round(read / total * 100) : 0;
  const ready = window.StudyEngine ? window.StudyEngine.computeSubjectReadiness(s.id, state.cardsCache) : { score: pct, level: pct >= 75 ? 'hi' : (pct >= 40 ? 'mid' : 'lo') };
  const exam = getExamCountdown(s.examDate, total - read);
  const col = safeColor(s.color);
  const tabLabel = (s.semester || '').trim() || 'مجلد مادة';
  return `<a class="card subj-card v5-folder-wrap" href="#/subject/${encodeURIComponent(s.id)}" style="--c:${col}" data-pat="${patternForColor(col)}">
    <div class="v5-folder-tab"><span>${esc(tabLabel)}</span><span>•</span><span class="mono">${total} PDF</span></div>
    <div class="v5-folder-body">
      <div class="v5-folder-top">
        <div style="display:flex;align-items:center;gap:.65rem;min-width:0;flex:1">
          <span class="v5-folder-ic" aria-hidden="true">${esc(s.icon || '📘')}</span>
          <div style="min-width:0;flex:1">
            <h3 style="font-size:1rem;font-weight:900;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</h3>
            <div style="font-size:.78rem;font-weight:700;color:var(--muted)">مقروءة <span class="mono">${read}/${total}</span> • ${dueTapes > 0 ? `${dueTapes} مستحق للمراجعة` : 'المراجعة منتظمة'}</div>
          </div>
        </div>
        <span class="ready-pill ${ready.level} mono" title="مؤشر جاهزية الامتحان">${ready.score}%</span>
      </div>
      ${v5SegBarHtml(ready.score, col, 10)}
      <div class="v5-folder-foot">
        ${exam ? `<span class="badge exam-badge ${exam.cls}" title="موعد الامتحان: ${esc(s.examDate)}">${ic('alarm-clock')} ${esc(exam.label)}</span>` : `<span class="v5-chip">${pct === 100 && total > 0 ? 'مكتمل ✔' : `${total - read} متبقية`}</span>`}
        <span style="color:var(--muted)">فتح المجلد ←</span>
      </div>
    </div>
  </a>`;
}

function todayGreeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'صباح الخير ☀️';
  if (h >= 12 && h < 17) return 'طاب يومك 🌤️';
  return 'مساء الخير 🌙';
}

function todayView() {
  const subjects = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const streak = getStudyStreak();
  const dateLabel = (() => {
    try { return new Date().toLocaleDateString('ar-IQ', { weekday: 'long', day: 'numeric', month: 'long' }); }
    catch (e) { return formatDate(Date.now()); }
  })();

  // شاشة الترحيب للمستخدم الجديد (Onboarding) — محافظة على كلاس .hero و .deco لتوافق ثيم الكرسمس
  if (!subjects.length) {
    return `
      <div class="today-head">
        <div>
          <h1>${todayGreeting()}</h1>
          <div class="today-sub">${esc(dateLabel)}</div>
        </div>
        <div class="today-pills">
          <button type="button" class="btn btn-sm btn-yellow" data-action="open-focus">${ic('headphones')} غرفة التركيز</button>
          <button type="button" class="btn btn-sm btn-accent" data-action="add-subject">${ic('plus')} مادة جديدة</button>
        </div>
      </div>
      <section class="card elev-l2 hero">
        <div class="deco" aria-hidden="true">📄</div>
        <span class="sticker" style="align-self:flex-start">مكتبة المحاضرات V5 • Swiss-Industrial Studio</span>
        <h1>استوديو المذاكرة الجامعية المتكامل 👋</h1>
        <p>نظّم محاضرات الـ PDF، ابحث داخل محتوى كل الملفات أوفلاين، راجع بالبطاقات المرئية، وخطّط لامتحاناتك بذكاء.</p>
        <div class="acts">
          <button type="button" class="btn btn-lg btn-yellow" data-action="add-subject">${ic('plus')} أنشئ أول مادة</button>
          <button type="button" class="btn btn-lg btn-mint" data-action="demo-subject">${ic('sparkles')} جرّب بمادة تجريبية</button>
          <button type="button" class="btn btn-lg" data-action="import">${ic('upload')} استيراد نسخة احتياطية</button>
        </div>
      </section>
      <section class="card onboard-card" style="margin-top:1.15rem">
        <div class="onboard-top">
          <div><h2 style="font-size:1.1rem;font-weight:900">ابدأ في 3 خطوات سريعة</h2><p class="today-sub">ملفاتك محفوظة محلياً ويمكنك مزامنتها بـ Google Drive بأي وقت.</p></div>
        </div>
        <div class="onboard-steps">
          <div class="onboard-step"><span class="os-num">01</span><h3>أضف موادك الدراسية</h3><p>حدّد لوناً وأيقونة وموعد الامتحان لكل مادة ليحسب التطبيق الجاهزية وخطة اليوم.</p></div>
          <div class="onboard-step"><span class="os-num">02</span><h3>ارفع محاضراتك دفعة واحدة</h3><p>اسحب ملفات PDF أو شاركها من تلگرام/واتساب مباشرة إلى التطبيق.</p></div>
          <div class="onboard-step"><span class="os-num">03</span><h3>ذاكر وراجع بذكاء</h3><p>استخدم استوديو القراءة الصافي، الدفتر المقسوم، وبطاقات Image Occlusion.</p></div>
        </div>
      </section>` + homeScheduleStripHtml();
  }

  // حسابات لوحة القيادة السويسرية (The Swiss Study Broadsheet — Plan A)
  const c = counts();
  const dueCardsCount = getAllDueReviewCount();
  const readinessAll = subjects.map(s => {
    const total = c[s.id] || 0;
    const read = state.lectures.filter(l => l.subjectId === s.id && l.read).length;
    const ready = window.StudyEngine
      ? window.StudyEngine.computeSubjectReadiness(s.id, state.cardsCache)
      : { score: total ? Math.round((read / total) * 100) : 0, readPct: total ? Math.round((read / total) * 100) : 0, masteryPct: 0, level: 'mid' };
    const ex = getExamCountdown(s.examDate, total - read);
    return { s, ready, ex, unread: total - read };
  });
  const avgReady = readinessAll.length ? Math.round(readinessAll.reduce((a, x) => a + x.ready.score, 0) / readinessAll.length) : 0;
  const avgReadPct = readinessAll.length ? Math.round(readinessAll.reduce((a, x) => a + (x.ready.readPct || 0), 0) / readinessAll.length) : 0;
  const avgMasteryPct = readinessAll.length ? Math.round(readinessAll.reduce((a, x) => a + (x.ready.masteryPct || 0), 0) / readinessAll.length) : 0;
  const upcomingExams = readinessAll.filter(x => x.ex && !x.ex.expired).sort((a, b) => a.ex.days - b.ex.days);
  const nearestExam = upcomingExams[0] || null;
  const dialTarget = nearestExam ? nearestExam.ready : { score: avgReady, readPct: avgReadPct, masteryPct: avgMasteryPct };
  const consistencyPct = Math.min(100, streak > 0 ? Math.min(100, 40 + streak * 12) : (getTotalStudyMinutes() > 0 ? 35 : 0));

  // شريط التليميتري العلوي (Telemetry Ticker)
  const tickerHtml = `
    <div class="v5-ticker">
      <div class="v5-ticker-grp">
        <span style="display:inline-flex;align-items:center;gap:.45rem"><i class="v5-led is-live" aria-hidden="true"></i>${todayGreeting()} • ${esc(dateLabel)}</span>
        <span class="v5-chip mono" title="سلسلة أيام المذاكرة المتتالية">STREAK: ${String(streak).padStart(2, '0')}d</span>
      </div>
      <div class="v5-ticker-grp">
        <span class="mono" style="color:var(--muted)">READY AVG: <b style="color:var(--ink)">${avgReady}%</b></span>
        <a href="#/review" class="v5-chip ${dueCardsCount > 0 ? 'is-lime' : ''}">${dueCardsCount > 0 ? `${dueCardsCount} بطاقة مستحقة` : 'المراجعة مكتملة ✔'}</a>
        <button type="button" class="btn btn-sm btn-yellow" data-action="open-five-min" title="جلسة مراجعة خاطفة لمدة 5 دقائق بين المحاضرات">${ic('zap')} لدي 5 دقائق</button>
        <button type="button" class="btn btn-sm btn-accent" data-action="add-subject">${ic('plus')} مادة</button>
      </div>
    </div>`;

  // 01 / استكمل دراستك (8 أعمدة)
  const recentLec = state.lectures.slice().sort((a, b) =>
    ((Number(b.lastOpenedAt) || 0) - (Number(a.lastOpenedAt) || 0)) ||
    ((a.read ? 1 : 0) - (b.read ? 1 : 0)) ||
    ((Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
  )[0] || null;

  let c01Html = '';
  if (recentLec) {
    const rs = subjectById(recentLec.subjectId) || { id: '', name: 'مادة', color: '#FF90E8', icon: '📘', semester: '' };
    const lp = Math.max(1, parseInt(recentLec.lastPage, 10) || 1);
    const pg = Math.max(0, parseInt(recentLec.pages, 10) || 0);
    const rPct = pg > 0 ? Math.min(100, Math.round((lp / pg) * 100)) : (recentLec.read ? 100 : 0);
    const rCol = safeColor(rs.color);
    c01Html = `
      <section class="v5-cell v5-c01">
        <div class="v5-sec-bar">
          <span class="v5-sec-tag">01 / استكمل دراستك</span>
          <a href="#/subject/${encodeURIComponent(rs.id)}" class="mono" style="font-size:.78rem;font-weight:900;color:var(--muted);text-decoration:none">${esc(rs.name)}${rs.semester ? ' • ' + esc(rs.semester) : ''}</a>
        </div>
        <div class="v5-hero-split">
          <div class="v5-hero-copy">
            <h1>${esc(recentLec.name)}</h1>
            <div class="v5-seg-wrap">
              <div class="v5-seg-meta">
                <span>تقدم القراءة المقطّع</span>
                <span class="mono">${pg ? `ص ${lp} / ${pg} (${rPct}%)` : (recentLec.read ? 'مقروءة ✔ 100%' : 'محاضرة جديدة')}</span>
              </div>
              ${v5SegBarHtml(rPct, 'var(--accent)', 12)}
            </div>
            <div style="display:flex;gap:.55rem;flex-wrap:wrap;padding-top:.2rem">
              <button type="button" class="btn btn-lg btn-accent" data-action="view" data-id="${esc(recentLec.id)}">${ic('play')} ${lp > 1 ? 'افتح استوديو القراءة ←' : 'ابدأ القراءة ←'}</button>
              <a class="btn btn-lg" href="#/subject/${encodeURIComponent(rs.id)}">فهرس المادة</a>
            </div>
          </div>
          <div class="v5-cover-tilt" data-action="view" data-id="${esc(recentLec.id)}" role="button" tabindex="0" aria-label="فتح ${esc(recentLec.name)}" style="--c:${rCol}">
            <span class="v5-cover-sticker mono">${esc(recentLec.tag || 'PDF')}</span>
            <div class="v5-cover-inner">
              <img data-thumb-id="${esc(recentLec.id)}" alt="" hidden>
              <div class="th-fallback v5-cover-mock">
                <div class="cm-hd">${esc(rs.name)}</div>
                <div class="cm-l w80"></div>
                <div class="cm-l"></div>
                <div class="cm-box" aria-hidden="true">${esc(rs.icon || '📘')}</div>
                <div class="cm-l"></div>
              </div>
            </div>
          </div>
        </div>
      </section>`;
  } else {
    c01Html = `
      <section class="v5-cell v5-c01">
        <div class="v5-sec-bar">
          <span class="v5-sec-tag">01 / ابدأ دراستك</span>
          <span class="mono" style="font-size:.78rem;color:var(--muted)">${subjects.length} مادة جاهزة</span>
        </div>
        <div class="v5-hero-copy">
          <h1>موادك جاهزة — ارفع أول محاضرة PDF</h1>
          <p style="font-size:.9rem;font-weight:700;color:var(--muted)">افتح مجلد المادة واسحب ملفاتك لبدء التظليل، الدفتر المقسوم، والفهرسة التلقائية للبحث العميق.</p>
          <div style="display:flex;gap:.55rem;flex-wrap:wrap">
            <a class="btn btn-lg btn-accent" href="#/subject/${encodeURIComponent(subjects[0].id)}">${ic('upload')} رفع لأول مادة ←</a>
            <button type="button" class="btn btn-lg btn-yellow" data-action="demo-subject">${ic('sparkles')} إضافة مادة تجريبية</button>
          </div>
        </div>
      </section>`;
  }

  // 02 / عداد الجاهزية التناظري + 03 / وحدة التركيز المدمجة الحية (4 أعمدة)
  const fs = window.StudyEngine ? window.StudyEngine.focusState : { secLeft: 1500, running: false, soundMode: 'off' };
  const fmm = String(Math.floor(Math.max(0, fs.secLeft) / 60)).padStart(2, '0');
  const fss = String(Math.max(0, fs.secLeft) % 60).padStart(2, '0');
  const asideHtml = `
    <aside class="v5-aside-col">
      <div class="v5-c02">
        <div class="v5-sec-bar">
          <span style="font-size:.78rem;font-weight:900"><span class="mono">02</span> / مؤشر الجاهزية</span>
          ${nearestExam
            ? `<a href="#/subject/${encodeURIComponent(nearestExam.s.id)}" class="v5-chip is-coral" title="${esc(nearestExam.s.name)}">${esc(nearestExam.ex.label)}</a>`
            : `<button type="button" class="v5-chip" data-action="open-exam-plan" style="cursor:pointer">حدّد امتحاناً</button>`}
        </div>
        <div class="v5-dial-row">
          ${v5AnalogDialSvg(dialTarget.score, 86)}
          <div class="v5-dial-stats">
            <div><span style="color:var(--muted)">القراءة</span><span class="mono">${dialTarget.readPct || 0}%</span></div>
            <div><span style="color:var(--muted)">البطاقات</span><span class="mono">${dialTarget.masteryPct || 0}%</span></div>
            <div><span style="color:var(--muted)">المواظبة</span><span class="mono" style="color:var(--mint)">${consistencyPct}%</span></div>
          </div>
        </div>
      </div>

      <div class="v5-c03">
        <div class="v5-focus-readout">
          <div class="v5-focus-lbl"><i id="v5FocusLed" class="v5-led ${fs.running ? 'is-live' : 'is-idle'}" aria-hidden="true"></i><span><span class="mono">03</span> / مؤقت التركيز المباشر</span></div>
          <div id="v5FocusClock" class="v5-focus-num mono">${fmm}:${fss}</div>
        </div>
        <div class="v5-focus-ctrls">
          <button type="button" id="v5FocusToggle" class="btn btn-sm ${fs.running ? 'btn-coral' : 'btn-yellow'}" data-action="v5-focus-toggle">${fs.running ? '⏸ إيقاف' : '▶ تركيز'}</button>
          <button type="button" id="v5FocusSound" class="btn btn-sm btn-icon ${fs.soundMode !== 'off' ? 'btn-mint' : ''}" data-action="v5-focus-sound" aria-pressed="${fs.soundMode !== 'off' ? 'true' : 'false'}" title="تبديل أنغام لوفي الهادئة مباشرة" aria-label="تبديل صوت التركيز">🎹</button>
          <button type="button" class="btn btn-sm btn-icon" data-action="open-focus" title="إعدادات غرفة التركيز والأصوات الـ 5" aria-label="غرفة التركيز">${ic('sliders-horizontal')}</button>
        </div>
      </div>
    </aside>`;

  // 04 / خطة اليوم للامتحان التفاعلية (7 أعمدة)
  const planTasks = window.StudyEngine ? window.StudyEngine.ensureAndGetTodayPlanTasks() : [];
  const planDone = planTasks.filter(t => t.done).length;
  let c04Inner = '';
  if (planTasks.length) {
    c04Inner = `
      <div class="v5-task-box">
        ${planTasks.slice(0, 5).map(t => `
          <div class="v5-task-row ${t.done ? 'is-done' : ''}">
            <button type="button" class="v5-task-chk" data-action="toggle-plan-task" data-sub="${esc(t.subjectId)}" data-id="${esc(t.id)}" data-lid="${esc(t.lectureId || '')}" aria-label="${t.done ? 'إلغاء الإنجاز' : 'تعليم كمنجز'}">${t.done ? '✓' : ''}</button>
            <div class="v5-task-info">
              <div class="v5-task-title">${esc(t.title)} ${t.overdue ? `<span class="v5-chip is-coral">متأخرة</span>` : ''} ${t.important ? `<span class="v6-badge is-imp">★ فاينل</span>` : ''} ${t.difficulty === 'hard' ? `<span class="v6-badge is-hard">🔥 صعب</span>` : ''}</div>
              <div class="v5-task-sub">${esc(t.subjectIcon + ' ' + t.subjectName)}${t.tag ? ' • ' + esc(t.tag) : ''}</div>
            </div>
            ${t.done
              ? `<span class="v5-chip is-mint mono">تم ✓</span>`
              : (t.lectureId
                ? `<button type="button" class="btn btn-sm btn-accent" data-action="view" data-id="${esc(t.lectureId)}">ابدأ ←</button>`
                : `<a class="btn btn-sm btn-yellow" href="#/review">راجع ←</a>`)}
          </div>`).join('')}
      </div>`;
  } else {
    c04Inner = `
      <div class="v5-task-box">
        <div class="v5-task-row">
          <div class="v5-task-info">
            <div class="v5-task-title">${dueCardsCount > 0 ? `لديك ${dueCardsCount} بطاقة وشريط مستحق للمراجعة اليوم` : 'لا توجد مهام امتحان مجدولة لليوم بعد'}</div>
            <div class="v5-task-sub">${dueCardsCount > 0 ? 'ابدأ جلسة استذكار سريعة بنظام SM-2 لتثبيت معلوماتك.' : 'أضف موعد امتحان لأي مادة ليُنشئ التطبيق خطة يومية تلقائية هنا.'}</div>
          </div>
          ${dueCardsCount > 0
            ? `<a class="btn btn-sm btn-yellow" href="#/review">ابدأ المراجعة ←</a>`
            : `<a class="btn btn-sm btn-accent" href="#/library">تحديد موعد امتحان</a>`}
        </div>
      </div>`;
  }
  const c04Html = `
    <section class="v5-cell v5-c04">
      <div class="v5-sec-bar">
        <span style="font-size:.8rem;font-weight:900"><span class="mono">04</span> / خطة اليوم للامتحان</span>
        <div style="display:flex;align-items:center;gap:.4rem;flex-wrap:wrap">
          ${planTasks.length ? `<span class="v5-chip mono">${planDone}/${planTasks.length} منجز</span>
            <button type="button" class="btn btn-sm" data-action="rebalance-plan" title="إعادة توزيع الخطة">${ic('refresh-cw')}</button>` : ''}
          <button type="button" class="btn btn-sm" data-action="open-exam-plan">الخطة الكاملة</button>
        </div>
      </div>
      ${c04Inner}
    </section>`;

  // 05 / نبض الأسبوع بنظام الماتريكس (5 أعمدة)
  const hm = renderHeatmapHtml();
  const c05Html = `
    <section class="v5-cell v5-c05">
      <div class="v5-sec-bar">
        <span style="font-size:.8rem;font-weight:900"><span class="mono">05</span> / نبض الأسبوع (Matrix)</span>
        <span class="v5-chip mono">${esc(fmtStudyTime(hm.weekTotal))}</span>
      </div>
      ${hm.html}
    </section>`;

  // أسفل الشبكة: شريط جدول اليوم + وصول سريع لأبرز 4 مواد
  const schedStrip = homeScheduleStripHtml();
  const quickSubsHtml = `
    <section>
      <div class="v5-sec-bar" style="margin-bottom:.65rem">
        <span style="font-size:.8rem;font-weight:900"><span class="mono">06</span> / وصول سريع لمجلداتك (${subjects.length})</span>
        <a href="#/library" class="bento-link">فتح خزانة المكتبة ←</a>
      </div>
      <div class="v5-quick-subs">
        ${subjects.slice(0, 4).map(s => {
          const total = c[s.id] || 0;
          const read = state.lectures.filter(l => l.subjectId === s.id && l.read).length;
          const rObj = readinessAll.find(x => x.s.id === s.id);
          const ready = rObj ? rObj.ready : { score: 0, level: 'lo' };
          return `<a class="exam-row" href="#/subject/${encodeURIComponent(s.id)}" style="--c:${safeColor(s.color)}">
            <span aria-hidden="true" style="font-size:1.25rem">${esc(s.icon || '📘')}</span>
            <div class="er-info">
              <div class="er-nm">${esc(s.name)}</div>
              <div class="er-meta">${read}/${total} مقروءة</div>
            </div>
            <span class="ready-pill ${ready.level} mono">${ready.score}%</span>
          </a>`;
        }).join('')}
      </div>
    </section>`;

  return tickerHtml +
    `<div class="v5-grid">${c01Html}${asideHtml}${c04Html}${c05Html}</div>` +
    `<div class="v5-below-pad">${schedStrip}${quickSubsHtml}</div>`;
}

function libraryView() {
  const allSubjects = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const semesters = Array.from(new Set(allSubjects.map(s => (s.semester || '').trim()).filter(Boolean)));
  if (state.semester !== 'all' && !semesters.includes(state.semester)) state.semester = 'all';
  const subjects = state.semester === 'all' ? allSubjects : allSubjects.filter(s => (s.semester || '').trim() === state.semester);
  const c = counts();
  const readCount = state.lectures.filter(l => l.read).length;
  const header = `
    <div class="v5-lib-head">
      <div>
        <span class="v5-eyebrow-mono">ARCHIVE / خزانة المواد الجامعية</span>
        <h1 style="font-size:clamp(1.35rem,2.6vw,1.75rem);font-weight:900;line-height:1.2">مجلداتك الدراسية (${allSubjects.length} مادة)</h1>
        <div class="today-sub">${state.lectures.length} محاضرة (${readCount} مقروءة) • ${esc(formatSize(totalSize()))}</div>
      </div>
      <div class="today-pills">
        <button type="button" class="btn btn-sm" data-action="index-pdfs" title="فهرسة نص جميع ملفات PDF للبحث العميق">${ic('search')} فهرسة البحث العميق</button>
        <button type="button" class="btn btn-sm" data-action="open-cmdk">${ic('sparkles')} بحث سريع</button>
        <button type="button" class="btn btn-accent" data-action="add-subject">${ic('plus')} مجلد مادة جديد</button>
      </div>
    </div>`;

  const semBar = semesters.length ? `
    <div class="sem-bar" role="tablist" aria-label="الفصول الدراسية">
      <span style="font-size:.8rem;font-weight:900;color:var(--muted)">${ic('layers')} الكورس:</span>
      <button type="button" class="sem-pill ${state.semester === 'all' ? 'on' : ''}" data-action="set-semester" data-value="all">الكل (${allSubjects.length})</button>
      ${semesters.map(sm => `<button type="button" class="sem-pill ${state.semester === sm ? 'on' : ''}" data-action="set-semester" data-value="${esc(sm)}">${esc(sm)} (${allSubjects.filter(x => (x.semester || '').trim() === sm).length})</button>`).join('')}
    </div>` : '';

  if (!allSubjects.length) {
    return header + emptyView({
      title: 'خزانة المواد فارغة حالياً',
      text: 'أنشئ أول مجلد مادة دراسية أو جرّب المادة التجريبية لاستكشاف كل المميزات.',
      actions: `<button type="button" class="btn btn-lg btn-accent" data-action="add-subject">${ic('plus')} أنشئ أول مادة</button>
        <button type="button" class="btn btn-lg btn-yellow" data-action="demo-subject">${ic('sparkles')} مادة تجريبية</button>`
    });
  }
  return header + semBar + `<div class="v5-folders-grid">${subjects.map(s => subjectCardHtml(s, c)).join('')}</div>`;
}

const fcImgUrls = new Map();
function hydrateFlashcardImages(root) {
  if (!root) return;
  Array.from(root.querySelectorAll('img[data-fc-id]')).forEach(img => {
    const cid = img.dataset.fcId;
    const card = (state.cardsCache || []).find(x => x.id === cid);
    if (!card || !card.imageBlob) return;
    let u = fcImgUrls.get(cid);
    if (!u) { u = URL.createObjectURL(card.imageBlob); fcImgUrls.set(cid, u); }
    img.src = u;
  });
}

function reviewView() {
  const list = getAllDueReviewLectures();
  const allCards = (state.cardsCache || []).slice();
  const deckSub = state.reviewDeck === 'all' ? null : state.reviewDeck;
  const filteredCards = deckSub ? allCards.filter(c => c.subjectId === deckSub) : allCards;
  const now = Date.now();
  const dueCards = filteredCards.filter(c => !c.nextReviewAt || c.nextReviewAt <= now);
  const masteredCards = filteredCards.filter(c => c.nextReviewAt && c.nextReviewAt > now).length;
  const tapeDue = list.reduce((a, x) => a + x.stats.due, 0);
  const totalDueDisplay = dueCards.length + list.reduce((a, x) => {
    // تجنّب العدّ المزدوج للأشرطة التي لها بطاقات occlusion بالفعل
    const occCount = allCards.filter(c => c.kind === 'occlusion' && c.lectureId === x.lecture.id).length;
    return a + Math.max(0, x.stats.due - occCount);
  }, 0);

  const hero = `
    <section class="card elev-l2 rev-hero">
      <div>
        <h1>استوديو المراجعة والبطاقات 🧠</h1>
        <div class="rev-stats">
          <span class="badge" style="background:var(--surface);color:var(--ink)">مستحقة الآن: <span class="mono">${totalDueDisplay}</span></span>
          <span class="badge" style="background:var(--surface);color:var(--ink)">بطاقات محفوظة: <span class="mono">${allCards.length}</span> (متقنة ${masteredCards})</span>
          <span class="badge" style="background:var(--surface);color:var(--ink)">شرائط PDF: <span class="mono">${tapeDue}</span></span>
        </div>
      </div>
      <div style="display:flex;gap:.5rem;flex-wrap:wrap">
        <button type="button" class="btn btn-yellow" data-action="add-card">${ic('plus')} بطاقة جديدة</button>
        <button type="button" class="btn btn-accent" data-action="open-exam-sim" data-id="${esc(state.reviewDeck || 'all')}" title="اختبار تجريبي بوقت حقيقي مع درجة وقائمة نقاط الضعف">${ic('trophy')} اختبار تجريبي بوقت</button>
        ${allCards.length ? `<button type="button" class="btn" data-action="export-anki">${ic('download')} تصدير لـ Anki</button>` : ''}
        ${dueCards.length && !state.fcSession ? `<button type="button" class="btn btn-mint" data-action="start-fc-session">${ic('play')} ابدأ جلسة البطاقات (${dueCards.length})</button>` : ''}
      </div>
    </section>`;

  // شريط اختيار المادة (Deck)
  const deckOpts = state.subjects.length ? `
    <div class="sem-bar" aria-label="تصفية حسب المادة">
      <span style="font-size:.8rem;font-weight:900;color:var(--muted)">المجموعة:</span>
      <button type="button" class="sem-pill ${state.reviewDeck === 'all' ? 'on' : ''}" data-action="set-review-deck" data-value="all">كل المواد (${allCards.length})</button>
      ${state.subjects.map(s => {
        const cnt = allCards.filter(c => c.subjectId === s.id).length;
        return `<button type="button" class="sem-pill ${state.reviewDeck === s.id ? 'on' : ''}" data-action="set-review-deck" data-value="${esc(s.id)}">${esc((s.icon || '📘') + ' ' + s.name)} (${cnt})</button>`;
      }).join('')}
    </div>` : '';

  // منصة دراسة البطاقات التفاعلية (SM-2 + Image Occlusion)
  let stageHtml = '';
  if (state.fcSession) {
    const sess = state.fcSession;
    const card = filteredCards.find(c => c.id === sess.queue[sess.idx]);
    if (!card) {
      state.fcSession = null;
      stageHtml = `<section class="fc-stage" style="text-align:center"><h2>🎉 أحسنت! أنهيت جلسة البطاقات بالكامل</h2><p class="today-sub">تمت جدولة كل بطاقة بذكاء عبر خوارزمية SM-2 للتكرار المتباعد.</p><div><button type="button" class="btn btn-accent" data-action="end-fc-session">العودة للاستوديو</button></div></section>`;
    } else {
      const sub = subjectById(card.subjectId);
      const ivs = window.StudyEngine ? window.StudyEngine.previewSm2Intervals(card) : { again: '10 د', hard: '1 يوم', good: '4 أيام', easy: '7 أيام' };
      const occ = card.kind === 'occlusion' && card.tapeRect;
      const r = card.tapeRect || { x: 0.2, y: 0.4, w: 0.4, h: 0.15 };
      stageHtml = `
        <div class="v5-stack-wrap">
          <div class="v5-stack-l2" aria-hidden="true"></div>
          <div class="v5-stack-l1" aria-hidden="true"></div>
          <section class="fc-stage" id="fcStage">
            <div class="v5-index-head">
              <div style="display:flex;align-items:center;gap:.45rem;flex-wrap:wrap">
                <span class="mono" style="font-size:.78rem;font-weight:900">INDEX CARD #${String(sess.idx + 1).padStart(2, '0')} / ${String(sess.queue.length).padStart(2, '0')}</span>
                ${sub ? `<span class="v5-chip">${esc((sub.icon || '📘') + ' ' + sub.name)}</span>` : ''}
                <span class="v5-chip is-accent">${occ ? 'Image Occlusion' : 'سؤال وجواب'}</span>
              </div>
              <div style="display:flex;gap:.35rem;align-items:center">
                <span class="mono" style="font-size:.7rem;color:var(--muted)">SM-2 ACTIVE</span>
                ${card.lectureId ? `<button type="button" class="btn btn-sm" data-action="view-page" data-id="${esc(card.lectureId)}" data-page="${card.pageNum || 1}">${ic('book-open')} ص ${card.pageNum || 1}</button>` : ''}
                <button type="button" class="btn btn-sm btn-icon" data-action="delete-card" data-id="${esc(card.id)}" title="حذف البطاقة" aria-label="حذف البطاقة">${ic('trash-2')}</button>
                <button type="button" class="btn btn-sm" data-action="end-fc-session">${ic('x')} إنهاء</button>
              </div>
            </div>
            <div class="v5-stack-body">
              <div class="fc-box">
                ${occ ? `
                  <div class="fc-occ-wrap">
                    <img data-fc-id="${esc(card.id)}" alt="بطاقة إخفاء مرئية">
                    <div class="fc-occ-mask ${sess.revealed ? 'is-revealed' : ''}" style="left:${(r.x * 100).toFixed(2)}%;top:${(r.y * 100).toFixed(2)}%;width:${(r.w * 100).toFixed(2)}%;height:${(r.h * 100).toFixed(2)}%">${sess.revealed ? '' : '؟'}</div>
                  </div>
                  <div class="today-sub">${sess.revealed ? 'قارن إجابتك مع النص المكشوف وقيّم مدى تذكّرك:' : 'تذكّر النص المخفي تحت الشريط ثم اضغط المفتاح أدناه'}</div>
                ` : `
                  <div class="fc-q">${esc(card.front)}</div>
                  ${card.imageBlob ? `<div class="fc-occ-wrap"><img data-fc-id="${esc(card.id)}" alt="صورة مرفقة للبطاقة"></div>` : ''}
                  ${sess.revealed ? `<div class="fc-a">${esc(card.back || '—')}</div>` : `<div class="today-sub">تذكّر الإجابة في ذهنك ثم اضغط المفتاح أدناه</div>`}
                `}
              </div>
              ${!sess.revealed ? `
                <button type="button" class="btn btn-lg btn-accent btn-block" data-action="fc-reveal">${ic('eye')} اكشف الإجابة <span class="v5-chip mono" style="font-size:.7rem">SPACE</span></button>
              ` : `
                <div class="fc-rate-row">
                  <button type="button" class="btn btn-coral fc-rate-btn" data-action="fc-rate" data-id="${esc(card.id)}" data-q="1"><span>[1] أعده</span><small class="mono">${esc(ivs.again)}</small></button>
                  <button type="button" class="btn fc-rate-btn" data-action="fc-rate" data-id="${esc(card.id)}" data-q="2"><span>[2] صعب</span><small class="mono">${esc(ivs.hard)}</small></button>
                  <button type="button" class="btn btn-mint fc-rate-btn" data-action="fc-rate" data-id="${esc(card.id)}" data-q="3"><span>[3] جيد</span><small class="mono">${esc(ivs.good)}</small></button>
                  <button type="button" class="btn btn-yellow fc-rate-btn" data-action="fc-rate" data-id="${esc(card.id)}" data-q="4"><span>[4] سهل</span><small class="mono">${esc(ivs.easy)}</small></button>
                </div>
              `}
            </div>
          </section>
        </div>`;
    }
  } else if (filteredCards.length) {
    stageHtml = `
      <section class="card" style="padding:1rem;margin-bottom:1.15rem;display:flex;align-items:center;justify-content:space-between;gap:.8rem;flex-wrap:wrap">
        <div>
          <h2 style="font-size:1.05rem;font-weight:900">🃏 بطاقات الاستذكار السريعة (${filteredCards.length})</h2>
          <p class="today-sub">${dueCards.length ? `لديك ${dueCards.length} بطاقة مستحقة الآن للمراجعة بخوارزمية SM-2.` : 'كل البطاقات في هذه المجموعة متقنة حالياً — يمكنك مراجعتها مراجعة حرة.'}</p>
        </div>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap">
          <button type="button" class="btn btn-accent" data-action="start-fc-session">${ic('play')} ${dueCards.length ? `مراجعة المستحق (${dueCards.length})` : `مراجعة حرة (${filteredCards.length})`}</button>
        </div>
      </section>`;
  }

  if (!list.length && !allCards.length) {
    return hero + emptyView({
      title: 'استوديو المراجعة جاهز لك',
      text: 'أنشئ بطاقة سؤال/جواب مباشرة، أو افتح أي محاضرة PDF واستخدم «شريط الإخفاء» لتتحوّل التعاريف والمعادلات تلقائياً إلى بطاقات Image Occlusion!',
      actions: `<button type="button" class="btn btn-lg btn-yellow" data-action="add-card">${ic('plus')} أنشئ أول بطاقة</button>
        <a class="btn btn-lg btn-accent" href="#/library">${ic('library')} تصفّح المكتبة</a>`
    });
  }

  const cardsHtml = list.length ? `
    <h2 class="section-title" style="margin-top:1.2rem">${ic('layers')} مراجعة مباشرة داخل ملفات الـ PDF <span class="badge mono">${list.length}</span><span class="bar"></span></h2>
    <div class="rev-grid">${list.map(({ lecture: l, subject: s, stats }) => {
      const col = safeColor(s ? s.color : '#FF90E8');
      const pct = stats.total ? Math.round((stats.mastered / stats.total) * 100) : 0;
      return `
        <article class="card rev-card" data-pat="${patternForColor(col)}" style="--c:${col}">
          <div class="rev-card-top">
            <div>
              <div class="rev-card-sub">${esc(s ? `${s.icon || '📘'} ${s.name}` : 'بدون مادة')}</div>
              <h3>${esc(l.name)}${l.tag ? ` <span class="badge mono">${esc(l.tag)}</span>` : ''}</h3>
            </div>
            <span class="badge ${stats.due ? 'exam-badge is-urgent' : 'exam-badge is-normal'}">${stats.due ? `مستحق ${stats.due}` : 'متقنة ✔'}</span>
          </div>
          <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
          <div class="row" style="justify-content:space-between;align-items:center;font-size:.82rem;font-weight:700;color:var(--muted)">
            <span>متقنة <span class="mono">${stats.mastered}/${stats.total}</span></span>
            <button type="button" class="btn btn-sm ${stats.due ? 'btn-mint' : ''}" data-action="review-lecture" data-id="${esc(l.id)}">${ic('play')} ${stats.due ? 'راجع داخل PDF' : 'مراجعة حرة'}</button>
          </div>
        </article>`;
    }).join('')}</div>` : '';

  return hero + deckOpts + stageHtml + cardsHtml;
}

function meView() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const curAccent = document.documentElement.dataset.accent || 'pink';
  const ds = window.DriveSync && window.DriveSync.getStatus ? window.DriveSync.getStatus() : null;
  const user = ds && ds.user;
  const readCount = state.lectures.filter(l => l.read).length;
  const totalStudy = getTotalStudyMinutes();
  const streak = getStudyStreak();
  const revList = getAllDueReviewLectures();
  const masteredTapes = revList.reduce((a, x) => a + x.stats.mastered, 0);
  const totalTapes = revList.reduce((a, x) => a + x.stats.total, 0);
  const hm = renderHeatmapHtml();
  const canInstall = !isStandalone() && (deferredPrompt || isIOS);
  const e = state.estimate;
  const usedStr = e && e.quota ? `${formatSize(e.usage || 0)} / ${formatSize(e.quota)}` : formatSize(totalSize());
  const dailyGoal = window.StudyEngine ? window.StudyEngine.getDailyFocusGoal() : 90;

  return `
    <div class="v5-lib-head">
      <div><span class="v5-eyebrow-mono">SYSTEM / الإعدادات والمظهر</span><h1 style="font-size:clamp(1.35rem,2.6vw,1.75rem);font-weight:900">أنا والإعدادات</h1><div class="today-sub">V5 • Swiss-Industrial Neo-Brutalism (البوب العصري × بنفسجي دخاني)</div></div>
    </div>
    <div class="me-grid">
      <section class="card me-card">
        <h2>${ic('cloud')} المزامنة عبر Google Drive</h2>
        ${user ? `
          <div class="me-pref-row">
            <div style="min-width:0">
              <div style="font-weight:900;overflow:hidden;text-overflow:ellipsis">${esc(user.name)}</div>
              <div style="font-size:.8rem;color:var(--muted);direction:ltr;text-align:start">${esc(user.email)}</div>
            </div>
            <span class="badge">${esc(ds.label || 'متصل')}</span>
          </div>
          <div style="display:flex;gap:.5rem;flex-wrap:wrap">
            <button type="button" class="btn btn-mint grow" data-action="sync-now-me">${ic('refresh-cw')} مزامنة الآن</button>
            <button type="button" class="btn grow" data-action="cloud">${ic('settings')} إدارة الحساب</button>
          </div>
        ` : `
          <p style="font-size:.88rem;font-weight:700;color:var(--muted)">سجّل الدخول بحساب Google لمزامنة محاضراتك، ملاحظاتك، جدولك، وتقدم المراجعة بين الموبايل واللابتوب.</p>
          <button type="button" class="btn btn-mint btn-block" data-action="cloud">${ic('log-in')} ربط حساب Google Drive</button>
        `}
      </section>

      <section class="card me-card">
        <h2>${ic('flame')} إحصائيات المذاكرة والتركيز</h2>
        <div class="me-stat-row">
          <div class="me-mini-stat"><div class="mk">سلسلة الأيام</div><div class="mv mono">🔥 ${streak}</div></div>
          <div class="me-mini-stat"><div class="mk">وقت المذاكرة</div><div class="mv">${esc(fmtStudyTime(totalStudy))}</div></div>
          <div class="me-mini-stat"><div class="mk">محاضرات مقروءة</div><div class="mv mono">${readCount}/${state.lectures.length}</div></div>
          <div class="me-mini-stat"><div class="mk">بطاقات وشرائط</div><div class="mv mono">${(state.cardsCache || []).length + totalTapes}</div></div>
        </div>
        ${hm.html}
        <button type="button" class="btn btn-yellow btn-block" data-action="open-focus">${ic('headphones')} فتح غرفة التركيز (الهدف اليومي: ${dailyGoal} د)</button>
      </section>

      <section class="card me-card">
        <h2>${ic('palette')} المظهر والألوان (Neo-Brutalism)</h2>
        <div class="me-pref-row">
          <div><div style="font-weight:900">الوضع الليلي (بنفسجي دخاني)</div><div style="font-size:.78rem;color:var(--muted)">${dark ? 'مفعّل — خلفية بنفسجية دخانية مريحة للعين' : 'الوضع الفاتح — البوب العصري'}</div></div>
          <button type="button" class="v5-rocker ${dark ? 'is-dark' : ''}" data-action="toggle-theme" role="switch" aria-checked="${dark ? 'true' : 'false'}" aria-label="تبديل الوضع الليلي والفاتح"><span class="v5-rocker-track">${ic('sun', 'r-sun')}${ic('moon', 'r-moon')}</span><span class="v5-rocker-thumb" aria-hidden="true"></span></button>
        </div>
        <div>
          <div style="font-weight:900;font-size:.88rem;margin-bottom:.45rem">لون التمييز الرئيسي</div>
          <div class="accent-row" role="radiogroup" aria-label="لون التمييز">
            ${ACCENT_THEMES.map(a => `<button type="button" class="accent-dot ${curAccent === a.id ? 'on' : ''}" data-action="set-accent" data-value="${a.id}" style="--ac:${a.hex}" role="radio" aria-checked="${curAccent === a.id}" aria-label="${a.name}" title="${a.name}">${ic('check')}</button>`).join('')}
          </div>
        </div>
      </section>

      <section class="card me-card">
        <h2>${ic('hard-drive')} البحث العميق والتخزين والنسخ الاحتياطي</h2>
        <div class="me-pref-row">
          <span>المساحة المستخدمة</span>
          <span class="badge mono">${esc(usedStr)}</span>
        </div>
        ${(() => {
          const uc = parseInt(prefGet('pdf-users-count-v1') || '0', 10) || 0;
          return `<button type="button" class="btn btn-sm btn-block users-badge" id="meUsersBadge" data-action="users-info" ${uc > 0 ? '' : 'hidden'}><span class="u-dot" aria-hidden="true"></span>${ic('users')}<span>عدد مستخدمي التطبيق:</span><span class="mono" id="meUsersCount">${esc(formatUsersCount(uc))}</span></button>`;
        })()}
        <button type="button" class="btn btn-accent btn-block" data-action="index-pdfs">${ic('search')} فهرسة نص كل ملفات الـ PDF للبحث العميق</button>
        <div style="display:flex;gap:.5rem;flex-wrap:wrap">
          <button type="button" class="btn btn-mint grow" data-action="export">${ic('download')} تصدير نسخة كاملة</button>
          <button type="button" class="btn btn-purple grow" data-action="import">${ic('upload')} استيراد نسخة</button>
        </div>
        ${canInstall ? `<button type="button" class="btn btn-coral btn-block" data-action="install">${ic('download')} تثبيت التطبيق على الجهاز</button>` : ''}
        <a class="btn btn-sm btn-block" href="./privacy.html" target="_blank" rel="noopener">${ic('shield-check')} سياسة الخصوصية والأمان</a>
      </section>
    </div>`;
}

function homeView() { return todayView(); }

/* ----- إنشاء مادة تجريبية حقيقية للمستخدم الجديد (PDF + ملاحظة + شريطي حفظ) ----- */
function buildSamplePdfBlob() {
  const escPdf = s => s.replace(/([\\()])/g, '\\$1');
  const pagesText = [
    ['PDF Library V5 - Demo Lecture', 'Chapter 1: Operating Systems Basics', '1. Process: A program currently in execution.', '2. Thread: Lightweight unit of CPU execution.', '3. Deadlock: Processes waiting for each other forever.', 'Tip: Try Highlight, Sticky Notes, and Active Recall Tapes!'],
    ['Page 2 - Quick Exam Review', 'CPU Scheduling Algorithms:', '- FCFS: First-Come, First-Served (non-preemptive)', '- SJF: Shortest Job First (optimal average wait)', '- Round Robin: Time quantum based fair scheduling', 'Try the 90-degree Rotate button or Pomodoro timer above!']
  ];
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>');
  pagesText.forEach((lines, idx) => {
    const contentId = idx === 0 ? 4 : 6;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 7 0 R >> >> >>`);
    let stream = 'BT /F1 22 Tf 50 760 Td (' + escPdf(lines[0]) + ') Tj /F1 14 Tf 0 -44 Td ';
    for (let k = 1; k < lines.length; k++) {
      stream += `(${escPdf(lines[k])}) Tj 0 -36 Td `;
    }
    stream += 'ET';
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: 'application/pdf' });
}

async function createDemoSubject() {
  if (!requireDB()) return;
  const now = Date.now();
  const examDt = new Date(now + 6 * 86400000);
  const p2 = v => String(v).padStart(2, '0');
  const examDate = `${examDt.getFullYear()}-${p2(examDt.getMonth() + 1)}-${p2(examDt.getDate())}`;
  const sub = {
    id: uid(), name: 'أنظمة التشغيل (تجريبية)', color: '#3870FF', icon: '💻',
    semester: 'الكورس الأول 2026', examDate, createdAt: now, updatedAt: now
  };
  const blob = buildSamplePdfBlob();
  const lecId = uid();
  const lec = {
    id: lecId, subjectId: sub.id, name: 'مقدمة في أنظمة التشغيل والعمليات',
    tag: 'م1', chapter: 'نظري', originalName: 'Demo_OS_Lec1.pdf', size: blob.size, type: 'application/pdf',
    createdAt: now, updatedAt: now, metaUpdatedAt: now, annotationsUpdatedAt: now,
    read: false, lastPage: 1, pages: 2,
    annotations: {
      '1': [
        { id: uid(), t: 'note', c: '#FFDE00', x: 0.78, y: 0.22, text: 'مهم للامتحان: فرّق بين Process و Thread، وتذكّر شروط Deadlock الأربعة!' },
        { id: uid(), t: 'tape', c: '#00E676', x1: 0.22, y1: 0.19, x2: 0.74, y2: 0.23 },
        { id: uid(), t: 'tape', c: '#FFDE00', x1: 0.22, y1: 0.27, x2: 0.76, y2: 0.31 }
      ]
    },
    bookmarks: [1]
  };
  try {
    await dbPutSubjects([sub]);
    await dbPutLecture(lec, blob);
    state.subjects.push(sub);
    state.lectures.push(lec);
    if (window.StudyEngine) {
      await window.StudyEngine.createQaCard({
        subjectId: sub.id, lectureId: lecId, pageNum: 1,
        front: 'ما الفرق الأساسي بين Process و Thread؟',
        back: 'الـ Process برنامج كامل بذاكرة معزولة، بينما الـ Thread وحدة تنفيذ خفيفة داخل نفس الـ Process وتشاركها الذاكرة.'
      });
      state.cardsCache = await window.StudyEngine.getAllCards();
      window.StudyEngine.generateExamPlanForSubject(sub.id);
    }
    window.DriveSync && window.DriveSync.notifyChange();
    location.hash = '#/subject/' + encodeURIComponent(sub.id);
    toast('تم إنشاء مادة تجريبية مع خطة امتحان وبطاقة استذكار وبحث عميق ✨', 'success', 5000);
    generateThumbnailForLecture(lecId, blob, 0);
    if (window.StudyEngine) window.StudyEngine.indexLecturePdf(lecId, blob);
  } catch (e) {
    toast('تعذّر إنشاء المادة التجريبية: ' + friendlyError(e), 'error');
  }
}

function subjectVisibleList(s) {
  let list = state.lectures.filter(l => l.subjectId === s.id && matchesQuery(l, state.query, false));
  if (state.filter === 'read') list = list.filter(l => l.read);
  if (state.filter === 'unread') list = list.filter(l => !l.read);
  return sortLectures(list);
}

function bulkBarHtml() {
  const n = state.selected.size;
  const dis = n === 0 ? ' disabled' : '';
  return `
    <div class="bulk-bar" id="bulkBar" role="toolbar" aria-label="إجراءات المحاضرات المحددة">
      <span class="bulk-count"><span class="mono" id="bulkCount">${n}</span> محددة</span>
      <button type="button" class="btn btn-sm" data-action="select-all">${ic('check-check')} تحديد الكل</button>
      <button type="button" class="btn btn-sm btn-mint" data-action="bulk-read"${dis}>${ic('check-circle-2')} مقروءة</button>
      <button type="button" class="btn btn-sm" data-action="bulk-unread"${dis}>${ic('circle')} غير مقروءة</button>
      <button type="button" class="btn btn-sm btn-yellow" data-action="bulk-tag"${dis}>${ic('tag')} وسم</button>
      <button type="button" class="btn btn-sm btn-purple" data-action="bulk-move"${dis}>${ic('folder-input')} نقل</button>
      <button type="button" class="btn btn-sm btn-coral" data-action="bulk-delete"${dis}>${ic('trash-2')} حذف</button>
      <button type="button" class="btn btn-sm" data-action="toggle-select-mode">${ic('x')} إنهاء</button>
    </div>`;
}

function updateSelectionUI() {
  $$('.lec.selectable').forEach(card => {
    const on = state.selected.has(card.dataset.id);
    card.classList.toggle('is-selected', on);
    const cb = card.querySelector('.sel-cb');
    if (cb) cb.checked = on;
  });
  const c = $('#bulkCount');
  if (c) c.textContent = state.selected.size;
  $$('#bulkBar [data-action^="bulk-"]').forEach(b => { b.disabled = state.selected.size === 0; });
}
function toggleSelect(id) {
  if (state.selected.has(id)) state.selected.delete(id); else state.selected.add(id);
  updateSelectionUI();
}
async function bulkMutate(ids, patch, okMsg) {
  if (!requireDB() || !ids.length) return;
  const now = Date.now();
  try {
    for (const id of ids) {
      const l = state.lectures.find(x => x.id === id);
      if (!l) continue;
      const rec = { ...l, ...patch, updatedAt: now, metaUpdatedAt: now };
      await dbPutLecture(rec, null);
      state.lectures = state.lectures.map(x => x.id === id ? rec : x);
    }
    window.DriveSync && window.DriveSync.notifyChange();
    renderAll();
    toast(okMsg, 'success', 2600);
  } catch (e) { toast('تعذّر تنفيذ الإجراء: ' + friendlyError(e), 'error'); }
}
function bulkTagDialog() {
  const ids = Array.from(state.selected);
  const m = openModal({
    cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--yellow)">${ic('tag')}<h2>وسم ${ids.length} محاضرة</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <form class="modal-body" novalidate>
        <label class="field"><span class="lbl">الوسم (مثلاً: ميد / فاينل / عملي)</span>
          <input class="input" name="tag" maxlength="30" autocomplete="off" autofocus>
          <span class="hint">اتركه فارغاً لمسح الوسم عن المحاضرات المحددة.</span></label>
        <div class="modal-foot"><button class="btn btn-lg btn-yellow grow" type="submit">${ic('save')} تطبيق</button>
          <button class="btn btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`
  });
  const form = m.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const tag = form.elements.tag.value.trim();
    closeModal();
    bulkMutate(ids, { tag }, 'تم تحديث الوسم ✔');
  });
}
function bulkMoveDialog() {
  const ids = Array.from(state.selected);
  const cur = state.route.name === 'subject' ? state.route.id : '';
  const others = state.subjects.filter(s => s.id !== cur).sort((a, b) => a.createdAt - b.createdAt);
  if (!others.length) { toast('لا توجد مادة أخرى للنقل إليها. أنشئ مادة جديدة أولاً.', 'warn'); return; }
  const opts = others.map(s => `<option value="${esc(s.id)}">${esc((s.icon ? s.icon + ' ' : '') + s.name)}</option>`).join('');
  const m = openModal({
    cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--purple)">${ic('folder-input')}<h2>نقل ${ids.length} محاضرة</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <form class="modal-body" novalidate>
        <label class="field"><span class="lbl">المادة الجديدة</span><select class="input" name="subjectId">${opts}</select></label>
        <div class="modal-foot"><button class="btn btn-lg btn-yellow grow" type="submit">${ic('check')} نقل</button>
          <button class="btn btn-lg" type="button" data-close>إلغاء</button></div>
      </form>`
  });
  const form = m.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const sid = form.elements.subjectId.value;
    closeModal();
    state.selected.clear();
    bulkMutate(ids, { subjectId: sid }, 'تم نقل المحاضرات ✔');
  });
}
async function bulkDelete() {
  const ids = Array.from(state.selected);
  if (!ids.length || !requireDB()) return;
  const ok = await confirmDialog({ title: `حذف ${ids.length} محاضرة؟`, message: 'ستُحذف المحاضرات المحددة نهائياً من المتصفح. لا يمكن التراجع عن هذا الإجراء.', confirmText: 'نعم، احذف' });
  if (!ok) return;
  try {
    for (const id of ids) {
      const l = state.lectures.find(x => x.id === id);
      if (!l) continue;
      await dbDeleteLecture(id);
      deleteLectureTapeSrs(id);
      state.lectures = state.lectures.filter(x => x.id !== id);
      window.DriveSync && window.DriveSync.notifyDelete('lecture', id, l.driveFileId);
    }
    state.selected.clear();
    renderAll(); refreshEstimate();
    toast(`تم حذف ${ids.length} محاضرة.`, 'success');
  } catch (e) { toast('فشل الحذف: ' + friendlyError(e), 'error'); }
}

function subjectView() {
  const s = subjectById(state.route.id);
  if (!s) return todayView();
  const all = state.lectures.filter(l => l.subjectId === s.id);
  const read = all.filter(l => l.read).length;
  const ready = window.StudyEngine
    ? window.StudyEngine.computeSubjectReadiness(s.id, state.cardsCache)
    : { score: all.length ? Math.round((read / all.length) * 100) : 0, level: 'mid' };
  const ringC = 138.23;
  const ringOff = (ringC * (1 - ready.score / 100)).toFixed(2);
  const size = all.reduce((a, l) => a + (l.size || 0), 0);
  const list = subjectVisibleList(s);
  const exam = getExamCountdown(s.examDate, all.length - read);
  const studyMins = getStudyMinutes(s.id);
  const hasStudySummary = all.some(l => {
    const hasNotes = Object.values(l.annotations || {}).some(arr => Array.isArray(arr) && arr.some(it => it && it.t === 'note'));
    const hasBms = Array.isArray(l.bookmarks) && l.bookmarks.length > 0;
    return hasNotes || hasBms;
  });

  const head = `
    <section class="card subj-head-v3" data-pat="${patternForColor(s.color)}" style="--c:${safeColor(s.color)}">
      <div class="sh-main">
        <div class="sh-ic" aria-hidden="true">${esc(s.icon || '📘')}</div>
        <div style="min-width:0;flex:1">
          <span class="v5-eyebrow-mono">SUBJECT / ${esc((s.semester || 'مادة دراسية').trim())} • جاهزية ${ready.score}%</span>
          <h1>${esc(s.name)}</h1>
          <div class="sh-meta">
            <span><span class="mono">${all.length}</span> محاضرة</span>
            <span>•</span>
            <span>مقروءة <span class="mono">${read}/${all.length}</span></span>
            <span>•</span>
            <span class="mono">${esc(formatSize(size))}</span>
            ${studyMins > 0 ? `<span>•</span><span>${ic('timer')} ${esc(fmtStudyTime(studyMins))}</span>` : ''}
            ${exam ? `<span class="badge exam-badge ${exam.cls}" title="موعد الامتحان: ${esc(s.examDate)}">${ic('alarm-clock')} ${esc(exam.label)}${exam.pace ? ` • ${esc(exam.pace)}` : ''}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="sh-right">
        ${v5AnalogDialSvg(ready.score, 62)}
        <button type="button" class="btn btn-accent" data-action="pick-files">${ic('upload')} رفع PDF</button>
        <button type="button" class="btn btn-sm btn-mint" data-action="open-glossary" data-id="${esc(s.id)}" title="قاموس مصطلحات المادة">${ic('book-marked')} القاموس${window.V6Features && window.V6Features.getSubjectGlossary(s.id).length ? ` <span class="mono">(${window.V6Features.getSubjectGlossary(s.id).length})</span>` : ''}</button>
        <button type="button" class="btn btn-sm" data-action="open-pdf-tools" data-id="${esc(s.id)}" title="تحويل صور الكاميرا إلى PDF أو دمج وترتيب المحاضرات أوفلاين">${ic('files')} أدوات PDF</button>
        <button type="button" class="btn btn-sm" data-action="exam-sheet" data-id="${esc(s.id)}" title="توليد ملزمة مراجعة ليلة الامتحان">${ic('printer')} ملزمة الامتحان</button>
        <div class="more-wrap">
          <button type="button" class="btn btn-icon" data-more-toggle aria-haspopup="menu" aria-expanded="false" aria-label="خيارات المادة" title="خيارات المادة">${ic('ellipsis')}</button>
          <div class="more-menu" role="menu" hidden>
            <button type="button" class="more-item" role="menuitem" data-action="edit-subject" data-id="${esc(s.id)}">${ic('pencil')} تعديل المادة والامتحان</button>
            <button type="button" class="more-item" role="menuitem" data-action="open-exam-plan" data-id="${esc(s.id)}">${ic('list-checks')} مخطّط الامتحان التلقائي</button>
            <button type="button" class="more-item" role="menuitem" data-action="open-exam-sim" data-id="${esc(s.id)}">${ic('trophy')} اختبار تجريبي بوقت للمادة</button>
            <button type="button" class="more-item" role="menuitem" data-action="open-glossary" data-id="${esc(s.id)}">${ic('book-marked')} قاموس مصطلحات المادة</button>
            <button type="button" class="more-item" role="menuitem" data-action="open-pdf-tools" data-id="${esc(s.id)}">${ic('camera')} أدوات PDF (صور ⇄ PDF / دمج)</button>
            <button type="button" class="more-item" role="menuitem" data-action="exam-sheet" data-id="${esc(s.id)}">${ic('printer')} ملزمة ليلة الامتحان (طباعة/PDF)</button>
            <button type="button" class="more-item" role="menuitem" data-action="add-card" data-id="${esc(s.id)}">${ic('plus')} إنشاء بطاقة مراجعة</button>
            ${hasStudySummary ? `<button type="button" class="more-item" role="menuitem" data-action="export-notes" data-id="${esc(s.id)}">${ic('notebook-pen')} تصدير ملخص الملاحظات</button>` : ''}
            <button type="button" class="more-item" role="menuitem" data-action="export-subject" data-id="${esc(s.id)}">${ic('share-2')} تصدير ومشاركة المادة</button>
            <div class="more-sep" role="separator"></div>
            <button type="button" class="more-item is-danger" role="menuitem" data-action="delete-subject" data-id="${esc(s.id)}">${ic('trash-2')} حذف المادة</button>
          </div>
        </div>
      </div>
    </section>`;

  const tab = (v, label, n) => `<button type="button" class="tab ${state.filter === v ? 'on' : ''}" aria-pressed="${state.filter === v ? 'true' : 'false'}" data-action="set-filter" data-value="${v}">${label} <span class="mono">${n}</span></button>`;
  const tools = all.length ? `
    <div class="toolbar">
      <div class="tabs" role="group" aria-label="تصفية حسب حالة الدراسة">
        ${tab('all', 'الكل', all.length)}${tab('unread', 'غير مقروءة', all.length - read)}${tab('read', 'تمت القراءة', read)}
      </div>
      <div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;margin-inline-start:auto">
        <label class="sort">ترتيب:
          <select class="input" id="sortSelect" aria-label="ترتيب المحاضرات">
            <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>الأحدث أولاً</option>
            <option value="oldest" ${state.sort === 'oldest' ? 'selected' : ''}>الأقدم أولاً</option>
            <option value="priority" ${state.sort === 'priority' ? 'selected' : ''}>الأهم والأصعب أولاً 🔥</option>
            <option value="name" ${state.sort === 'name' ? 'selected' : ''}>الاسم (أ-ي)</option>
            <option value="tag" ${state.sort === 'tag' ? 'selected' : ''}>رقم/وسم المحاضرة</option>
          </select>
        </label>
        <button type="button" class="btn btn-sm btn-yellow" data-action="set-view-mode" data-value="${state.viewMode === 'list' ? 'grid' : 'list'}" title="التبديل بين الجدول السويسري وعرض الأغلفة">${ic(state.viewMode === 'list' ? 'layout-grid' : 'list')} ${state.viewMode === 'list' ? 'عرض أغلفة' : 'جدول سويسري'}</button>
        <button type="button" class="btn btn-sm ${state.selectMode ? 'btn-accent' : ''}" data-action="toggle-select-mode" aria-pressed="${state.selectMode ? 'true' : 'false'}">${ic('check-square')} تحديد</button>
      </div>
    </div>` : '';

  const renderLecturesBlock = arr => {
    if (state.viewMode === 'list') {
      return `
        <div class="v5-ledger">
          <div class="v5-ledger-head">
            <span class="mono">#</span>
            <span>المحاضرة</span>
            <span class="v5-ledger-chap">القسم / الوسم</span>
            <span class="v5-ledger-prog">التقدم</span>
            <span style="text-align:end">إجراء</span>
          </div>
          ${arr.map((l, i) => lectureLedgerRow(l, i)).join('')}
        </div>`;
    }
    return `<div class="grid">${arr.map((l, i) => lectureCard(l, false, i)).join('')}</div>`;
  };

  const ftsSlot = state.query ? `<div id="ftsResultsSlot"></div>` : '';
  let body;
  if (!all.length) {
    body = emptyView({
      title: 'لا توجد محاضرات في هذه المادة بعد',
      text: 'اسحب ملفات PDF وأفلتها في أي مكان على هذه الصفحة، أو اضغط الزر لاختيارها من جهازك.',
      actions: `<button type="button" class="btn btn-lg btn-accent" data-action="pick-files">${ic('upload')} رفع محاضرات PDF</button>`
    });
  } else if (!list.length) {
    body = ftsSlot + emptyView({ title: 'لا توجد نتائج مطابقة بالاسم', text: state.query ? `لم نجد محاضرات يطابق اسمها «${state.query}» — راجع نتائج البحث العميق داخل صفحات PDF أعلاه إن وجدت.` : 'لا توجد محاضرات بهذه الحالة.',
      actions: `<button type="button" class="btn btn-lg" data-action="reset-filters">${ic('rotate-ccw')} إعادة ضبط التصفية</button>` +
        (state.query ? `<button type="button" class="btn btn-lg btn-mint" data-action="set-scope" data-value="all">${ic('search')} ابحث في كل المواد</button>` : '') });
  } else {
    const hasChapters = list.some(l => (l.chapter || '').trim());
    if (hasChapters && !state.query) {
      const groups = new Map();
      list.forEach(l => {
        const ch = (l.chapter || '').trim() || 'عام';
        if (!groups.has(ch)) groups.set(ch, []);
        groups.get(ch).push(l);
      });
      body = Array.from(groups.entries()).map(([ch, arr]) => {
        const ck = s.id + '::' + ch;
        const collapsed = state.collapsedChaps.has(ck);
        const chRead = arr.filter(x => x.read).length;
        return `
          <section class="chap-group ${collapsed ? 'is-collapsed' : ''}">
            <button type="button" class="chap-head" data-action="toggle-chap" data-key="${esc(ck)}" aria-expanded="${!collapsed}">
              <span class="ch-l">${ic('chevron-down', 'ch-chev')}<span>${esc(ch)}</span></span>
              <span class="badge mono">${chRead}/${arr.length}</span>
            </button>
            <div class="chap-body">${renderLecturesBlock(arr)}</div>
          </section>`;
      }).join('');
    } else {
      body = ftsSlot + renderLecturesBlock(list);
    }
  }
  return head + tools + body + (state.selectMode && all.length ? bulkBarHtml() : '');
}

let ftsSearchSeq = 0;
async function hydrateFullTextSearch(q, subjectId) {
  const slot = $('#ftsResultsSlot');
  if (!slot || !window.StudyEngine) return;
  const seq = ++ftsSearchSeq;
  const [hits, stats] = await Promise.all([
    window.StudyEngine.searchFullText(q, subjectId),
    window.StudyEngine.getIndexStats()
  ]);
  if (seq !== ftsSearchSeq || !slot.isConnected) return;
  const unindexed = Math.max(0, stats.totalCount - stats.indexedCount);
  const barHtml = unindexed > 0 ? `
    <div class="fts-bar">
      <span style="font-size:.84rem;font-weight:800">${ic('search')} مفهرس للبحث العميق: <span class="mono">${stats.indexedCount}/${stats.totalCount}</span> محاضرة</span>
      <button type="button" class="btn btn-sm btn-yellow" data-action="index-pdfs">${ic('refresh-cw')} فهرسة المتبقي (${unindexed})</button>
    </div>` : '';
  if (!hits.length) {
    slot.innerHTML = barHtml;
    refreshIcons();
    return;
  }
  slot.innerHTML = `
    ${barHtml}
    <h2 class="section-title" style="margin-top:1.2rem">${ic('file-text')} مطابقات داخل صفحات الـ PDF <span class="badge mono">${hits.length}</span><span class="bar"></span></h2>
    <div class="fts-list">
      ${hits.map(h => `
        <article class="fts-card" style="--c:${safeColor(h.subjectColor)}">
          <div style="flex:1;min-width:200px">
            <div style="font-weight:900;font-size:.95rem">${esc(h.subjectIcon + ' ' + h.lectureName)} ${h.lectureTag ? `<span class="badge mono">${esc(h.lectureTag)}</span>` : ''} <span class="badge">ص ${h.page}</span></div>
            <div style="font-size:.76rem;font-weight:800;color:var(--muted)">${esc(h.subjectName)}</div>
            <div class="fts-snip">${h.snippetHtml}</div>
          </div>
          <button type="button" class="btn btn-sm btn-accent" data-action="view-page" data-id="${esc(h.lectureId)}" data-page="${h.page}" data-q="${esc(q)}">${ic('book-open')} افتح ص ${h.page}</button>
        </article>`).join('')}
    </div>`;
  refreshIcons();
}

function searchView() {
  const q = state.query;
  const list = sortLectures(state.lectures.filter(l => matchesQuery(l, q, true)));
  const title = `<h1 class="section-title">${ic('search')} نتائج البحث عن «${esc(q)}» <span class="badge mono">${list.length}</span> <span class="bar"></span></h1>`;
  const ftsSlot = `<div id="ftsResultsSlot"></div>`;
  if (!list.length) return title + ftsSlot + emptyView({ title: 'لا توجد نتائج في أسماء المحاضرات', text: 'جرّب كلمات مختلفة أو اضغط فهرسة البحث العميق للبحث داخل محتوى صفحات الـ PDF نفسها.',
    actions: `<button type="button" class="btn btn-lg btn-accent" data-action="clear-search">${ic('x')} مسح البحث</button><button type="button" class="btn btn-lg btn-yellow" data-action="index-pdfs">${ic('search')} فهرسة ملفات PDF</button>` });
  return title + `<div class="grid">${list.map(l => lectureCard(l, true)).join('')}</div>` + ftsSlot;
}

function lectureLedgerRow(l, idx = 0) {
  const selectable = state.selectMode;
  const lpNum = Math.max(0, parseInt(l.lastPage, 10) || 0);
  const pgNum = Math.max(0, parseInt(l.pages, 10) || 0);
  const readPct = l.read ? 100 : (pgNum > 0 ? Math.min(99, Math.round((Math.max(1, lpNum) / pgNum) * 100)) : 0);
  const annCount = countLectureAnnotations(l.annotations);
  const tapeStats = getLectureTapeStats(l);
  const numStr = String(idx + 1).padStart(2, '0');
  const chapLbl = (l.chapter || l.tag || 'محاضرة').trim();
  return `
    <div class="v5-ledger-row lec ${l.read ? 'is-read' : ''} ${selectable ? 'selectable' : ''} ${selectable && state.selected.has(l.id) ? 'is-selected' : ''}" data-id="${esc(l.id)}">
      <div style="display:flex;align-items:center;gap:.35rem">
        ${selectable ? `<input type="checkbox" class="sel-cb" ${state.selected.has(l.id) ? 'checked' : ''} aria-label="تحديد ${esc(l.name)}">` : ''}
        <span class="v5-ledger-num mono">${numStr}</span>
      </div>
      <div style="min-width:0">
        <div class="v5-ledger-title" data-action="view" data-id="${esc(l.id)}">${esc(l.name)} ${window.V6Features ? window.V6Features.lecturePriorityBadgesHtml(l) : ''}</div>
        <div class="v5-ledger-sub">
          <span class="mono">${esc(formatSize(l.size))}</span>
          ${pgNum ? `<span>• <span class="mono">${lpNum > 1 ? `${lpNum}/${pgNum}` : `${pgNum} ص`}</span></span>` : ''}
          ${annCount ? `<span>• ${annCount} تعديل</span>` : ''}
          ${tapeStats.total ? `<span>• ${tapeStats.total} شريط حفظ</span>` : ''}
        </div>
      </div>
      <div class="v5-ledger-chap"><span class="v5-chip">${esc(chapLbl)}</span></div>
      <div class="v5-ledger-prog">
        <div class="mono" style="font-size:.82rem;font-weight:900;color:${l.read ? 'var(--mint)' : 'var(--accent)'};margin-bottom:3px">${l.read ? '✓ 100%' : readPct + '%'}</div>
        ${v5SegBarHtml(readPct, l.read ? 'var(--mint)' : 'var(--accent)', 6)}
      </div>
      <div class="v5-ledger-acts">
        <button type="button" class="btn btn-sm ${l.read ? '' : 'btn-accent'}" data-action="view" data-id="${esc(l.id)}">${lpNum > 1 ? 'متابعة' : 'اقرأ'}</button>
        <button type="button" class="btn btn-sm btn-icon ${l.read ? 'btn-mint' : ''}" data-action="toggle-read" data-id="${esc(l.id)}" aria-pressed="${l.read ? 'true' : 'false'}" title="${l.read ? 'تمت القراءة' : 'تعليم كمقروءة'}" aria-label="${l.read ? 'إلغاء المقروءة' : 'تعليم كمقروءة'}">${ic(l.read ? 'check-circle-2' : 'circle')}</button>
        <div class="more-wrap">
          <button type="button" class="btn btn-sm btn-icon" data-more-toggle aria-haspopup="menu" aria-expanded="false" aria-label="خيارات المحاضرة">${ic('ellipsis')}</button>
          <div class="more-menu" role="menu" hidden>
            <button type="button" class="more-item" role="menuitem" data-action="rename" data-id="${esc(l.id)}">${ic('pencil')} تعديل / نقل / صعوبة</button>
            <button type="button" class="more-item" role="menuitem" data-action="toggle-important" data-id="${esc(l.id)}">${ic('star')} ${l.important ? 'إزالة علامة الفاينل' : 'تعليم كمهم للفاينل ★'}</button>
            <button type="button" class="more-item" role="menuitem" data-action="cycle-difficulty" data-id="${esc(l.id)}">${ic('flame')} تغيير الصعوبة (${window.V6Features ? (window.V6Features.DIFF_META[window.V6Features.sanitizeDifficulty(l.difficulty)] || window.V6Features.DIFF_META['']).label : 'عادي'})</button>
            ${tapeStats.total ? `<button type="button" class="more-item" role="menuitem" data-action="review-lecture" data-id="${esc(l.id)}">${ic('brain')} اختبار الحفظ (${tapeStats.total})</button>` : ''}
            <button type="button" class="more-item" role="menuitem" data-action="download" data-id="${esc(l.id)}">${ic('download')} تحميل PDF</button>
            <div class="more-sep" role="separator"></div>
            <button type="button" class="more-item is-danger" role="menuitem" data-action="delete" data-id="${esc(l.id)}">${ic('trash-2')} حذف المحاضرة</button>
          </div>
        </div>
      </div>
    </div>`;
}

function lectureCard(l, showSubject, idx = -1) {
  const selectable = state.selectMode && !showSubject;
  const s = subjectById(l.subjectId) || { color: '#FFFFFF', icon: '📄', name: 'بدون مادة' };
  const col = safeColor(s.color);
  const lpNum = Math.max(0, parseInt(l.lastPage, 10) || 0);
  const pgNum = Math.max(0, parseInt(l.pages, 10) || 0);
  const resume = lpNum > 1 ? (pgNum ? `${lpNum}/${pgNum}` : String(lpNum)) : '';
  const readPct = pgNum > 0 ? Math.min(100, Math.round((Math.max(1, lpNum) / pgNum) * 100)) : (l.read ? 100 : 0);
  const annCount = countLectureAnnotations(l.annotations);
  const tapeStats = getLectureTapeStats(l);
  const tapeCount = tapeStats.total;
  const bmCount = Array.isArray(l.bookmarks) ? l.bookmarks.length : 0;

  return `
    <article class="card lec lec-v3 ${l.read ? 'is-read' : ''} ${selectable ? 'selectable' : ''} ${selectable && state.selected.has(l.id) ? 'is-selected' : ''}" data-id="${esc(l.id)}" data-pat="${patternForColor(col)}" style="--c:${col}">
      ${selectable ? `<input type="checkbox" class="sel-cb" ${state.selected.has(l.id) ? 'checked' : ''} aria-label="تحديد ${esc(l.name)}" tabindex="0">` : ''}
      <div class="lec-thumb" data-action="view" data-id="${esc(l.id)}" role="button" tabindex="0" aria-label="فتح ${esc(l.name)}">
        <div class="lec-thumb-stripe" aria-hidden="true"></div>
        <img data-thumb-id="${esc(l.id)}" alt="" hidden>
        <div class="lec-thumb-ph">${ic('file-text')}<span>${esc(l.tag || 'PDF')}</span></div>
        <div class="lec-thumb-badges">
          ${l.tag ? `<span class="badge mono">${esc(l.tag)}</span>` : '<span></span>'}
          ${l.read ? `<span class="badge is-read-pill">✔ مقروءة</span>` : ''}
        </div>
        ${idx >= 0 ? `<span class="v5-lec-idx mono">${String(idx + 1).padStart(2, '0')}</span>` : ''}
        ${readPct > 0 ? `<div class="lec-thumb-prog" aria-hidden="true"><i style="width:${readPct}%"></i></div>` : ''}
      </div>
      <div class="body">
        <div class="body-main">
          ${showSubject ? `<a href="#/subject/${encodeURIComponent(l.subjectId)}" style="font-size:.76rem;font-weight:800;color:var(--muted);text-decoration:underline">${esc(s.icon || '📘')} ${esc(s.name)}</a>` : ''}
          <h3>${esc(l.name)} ${window.V6Features ? window.V6Features.lecturePriorityBadgesHtml(l) : ''}</h3>
          <div class="meta">
            <span title="حجم الملف">${ic('hard-drive')}<span class="mono">${esc(formatSize(l.size))}</span></span>
            ${resume ? `<span title="آخر صفحة وصلت إليها">${ic('book-open')}<span class="mono">${esc(resume)}</span></span>` : ''}
            ${annCount ? `<span title="تعديلات وملاحظات">${ic('highlighter')}<span class="mono">${annCount}</span></span>` : ''}
            ${tapeCount ? `<span title="شرائط حفظ: ${tapeStats.mastered}/${tapeCount} متقنة">${TAPE_ICON_SVG}<span class="mono">${tapeStats.due ? `${tapeStats.due} مستحق` : `${tapeCount} ✔`}</span></span>` : ''}
            ${bmCount ? `<span title="إشارات مرجعية">${ic('bookmark')}<span class="mono">${bmCount}</span></span>` : ''}
          </div>
        </div>
        <div class="acts">
          <button type="button" class="btn btn-sm btn-accent btn-view" data-action="view" data-id="${esc(l.id)}">${ic(lpNum > 1 ? 'book-open' : 'eye')} ${lpNum > 1 ? 'متابعة' : 'عرض'}</button>
          <button type="button" class="btn btn-sm btn-icon ${l.read ? 'btn-mint' : ''}" data-action="toggle-read" data-id="${esc(l.id)}" aria-pressed="${l.read ? 'true' : 'false'}" title="${l.read ? 'تمت القراءة (اضغط للإلغاء)' : 'تعليم كمقروءة'}" aria-label="${l.read ? 'إلغاء حالة المقروءة' : 'تعليم كمقروءة'}">${ic(l.read ? 'check-circle-2' : 'circle')}</button>
          <div class="more-wrap">
            <button type="button" class="btn btn-sm btn-icon" data-more-toggle aria-haspopup="menu" aria-expanded="false" aria-label="خيارات المحاضرة" title="خيارات">${ic('ellipsis')}</button>
            <div class="more-menu" role="menu" hidden>
              <button type="button" class="more-item" role="menuitem" data-action="rename" data-id="${esc(l.id)}">${ic('pencil')} تعديل / نقل / صعوبة</button>
              <button type="button" class="more-item" role="menuitem" data-action="toggle-important" data-id="${esc(l.id)}">${ic('star')} ${l.important ? 'إزالة علامة الفاينل' : 'تعليم كمهم للفاينل ★'}</button>
              <button type="button" class="more-item" role="menuitem" data-action="cycle-difficulty" data-id="${esc(l.id)}">${ic('flame')} تغيير الصعوبة (${window.V6Features ? (window.V6Features.DIFF_META[window.V6Features.sanitizeDifficulty(l.difficulty)] || window.V6Features.DIFF_META['']).label : 'عادي'})</button>
              ${tapeCount ? `<button type="button" class="more-item" role="menuitem" data-action="review-lecture" data-id="${esc(l.id)}">${ic('brain')} اختبار الحفظ (${tapeCount})</button>` : ''}
              <button type="button" class="more-item" role="menuitem" data-action="download" data-id="${esc(l.id)}">${ic('download')} تحميل PDF</button>
              <div class="more-sep" role="separator"></div>
              <button type="button" class="more-item is-danger" role="menuitem" data-action="delete" data-id="${esc(l.id)}">${ic('trash-2')} حذف المحاضرة</button>
            </div>
          </div>
        </div>
      </div>
    </article>`;
}

/* =====================================================================
   لوحة الأوامر والبحث العميق (Ctrl+K Command Palette + FTS)
   ===================================================================== */
function openCommandPalette() {
  let selIdx = 0;
  let items = [];
  let ftsHits = [];
  let ftsSeq = 0;
  const m = openModal({
    cls: 'modal-cmdk',
    html: `
      <div class="cmdk-head">
        ${ic('search')}
        <input id="cmdkInput" type="search" placeholder="ابحث في المواد، المحاضرات، محتوى كل الـ PDFs، أو أمر…" autocomplete="off" autofocus aria-label="البحث والأوامر السريعة">
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <div class="cmdk-list" id="cmdkList" role="listbox"></div>
      <div class="cmdk-foot">
        <span>↑↓ للتنقل • Enter للفتح • Esc للإغلاق</span>
        <span class="mono">Ctrl+K</span>
      </div>`
  });
  const inp = m.querySelector('#cmdkInput');
  const listEl = m.querySelector('#cmdkList');

  function buildResults(rawQ) {
    const q = normalize(rawQ.trim());
    const out = [];
    const quick = [
      { kind: 'cmd', icon: 'trophy', title: 'محاكي الامتحان التجريبي بوقت حقيقي', sub: 'امتحان', run: () => window.V6Features && window.V6Features.openExamSimulatorModal('all') },
      { kind: 'cmd', icon: 'zap', title: 'لدي 5 دقائق فقط — جلسة مراجعة خاطفة', sub: 'سريع', run: () => window.V6Features && window.V6Features.openFiveMinSprintModal() },
      { kind: 'cmd', icon: 'files', title: 'أدوات PDF أوفلاين (صور إلى PDF / دمج / تنظيم)', sub: 'أدوات', run: () => window.V6Features && window.V6Features.openPdfToolsModal(state.route.name === 'subject' ? state.route.id : '', 'images') },
      { kind: 'cmd', icon: 'headphones', title: 'فتح غرفة التركيز والأصوات الطبيعية', sub: 'تركيز', run: () => openFocusStudioModal() },
      { kind: 'cmd', icon: 'plus', title: 'إنشاء بطاقة استذكار جديدة (SM-2)', sub: 'مراجعة', run: () => openAddFlashcardModal() },
      { kind: 'cmd', icon: 'list-checks', title: 'مخطّط الامتحانات التلقائي', sub: 'خطة', run: () => openExamPlannerModal() },
      { kind: 'cmd', icon: 'search', title: 'فهرسة نص جميع ملفات الـ PDF للبحث العميق', sub: 'بحث', run: () => runFullLibraryIndexing() },
      { kind: 'cmd', icon: 'plus', title: 'إضافة مادة جديدة', sub: 'إجراء', run: () => openSubjectForm(null) },
      { kind: 'cmd', icon: 'sparkles', title: 'الانتقال إلى «اليوم»', sub: 'صفحة', run: () => { location.hash = '#/'; } },
      { kind: 'cmd', icon: 'library', title: 'الانتقال إلى «المكتبة»', sub: 'صفحة', run: () => { location.hash = '#/library'; } },
      { kind: 'cmd', icon: 'calendar', title: 'فتح الجدول الدراسي', sub: 'صفحة', run: () => { location.hash = '#/schedule'; } },
      { kind: 'cmd', icon: 'brain', title: 'فتح استوديو المراجعة والبطاقات', sub: 'صفحة', run: () => { location.hash = '#/review'; } },
      { kind: 'cmd', icon: 'user', title: 'أنا والإعدادات والمظهر', sub: 'صفحة', run: () => { location.hash = '#/me'; } },
      { kind: 'cmd', icon: 'moon', title: 'تبديل الوضع الليلي (بنفسجي دخاني) / الفاتح', sub: 'مظهر', run: () => toggleTheme() },
      { kind: 'cmd', icon: 'cloud', title: 'إدارة المزامنة وحساب Google Drive', sub: 'سحابة', run: () => window.DriveSync && window.DriveSync.openPanel() },
      { kind: 'cmd', icon: 'download', title: 'تصدير نسخة احتياطية كاملة', sub: 'نسخ احتياطي', run: () => exportBackup() }
    ];

    const matchedSubs = state.subjects.filter(s => !q || normalize(s.name).includes(q)).slice(0, q ? 8 : 4);
    const matchedLecs = state.lectures.filter(l => {
      if (!q) return false;
      const sub = subjectById(l.subjectId);
      const hay = normalize(l.name + ' ' + (l.tag || '') + ' ' + (l.chapter || '') + ' ' + (sub ? sub.name : ''));
      if (hay.includes(q)) return true;
      for (const arr of Object.values(l.annotations || {})) {
        if (Array.isArray(arr) && arr.some(it => it && it.t === 'note' && normalize(it.text).includes(q))) return true;
      }
      return false;
    }).slice(0, 10);
    const matchedCmds = quick.filter(c => !q || normalize(c.title + ' ' + c.sub).includes(q)).slice(0, q ? 6 : 5);

    if (matchedLecs.length) {
      out.push({ header: 'المحاضرات والملاحظات' });
      matchedLecs.forEach(l => {
        const sub = subjectById(l.subjectId);
        out.push({ icon: 'file-text', title: l.name, sub: sub ? sub.name : 'PDF', run: () => viewLecture(l.id) });
      });
    }
    if (q && ftsHits.length) {
      out.push({ header: 'مطابقات داخل صفحات الـ PDF (بحث عميق)' });
      ftsHits.slice(0, 8).forEach(h => {
        out.push({
          icon: 'book-open',
          title: `${h.lectureName} — ص ${h.page}`,
          sub: h.subjectName,
          run: () => viewLecture(h.lectureId, { gotoPage: h.page, searchQuery: rawQ.trim() })
        });
      });
    }
    if (matchedSubs.length) {
      out.push({ header: 'المواد الدراسية' });
      matchedSubs.forEach(s => {
        out.push({ emoji: s.icon || '📘', title: s.name, sub: s.semester || 'مادة', run: () => { location.hash = '#/subject/' + encodeURIComponent(s.id); } });
      });
    }
    if (matchedCmds.length) {
      out.push({ header: 'إجراءات سريعة' });
      matchedCmds.forEach(c => out.push(c));
    }
    return out;
  }

  function render() {
    const rows = buildResults(inp.value);
    items = rows.filter(r => !r.header);
    if (selIdx >= items.length) selIdx = 0;
    if (!items.length) {
      listEl.innerHTML = `<div style="padding:1.4rem;text-align:center;color:var(--muted);font-weight:800">لا توجد نتائج مطابقة.</div>`;
      return;
    }
    let idx = 0;
    listEl.innerHTML = rows.map(r => {
      if (r.header) return `<div class="cmdk-grp">${esc(r.header)}</div>`;
      const myIdx = idx++;
      const lead = r.emoji ? `<span aria-hidden="true">${esc(r.emoji)}</span>` : ic(r.icon || 'arrow-left');
      return `<button type="button" class="cmdk-item ${myIdx === selIdx ? 'is-cur' : ''}" data-cidx="${myIdx}" role="option" aria-selected="${myIdx === selIdx}">${lead}<span>${esc(r.title)}</span><span class="ci-sub">${esc(r.sub || '')}</span></button>`;
    }).join('');
    refreshIcons();
    const cur = listEl.querySelector('.cmdk-item.is-cur');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  function runSelected(i) {
    const it = items[i];
    if (!it) return;
    closeModal();
    it.run();
  }

  let ftsTmr = null;
  inp.addEventListener('input', () => {
    selIdx = 0;
    ftsHits = [];
    render();
    clearTimeout(ftsTmr);
    const val = inp.value.trim();
    if (val.length >= 2 && window.StudyEngine) {
      const seq = ++ftsSeq;
      ftsTmr = setTimeout(async () => {
        const res = await window.StudyEngine.searchFullText(val, null);
        if (seq !== ftsSeq || !inp.isConnected) return;
        ftsHits = res;
        render();
      }, 150);
    }
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); selIdx = (selIdx + 1) % Math.max(1, items.length); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); selIdx = (selIdx - 1 + Math.max(1, items.length)) % Math.max(1, items.length); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); runSelected(selIdx); }
  });
  listEl.addEventListener('click', e => {
    const b = e.target.closest('[data-cidx]');
    if (b) runSelected(parseInt(b.dataset.cidx, 10));
  });
  render();
}

/* =====================================================================
   نوافذ V4 المتقدمة: بطاقة استذكار + مخطّط الامتحانات + غرفة التركيز + الفهرسة
   ===================================================================== */
function openAddFlashcardModal(prefillSubjectId = '', prefillLectureId = '', prefillPage = 0, prefillBlob = null) {
  if (!requireDB() || !window.StudyEngine) return;
  const subs = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const defSub = prefillSubjectId || (state.route.name === 'subject' ? state.route.id : (subs[0] ? subs[0].id : ''));
  const opts = subs.map(s => `<option value="${esc(s.id)}" ${s.id === defSub ? 'selected' : ''}>${esc((s.icon ? s.icon + ' ' : '') + s.name)}</option>`).join('');
  const m = openModal({
    cls: 'modal-sm', stack: !!current,
    html: `
      <div class="modal-head" style="background:var(--yellow)">${ic('brain')}<h2>بطاقة استذكار جديدة (SM-2)</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <form class="modal-body" novalidate>
        ${subs.length ? `<label class="field"><span class="lbl">المادة الدراسية</span><select class="input" name="subjectId">${opts}</select></label>` : ''}
        <label class="field"><span class="lbl">السؤال / المصطلح (وجه البطاقة) *</span>
          <textarea class="input" name="front" rows="3" maxlength="600" required placeholder="مثال: ما هي شروط حدوث الـ Deadlock الأربعة؟" autofocus></textarea></label>
        <label class="field"><span class="lbl">الإجابة المختصرة (ظهر البطاقة) *</span>
          <textarea class="input" name="back" rows="3" maxlength="1200" required placeholder="1. Mutual Exclusion  2. Hold & Wait  3. No Preemption  4. Circular Wait"></textarea></label>
        ${prefillBlob ? `<div class="badge" style="background:var(--accent-soft)">🖼️ مرفقة بلقطة مقصوصة من السلايد (ص ${prefillPage || 1})</div>` : ''}
        <div class="modal-foot">
          <button type="submit" class="btn btn-lg btn-accent grow">${ic('save')} حفظ البطاقة</button>
          <button type="button" class="btn btn-lg" data-close>إلغاء</button>
        </div>
      </form>`
  });
  const form = m.querySelector('form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const front = form.elements.front.value.trim();
    const back = form.elements.back.value.trim();
    if (!front || !back) { toast('اكتب السؤال والإجابة أولاً.', 'error'); return; }
    const sid = form.elements.subjectId ? form.elements.subjectId.value : defSub;
    await window.StudyEngine.createQaCard({
      subjectId: sid, lectureId: prefillLectureId, pageNum: prefillPage, front, back, imageBlob: prefillBlob
    });
    state.cardsCache = await window.StudyEngine.getAllCards();
    closeModal();
    renderAll();
    toast('تمت إضافة البطاقة إلى استوديو المراجعة ✔', 'success', 2800);
  });
}

function openExamPlannerModal(focusSubjectId = '') {
  if (!window.StudyEngine) return;
  const subs = state.subjects.filter(s => s.examDate).sort((a, b) => a.examDate.localeCompare(b.examDate));
  const targetSubs = focusSubjectId ? subs.filter(s => s.id === focusSubjectId) : subs;
  const bodyHtml = targetSubs.length ? targetSubs.map(s => {
    const plan = window.StudyEngine.generateExamPlanForSubject(s.id);
    const ready = window.StudyEngine.computeSubjectReadiness(s.id, state.cardsCache);
    if (!plan) return '';
    const byDate = new Map();
    plan.tasks.forEach(t => {
      if (!byDate.has(t.date)) byDate.set(t.date, []);
      byDate.get(t.date).push(t);
    });
    const daysHtml = Array.from(byDate.entries()).map(([dt, arr]) => `
      <div style="padding:.55rem .7rem;background:var(--surface-2);border:1.5px solid var(--border);border-radius:var(--r-sm);margin-top:.45rem">
        <div style="font-weight:900;font-size:.82rem;margin-bottom:.3rem" class="mono">📅 ${esc(dt)} ${dt === window.StudyEngine.todayIso(0) ? '(اليوم)' : ''}</div>
        ${arr.map(t => `<div style="font-size:.86rem;font-weight:700;padding:.15rem 0">• ${esc(t.title)} ${t.tag ? `<span class="badge mono">${esc(t.tag)}</span>` : ''}</div>`).join('')}
      </div>`).join('');
    return `
      <div class="card" style="padding:.85rem;border-inline-start:7px solid ${safeColor(s.color)};margin-bottom:.8rem">
        <div class="row">
          <strong>${esc((s.icon || '📘') + ' ' + s.name)}</strong>
          <span class="ready-pill ${ready.level}">جاهزية ${ready.score}% • الامتحان ${esc(s.examDate)}</span>
        </div>
        ${daysHtml}
      </div>`;
  }).join('') : `<p style="font-weight:800;color:var(--muted)">أضف تاريخ امتحان لأي مادة (من تعديل المادة) ليقوم المخطّط بتوزيع المحاضرات المتبقية تلقائياً حتى ليلة الامتحان.</p>`;

  const m = openModal({
    html: `
      <div class="modal-head" style="background:var(--accent)">${ic('list-checks')}<h2>المخطّط الذكي للامتحانات</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body">
        <p class="today-sub">يُوزّع التطبيق المحاضرات غير المقروءة تلقائياً على الأيام المتبقية مع حجز اليوم الأخير للمراجعة الشاملة.</p>
        <div style="max-height:55vh;overflow-y:auto;padding-inline-end:4px">${bodyHtml}</div>
        <div class="modal-foot">
          ${targetSubs.length ? `<button type="button" class="btn btn-yellow grow" id="btnRebalModal">${ic('refresh-cw')} إعادة توزيع الكل الآن</button>` : ''}
          <button type="button" class="btn grow" data-close>إغلاق</button>
        </div>
      </div>`
  });
  const rb = m.querySelector('#btnRebalModal');
  if (rb) rb.addEventListener('click', () => {
    window.StudyEngine.rebalanceAllPlans();
    closeModal();
    renderAll();
    toast('تم تحديث خطط الامتحانات تلقائياً ✔', 'success', 2800);
  });
}

function openFocusStudioModal() {
  if (!window.StudyEngine) return;
  const se = window.StudyEngine;
  const subs = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const subOpts = `<option value="">مذاكرة عامة</option>` + subs.map(s => `<option value="${esc(s.id)}" ${se.focusState.subjectId === s.id ? 'selected' : ''}>${esc((s.icon || '📘') + ' ' + s.name)}</option>`).join('');
  let unsub = null;

  const m = openModal({
    cls: 'modal-focus',
    onClose: () => { if (unsub) { unsub(); unsub = null; } },
    html: `
      <div class="modal-head" style="background:var(--yellow)">${ic('headphones')}<h2>غرفة التركيز والأصوات الطبيعية</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body focus-body">
        <div class="focus-presets">
          <button type="button" class="btn btn-sm" data-fp="25" data-fb="5">25 / 5 بومودورو</button>
          <button type="button" class="btn btn-sm" data-fp="50" data-fb="10">50 / 10 تركيز عميق</button>
          <button type="button" class="btn btn-sm" data-fp="90" data-fb="15">90 / 15 ماراثون</button>
        </div>
        <div class="focus-ring-wrap">
          <svg viewBox="0 0 180 180" aria-hidden="true">
            <circle class="focus-ring-bg" cx="90" cy="90" r="78"></circle>
            <circle class="focus-ring-fg" id="focusRingFg" cx="90" cy="90" r="78" stroke-dasharray="490.09" stroke-dashoffset="0"></circle>
          </svg>
          <div class="focus-clock"><span id="focusTimeTxt" class="mono">25:00</span><small id="focusPhaseTxt">جلسة تركيز</small></div>
        </div>
        <div style="display:flex;gap:.55rem;flex-wrap:wrap;justify-content:center;width:100%">
          <button type="button" class="btn btn-lg btn-accent" id="focusToggleBtn">${ic('play')} ابدأ التركيز</button>
          <button type="button" class="btn btn-lg" id="focusResetBtn">${ic('rotate-ccw')} إعادة</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr auto;gap:.5rem;width:100%;align-items:center">
          <select class="input" id="focusSubjSel" aria-label="المادة">${subOpts}</select>
          <label class="badge" style="padding:.4rem .6rem;gap:.35rem">الهدف اليومي
            <input type="number" id="focusGoalInp" min="15" max="600" step="15" value="${se.getDailyFocusGoal()}" style="width:58px;border:1.5px solid var(--border);background:var(--surface);border-radius:3px;padding:2px 4px;font-weight:900;text-align:center"> د
          </label>
        </div>
        <div style="width:100%;text-align:start">
          <div style="font-size:.84rem;font-weight:900;margin-bottom:.4rem">🎧 أجواء صوتية هادئة للتركيز (أوفلاين وبلا تشويش):</div>
          <div class="sound-grid">
            <button type="button" class="btn btn-sm sound-btn" data-snd="off">🔇 هدوء تام</button>
            <button type="button" class="btn btn-sm sound-btn" data-snd="lofi_pad">🎹 أنغام لوفي هادئة</button>
            <button type="button" class="btn btn-sm sound-btn" data-snd="ocean">🌊 أمواج بحر هادئة</button>
            <button type="button" class="btn btn-sm sound-btn" data-snd="soft_rain">🌧️ مطر خلف النافذة</button>
            <button type="button" class="btn btn-sm sound-btn" data-snd="fireplace">🔥 مدفأة دافئة</button>
            <button type="button" class="btn btn-sm sound-btn" data-snd="alpha_waves">🌙 موجات ألفا للتركيز</button>
          </div>
          <label class="focus-vol" style="margin-top:.55rem">
            ${ic('volume-2')}<span>مستوى الصوت</span>
            <input type="range" id="focusVolInp" min="0.05" max="0.8" step="0.05" value="${se.focusState.volume}">
          </label>
          <div style="display:flex;gap:.45rem;flex-wrap:wrap;margin-top:.65rem">
            <button type="button" class="btn btn-sm ${se.isFocusNotifEnabled && se.isFocusNotifEnabled() ? 'btn-mint' : ''}" id="focusNotifBtn">${ic(se.isFocusNotifEnabled && se.isFocusNotifEnabled() ? 'bell' : 'bell-off')} ${se.isFocusNotifEnabled && se.isFocusNotifEnabled() ? 'إشعارات الخلفية مفعّلة ✔' : 'تفعيل إشعارات الخلفية'}</button>
            <button type="button" class="btn btn-sm" id="focusChimeBtn">${ic('volume-2')} تجربة نغمة الانتهاء</button>
          </div>
        </div>
        <p class="today-sub" style="font-size:.78rem">يمكنك إغلاق النافذة ومتابعة قراءة محاضراتك — سيستمر المؤقت والصوت بالعمل مع نغمة تنبيه هادئة عند الانتهاء.</p>
      </div>`
  });

  const syncUI = st => {
    const mm = String(Math.floor(Math.max(0, st.secLeft) / 60)).padStart(2, '0');
    const ss = String(Math.max(0, st.secLeft) % 60).padStart(2, '0');
    m.querySelector('#focusTimeTxt').textContent = `${mm}:${ss}`;
    m.querySelector('#focusPhaseTxt').textContent = st.phase === 'focus' ? 'جلسة تركيز' : 'استراحة قصيرة ☕';
    const total = (st.phase === 'focus' ? st.presetMin : st.breakMin) * 60;
    const pct = total ? Math.max(0, Math.min(1, st.secLeft / total)) : 1;
    m.querySelector('#focusRingFg').style.strokeDashoffset = (490.09 * (1 - pct)).toFixed(2);
    const tBtn = m.querySelector('#focusToggleBtn');
    tBtn.innerHTML = st.running ? `${ic('pause')} إيقاف مؤقت` : `${ic('play')} ${st.secLeft < total ? 'متابعة' : 'ابدأ التركيز'}`;
    const nBtn = m.querySelector('#focusNotifBtn');
    if (nBtn && se.isFocusNotifEnabled) {
      const on = se.isFocusNotifEnabled();
      nBtn.classList.toggle('btn-mint', on);
      nBtn.innerHTML = `${ic(on ? 'bell' : 'bell-off')} ${on ? 'إشعارات الخلفية مفعّلة ✔' : 'تفعيل إشعارات الخلفية'}`;
    }
    $$('.sound-btn', m).forEach(b => b.classList.toggle('on', b.dataset.snd === st.soundMode));
    $$('[data-fp]', m).forEach(b => b.classList.toggle('btn-accent', parseInt(b.dataset.fp, 10) === st.presetMin));
    refreshIcons();
  };

  unsub = se.onFocusChange(syncUI);
  syncUI(se.focusState);

  m.querySelector('#focusToggleBtn').addEventListener('click', () => {
    if (se.focusState.running) se.pauseFocusTimer();
    else se.startFocusTimer();
  });
  m.querySelector('#focusResetBtn').addEventListener('click', () => se.resetFocusTimer());
  const nb = m.querySelector('#focusNotifBtn');
  if (nb) nb.addEventListener('click', () => se.toggleFocusNotif && se.toggleFocusNotif());
  const cb = m.querySelector('#focusChimeBtn');
  if (cb) cb.addEventListener('click', () => { se.playCalmChime && se.playCalmChime('complete'); toast('🎵 هذه نغمة التنبيه الهادئة عند انتهاء المؤقت', 'info', 2200); });
  m.querySelector('#focusSubjSel').addEventListener('change', e => { se.focusState.subjectId = e.target.value; });
  m.querySelector('#focusGoalInp').addEventListener('change', e => { se.setDailyFocusGoal(e.target.value); });
  m.querySelector('#focusVolInp').addEventListener('input', e => { se.setFocusVolume(parseFloat(e.target.value)); });
  m.addEventListener('click', e => {
    const fp = e.target.closest('[data-fp]');
    if (fp) { se.resetFocusTimer(parseInt(fp.dataset.fp, 10), parseInt(fp.dataset.fb, 10)); return; }
    const sb = e.target.closest('[data-snd]');
    if (sb) { se.startAmbientSound(sb.dataset.snd); }
  });
}

async function runFullLibraryIndexing() {
  if (!requireDB() || !window.StudyEngine) return;
  const stats = await window.StudyEngine.getIndexStats();
  if (stats.totalCount === 0) { toast('لا توجد محاضرات PDF لفهرستها بعد.', 'info'); return; }
  if (stats.indexedCount >= stats.totalCount) {
    toast(`جميع محاضراتك (${stats.totalCount}) مفهرسة وجاهزة للبحث العميق ✔`, 'success', 3200);
    return;
  }
  const prog = progressModal('جاري فهرسة نص ملفات الـ PDF للبحث العميق');
  try {
    const done = await window.StudyEngine.indexAllUnindexed((i, tot, nm) => prog.update(i, tot, nm ? 'فهرسة: ' + nm : 'اكتملت الفهرسة'));
    closeModal();
    toast(`تمت فهرسة ${done} محاضرة بنجاح! ابحث الآن عن أي كلمة داخل صفحات الـ PDF 🔍`, 'success', 4800);
    if (state.query) renderMain();
  } catch (e) {
    closeModal();
    toast('تعذّر إكمال الفهرسة: ' + friendlyError(e), 'error');
  }
}


/* =====================================================================
   جسر وحدة الجدول الدراسي وتصدير الملاحظات (مفصولة في js/schedule.js)
   ===================================================================== */
const SCH_KEY = 'pdf-schedule-v1';
const _sch = () => window.__PDF_SCHEDULE__ || {};
const defaultSchedule = () => _sch().defaultSchedule ? _sch().defaultSchedule() : { version: 1, title: 'الجدول الدراسي الأسبوعي', subtitle: '', days: [0, 1, 2, 3, 4], timeFormat: '12', items: [], updatedAt: 0 };
const sanitizeSchedule = raw => _sch().sanitizeSchedule ? _sch().sanitizeSchedule(raw) : defaultSchedule();
const loadScheduleFromStorage = () => _sch().loadScheduleFromStorage ? _sch().loadScheduleFromStorage() : defaultSchedule();
const saveSchedule = (...a) => _sch().saveSchedule && _sch().saveSchedule(...a);
const getTodayScheduleItems = () => _sch().getTodayScheduleItems ? _sch().getTodayScheduleItems() : [];
const homeScheduleStripHtml = () => _sch().homeScheduleStripHtml ? _sch().homeScheduleStripHtml() : '';
const scrollToScheduleDayCol = d => _sch().scrollToScheduleDayCol && _sch().scrollToScheduleDayCol(d);
const scheduleView = () => _sch().scheduleView ? _sch().scheduleView() : '';
const openScheduleClassForm = (...a) => _sch().openScheduleClassForm && _sch().openScheduleClassForm(...a);
const deleteScheduleClass = id => _sch().deleteScheduleClass && _sch().deleteScheduleClass(id);
const openScheduleSettingsModal = () => _sch().openScheduleSettingsModal && _sch().openScheduleSettingsModal();
const openScheduleShareModal = () => _sch().openScheduleShareModal && _sch().openScheduleShareModal();
const applyImportedSchedule = (...a) => _sch().applyImportedSchedule && _sch().applyImportedSchedule(...a);
const importScheduleFile = f => _sch().importScheduleFile && _sch().importScheduleFile(f);
const exportSchedulePng = () => _sch().exportSchedulePng && _sch().exportSchedulePng();
const openNotesExportModal = (...a) => _sch().openNotesExportModal && _sch().openNotesExportModal(...a);
const syncScheduleLiveTicker = () => _sch().syncScheduleLiveTicker && _sch().syncScheduleLiveTicker();
const handleScheduleShareInRoute = () => _sch().handleScheduleShareInRoute && _sch().handleScheduleShareInRoute();

/* =====================================================================
   المواد: إضافة / تعديل / حذف
   ===================================================================== */
function openSubjectForm(subject) {
  if (!requireDB()) return;
  const editing = !!subject;
  let color = safeColor(subject ? subject.color : COLORS[0].hex);
  let icon = subject ? (subject.icon || '') : '📘';
  const m = openModal({
    html: `
      <div class="modal-head" style="background:${editing ? 'var(--mint)' : 'var(--yellow)'}">
        ${ic(editing ? 'pencil' : 'plus')}<h2>${editing ? 'تعديل المادة' : 'مادة جديدة'}</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <form class="modal-body" novalidate>
        <label class="field"><span class="lbl">اسم المادة *</span>
          <input class="input" name="name" maxlength="60" required placeholder="مثال: الفيزياء العامة" value="${esc(subject ? subject.name : '')}" autocomplete="off">
        </label>
        <div class="field"><span class="lbl">لون المادة</span>
          <div class="swatches" role="radiogroup" aria-label="لون المادة">
            ${COLORS.map(c => `<button type="button" class="swatch ${c.hex === color ? 'on' : ''}" data-color="${c.hex}" data-pat="${c.pat || 'dots'}" style="--c:${c.hex}" role="radio" aria-checked="${c.hex === color}" aria-label="${c.name}" title="${c.name}">${ic('check')}</button>`).join('')}
          </div>
        </div>
        <div class="field"><span class="lbl">الأيقونة (اختياري)</span>
          <div class="emojis">${EMOJIS.map(e => `<button type="button" class="emo ${e === icon ? 'on' : ''}" data-emoji="${e}" aria-label="أيقونة ${e}">${e}</button>`).join('')}</div>
          <input class="input" name="icon" maxlength="6" placeholder="أو اكتب رمزاً/إيموجي/حرفاً بنفسك" value="${esc(icon)}" style="margin-top:.4rem" autocomplete="off">
        </div>
        <label class="field"><span class="lbl">الفصل الدراسي / الكورس (اختياري)</span>
          <input class="input" name="semester" maxlength="40" list="semSuggestions" placeholder="مثال: الكورس الأول 2026 أو الأرشيف" value="${esc((subject && subject.semester) || '')}" autocomplete="off">
          <datalist id="semSuggestions"><option value="الكورس الأول 2026"><option value="الكورس الثاني 2026"><option value="الفصل الصيفي"><option value="الأرشيف"></datalist>
        </label>
        <label class="field"><span class="lbl">موعد الامتحان القادم (اختياري)</span>
          <input class="input mono" type="date" name="examDate" value="${esc(validExamDate(subject && subject.examDate))}">
          <span class="hint">يُنشئ التطبيق خطة مذاكرة يومية تلقائية ومؤشر جاهزية لكل مادة لها موعد امتحان.</span>
        </label>
        <div class="modal-foot">
          <button class="btn btn-lg grow btn-yellow" type="submit">${ic('save')} ${editing ? 'حفظ التعديلات' : 'إنشاء المادة'}</button>
          <button class="btn btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`
  });
  const form = m.querySelector('form');
  const iconInput = form.elements.icon;
  m.querySelector('.swatches').addEventListener('click', e => {
    const b = e.target.closest('[data-color]'); if (!b) return;
    color = b.dataset.color;
    $$('.swatch', m).forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
  });
  m.querySelector('.emojis').addEventListener('click', e => {
    const b = e.target.closest('[data-emoji]'); if (!b) return;
    icon = b.dataset.emoji; iconInput.value = icon;
    $$('.emo', m).forEach(x => x.classList.toggle('on', x === b));
  });
  iconInput.addEventListener('input', () => {
    icon = iconInput.value;
    $$('.emo', m).forEach(x => x.classList.toggle('on', x.dataset.emoji === icon));
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) { toast('اكتب اسم المادة أولاً.', 'error'); form.elements.name.focus(); return; }
    const dup = state.subjects.some(s => normalize(s.name) === normalize(name) && (!subject || s.id !== subject.id));
    if (dup) { toast('توجد مادة بنفس الاسم بالفعل.', 'error'); form.elements.name.focus(); return; }
    const chosenIcon = Array.from(iconInput.value.trim()).slice(0, 3).join('');
    const examDate = validExamDate(form.elements.examDate ? form.elements.examDate.value : '');
    const semester = form.elements.semester ? form.elements.semester.value.trim().slice(0, 40) : '';
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    const now = Date.now();
    const rec = subject
      ? { ...subject, name, color, icon: chosenIcon, updatedAt: now }
      : { id: uid(), name, color, icon: chosenIcon, createdAt: now, updatedAt: now };
    if (examDate) rec.examDate = examDate;
    else delete rec.examDate;
    if (semester) rec.semester = semester;
    else delete rec.semester;
    try {
      await dbPutSubjects([rec]);
      if (subject) state.subjects = state.subjects.map(s => s.id === rec.id ? rec : s);
      else state.subjects.push(rec);
      window.DriveSync && window.DriveSync.notifyChange();
      closeModal();
      toast(editing ? 'تم تحديث المادة.' : 'تمت إضافة المادة بنجاح.', 'success');
      if (!editing) location.hash = '#/subject/' + encodeURIComponent(rec.id);
      else renderAll();
    } catch (err) {
      btn.disabled = false;
      toast('تعذّر حفظ المادة: ' + friendlyError(err), 'error');
    }
  });
}

async function deleteSubject(id) {
  if (!requireDB()) return;
  const s = subjectById(id); if (!s) return;
  const lecs = state.lectures.filter(l => l.subjectId === id);
  const size = lecs.reduce((a, l) => a + (l.size || 0), 0);
  const ok = await confirmDialog({
    title: 'حذف المادة نهائياً؟',
    message: `سيتم حذف مادة «${s.name}» مع جميع محاضراتها (${lecs.length} ملف، ${formatSize(size)}) من المتصفح. لا يمكن التراجع عن هذا الإجراء.`,
    confirmText: 'نعم، احذف كل شيء'
  });
  if (!ok) return;
  try {
    await dbDeleteSubject(id);
    lecs.forEach(l => deleteLectureTapeSrs(l.id));
    state.subjects = state.subjects.filter(x => x.id !== id);
    state.lectures = state.lectures.filter(l => l.subjectId !== id);
    // فك ارتباط حصص الجدول بالمادة المحذوفة مع الحفاظ على عنوان ولون الحصة
    if (state.schedule && Array.isArray(state.schedule.items) && state.schedule.items.some(it => it.subjectId === id)) {
      const nowSch = Date.now();
      const nextItems = state.schedule.items.map(it => it.subjectId === id ? { ...it, subjectId: '', updatedAt: nowSch } : it);
      saveSchedule({ ...state.schedule, items: nextItems }, true);
    }
    window.DriveSync && window.DriveSync.notifyDelete('subject', id, lecs);
    toast('تم حذف المادة وكل ملفاتها.', 'success');
    if (state.route.name === 'subject' && state.route.id === id) {
      state.route = { name: 'home' };
      if (location.hash !== '#/') location.hash = '#/';
    }
    renderAll();
    refreshEstimate();
  } catch (err) { toast('فشل حذف المادة: ' + friendlyError(err), 'error'); }
}

/* =====================================================================
   المحاضرات: رفع
   ===================================================================== */
async function looksLikePdf(file) {
  try { return (await file.slice(0, 1024).text()).includes('%PDF-'); } catch (e) { return false; }
}

async function handleFiles(files, subjectId) {
  if (!requireDB()) return;
  if (!files.length) return;
  if (!subjectById(subjectId)) { toast('المادة غير موجودة.', 'error'); return; }
  if (state.busy) { toast('هناك عملية جارية، انتظر حتى تنتهي.', 'warn'); return; }
  const valid = [], rejected = [];
  for (const f of files) {
    const nameOk = /\.pdf$/i.test(f.name), typeOk = f.type === 'application/pdf';
    if (!nameOk && !typeOk) { rejected.push(f.name + ' (ليس PDF)'); continue; }
    if (f.size === 0) { rejected.push(f.name + ' (ملف فارغ)'); continue; }
    if (!(await looksLikePdf(f))) { rejected.push(f.name + ' (ملف تالف أو غير صالح)'); continue; }
    valid.push(f);
  }
  if (rejected.length) {
    toast(`تم رفض ${rejected.length} ملف — يُسمح بملفات PDF فقط: ${rejected.slice(0, 3).join('، ')}${rejected.length > 3 ? '…' : ''}`, 'error', 8000);
  }
  if (!valid.length) return;

  state.busy = true;
  let saved = 0, aborted = false;
  const savedForThumb = [];
  try {
    const tagNum = f => { const t = guessLectureTag(f.name); return t ? parseInt(t.slice(1), 10) : Infinity; };
    const sortedFiles = valid.slice().sort((a, b) => (tagNum(a) - tagNum(b)) || AR_COLLATOR.compare(a.name, b.name));
    let items = [];
    if (sortedFiles.length === 1) {
      const one = await askLectureInfo(sortedFiles[0], 1, 1);
      if (one.action === 'save') items = [{ f: sortedFiles[0], name: one.name, tag: one.tag, chapter: one.chapter || '' }];
      else aborted = true;
    } else {
      const batch = await askBatchInfo(sortedFiles);
      if (!batch) aborted = true; else items = batch;
    }
    let prog = null;
    if (items.length > 1) prog = progressModal('جاري حفظ المحاضرات');
    for (let i = 0; i < items.length; i++) {
      const f = items[i].f;
      const res = items[i];
      if (prog) prog.update(i, items.length, f.name);
      const now = Date.now();
      const meta = {
        id: uid(), subjectId, name: res.name, tag: res.tag, originalName: f.name,
        size: f.size, type: 'application/pdf', createdAt: now, updatedAt: now, read: false
      };
      if (res.chapter) meta.chapter = res.chapter;
      try {
        const blob = new Blob([f], { type: 'application/pdf' });
        await dbPutLecture(meta, blob);
        state.lectures.push(meta);
        saved++;
        savedForThumb.push({ id: meta.id, blob });
        window.DriveSync && window.DriveSync.notifyChange();
        renderAll();
      } catch (err) {
        toast(`تعذّر حفظ «${f.name}»: ${friendlyError(err)}`, 'error', 8000);
        if (err && err.name === 'QuotaExceededError') { aborted = true; break; }
      }
    }
  } finally {
    state.busy = false;
    closeModal();
  }
  if (saved) {
    toast(`تم حفظ ${saved} محاضرة بنجاح.`, 'success');
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
    refreshEstimate();
    if (savedForThumb.length) {
      (async () => {
        for (const item of savedForThumb.slice(0, 6)) {
          await generateThumbnailForLecture(item.id, item.blob, 0);
          if (window.StudyEngine) await window.StudyEngine.indexLecturePdf(item.id, item.blob);
        }
      })();
    }
  } else if (aborted) toast('تم إلغاء الرفع.', 'info');
}

/* تخمين رقم المحاضرة من اسم الملف (Lec 3 / Ch02 / محاضرة 4 / Week5 / 07_xxx) */
function guessLectureTag(name) {
  const s = stripExt(name);
  let m = s.match(/(?:lecture|lect|lec|chapter|ch|week|unit|part|محاضرة|المحاضرة|فصل|الفصل|أسبوع)\s*[-_.#]?\s*(\d{1,3})/i);
  if (!m) m = s.match(/(?:^|[\s_\-.(])م\s*[-_.]?\s*(\d{1,3})(?:$|[\s_\-.)])/);
  if (!m) m = s.match(/(?:^|[\s_\-.(])(\d{1,3})(?:$|[\s_\-.)])/);
  return m ? 'م' + parseInt(m[1], 10) : '';
}

/* نافذة واحدة لرفع عدة محاضرات دفعة واحدة مع وسم تلقائي وتعديل سريع لكل ملف */
function askBatchInfo(files) {
  return new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done) { done = true; resolve(v); } };
    const rows = files.map((f, i) => `
      <div class="batch-row" data-i="${i}">
        <input type="checkbox" class="batch-inc" checked aria-label="تضمين ${esc(f.name)}">
        <div class="batch-fields">
          <div class="batch-file mono" title="${esc(f.name)}">${esc(f.name)} · ${esc(formatSize(f.size))}</div>
          <div class="batch-inputs">
            <input class="input" name="title" maxlength="120" value="${esc(stripExt(f.name))}" aria-label="اسم المحاضرة" autocomplete="off">
            <input class="input" name="tag" maxlength="30" value="${esc(guessLectureTag(f.name))}" placeholder="وسم" aria-label="وسم المحاضرة" autocomplete="off">
          </div>
        </div>
      </div>`).join('');
    const m = openModal({
      onClose: () => fin(null),
      html: `
        <div class="modal-head">
          ${ic('files')}<h2>إضافة ${files.length} محاضرات</h2>
          <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إلغاء الرفع">${ic('x')}</button>
        </div>
        <form class="modal-body" novalidate>
          <p class="hint" style="font-weight:700">تم اقتراح الأسماء وأرقام المحاضرات تلقائياً من أسماء الملفات — عدّل ما تشاء أو ألغِ تحديد ما لا تريده.</p>
          <div class="batch-list">${rows}</div>
          <div class="modal-foot">
            <button class="btn btn-lg btn-mint grow" type="submit">${ic('save')} حفظ المحدّدة</button>
            <button class="btn btn-lg btn-coral" type="button" data-close>إلغاء</button>
          </div>
        </form>`
    });
    const form = m.querySelector('form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      const out = [];
      $$('.batch-row', form).forEach(row => {
        if (!row.querySelector('.batch-inc').checked) return;
        const i = parseInt(row.dataset.i, 10);
        const name = row.querySelector('[name=title]').value.trim() || stripExt(files[i].name);
        out.push({ f: files[i], name, tag: row.querySelector('[name=tag]').value.trim() });
      });
      if (!out.length) { toast('حدّد محاضرة واحدة على الأقل.', 'warn'); return; }
      fin(out);
      closeModal();
    });
  });
}

function askLectureInfo(file, idx, total) {
  return new Promise(resolve => {
    let done = false;
    const fin = v => { if (!done) { done = true; resolve(v); } };
    const m = openModal({
      onClose: () => fin({ action: 'cancel' }),
      html: `
        <div class="modal-head">
          ${ic('file-plus-2')}<h2>إضافة محاضرة</h2>
          ${total > 1 ? `<span class="badge mono">${idx}/${total}</span>` : ''}
          <button class="btn btn-sm btn-icon" data-close aria-label="إلغاء الرفع">${ic('x')}</button>
        </div>
        <form class="modal-body" novalidate>
          <div class="file-chip">${ic('file-text')}<span class="nm mono" title="${esc(file.name)}">${esc(file.name)}</span><span class="badge mono">${esc(formatSize(file.size))}</span></div>
          <label class="field"><span class="lbl">اسم المحاضرة *</span>
            <input class="input" name="title" maxlength="120" required value="${esc(stripExt(file.name))}" autocomplete="off" autofocus>
            <span class="hint">تم اقتراح اسم الملف الأصلي، يمكنك تعديله.</span>
          </label>
          <label class="field"><span class="lbl">رقم أو وسم المحاضرة (اختياري)</span>
            <input class="input" name="tag" maxlength="30" placeholder="مثال: م3 أو Lecture 3 أو ملخص" autocomplete="off">
          </label>
          <label class="field"><span class="lbl">القسم / الفصل داخل المادة (اختياري)</span>
            <input class="input" name="chapter" maxlength="40" list="chapSuggestions" placeholder="مثال: نظري / عملي / ملخصات / أسئلة سنوات" autocomplete="off">
            <datalist id="chapSuggestions"><option value="نظري"><option value="عملي"><option value="ملخصات"><option value="أسئلة سنوات"></datalist>
          </label>
          <div class="modal-foot">
            <button class="btn btn-lg btn-mint grow" type="submit">${ic('save')} حفظ</button>
            ${total > 1 ? `<button class="btn btn-lg" type="button" data-skip>${ic('skip-forward')} تخطي</button>` : ''}
            <button class="btn btn-lg btn-coral" type="button" data-close>${total > 1 ? 'إلغاء الكل' : 'إلغاء'}</button>
          </div>
        </form>`
    });
    const form = m.querySelector('form');
    form.addEventListener('submit', e => {
      e.preventDefault();
      const name = form.elements.title.value.trim();
      if (!name) { toast('اكتب اسماً للمحاضرة.', 'error'); form.elements.title.focus(); return; }
      form.querySelector('[type=submit]').disabled = true;
      fin({ action: 'save', name, tag: form.elements.tag.value.trim(), chapter: form.elements.chapter ? form.elements.chapter.value.trim().slice(0, 40) : '' });
    });
    const skip = m.querySelector('[data-skip]');
    if (skip) skip.addEventListener('click', () => fin({ action: 'skip' }));
  });
}

/* =====================================================================
   المحاضرات: عرض / إعادة تسمية / تحميل / حذف / حالة القراءة
   ===================================================================== */
/* =====================================================================
   جسر وحدة عارض PDF والتظليلات (مفصولة في js/viewer.js)
   ===================================================================== */
const TAPE_ICON_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M8 6L3 11M14 6L4 16M20 6L8 18M21 11L14 18"/></svg>';
const _vw = () => window.__PDF_VIEWER__ || {};
const loadPdfJs = () => _vw().loadPdfJs ? _vw().loadPdfJs() : Promise.reject(new Error('viewer not loaded'));
const viewLecture = (...a) => _vw().viewLecture && _vw().viewLecture(...a);
const sanitizeAnnotations = raw => _vw().sanitizeAnnotations ? _vw().sanitizeAnnotations(raw) : {};
const sanitizeBookmarks = (raw, max) => _vw().sanitizeBookmarks ? _vw().sanitizeBookmarks(raw, max) : [];
const countLectureAnnotations = raw => _vw().countLectureAnnotations ? _vw().countLectureAnnotations(raw) : 0;
const countLectureTapes = raw => _vw().countLectureTapes ? _vw().countLectureTapes(raw) : 0;

function renameLecture(id) {
  if (!requireDB()) return;
  const l = state.lectures.find(x => x.id === id); if (!l) return;
  const subs = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const subOpts = subs.map(s => `<option value="${esc(s.id)}" ${s.id === l.subjectId ? 'selected' : ''}>${esc((s.icon ? s.icon + ' ' : '') + s.name)}</option>`).join('');
  const m = openModal({
    html: `
      <div class="modal-head" style="background:var(--purple)">${ic('pencil')}<h2>تعديل / نقل المحاضرة</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <form class="modal-body" novalidate>
        <label class="field"><span class="lbl">اسم المحاضرة *</span>
          <input class="input" name="title" maxlength="120" required value="${esc(l.name)}" autocomplete="off" autofocus></label>
        <label class="field"><span class="lbl">رقم أو وسم المحاضرة</span>
          <input class="input" name="tag" maxlength="30" value="${esc(l.tag || '')}" autocomplete="off"></label>
        <label class="field"><span class="lbl">القسم / الفصل داخل المادة (اختياري)</span>
          <input class="input" name="chapter" maxlength="40" list="chapEditSug" placeholder="مثال: نظري / عملي / ملخصات" value="${esc(l.chapter || '')}" autocomplete="off">
          <datalist id="chapEditSug"><option value="نظري"><option value="عملي"><option value="ملخصات"><option value="أسئلة سنوات"></datalist></label>
        <div style="display:grid;grid-template-columns:1fr auto;gap:.6rem;align-items:end">
          <label class="field"><span class="lbl">مستوى صعوبة المحاضرة (يُؤثر على مخطّط الامتحان)</span>
            <select class="input" name="difficulty">
              <option value="" ${!l.difficulty ? 'selected' : ''}>عادي (افتراضي)</option>
              <option value="easy" ${l.difficulty === 'easy' ? 'selected' : ''}>سهل 🌿</option>
              <option value="medium" ${l.difficulty === 'medium' ? 'selected' : ''}>متوسط ⚡</option>
              <option value="hard" ${l.difficulty === 'hard' ? 'selected' : ''}>صعب 🔥 (أولوية ووقت مضاعف)</option>
            </select>
          </label>
          <label class="badge" style="padding:.52rem .75rem;cursor:pointer;gap:.45rem;height:42px">
            <input type="checkbox" name="important" ${l.important ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--accent)">
            <span>★ مهم للفاينل</span>
          </label>
        </div>
        ${subs.length > 1 ? `<label class="field"><span class="lbl">المادة الدراسية (للنقل إلى مادة أخرى)</span>
          <select class="input" name="subjectId">${subOpts}</select></label>` : ''}
        <div class="modal-foot">
          <button class="btn btn-lg btn-yellow grow" type="submit">${ic('save')} حفظ</button>
          <button class="btn btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`
  });
  const form = m.querySelector('form');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const name = form.elements.title.value.trim();
    if (!name) { toast('اسم المحاضرة لا يمكن أن يكون فارغاً.', 'error'); return; }
    const nextSubjectId = (form.elements.subjectId && form.elements.subjectId.value) || l.subjectId;
    const moved = nextSubjectId !== l.subjectId;
    const chapter = form.elements.chapter ? form.elements.chapter.value.trim().slice(0, 40) : '';
    const diff = form.elements.difficulty ? form.elements.difficulty.value : '';
    const imp = !!(form.elements.important && form.elements.important.checked);
    const now = Date.now();
    const rec = { ...l, name, tag: form.elements.tag.value.trim(), subjectId: nextSubjectId, important: imp, updatedAt: now, metaUpdatedAt: now };
    if (chapter) rec.chapter = chapter; else delete rec.chapter;
    if (diff === 'easy' || diff === 'medium' || diff === 'hard') rec.difficulty = diff; else delete rec.difficulty;
    form.querySelector('[type=submit]').disabled = true;
    try {
      await dbPutLecture(rec, null);
      state.lectures = state.lectures.map(x => x.id === id ? rec : x);
      const subObj = subjectById(nextSubjectId);
      if (subObj && subObj.examDate && window.StudyEngine) window.StudyEngine.generateExamPlanForSubject(subObj.id);
      window.DriveSync && window.DriveSync.notifyChange();
      closeModal(); renderAll();
      toast(moved ? 'تم نقل المحاضرة وتحديث بياناتها ✔' : 'تم تحديث بيانات المحاضرة.', 'success');
    } catch (err) {
      form.querySelector('[type=submit]').disabled = false;
      toast('تعذّر الحفظ: ' + friendlyError(err), 'error');
    }
  });
}

async function downloadLecture(id) {
  if (!requireDB()) return;
  const l = state.lectures.find(x => x.id === id); if (!l) return;
  try {
    let blob = await dbGetFile(id);
    if (!blob && l.driveFileId && window.DriveSync) blob = await window.DriveSync.ensureFile(id);
    if (!blob) { toast('الملف غير موجود في قاعدة البيانات.', 'error'); return; }
    const fname = (l.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'lecture') + '.pdf';
    saveBlobAs(blob, fname);
    toast('بدأ تحميل الملف.', 'success', 2500);
  } catch (e) { toast('فشل التحميل: ' + friendlyError(e), 'error'); }
}
function saveBlobAs(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function deleteLecture(id) {
  if (!requireDB()) return;
  const l = state.lectures.find(x => x.id === id); if (!l) return;
  const ok = await confirmDialog({ title: 'حذف المحاضرة؟', message: `سيتم حذف «${l.name}» (${formatSize(l.size)}) نهائياً من المتصفح.`, confirmText: 'احذف المحاضرة' });
  if (!ok) return;
  try {
    await dbDeleteLecture(id);
    deleteLectureTapeSrs(id);
    state.lectures = state.lectures.filter(x => x.id !== id);
    window.DriveSync && window.DriveSync.notifyDelete('lecture', id, l.driveFileId);
    renderAll(); toast('تم حذف المحاضرة.', 'success'); refreshEstimate();
  } catch (e) { toast('فشل الحذف: ' + friendlyError(e), 'error'); }
}

async function toggleRead(id) {
  if (!requireDB()) return;
  const l = state.lectures.find(x => x.id === id); if (!l) return;
  const now = Date.now();
  const rec = { ...l, read: !l.read, updatedAt: now, metaUpdatedAt: now };
  try {
    await dbPutLecture(rec, null);
    state.lectures = state.lectures.map(x => x.id === id ? rec : x);
    haptic(12);
    if (rec.read) touchTodayActivity();
    window.DriveSync && window.DriveSync.notifyChange();
    renderAll();
    toast(rec.read ? 'تم تعليم المحاضرة كمقروءة ✔' : 'أُعيدت المحاضرة إلى غير مقروءة.', 'success', 2200);
  } catch (e) { toast('تعذّر تحديث الحالة: ' + friendlyError(e), 'error'); }
}

/* =====================================================================
   جسر وحدة النسخ الاحتياطي .zip v3 والاستيراد (مفصولة في js/backup.js)
   ===================================================================== */
const exportBackup = sid => window.__PDF_BACKUP__ && window.__PDF_BACKUP__.exportBackup(sid);
const importBackup = f => window.__PDF_BACKUP__ && window.__PDF_BACKUP__.importBackup(f);

/* =====================================================================
   الأحداث
   ===================================================================== */
function bindEvents() {
  const fileInput = $('#fileInput'), importInput = $('#importInput'), search = $('#searchInput');
  const closeAllMenus = () => {
    $$('.more-menu:not([hidden])').forEach(menu => {
      menu.hidden = true;
      menu.style.top = '';
      menu.style.left = '';
    });
    $$('[data-more-toggle][aria-expanded="true"]').forEach(btn => btn.setAttribute('aria-expanded', 'false'));
  };
  window.addEventListener('scroll', closeAllMenus, { passive: true });
  window.addEventListener('resize', closeAllMenus, { passive: true });

  document.addEventListener('click', e => {
    const moreBtn = e.target.closest('[data-more-toggle]');
    if (moreBtn) {
      e.stopPropagation();
      const wrap = moreBtn.closest('.more-wrap');
      const menu = wrap && wrap.querySelector('.more-menu');
      const willOpen = menu ? menu.hidden : false;
      closeAllMenus();
      if (menu && willOpen) {
        menu.hidden = false;
        moreBtn.setAttribute('aria-expanded', 'true');
        // تموضع ذكي نسبةً لحدود الشاشة حتى لا تُقصّ القائمة أبداً داخل البطاقة أو أسفل الشاشة
        const br = moreBtn.getBoundingClientRect();
        const mr = menu.getBoundingClientRect();
        const pad = 8;
        const bottomSafe = isMobileLayout() ? 72 : 12;
        let top = br.bottom + 6;
        if (top + mr.height > window.innerHeight - bottomSafe) {
          top = Math.max(pad, br.top - mr.height - 6);
        }
        let left = br.left;
        if (left + mr.width > window.innerWidth - pad) {
          left = window.innerWidth - mr.width - pad;
        }
        if (left < pad) left = pad;
        menu.style.top = Math.round(top) + 'px';
        menu.style.left = Math.round(left) + 'px';
      }
      return;
    }
    closeAllMenus();
    if (e.target.closest('[data-stop]')) return;
    if (state.selectMode) {
      const selCard = e.target.closest('.lec.selectable');
      if (selCard) {
        if (e.target.classList && e.target.classList.contains('sel-cb')) { toggleSelect(selCard.dataset.id); return; }
        e.preventDefault();
        toggleSelect(selCard.dataset.id);
        return;
      }
    }
    const schBtn = e.target.closest('[data-sch]');
    if (schBtn) {
      const act = schBtn.dataset.sch;
      switch (act) {
        case 'add':
          openScheduleClassForm(null, {
            day: schBtn.dataset.day !== undefined ? parseInt(schBtn.dataset.day, 10) : undefined,
            start: schBtn.dataset.start,
            end: schBtn.dataset.end
          });
          break;
        case 'edit': {
          const it = state.schedule.items.find(x => x.id === schBtn.dataset.id);
          if (it) openScheduleClassForm(it);
          break;
        }
        case 'del':
          deleteScheduleClass(schBtn.dataset.id);
          break;
        case 'jump-day':
          state.schDay = parseInt(schBtn.dataset.val, 10);
          if (window.matchMedia('(max-width:700px)').matches) {
            renderMain();
          } else {
            scrollToScheduleDayCol(state.schDay);
          }
          break;
        case 'toggle-fmt':
          saveSchedule({ ...state.schedule, timeFormat: state.schedule.timeFormat === '24' ? '12' : '24', settingsUpdatedAt: Date.now() });
          break;
        case 'settings':
          openScheduleSettingsModal();
          break;
        case 'png':
          exportSchedulePng();
          break;
        case 'share-menu':
          openScheduleShareModal();
          break;
      }
      return;
    }
    const dz = e.target.closest('#dropzone');
    if (dz) { fileInput.click(); return; }
    const t = e.target.closest('[data-action]'); if (!t) return;
    const id = t.dataset.id, a = t.dataset.action;
    switch (a) {
      case 'open-sidebar': toggleSidebar(); break;
      case 'open-cmdk': openCommandPalette(); break;
      case 'open-focus': openFocusStudioModal(); break;
      case 'v5-focus-toggle':
        if (window.StudyEngine) {
          if (window.StudyEngine.focusState.running) window.StudyEngine.pauseFocusTimer();
          else window.StudyEngine.startFocusTimer();
        }
        break;
      case 'v5-focus-sound':
        if (window.StudyEngine) {
          if (window.StudyEngine.focusState.soundMode !== 'off') window.StudyEngine.stopAmbientSound();
          else {
            window.StudyEngine.startAmbientSound('lofi_pad');
            toast('🎹 تشغيل أنغام لوفي الهادئة للتركيز', 'info', 2200);
          }
        }
        break;
      case 'open-exam-plan': openExamPlannerModal(id || ''); break;
      case 'rebalance-plan':
        if (window.StudyEngine) {
          window.StudyEngine.rebalanceAllPlans();
          renderMain();
          toast('تمت إعادة توزيع خطة الامتحانات على الأيام المتبقية ✔', 'success', 2800);
        }
        break;
      case 'toggle-plan-task': {
        const subId = t.dataset.sub;
        const lid = t.dataset.lid;
        if (window.StudyEngine && subId && id) {
          window.StudyEngine.togglePlanTask(subId, id);
          if (lid) {
            const lec = state.lectures.find(x => x.id === lid);
            if (lec && !lec.read) toggleRead(lid);
            else renderMain();
          } else {
            renderMain();
          }
        }
        break;
      }
      case 'exam-sheet':
        if (window.StudyEngine && id) window.StudyEngine.generateExamCheatSheet(id);
        break;
      case 'open-exam-sim':
        if (window.V6Features) window.V6Features.openExamSimulatorModal(id || 'all');
        break;
      case 'open-five-min':
        if (window.V6Features) window.V6Features.openFiveMinSprintModal();
        break;
      case 'open-glossary':
        if (window.V6Features && id) window.V6Features.openGlossaryModal(id);
        break;
      case 'open-pdf-tools':
        if (window.V6Features) window.V6Features.openPdfToolsModal(id || (state.route.name === 'subject' ? state.route.id : ''), t.dataset.tab || 'images');
        break;
      case 'toggle-important':
        if (window.V6Features && id) window.V6Features.toggleLectureImportant(id);
        break;
      case 'cycle-difficulty':
        if (window.V6Features && id) window.V6Features.cycleLectureDifficulty(id);
        break;
      case 'index-pdfs': runFullLibraryIndexing(); break;
      case 'view-page':
        viewLecture(id, { gotoPage: parseInt(t.dataset.page, 10) || 1, searchQuery: t.dataset.q || '' });
        break;
      case 'set-semester':
        state.semester = t.dataset.value || 'all';
        prefSet('pdf-semester-v1', state.semester);
        renderMain();
        break;
      case 'toggle-chap': {
        const ck = t.dataset.key;
        if (ck) {
          if (state.collapsedChaps.has(ck)) state.collapsedChaps.delete(ck);
          else state.collapsedChaps.add(ck);
          renderMain();
        }
        break;
      }
      case 'add-card': openAddFlashcardModal(id || ''); break;
      case 'export-anki':
        if (window.StudyEngine) window.StudyEngine.exportAnkiTsv(state.reviewDeck === 'all' ? null : state.reviewDeck);
        break;
      case 'set-review-deck':
        state.reviewDeck = t.dataset.value || 'all';
        state.fcSession = null;
        renderMain();
        break;
      case 'start-fc-session': {
        const deckSub = state.reviewDeck === 'all' ? null : state.reviewDeck;
        const pool = (state.cardsCache || []).filter(c => !deckSub || c.subjectId === deckSub);
        const nowTs = Date.now();
        const due = pool.filter(c => !c.nextReviewAt || c.nextReviewAt <= nowTs);
        const queue = (due.length ? due : pool).map(c => c.id);
        if (!queue.length) { toast('لا توجد بطاقات في هذه المجموعة بعد.', 'info'); break; }
        state.fcSession = { queue, idx: 0, revealed: false };
        renderMain();
        break;
      }
      case 'end-fc-session':
        state.fcSession = null;
        renderMain();
        break;
      case 'fc-reveal':
        if (state.fcSession) { state.fcSession.revealed = true; renderMain(); }
        break;
      case 'fc-rate': {
        const qVal = parseInt(t.dataset.q, 10) || 3;
        if (window.StudyEngine && id) {
          window.StudyEngine.rateCard(id, qVal).then(async () => {
            state.cardsCache = await window.StudyEngine.getAllCards();
            haptic(10);
            if (state.fcSession) {
              if (qVal === 1) state.fcSession.queue.push(id); // إعادة البطاقة في نهاية الجلسة
              state.fcSession.idx++;
              state.fcSession.revealed = false;
            }
            renderAll();
          });
        }
        break;
      }
      case 'delete-card':
        if (window.StudyEngine && id) {
          window.StudyEngine.deleteCard(id).then(async () => {
            state.cardsCache = await window.StudyEngine.getAllCards();
            if (state.fcSession) {
              state.fcSession.queue = state.fcSession.queue.filter(x => x !== id);
              state.fcSession.revealed = false;
            }
            renderAll();
            toast('تم حذف البطاقة.', 'success', 2000);
          });
        }
        break;
      case 'demo-subject': createDemoSubject(); break;
      case 'review-lecture': viewLecture(id, { autoRecall: true }); break;
      case 'set-view-mode':
        state.viewMode = t.dataset.value === 'list' ? 'list' : 'grid';
        prefSet('pdf-view-mode-v1', state.viewMode);
        renderMain();
        break;
      case 'set-accent':
        applyAccent(t.dataset.value, true);
        renderMain();
        break;
      case 'sync-now-me':
        window.DriveSync && window.DriveSync.syncNow({ interactive: true, silent: false });
        break;
      case 'skip-main': { e.preventDefault(); const mv = $('#view'); if (mv) mv.focus(); break; }
      case 'toggle-select-mode': state.selectMode = !state.selectMode; state.selected.clear(); renderMain(); break;
      case 'select-all': {
        const sj = subjectById(state.route.id);
        if (sj) subjectVisibleList(sj).forEach(x => state.selected.add(x.id));
        updateSelectionUI();
        break;
      }
      case 'bulk-read': bulkMutate(Array.from(state.selected), { read: true }, 'تم تعليم المحاضرات كمقروءة ✔'); break;
      case 'bulk-unread': bulkMutate(Array.from(state.selected), { read: false }, 'أُعيدت المحاضرات إلى غير مقروءة.'); break;
      case 'bulk-tag': if (state.selected.size) bulkTagDialog(); break;
      case 'bulk-move': if (state.selected.size) bulkMoveDialog(); break;
      case 'bulk-delete': bulkDelete(); break;
      case 'close-sidebar': closeSidebar(); break;
      case 'add-subject': if (isMobileLayout()) closeSidebar(); openSubjectForm(null); break;
      case 'edit-subject': openSubjectForm(subjectById(id)); break;
      case 'delete-subject': deleteSubject(id); break;
      case 'view': viewLecture(id); break;
      case 'rename': renameLecture(id); break;
      case 'download': downloadLecture(id); break;
      case 'delete': deleteLecture(id); break;
      case 'toggle-read': toggleRead(id); break;
      case 'pick-files': fileInput.click(); break;
      case 'export': if (isMobileLayout()) closeSidebar(); exportBackup(); break;
      case 'export-notes': {
        const sj = subjectById(id);
        if (sj) openNotesExportModal(sj, state.lectures.filter(x => x.subjectId === id));
        break;
      }
      case 'export-subject': exportBackup(id); break;
      case 'install': installApp(); break;
      case 'toggle-theme': toggleTheme(); break;
      case 'users-info': syncUsersCounter(true); break;
      case 'cloud': window.DriveSync && window.DriveSync.openPanel(); break;
      case 'dismiss-ios': dismissIOSBanner(); break;
      case 'import': if (isMobileLayout()) closeSidebar(); importInput.click(); break;
      case 'set-filter': state.filter = t.dataset.value; renderMain(); break;
      case 'set-scope': state.scope = t.dataset.value; renderMain(); break;
      case 'reset-filters': state.filter = 'all'; state.query = ''; search.value = ''; renderMain(); break;
      case 'clear-search': state.query = ''; search.value = ''; renderMain(); search.focus(); break;
      case 'retry-db': initDB(); break;
    }
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!current) openCommandPalette();
      return;
    }
    // اختصارات لوحة المفاتيح لاستوديو البطاقات (Space للكشف، 1-4 لتقييم SM-2)
    if (!current && state.route.name === 'review' && state.fcSession) {
      const tagN = e.target && e.target.tagName;
      if (tagN !== 'INPUT' && tagN !== 'TEXTAREA' && tagN !== 'SELECT') {
        if (e.code === 'Space' && !state.fcSession.revealed) {
          e.preventDefault();
          state.fcSession.revealed = true;
          renderMain();
          return;
        }
        if (state.fcSession.revealed && ['1', '2', '3', '4'].includes(e.key)) {
          const btn = $(`#fcStage [data-action="fc-rate"][data-q="${e.key}"]`);
          if (btn) { e.preventDefault(); btn.click(); return; }
        }
      }
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.id === 'dropzone') { e.preventDefault(); fileInput.click(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && (e.target.classList.contains('sch-ticket') || e.target.classList.contains('lec-thumb') || e.target.classList.contains('today-hero-thumb') || e.target.classList.contains('v5-cover-tilt'))) {
      e.preventDefault(); e.target.click();
    }
    if (e.key === 'Escape') {
      closeAllMenus();
      if (current && current.handleEscape && current.handleEscape()) return;
      if (current && !current.locked) closeModal();
      else if (!current && isMobileLayout()) closeSidebar();
    }
  });
  const closeMobOnly = () => { if (isMobileLayout()) closeSidebar(); };
  $('#subjectList').addEventListener('click', e => { if (e.target.closest('a')) closeMobOnly(); });
  ['#navHome', '#navLibrary', '#navSchedule', '#navReview', '#navMe'].forEach(sel => {
    const el = $(sel);
    if (el) el.addEventListener('click', closeMobOnly);
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'sortSelect') { state.sort = e.target.value; renderMain(); }
  });

  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (state.route.name !== 'subject') { toast('افتح صفحة مادة أولاً ثم ارفع المحاضرات.', 'warn'); return; }
    handleFiles(files, state.route.id);
  });
  importInput.addEventListener('change', () => {
    const f = importInput.files && importInput.files[0];
    importInput.value = '';
    if (f) importBackup(f);
  });
  const schedImportInput = $('#schedImportInput');
  if (schedImportInput) {
    schedImportInput.addEventListener('change', () => {
      const f = schedImportInput.files && schedImportInput.files[0];
      schedImportInput.value = '';
      if (f) importScheduleFile(f);
    });
  }

  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.query = search.value.trim(); renderMain(); }, 140);
  });

  // السحب والإفلات على كامل الشاشة (طبقة Drag Overlay ذكية)
  const dropOverlay = $('#dropOverlay');
  const dropOverlaySub = $('#dropOverlaySub');
  let dragDepth = 0;
  const hasDragFiles = e => !!(e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files'));
  const showDropOverlay = () => {
    if (!dropOverlay || current) return;
    if (dropOverlaySub) {
      const sj = state.route.name === 'subject' ? subjectById(state.route.id) : null;
      dropOverlaySub.textContent = sj
        ? `سيتم إضافتها مباشرة إلى مادة «${sj.name}»`
        : 'اختر المادة لإضافة ملفات PDF إليها';
    }
    dropOverlay.hidden = false;
  };
  const hideDropOverlay = () => {
    dragDepth = 0;
    if (dropOverlay) dropOverlay.hidden = true;
    $$('.dropzone').forEach(x => x.classList.remove('dragover'));
  };
  document.addEventListener('dragenter', e => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    showDropOverlay();
  });
  document.addEventListener('dragover', e => {
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('dragleave', e => {
    if (!hasDragFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || !e.relatedTarget) hideDropOverlay();
  });
  document.addEventListener('drop', e => {
    const hadOverlay = dropOverlay && !dropOverlay.hidden;
    hideDropOverlay();
    if (!hasDragFiles(e)) return;
    e.preventDefault();
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (!files.length || current) return;
    if (state.route.name === 'subject' && subjectById(state.route.id)) {
      handleFiles(files, state.route.id);
    } else if (hadOverlay) {
      receiveIncomingFiles(files);
    }
  });

  window.addEventListener('hashchange', () => {
    withViewTransition(() => {
      state.route = parseHash();
      state.query = ''; search.value = ''; state.scope = 'current'; state.filter = 'all';
      state.selectMode = false; state.selected.clear();
      if (isMobileLayout()) closeSidebar();
      renderAll();
      handleScheduleShareInRoute();
    });
    window.scrollTo(0, 0);
  });
  window.addEventListener('resize', () => {
    closeSidebar();
  });

  // سحب القائمة الجانبية نحو اليمين لإغلاقها في الموبايل
  let swipeX = null, swipeY = null;
  const sb = $('#sidebar');
  sb.addEventListener('touchstart', e => { swipeX = e.touches[0].clientX; swipeY = e.touches[0].clientY; }, { passive: true });
  sb.addEventListener('touchend', e => {
    if (swipeX === null) return;
    const dx = e.changedTouches[0].clientX - swipeX, dy = Math.abs(e.changedTouches[0].clientY - swipeY);
    swipeX = null;
    if (dx > 70 && dy < 60) closeSidebar();
  }, { passive: true });
}

/* =====================================================================
   PWA: التثبيت + Service Worker + حالة الاتصال
   ===================================================================== */
const UA = navigator.userAgent || '';
const isIOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isIOSSafari = isIOS && /Safari/.test(UA) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|DuckDuckGo/.test(UA);
const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
const prefGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const prefSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* تفضيل اختياري */ } };
let deferredPrompt = null;
let iosBannerReady = false;

const SHARE_SVG = '<span class="share-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter"><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg></span>';
function iosStepsHTML() {
  const warn = isIOSSafari ? '' : `<div class="warn-box" style="margin-bottom:.6rem">${ic('alert-triangle')}<span>على iPhone/iPad يتم التثبيت من متصفح <b>Safari</b>. افتح هذا الرابط في Safari أولاً.</span></div>`;
  return warn + `<ol class="steps">
    <li><span>اضغط زر المشاركة ${SHARE_SVG} <b>Share</b> في شريط Safari.</span></li>
    <li><span>مرّر للأسفل واختر <b>«إضافة إلى الشاشة الرئيسية»</b> (Add to Home Screen).</span></li>
    <li><span>اضغط <b>«إضافة»</b> (Add) في أعلى الشاشة، ثم افتح التطبيق من الشاشة الرئيسية.</span></li>
  </ol>`;
}
function openIOSGuide() {
  openModal({
    cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--yellow)">${ic('smartphone')}<h2>تثبيت التطبيق على iPhone / iPad</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body">${iosStepsHTML()}
        <div class="modal-foot"><button class="btn btn-lg btn-mint grow" data-close autofocus>فهمت</button></div>
      </div>`
  });
}
function updateInstallUI() {
  const standalone = isStandalone();
  $('#installBtn').hidden = standalone || !(deferredPrompt || isIOS);
  const showBanner = isIOS && !standalone && iosBannerReady && !prefGet('ios-a2hs-dismissed');
  $('#iosBanner').hidden = !showBanner;
  document.body.classList.toggle('has-banner', showBanner);
}
function dismissIOSBanner() { prefSet('ios-a2hs-dismissed', '1'); updateInstallUI(); }
async function installApp() {
  if (isIOS) { openIOSGuide(); return; }
  if (deferredPrompt) {
    const dp = deferredPrompt;
    try {
      dp.prompt();
      const choice = await dp.userChoice;
      if (choice && choice.outcome === 'accepted') toast('جاري تثبيت التطبيق…', 'success', 3000);
    } catch (e) { toast('تعذّر بدء التثبيت: ' + friendlyError(e), 'error'); }
    deferredPrompt = null;
    updateInstallUI();
  }
}
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return; // file:// لا يدعم Service Worker
  const hadController = !!navigator.serviceWorker.controller;
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloaded) return;
    const isSyncBusy = !!(window.DriveSync && window.DriveSync.isSyncing && window.DriveSync.isSyncing());
    if (!state.busy && !current && !isSyncBusy) {
      swReloaded = true;
      location.reload();
    } else {
      toast('تم تحديث التطبيق إلى نسخة أحدث. أعد تحميل الصفحة للاستفادة منها.', 'info', 12000);
    }
  });
  navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => { if (!hadController) toast('التطبيق جاهز الآن للعمل بدون إنترنت ✔', 'success', 5000); })
    .catch(err => console.warn('تعذّر تسجيل Service Worker:', err));
}
function initPWA() {
  $('#iosBannerSteps').innerHTML = iosStepsHTML();
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; updateInstallUI(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; updateInstallUI(); toast('تم تثبيت التطبيق بنجاح 🎉', 'success'); });
  if (window.matchMedia) {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (mq.addEventListener) mq.addEventListener('change', updateInstallUI); else if (mq.addListener) mq.addListener(updateInstallUI);
  }
  if (isIOS) setTimeout(() => { iosBannerReady = true; updateInstallUI(); }, 2500);
  updateInstallUI();

  const badge = $('#offlineBadge');
  const sync = () => { badge.hidden = navigator.onLine; };
  window.addEventListener('online', () => { sync(); toast('عاد الاتصال بالإنترنت.', 'success', 2500); });
  window.addEventListener('offline', () => { sync(); toast('أنت الآن بدون اتصال — التطبيق وملفاتك تعمل بشكل طبيعي.', 'info', 4500); });
  sync();
  registerSW();
}

/* =====================================================================
   الإقلاع
   ===================================================================== */
async function initDB() {
  try {
    state.dbError = null;
    state.db = await openDB();
    await loadAll();
    state.route = parseHash();
    renderAll();
    handleScheduleShareInRoute();
    refreshEstimate();
  } catch (e) {
    console.error(e);
    state.db = null; state.dbError = e;
    state.route = { name: 'home' };
    toast('فشل فتح قاعدة البيانات: ' + friendlyError(e), 'error', 9000);
    renderAll();
  }
}


// جسر داخلي مشترك لوحدات schedule.js و viewer.js و backup.js
window.__PDF_CORE__ = {
  $, $$, COLORS, state, thumbUrlCache, TAPE_ICON_SVG, SCH_KEY,
  esc, ic, uid, sleep, normalize, safeColor, patternForColor,
  formatSize, formatDate, validExamDate, friendlyError,
  toast, openModal, closeModal, confirmDialog, progressModal,
  getCurrentModal: () => current,
  subjectById, renderAll, renderMain, refreshIcons, refreshEstimate, requireDB,
  dbPutSubjects, dbPutLecture, dbDeleteLecture, dbGetFile, loadAll,
  captureThumbFromCanvas, looksLikePdf, downloadLecture, saveBlobAs,
  openAddFlashcardModal,
  getSrsBundle, applySyncedSrsBundle, getStudyBundle, applySyncedStudyBundle,
  addStudyMinutes, touchTodayActivity, recordTapeReview,
  pruneLectureTapeSrs, getLectureTapeSrs, getLectureTapeStats,
  prefGet, prefSet, sanitizeAnnotations, sanitizeBookmarks
};

// مكتبة PDF.js تُحمّل عند أول فتح محاضرة فقط (loadPdfJs) لتسريع الإقلاع
window.__PDF_APP__ = {
  state, uid, dbPutSubjects, dbPutLecture, dbDeleteLecture, dbDeleteSubject, dbGetFile, dbGetAllFileKeys,
  loadAll, renderAll, renderMain, viewLecture, refreshEstimate, toast, openModal, closeModal, confirmDialog,
  esc, ic, refreshIcons, formatSize, formatDate, requireDB, loadPdfJs, saveBlobAs,
  safeColor, sanitizeAnnotations, sanitizeBookmarks,
  saveSchedule, sanitizeSchedule, defaultSchedule, SCH_KEY,
  getSrsBundle, applySyncedSrsBundle, getStudyBundle, applySyncedStudyBundle,
  addStudyMinutes, touchTodayActivity, recordTapeReview, getLectureTapeStats, getStudyMinutes
};

function applyAccent(accentId, persist) {
  const valid = ACCENT_THEMES.find(a => a.id === accentId) || ACCENT_THEMES[0];
  if (valid.id === 'pink') delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = valid.id;
  if (persist) prefSet('pdf-accent-v1', valid.id);
  if (document.documentElement.dataset.theme !== 'dark') {
    const meta = $('#metaThemeColor');
    if (meta) meta.setAttribute('content', valid.hex);
  }
}

function applyTheme(theme, persist) {
  const dark = theme === 'dark';
  document.documentElement.classList.add('v5-switching-theme');
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('v5-switching-theme')));
  if (persist) prefSet('pdf-theme', dark ? 'dark' : 'light');
  const curAcc = ACCENT_THEMES.find(a => a.id === (document.documentElement.dataset.accent || 'pink')) || ACCENT_THEMES[0];
  const meta = $('#metaThemeColor');
  if (meta) meta.setAttribute('content', dark ? '#262130' : curAcc.hex);
  const btn = $('#themeBtn');
  if (btn) {
    btn.classList.toggle('is-dark', dark);
    btn.setAttribute('aria-checked', dark ? 'true' : 'false');
    const lbl = dark ? 'التبديل إلى الوضع الفاتح (البوب العصري)' : 'تفعيل الوضع الليلي (بنفسجي دخاني)';
    btn.setAttribute('aria-label', lbl);
    btn.title = lbl;
  }
  if (state.route && state.route.name === 'me') renderMain();
}
function toggleTheme() {
  const nextDark = document.documentElement.dataset.theme !== 'dark';
  applyTheme(nextDark ? 'dark' : 'light', true);
}
function initTheme() {
  applyAccent(prefGet('pdf-accent-v1') || 'pink', false);
  const saved = prefGet('pdf-theme');
  const preferDark = saved === 'dark' || (!saved && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  applyTheme(preferDark ? 'dark' : 'light', false);
  window.addEventListener('storage', e => {
    if (e.key === 'pdf-theme') applyTheme(e.newValue === 'dark' ? 'dark' : 'light', false);
    if (e.key === 'pdf-accent-v1') { applyAccent(e.newValue || 'pink', false); if (state.route.name === 'me') renderMain(); }
    if (e.key === SCH_KEY) { state.schedule = loadScheduleFromStorage(); renderAll(); }
    if (e.key === TAPE_SRS_KEY || e.key === STUDY_LOG_KEY || e.key === STUDY_DAYS_KEY) renderAll();
  });
}

/* =====================================================================
   عدّاد المستخدمين الفريدين (عبر Cloudflare Worker + KV)
   ===================================================================== */
function getStatsWorkerBase() {
  const u = window.DRIVE_CONFIG && window.DRIVE_CONFIG.WORKER_URL;
  if (!u || typeof u !== 'string') return '';
  const clean = u.trim().replace(/\/+$/, '');
  return /^https?:\/\//.test(clean) && !clean.includes('PASTE_YOUR_WORKER') ? clean : '';
}
function getAnonClientId() {
  let cid = prefGet('pdf-anon-id-v1');
  if (cid && /^[a-zA-Z0-9_-]{16,64}$/.test(cid)) return cid;
  try {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    cid = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    cid = (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 32);
  }
  prefSet('pdf-anon-id-v1', cid);
  return cid;
}
function formatUsersCount(n) {
  n = Math.max(0, Math.floor(Number(n) || 0));
  try { return n.toLocaleString('en-US'); } catch (e) { return String(n); }
}
function renderUsersBadge(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const fmt = formatUsersCount(n);
  const badge = $('#usersBadge'), numEl = $('#usersCount');
  if (badge && numEl) {
    if (n <= 0) badge.hidden = true;
    else { numEl.textContent = fmt; badge.hidden = false; }
  }
  const mb = $('#meUsersBadge'), mn = $('#meUsersCount');
  if (mb && mn) {
    if (n <= 0) mb.hidden = true;
    else { mn.textContent = fmt; mb.hidden = false; }
  }
}
let usersSyncing = false;
async function syncUsersCounter(manual) {
  const base = getStatsWorkerBase();
  if (!base) return;
  const cached = parseInt(prefGet('pdf-users-count-v1') || '0', 10) || 0;
  if (!navigator.onLine) {
    if (manual && cached > 0) toast(`آخر إحصائية محفوظة: ${formatUsersCount(cached)} مستخدم (بدون اتصال).`, 'info', 3000);
    return;
  }
  if (usersSyncing) return;
  usersSyncing = true;
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 10000);
  try {
    let storageOk = true;
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); } catch (e) { storageOk = false; }
    const alreadyCounted = !storageOk || prefGet('pdf-anon-counted-v1') === base;
    let res;
    if (!alreadyCounted) {
      res = await fetch(base + '/stats/hit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: getAnonClientId() }),
        signal: ctrl.signal
      });
    } else {
      res = await fetch(base + '/stats', { signal: ctrl.signal });
    }
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (!data || !data.ok || !data.enabled) return;
    if (!alreadyCounted) prefSet('pdf-anon-counted-v1', base);
    const n = Math.max(0, Math.floor(Number(data.count) || 0));
    if (n > 0) {
      prefSet('pdf-users-count-v1', String(n));
      renderUsersBadge(n);
      if (manual) toast(`👥 عدد مستخدمي مكتبة المحاضرات حتى الآن: ${formatUsersCount(n)} مستخدم`, 'info', 3400);
    }
  } catch (e) {
    if (manual) toast('تعذّر تحديث عداد المستخدمين حالياً.', 'warn', 2600);
  } finally {
    clearTimeout(timeout);
    usersSyncing = false;
  }
}
function initUsersCounter() {
  if (!getStatsWorkerBase()) return;
  const cached = parseInt(prefGet('pdf-users-count-v1') || '0', 10) || 0;
  if (cached > 0) renderUsersBadge(cached);
  window.addEventListener('online', () => syncUsersCounter(false));
  setTimeout(() => syncUsersCounter(false), 350);
}

initTheme();
bindEvents();
initDesktopSidebar();
initPWA();
initUsersCounter();
/* =====================================================================
   استقبال ملفات PDF من خارج التطبيق: مشاركة النظام (Share Target) وفتح الملفات (File Handlers)
   ===================================================================== */
function receiveIncomingFiles(files) {
  const pdfs = files.filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (!pdfs.length) { toast('لم يتم استلام أي ملف PDF.', 'warn'); return; }
  if (!requireDB()) return;
  if (!state.subjects.length) {
    toast('أنشئ مادة دراسية أولاً ثم أعد مشاركة الملفات.', 'warn', 6000);
    openSubjectForm(null);
    return;
  }
  const defId = (state.route.name === 'subject' && subjectById(state.route.id)) ? state.route.id : state.subjects[0].id;
  const opts = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt)
    .map(s => `<option value="${esc(s.id)}" ${s.id === defId ? 'selected' : ''}>${esc((s.icon ? s.icon + ' ' : '') + s.name)}</option>`).join('');
  const m = openModal({
    cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--mint)">
        ${ic('inbox')}<h2>ملفات واردة (${pdfs.length})</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <form class="modal-body" novalidate>
        <p style="font-weight:800;overflow-wrap:anywhere">${esc(pdfs.slice(0, 3).map(f => f.name).join('، '))}${pdfs.length > 3 ? '…' : ''}</p>
        <label class="field"><span class="lbl">أضف إلى مادة</span>
          <select class="input" name="subjectId">${opts}</select></label>
        <div class="modal-foot">
          <button class="btn btn-lg btn-yellow grow" type="submit">${ic('arrow-left')} متابعة</button>
          <button class="btn btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`
  });
  const form = m.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const sid = form.elements.subjectId.value;
    closeModal();
    handleFiles(pdfs, sid);
  });
}
async function consumeSharedInbox() {
  try {
    if (!new URLSearchParams(location.search).has('shared')) return;
    history.replaceState(null, '', location.pathname + location.hash);
    if (!('caches' in window)) return;
    const cache = await caches.open('pdf-share-inbox');
    const reqs = await cache.keys();
    const files = [];
    for (const r of reqs) {
      const res = await cache.match(r);
      if (!res) continue;
      const blob = await res.blob();
      let name = 'shared.pdf';
      try { name = decodeURIComponent(res.headers.get('X-File-Name') || name); } catch (e) {}
      files.push(new File([blob], name, { type: 'application/pdf' }));
      await cache.delete(r);
    }
    if (files.length) receiveIncomingFiles(files);
  } catch (e) { console.warn('share inbox:', e); }
}
function initLaunchQueue() {
  if (!('launchQueue' in window) || !window.launchQueue.setConsumer) return;
  window.launchQueue.setConsumer(async params => {
    if (!params || !params.files || !params.files.length) return;
    try {
      const files = await Promise.all(params.files.map(h => h.getFile()));
      receiveIncomingFiles(files);
    } catch (e) { console.warn('launchQueue:', e); }
  });
}

function bootApp() {
  initDB().then(() => {
    if (state.db && window.DriveSync) window.DriveSync.init();
    consumeSharedInbox();
    initLaunchQueue();
  });
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootApp, { once: true });
} else {
  Promise.resolve().then(bootApp);
}
})();
