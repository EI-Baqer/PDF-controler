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

async function dbDeleteLecture(id) {
  const stores = state.db.objectStoreNames.contains('thumbnails') ? ['lectures', 'files', 'thumbnails'] : ['lectures', 'files'];
  const tx = state.db.transaction(stores, 'readwrite');
  tx.objectStore('lectures').delete(id);
  tx.objectStore('files').delete(id);
  if (stores.includes('thumbnails')) tx.objectStore('thumbnails').delete(id);
  await txDone(tx);
  revokeThumbUrl(id);
  if (window.StudyEngine) await window.StudyEngine.cleanupForLecture(id);
}
async function dbDeleteSubject(id) {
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
  if (window.StudyEngine) await window.StudyEngine.cleanupForSubject(id, ids);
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
              <div class="v5-task-title">${esc(t.title)} ${t.overdue ? `<span class="v5-chip is-coral">متأخرة</span>` : ''}</div>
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
    ['PDF Library V3 - Demo Lecture', 'Chapter 1: Operating Systems Basics', '1. Process: A program currently in execution.', '2. Thread: Lightweight unit of CPU execution.', '3. Deadlock: Processes waiting for each other forever.', 'Tip: Try Highlight, Sticky Notes, and Active Recall Tapes!'],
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
        <button type="button" class="btn btn-sm" data-action="exam-sheet" data-id="${esc(s.id)}" title="توليد ملزمة مراجعة ليلة الامتحان">${ic('printer')} ملزمة الامتحان</button>
        <div class="more-wrap">
          <button type="button" class="btn btn-icon" data-more-toggle aria-haspopup="menu" aria-expanded="false" aria-label="خيارات المادة" title="خيارات المادة">${ic('ellipsis')}</button>
          <div class="more-menu" role="menu" hidden>
            <button type="button" class="more-item" role="menuitem" data-action="edit-subject" data-id="${esc(s.id)}">${ic('pencil')} تعديل المادة والامتحان</button>
            <button type="button" class="more-item" role="menuitem" data-action="open-exam-plan" data-id="${esc(s.id)}">${ic('list-checks')} مخطّط الامتحان التلقائي</button>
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
        <div class="v5-ledger-title" data-action="view" data-id="${esc(l.id)}">${esc(l.name)}</div>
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
            <button type="button" class="more-item" role="menuitem" data-action="rename" data-id="${esc(l.id)}">${ic('pencil')} تعديل / نقل</button>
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
          <h3>${esc(l.name)}</h3>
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
              <button type="button" class="more-item" role="menuitem" data-action="rename" data-id="${esc(l.id)}">${ic('pencil')} تعديل / نقل</button>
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
        </div>
        <p class="today-sub" style="font-size:.78rem">يمكنك إغلاق النافذة ومتابعة قراءة محاضراتك — سيستمر المؤقت والصوت بالعمل بسلاسة في الخلفية.</p>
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
   صفحة الجدول الدراسي الإبداعي (Creative University Planner — v32)
   - 3 طرق عرض فنية متناسقة: أعمدة الأيام (Board) + الخط الزمني الحقيقي (Timeline) + عرض اليوم
   - رسومات SVG أصلية، فواصل الاستراحة التلقائية، مؤشر الوقت الحالي المتحرك
   - تصدير بوستر PNG عالي الدقة (2400px) + مشاركة رابط فوري + ربط مباشر بالمحاضرات
   ===================================================================== */
const SCH_KEY = 'pdf-schedule-v1';
const SCH_DAYS_ORDER = [6, 0, 1, 2, 3, 4, 5]; // السبت -> الجمعة
const SCH_DAY_NAMES = {
  6: { full: 'السبت', short: 'سبت', accent: '#A855F7' },
  0: { full: 'الأحد', short: 'أحد', accent: '#FF5E5B' },
  1: { full: 'الاثنين', short: 'اثنين', accent: '#FFDE00' },
  2: { full: 'الثلاثاء', short: 'ثلاثاء', accent: '#00F5D4' },
  3: { full: 'الأربعاء', short: 'أربعاء', accent: '#3B82F6' },
  4: { full: 'الخميس', short: 'خميس', accent: '#FB923C' },
  5: { full: 'الجمعة', short: 'جمعة', accent: '#A3E635' }
};
const SCH_KINDS = {
  lecture: { label: 'نظري', cls: '' },
  lab: { label: 'عملي / مختبر', cls: 'kind-lab' },
  tutorial: { label: 'مناقشة', cls: 'kind-tut' },
  online: { label: 'إلكتروني', cls: 'kind-online' }
};
const SCH_CLOCK_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>';
const SCH_PIN_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>';
const SCH_USER_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>';
const SCH_IMG_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>';
const SCH_GEAR_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
const SCH_EMPTY_CUP_SVG = `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
  <path d="M22 14 C22 10, 26 10, 26 6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" opacity=".55"/>
  <path d="M32 14 C32 10, 36 10, 36 6" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" opacity=".55"/>
  <rect x="14" y="22" width="30" height="26" rx="4" fill="#FFDE00" stroke="#000" stroke-width="3"/>
  <path d="M44 27 H50 C54 27, 54 41, 50 41 H44" stroke="#000" stroke-width="3" fill="none"/>
  <rect x="10" y="48" width="38" height="6" rx="2" fill="#00F5D4" stroke="#000" stroke-width="3"/>
  <circle cx="29" cy="35" r="4" fill="#FFF" stroke="#000" stroke-width="2"/>
</svg>`;

function buildSchHeroArtSvg(todayName) {
  return `<svg viewBox="0 0 185 155" fill="none" aria-hidden="true">
    <!-- نجوم وبريق هندسي -->
    <path d="M20 28 L23 35 L30 38 L23 41 L20 48 L17 41 L10 38 L17 35 Z" fill="#FF5E5B" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="164" cy="24" r="6" fill="#00F5D4" stroke="#000" stroke-width="2.4"/>
    <rect x="14" y="106" width="13" height="13" rx="2" transform="rotate(-14 14 106)" fill="#A855F7" stroke="#000" stroke-width="2.4"/>
    <!-- بطاقة التقويم الرئيسية -->
    <rect x="44" y="26" width="110" height="104" rx="4" fill="#000" transform="translate(5 5)"/>
    <rect x="44" y="26" width="110" height="104" rx="4" fill="#FFFFFF" stroke="#000" stroke-width="3.2"/>
    <rect x="44" y="26" width="110" height="30" rx="3" fill="#FF5E5B" stroke="#000" stroke-width="3.2"/>
    <!-- حلقات التقويم -->
    <rect x="64" y="16" width="10" height="18" rx="3" fill="#FFDE00" stroke="#000" stroke-width="2.6"/>
    <rect x="122" y="16" width="10" height="18" rx="3" fill="#FFDE00" stroke="#000" stroke-width="2.6"/>
    <!-- اسم اليوم داخل التقويم -->
    <text x="99" y="47" text-anchor="middle" fill="#FFFFFF" font-family="Cairo,sans-serif" font-weight="900" font-size="14">${esc(todayName)}</text>
    <!-- كتل المحاضرات الملونة داخل التقويم -->
    <rect x="55" y="66" width="42" height="16" rx="2" fill="#00F5D4" stroke="#000" stroke-width="2.2"/>
    <rect x="103" y="66" width="40" height="16" rx="2" fill="#FFDE00" stroke="#000" stroke-width="2.2"/>
    <rect x="55" y="88" width="58" height="16" rx="2" fill="#A855F7" stroke="#000" stroke-width="2.2"/>
    <rect x="119" y="88" width="24" height="16" rx="2" fill="#3B82F6" stroke="#000" stroke-width="2.2"/>
    <rect x="55" y="110" width="88" height="11" rx="2" fill="#E2E8F0" stroke="#000" stroke-width="2"/>
    <!-- ساعة صغيرة عائمة بزاوية التقويم -->
    <circle cx="42" cy="118" r="24" fill="#FFDE00" stroke="#000" stroke-width="3"/>
    <circle cx="42" cy="118" r="18" fill="#FFFDF5" stroke="#000" stroke-width="2"/>
    <path d="M42 118 V107 M42 118 L50 122" stroke="#000" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="42" cy="118" r="2.6" fill="#FF5E5B"/>
  </svg>`;
}

function defaultSchedule() {
  return {
    version: 1,
    title: 'الجدول الدراسي الأسبوعي',
    subtitle: '',
    days: [0, 1, 2, 3, 4], // الأحد -> الخميس
    timeFormat: '12',
    items: [],
    updatedAt: 0
  };
}

function validTimeStr(t) {
  if (typeof t !== 'string') return '';
  const m = t.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h = parseInt(m[1], 10), mn = parseInt(m[2], 10);
  if (h < 0 || h > 23 || mn < 0 || mn > 59) return '';
  return String(h).padStart(2, '0') + ':' + String(mn).padStart(2, '0');
}
function timeToMin(t) {
  const v = validTimeStr(t);
  if (!v) return 0;
  return parseInt(v.slice(0, 2), 10) * 60 + parseInt(v.slice(3, 5), 10);
}
function minToTime(m) {
  const c = Math.max(0, Math.min(23 * 60 + 59, Math.round(m)));
  return String(Math.floor(c / 60)).padStart(2, '0') + ':' + String(c % 60).padStart(2, '0');
}
function fmtTimeParts(t, fmt) {
  const v = validTimeStr(t);
  if (!v) return { dig: '--:--', ap: '' };
  const h = parseInt(v.slice(0, 2), 10);
  const mn = v.slice(3, 5);
  if ((fmt || state.schedule.timeFormat) === '24') return { dig: `${String(h).padStart(2, '0')}:${mn}`, ap: '' };
  return { dig: `${(h % 12) || 12}:${mn}`, ap: h >= 12 ? 'م' : 'ص' };
}
function fmtTime(t, fmt) {
  const p = fmtTimeParts(t, fmt);
  return p.ap ? `${p.dig} ${p.ap}` : p.dig;
}
function fmtTimeHtml(t, fmt) {
  const p = fmtTimeParts(t, fmt);
  return `<span class="sch-t-atom"><span class="sch-t-dig">${esc(p.dig)}</span>${p.ap ? `<span class="sch-t-ap">${p.ap}</span>` : ''}</span>`;
}
function fmtRangeHtml(s, e, fmt) {
  return `<span class="sch-time-range">${fmtTimeHtml(s, fmt)}<span class="sch-t-sep">–</span>${fmtTimeHtml(e, fmt)}</span>`;
}
function fmtDuration(start, end) {
  const diff = Math.max(0, timeToMin(end) - timeToMin(start));
  const h = Math.floor(diff / 60), m = diff % 60;
  if (h && m) return `${h} س ${m} د`;
  if (h === 1) return 'ساعة';
  if (h === 2) return 'ساعتان';
  if (h > 2) return `${h} ساعات`;
  return `${m} د`;
}
function fmtMinutesDiff(mins) {
  mins = Math.max(1, Math.round(mins));
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h && m) return `${h} س و ${m} د`;
  if (h === 1) return 'ساعة واحدة';
  if (h === 2) return 'ساعتين';
  if (h > 2) return `${h} ساعات`;
  return `${m} دقيقة`;
}

function sanitizeSchedule(raw) {
  const base = defaultSchedule();
  if (!raw || typeof raw !== 'object') return base;
  const title = (typeof raw.title === 'string' && raw.title.trim()) ? raw.title.trim().slice(0, 80) : base.title;
  const subtitle = (typeof raw.subtitle === 'string') ? raw.subtitle.trim().slice(0, 80) : '';
  const daysRaw = Array.isArray(raw.days) ? raw.days.map(Number).filter(d => SCH_DAYS_ORDER.includes(d)) : base.days;
  const daysSet = new Set(daysRaw.length ? daysRaw : base.days);
  const days = SCH_DAYS_ORDER.filter(d => daysSet.has(d));
  const timeFormat = raw.timeFormat === '24' ? '24' : '12';
  const items = [];
  if (Array.isArray(raw.items)) {
    for (const it of raw.items) {
      if (!it || typeof it !== 'object') continue;
      const day = Number(it.day);
      if (!SCH_DAYS_ORDER.includes(day)) continue;
      const start = validTimeStr(it.start);
      const end = validTimeStr(it.end);
      if (!start || !end || timeToMin(end) <= timeToMin(start)) continue;
      const itemTitle = String(it.title || '').trim().slice(0, 80);
      const subjectId = typeof it.subjectId === 'string' ? it.subjectId.slice(0, 40) : '';
      if (!itemTitle && !subjectId) continue;
      const kind = SCH_KINDS[it.kind] ? it.kind : 'lecture';
      items.push({
        id: (typeof it.id === 'string' && it.id) ? it.id.slice(0, 28) : uid(),
        day, start, end,
        title: itemTitle,
        subjectId,
        room: String(it.room || '').trim().slice(0, 40),
        teacher: String(it.teacher || '').trim().slice(0, 50),
        kind,
        color: safeColor(it.color),
        icon: Array.from(String(it.icon || '').trim()).slice(0, 3).join('') || '📘',
        note: String(it.note || '').trim().slice(0, 160),
        updatedAt: Number(it.updatedAt) || Number(raw.updatedAt) || 0
      });
    }
  }
  items.sort((a, b) => (timeToMin(a.start) - timeToMin(b.start)) || (timeToMin(a.end) - timeToMin(b.end)));
  return {
    version: 1, title, subtitle, days, timeFormat, items,
    updatedAt: Number(raw.updatedAt) || 0,
    settingsUpdatedAt: Number(raw.settingsUpdatedAt) || 0
  };
}

function loadScheduleFromStorage() {
  try {
    const raw = localStorage.getItem(SCH_KEY);
    if (!raw) return defaultSchedule();
    return sanitizeSchedule(JSON.parse(raw));
  } catch (e) { return defaultSchedule(); }
}

function saveSchedule(nextSch, silent, fromSync) {
  const stamped = fromSync ? nextSch : { ...nextSch, updatedAt: Date.now() };
  state.schedule = sanitizeSchedule(stamped);
  try { localStorage.setItem(SCH_KEY, JSON.stringify(state.schedule)); } catch (e) {}
  if (!fromSync) window.DriveSync && window.DriveSync.notifyChange();
  if (!silent) renderAll();
}

// تهيئة حالة الجدول ضمن state
state.schedule = loadScheduleFromStorage();
state.schDay = null;

function resolveClassMeta(it) {
  const s = it.subjectId ? subjectById(it.subjectId) : null;
  return {
    title: (it.title && it.title.trim()) ? it.title.trim() : (s ? s.name : 'محاضرة'),
    color: s ? safeColor(s.color) : safeColor(it.color),
    icon: s ? (s.icon || '📘') : (it.icon || '📘'),
    subject: s
  };
}

function getSelectedScheduleDay() {
  const days = state.schedule.days;
  if (state.schDay !== null && days.includes(state.schDay)) return state.schDay;
  const today = new Date().getDay();
  if (days.includes(today)) return today;
  return days[0] ?? 0;
}

function getTodayScheduleItems() {
  const today = new Date().getDay();
  return state.schedule.items
    .filter(it => it.day === today)
    .sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
}

function getLiveScheduleStatus() {
  const sch = state.schedule;
  if (!sch.items.length) return null;
  const now = new Date();
  const today = now.getDay();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayItems = sch.items
    .filter(it => it.day === today)
    .sort((a, b) => timeToMin(a.start) - timeToMin(b.start));

  const currentClass = todayItems.find(it => nowMin >= timeToMin(it.start) && nowMin < timeToMin(it.end));
  if (currentClass) {
    const sMin = timeToMin(currentClass.start), eMin = timeToMin(currentClass.end);
    const pct = Math.min(100, Math.max(2, Math.round(((nowMin - sMin) / Math.max(1, eMin - sMin)) * 100)));
    return { status: 'now', item: currentClass, remain: eMin - nowMin, pct };
  }
  const nextToday = todayItems.find(it => timeToMin(it.start) > nowMin);
  if (nextToday) {
    return { status: 'next', item: nextToday, inMin: timeToMin(nextToday.start) - nowMin };
  }
  for (let offset = 1; offset <= 7; offset++) {
    const d = (today + offset) % 7;
    const list = sch.items.filter(it => it.day === d).sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
    if (list.length) {
      return { status: 'upcoming', item: list[0], dayOffset: offset, day: d, dayCount: list.length };
    }
  }
  return null;
}

function homeScheduleStripHtml() {
  const st = getLiveScheduleStatus();
  if (!st) return '';
  const it = st.item;
  const meta = resolveClassMeta(it);
  const pat = patternForColor(meta.color);
  const kInfo = SCH_KINDS[it.kind] || SCH_KINDS.lecture;
  let badgeHtml = '';
  if (st.status === 'now') {
    badgeHtml = `<span class="home-sch-live"><i></i> محاضرة جارية الآن</span><span>باقي ${esc(fmtMinutesDiff(st.remain))}</span>`;
  } else if (st.status === 'next') {
    badgeHtml = `<span class="badge" style="background:var(--yellow);color:var(--ink-accent)">⏭️ المحاضرة القادمة اليوم</span><span>بعد ${esc(fmtMinutesDiff(st.inMin))}</span>`;
  } else {
    const dLbl = st.dayOffset === 1 ? 'غداً (' + SCH_DAY_NAMES[st.day].full + ')' : 'يوم ' + SCH_DAY_NAMES[st.day].full;
    badgeHtml = `<span class="badge">📅 جدولك القادم • ${esc(dLbl)}</span><span>${st.dayCount} حصة</span>`;
  }
  return `
    <section class="home-sch-strip" data-pat="${pat}" style="--c:${meta.color}" aria-label="ملخص جدولك الدراسي">
      <div class="home-sch-dot" data-pat="${pat}" style="--c:${meta.color}" aria-hidden="true">${esc(meta.icon)}</div>
      <div class="home-sch-info">
        <div class="home-sch-k">${badgeHtml}</div>
        <div class="home-sch-title">${esc(meta.title)}</div>
        <div class="home-sch-meta">
          <span>${SCH_CLOCK_SVG} ${fmtRangeHtml(it.start, it.end)}</span>
          <span>• ${esc(kInfo.label)}</span>
          ${it.room ? `<span>${SCH_PIN_SVG} ${esc(it.room)}</span>` : ''}
          ${it.teacher ? `<span>${SCH_USER_SVG} ${esc(it.teacher)}</span>` : ''}
        </div>
      </div>
      <div class="home-sch-acts">
        ${meta.subject ? `<a class="btn btn-sm btn-yellow" href="#/subject/${encodeURIComponent(meta.subject.id)}">${ic('book-open')} فتح المحاضرات</a>` : ''}
        <a class="btn btn-sm btn-mint" href="#/schedule">${ic('calendar')} الجدول الكامل</a>
      </div>
    </section>`;
}

function scrollToScheduleDayCol(dayNum) {
  const col = document.querySelector(`.sch-col[data-sch-col="${dayNum}"]`);
  if (!col) return;
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  try { col.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start', inline: 'nearest' }); } catch (e) {}
  col.classList.remove('is-flash');
  void col.offsetWidth;
  col.classList.add('is-flash');
  setTimeout(() => col.classList.remove('is-flash'), 1100);
}

function scheduleView() {
  const sch = state.schedule;
  const today = new Date().getDay();
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const totalClasses = sch.items.length;
  const totalHours = Math.round((sch.items.reduce((a, it) => a + Math.max(0, timeToMin(it.end) - timeToMin(it.start)), 0) / 60) * 10) / 10;
  const activeDaysCount = new Set(sch.items.map(it => it.day)).size;
  const todayFullName = (SCH_DAY_NAMES[today] && SCH_DAY_NAMES[today].full) || 'اليوم';

  // 1) الهيرو الفني مع الرسمة التوضيحية (مضغوط وأنيق كالتطبيقات الأصلية على الموبايل)
  const head = `
    <section class="card sch-hero">
      <div class="sch-hero-art">${buildSchHeroArtSvg(todayFullName)}</div>
      <div class="sch-hero-content">
        <div class="sch-hero-toprow">
          <div class="sch-hero-kicker">
            <span class="sticker">Weekly Planner</span>
            <span class="badge sch-hero-today" style="background:var(--surface);color:var(--ink);border-color:var(--accent-border)">اليوم: ${esc(todayFullName)}</span>
          </div>
          <div class="sch-hero-mob-icacts">
            <button type="button" class="btn btn-sm btn-icon btn-yellow" data-sch="png" ${totalClasses ? '' : 'disabled'} title="حفظ صورة PNG" aria-label="حفظ صورة PNG">${SCH_IMG_SVG}</button>
            <button type="button" class="btn btn-sm btn-icon btn-mint" data-sch="share-menu" title="مشاركة / استيراد" aria-label="مشاركة أو استيراد الجدول">${ic('share-2')}</button>
            <button type="button" class="btn btn-sm btn-icon" data-sch="settings" title="إعدادات الجدول" aria-label="إعدادات الجدول">${SCH_GEAR_SVG}</button>
          </div>
        </div>
        <h1>${esc(sch.title)}</h1>
        <div class="sub ${sch.subtitle ? 'has-custom' : 'is-default'}">${sch.subtitle ? esc(sch.subtitle) : 'مساحة منظمة وأنيقة لمحاضراتك الأسبوعية — بضغطة واحدة تفتح محاضرات أي مادة أو تصدّر جدولك كصورة.'}</div>
        <div class="sch-hero-stats">
          <span class="badge">${ic('calendar')} <span class="mono">${totalClasses}</span> <span class="stat-u">حصة</span><span class="stat-full"> أسبوعياً</span></span>
          <span class="badge">${SCH_CLOCK_SVG} <span class="mono">${totalHours}</span> <span class="stat-u">ساعة</span></span>
          <span class="badge">${ic('layers')} <span class="mono">${activeDaysCount}/${sch.days.length}</span> <span class="stat-u">أيام</span><span class="stat-full"> دوام</span></span>
          <button type="button" class="badge sch-fmt-chip" data-sch="toggle-fmt" title="تبديل نظام الوقت بين 12 و 24 ساعة" aria-label="تبديل نظام الوقت">${sch.timeFormat === '24' ? '24 س' : '12 س'}</button>
        </div>
        <div class="sch-hero-acts">
          <button class="btn btn-sm btn-coral" data-sch="add">${ic('plus')} حصة جديدة</button>
          <button class="btn btn-sm btn-yellow" data-sch="png" ${totalClasses ? '' : 'disabled'} title="حفظ الجدول كبوستر PNG عالي الدقة">${SCH_IMG_SVG} حفظ صورة</button>
          <button class="btn btn-sm btn-mint" data-sch="share-menu">${ic('share-2')} مشاركة / استيراد</button>
          <button class="btn btn-sm" data-sch="settings">${SCH_GEAR_SVG} إعدادات</button>
          <button class="btn btn-sm" data-sch="toggle-fmt" title="تبديل صيغة الوقت بين 12 ساعة و 24 ساعة">${SCH_CLOCK_SVG} نظام ${sch.timeFormat === '24' ? '24 ساعة' : '12 ساعة'}</button>
        </div>
      </div>
    </section>`;

  const selDay = getSelectedScheduleDay();

  // 2) شريط اختيار اليوم / إيقاع الأسبوع (على الموبايل يعرض بطاقة اليوم المختار فقط)
  const rhythmPills = sch.days.map(d => {
    const itemsD = sch.items.filter(it => it.day === d);
    const dCol = SCH_DAY_NAMES[d].accent;
    const dPat = patternForColor(dCol);
    const isT = d === today;
    const isSel = d === selDay;
    const dots = itemsD.length
      ? itemsD.slice(0, 4).map(it => `<i style="--dc:${resolveClassMeta(it).color}"></i>`).join('')
      : '<span class="empty-dash">—</span>';
    return `<button type="button" class="sch-rhythm-pill ${isSel ? 'on' : ''} ${isT ? 'is-today' : ''}" data-pat="${dPat}" style="--c:${dCol}" data-sch="jump-day" data-val="${d}" aria-pressed="${isSel}" title="${esc(SCH_DAY_NAMES[d].full)} (${itemsD.length} حصة)">
      <span>${esc(SCH_DAY_NAMES[d].short)}</span>
      ${isT ? '<span class="r-today-tag">اليوم</span>' : ''}
      <span class="sch-rhythm-dots">${dots}</span>
    </button>`;
  }).join('');
  const rhythmHtml = `
    <div class="sch-rhythm" aria-label="توزيع الحصص خلال الأسبوع">
      <span class="sch-rhythm-lbl">إيقاع الأسبوع</span>
      <div class="sch-rhythm-days" style="--sch-cols:${sch.days.length}">${rhythmPills}</div>
    </div>`;

  // 3) بطاقة الحالة الحية (الآن / القادم)
  const live = getLiveScheduleStatus();
  let nowHtml = '';
  if (live) {
    const it = live.item;
    const meta = resolveClassMeta(it);
    const pat = patternForColor(meta.color);
    const kInfo = SCH_KINDS[it.kind] || SCH_KINDS.lecture;
    if (live.status === 'now') {
      nowHtml = `
        <section class="sch-now-card is-live">
          <div class="home-sch-dot" data-pat="${pat}" style="--c:${meta.color}" aria-hidden="true">${esc(meta.icon)}</div>
          <div class="home-sch-info">
            <div class="home-sch-k"><span class="home-sch-live"><i></i> جارية الآن</span><span>باقي ${esc(fmtMinutesDiff(live.remain))} (${live.pct}%)</span></div>
            <div class="home-sch-title">${esc(meta.title)} <span class="badge">${esc(kInfo.label)}</span></div>
            <div class="home-sch-meta">
              <span>${SCH_CLOCK_SVG} ${fmtRangeHtml(it.start, it.end)}</span>
              ${it.room ? `<span>${SCH_PIN_SVG} ${esc(it.room)}</span>` : ''}
              ${it.teacher ? `<span>${SCH_USER_SVG} ${esc(it.teacher)}</span>` : ''}
            </div>
            <div class="sch-now-prog"><i style="width:${live.pct}%"></i></div>
          </div>
          ${meta.subject ? `<a class="btn btn-sm btn-yellow" href="#/subject/${encodeURIComponent(meta.subject.id)}">${ic('book-open')} افتح المحاضرات</a>` : ''}
        </section>`;
    } else if (live.status === 'next') {
      nowHtml = `
        <section class="sch-now-card is-next">
          <div class="home-sch-dot" data-pat="${pat}" style="--c:${meta.color}" aria-hidden="true">${esc(meta.icon)}</div>
          <div class="home-sch-info">
            <div class="home-sch-k"><span class="badge" style="background:var(--yellow);color:var(--ink-accent)">⏭️ المحاضرة القادمة اليوم</span><span>تبدأ بعد ${esc(fmtMinutesDiff(live.inMin))}</span></div>
            <div class="home-sch-title">${esc(meta.title)} <span class="badge">${esc(kInfo.label)}</span></div>
            <div class="home-sch-meta">
              <span>${SCH_CLOCK_SVG} ${fmtRangeHtml(it.start, it.end)}</span>
              ${it.room ? `<span>${SCH_PIN_SVG} ${esc(it.room)}</span>` : ''}
              ${it.teacher ? `<span>${SCH_USER_SVG} ${esc(it.teacher)}</span>` : ''}
            </div>
          </div>
          ${meta.subject ? `<a class="btn btn-sm btn-yellow" href="#/subject/${encodeURIComponent(meta.subject.id)}">${ic('book-open')} افتح المحاضرات</a>` : ''}
        </section>`;
    } else {
      const dLbl = live.dayOffset === 1 ? 'غداً (' + SCH_DAY_NAMES[live.day].full + ')' : 'يوم ' + SCH_DAY_NAMES[live.day].full;
      nowHtml = `
        <section class="sch-now-card">
          <div class="home-sch-dot" data-pat="${pat}" style="--c:${meta.color}" aria-hidden="true">${esc(meta.icon)}</div>
          <div class="home-sch-info">
            <div class="home-sch-k"><span class="badge">✨ انتهى دوام اليوم</span><span>القادم: ${esc(dLbl)} (${live.dayCount} حصة)</span></div>
            <div class="home-sch-title">أول حصة: ${esc(meta.title)}</div>
            <div class="home-sch-meta">
              <span>${SCH_CLOCK_SVG} ${fmtRangeHtml(it.start, it.end)}</span>
              ${it.room ? `<span>${SCH_PIN_SVG} ${esc(it.room)}</span>` : ''}
              ${it.teacher ? `<span>${SCH_USER_SVG} ${esc(it.teacher)}</span>` : ''}
            </div>
          </div>
          ${meta.subject ? `<a class="btn btn-sm btn-yellow" href="#/subject/${encodeURIComponent(meta.subject.id)}">${ic('book-open')} حضّر المحاضرة</a>` : ''}
        </section>`;
    }
  }

  // 4) بطاقات الأيام (الطريقة الوحيدة المعتمدة للكمبيوتر والموبايل)
  const colsHtml = sch.days.map(d => {
    const isT = d === today;
    const dayItems = sch.items.filter(it => it.day === d).sort((a, b) => timeToMin(a.start) - timeToMin(b.start));
    let inner = '';
    if (dayItems.length) {
      dayItems.forEach((it, idxI) => {
        if (idxI > 0) {
          const gap = timeToMin(it.start) - timeToMin(dayItems[idxI - 1].end);
          if (gap >= 15) {
            inner += `<div class="sch-gap-pill">☕ استراحة ${esc(fmtMinutesDiff(gap))}</div>`;
          }
        }
        const meta = resolveClassMeta(it);
        const pat = patternForColor(meta.color);
        const kInfo = SCH_KINDS[it.kind] || SCH_KINDS.lecture;
        const isNow = isT && nowMin >= timeToMin(it.start) && nowMin < timeToMin(it.end);
        inner += `
          <article class="sch-ticket ${isNow ? 'is-now' : ''}" data-sch="edit" data-id="${esc(it.id)}" role="button" tabindex="0" aria-label="${esc(meta.title)}">
            <div class="sch-ticket-top" data-pat="${pat}" style="--c:${meta.color}">
              ${fmtRangeHtml(it.start, it.end)}
              <span class="sch-ticket-dur">${esc(fmtDuration(it.start, it.end))}</span>
            </div>
            <div class="sch-ticket-body">
              <div class="sch-ticket-head">
                <span class="sch-ticket-ic" data-pat="${pat}" style="--c:${meta.color}" aria-hidden="true">${esc(meta.icon)}</span>
                <div class="sch-ticket-title">${esc(meta.title)}</div>
              </div>
              <div class="sch-ticket-meta">
                <span class="sch-pill ${kInfo.cls}">${esc(kInfo.label)}</span>
                ${it.room ? `<span class="sch-pill">📍 ${esc(it.room)}</span>` : ''}
                ${it.teacher ? `<span class="sch-pill">👤 ${esc(it.teacher)}</span>` : ''}
              </div>
              ${it.note ? `<div class="sch-ticket-note" style="--c:${meta.color}">${esc(it.note)}</div>` : ''}
            </div>
            <div class="sch-ticket-foot">
              ${meta.subject
                ? `<a class="sch-link-btn" href="#/subject/${encodeURIComponent(meta.subject.id)}" data-stop="1">${ic('book-open')} المحاضرات</a>`
                : `<span style="font-size:.72rem;font-weight:800;color:var(--muted)">${isNow ? '🟢 جارية الآن' : 'حصة مجدولة'}</span>`}
              <button type="button" class="sch-edit-mini" data-sch="edit" data-id="${esc(it.id)}" aria-label="تعديل الحصة" title="تعديل أو حذف">${ic('pencil')}</button>
            </div>
          </article>`;
      });
    } else {
      inner = `
        <div class="sch-col-empty">
          ${SCH_EMPTY_CUP_SVG}
          <span>لا توجد محاضرات</span>
          <button type="button" class="btn btn-sm" data-sch="add" data-day="${d}">${ic('plus')} إضافة حصة</button>
        </div>`;
    }
    return `
      <section class="sch-col ${d === selDay ? 'is-selected' : ''} ${isT ? 'is-today' : ''} ${dayItems.length ? '' : 'is-empty'}" data-sch-col="${d}">
        <header class="sch-col-head" style="--day-c:${SCH_DAY_NAMES[d].accent}">
          <div class="sch-col-title">
            <span>${esc(SCH_DAY_NAMES[d].full)}</span>
            ${isT ? '<span class="sch-today-pill">اليوم</span>' : ''}
          </div>
          <div class="sch-col-sub">
            ${dayItems.length ? `<span class="badge mono">${dayItems.length}</span>` : ''}
            <button type="button" class="sch-col-add-ic" data-sch="add" data-day="${d}" title="إضافة حصة ليوم ${esc(SCH_DAY_NAMES[d].full)}" aria-label="إضافة حصة ليوم ${esc(SCH_DAY_NAMES[d].full)}">${ic('plus')}</button>
          </div>
        </header>
        <div class="sch-col-body">${inner}</div>
      </section>`;
  }).join('');
  const boardHtml = `<div class="sch-board" style="--sch-cols:${sch.days.length}">${colsHtml}</div>`;
  const mobFab = `<button type="button" class="btn btn-coral sch-mob-fab" data-sch="add" data-day="${selDay}" aria-label="إضافة حصة جديدة">${ic('plus')}<span>حصة جديدة</span></button>`;
  return `<div class="sch-page">${head}${nowHtml}${rhythmHtml}${boardHtml}${mobFab}</div>`;
}

/* ----- نافذة إضافة / تعديل حصة في الجدول ----- */
function openScheduleClassForm(existing, prefill = {}) {
  const editing = !!existing;
  const sch = state.schedule;
  const subs = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const initDay = editing ? existing.day : (prefill.day !== undefined && SCH_DAYS_ORDER.includes(prefill.day) ? prefill.day : getSelectedScheduleDay());
  const initStart = editing ? existing.start : (validTimeStr(prefill.start) || '08:30');
  const initEnd = editing ? existing.end : (validTimeStr(prefill.end) || '10:00');
  let chosenColor = editing ? safeColor(existing.color) : (prefill.color ? safeColor(prefill.color) : (subs[0] ? safeColor(subs[0].color) : COLORS[0].hex));
  let chosenIcon = editing ? (existing.icon || '📘') : (prefill.icon || (subs[0] ? (subs[0].icon || '📘') : '📘'));
  const initSubj = editing ? (existing.subjectId || '') : (prefill.subjectId || '');
  const initKind = editing ? (existing.kind || 'lecture') : (prefill.kind || 'lecture');
  const initTitle = editing ? existing.title : (prefill.title || '');
  const initRoom = editing ? existing.room : (prefill.room || '');
  const initTeacher = editing ? existing.teacher : (prefill.teacher || '');
  const initNote = editing ? existing.note : (prefill.note || '');

  const dayOpts = SCH_DAYS_ORDER.map(d => `<option value="${d}" ${d === initDay ? 'selected' : ''}>${SCH_DAY_NAMES[d].full}${sch.days.includes(d) ? '' : ' (خارج أيام الجدول)'}</option>`).join('');
  const subjOpts = `<option value="">— مادة يدوية (بدون ربط) —</option>` +
    subs.map(s => `<option value="${esc(s.id)}" ${s.id === initSubj ? 'selected' : ''}>${esc((s.icon ? s.icon + ' ' : '') + s.name)}</option>`).join('');

  const m = openModal({
    html: `
      <div class="modal-head" style="background:${editing ? 'var(--mint)' : 'var(--yellow)'}">
        ${ic(editing ? 'pencil' : 'plus')}<h2>${editing ? 'تعديل حصة في الجدول' : 'إضافة حصة للجدول'}</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <form class="modal-body" novalidate>
        ${subs.length ? `<label class="field"><span class="lbl">ربط بمادة من مكتبتك (اختياري)</span>
          <select class="input" name="subjectId">${subjOpts}</select>
          <span class="hint">الربط يسحب لون وأيقونة المادة تلقائياً ويفتح محاضراتها بضغطة زر.</span>
        </label>` : ''}
        <label class="field"><span class="lbl">اسم المادة / المحاضرة *</span>
          <input class="input" name="title" maxlength="80" required placeholder="مثال: أمن الشبكات / هياكل بيانات" value="${esc(initTitle)}" autocomplete="off">
        </label>
        <div class="sch-form-row">
          <label class="field"><span class="lbl">اليوم</span>
            <select class="input" name="day">${dayOpts}</select>
          </label>
          <label class="field"><span class="lbl">نوع الحصة</span>
            <select class="input" name="kind">
              ${Object.entries(SCH_KINDS).map(([k, v]) => `<option value="${k}" ${k === initKind ? 'selected' : ''}>${v.label}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="sch-form-row">
          <label class="field"><span class="lbl">وقت البداية *</span>
            <input class="input mono" type="time" name="start" required value="${esc(initStart)}">
          </label>
          <label class="field"><span class="lbl">وقت النهاية *</span>
            <input class="input mono" type="time" name="end" required value="${esc(initEnd)}">
          </label>
        </div>
        <div class="field">
          <span class="lbl" style="font-size:.82rem;color:var(--muted)">مدة سريعة (تحسب النهاية تلقائياً):</span>
          <div class="sch-quick-chips" id="schDurChips">
            <button type="button" class="sch-chip-btn" data-dur="50">50 دقيقة</button>
            <button type="button" class="sch-chip-btn" data-dur="60">ساعة</button>
            <button type="button" class="sch-chip-btn" data-dur="90">ساعة ونصف</button>
            <button type="button" class="sch-chip-btn" data-dur="120">ساعتان</button>
            <button type="button" class="sch-chip-btn" data-dur="180">3 ساعات</button>
          </div>
        </div>
        <div id="schConflictBox" class="sch-conflict-box" hidden></div>
        <div class="sch-form-row">
          <label class="field"><span class="lbl">القاعة / المختبر (اختياري)</span>
            <input class="input" name="room" maxlength="40" placeholder="مثال: قاعة 204 / مختبر 3" value="${esc(initRoom)}" autocomplete="off">
          </label>
          <label class="field"><span class="lbl">اسم الأستاذ (اختياري)</span>
            <input class="input" name="teacher" maxlength="50" placeholder="مثال: د. أحمد" value="${esc(initTeacher)}" autocomplete="off">
          </label>
        </div>
        <label class="field"><span class="lbl">ملاحظة قصيرة (اختياري)</span>
          <input class="input" name="note" maxlength="160" placeholder="مثال: كروب A / إحضار اللابتوب" value="${esc(initNote)}" autocomplete="off">
        </label>
        <div class="field" id="schColorField"><span class="lbl">اللون (للمواد غير المربوطة)</span>
          <div class="swatches" role="radiogroup" aria-label="لون الحصة">
            ${COLORS.map(c => `<button type="button" class="swatch ${c.hex.toUpperCase() === chosenColor.toUpperCase() ? 'on' : ''}" data-color="${c.hex}" data-pat="${c.pat || 'dots'}" style="--c:${c.hex}" aria-label="${c.name}">${ic('check')}</button>`).join('')}
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-lg btn-mint grow" type="submit">${ic('save')} ${editing ? 'حفظ التعديل' : 'إضافة للجدول'}</button>
          ${editing ? `<button class="btn btn-lg" type="button" id="btnSchDup" title="نسخ هذه الحصة ليوم آخر">نسخ</button><button class="btn btn-lg btn-coral" type="button" id="btnSchDel">${ic('trash-2')} حذف</button>` : ''}
          <button class="btn btn-lg" type="button" data-close>إلغاء</button>
        </div>
      </form>`
  });

  const form = m.querySelector('form');
  const subjSel = form.elements.subjectId;
  const titleInp = form.elements.title;
  const daySel = form.elements.day;
  const startInp = form.elements.start;
  const endInp = form.elements.end;
  const conflictBox = m.querySelector('#schConflictBox');
  const colorField = m.querySelector('#schColorField');

  function syncLinkedColor() {
    const sid = subjSel ? subjSel.value : '';
    colorField.hidden = !!sid;
    if (sid) {
      const s = subjectById(sid);
      if (s) {
        chosenColor = safeColor(s.color);
        chosenIcon = s.icon || '📘';
        if (!titleInp.value.trim()) titleInp.value = s.name;
      }
    }
  }
  if (subjSel) {
    subjSel.addEventListener('change', () => {
      const sid = subjSel.value;
      if (sid) {
        const s = subjectById(sid);
        if (s) titleInp.value = s.name;
      }
      syncLinkedColor();
    });
    syncLinkedColor();
  }

  function checkOverlap() {
    const d = parseInt(daySel.value, 10);
    const sM = validTimeStr(startInp.value) ? timeToMin(startInp.value) : null;
    const eM = validTimeStr(endInp.value) ? timeToMin(endInp.value) : null;
    if (sM === null || eM === null || eM <= sM) { conflictBox.hidden = true; return; }
    const hits = state.schedule.items.filter(it => {
      if (existing && it.id === existing.id) return false;
      if (it.day !== d) return false;
      const a = timeToMin(it.start), b = timeToMin(it.end);
      return sM < b && eM > a;
    });
    if (hits.length) {
      const names = hits.map(x => resolveClassMeta(x).title + ' (' + fmtTime(x.start) + ')').join('، ');
      conflictBox.innerHTML = `${ic('alert-triangle')}<span>تنبيه تعارض وقت: يتقاطع مع «${esc(names)}» (يمكنك الحفظ إن كانت لشعبة أو أسبوع بديل).</span>`;
      conflictBox.hidden = false;
      refreshIcons();
    } else {
      conflictBox.hidden = true;
    }
  }
  daySel.addEventListener('change', checkOverlap);
  startInp.addEventListener('change', checkOverlap);
  endInp.addEventListener('change', checkOverlap);
  checkOverlap();

  m.querySelector('#schDurChips').addEventListener('click', e => {
    const b = e.target.closest('[data-dur]'); if (!b) return;
    const dur = parseInt(b.dataset.dur, 10) || 60;
    const sM = timeToMin(startInp.value || '08:30');
    endInp.value = minToTime(sM + dur);
    checkOverlap();
  });

  m.querySelector('.swatches').addEventListener('click', e => {
    const b = e.target.closest('[data-color]'); if (!b) return;
    chosenColor = b.dataset.color;
    $$('.swatch', m).forEach(x => x.classList.toggle('on', x === b));
  });

  const delBtn = m.querySelector('#btnSchDel');
  if (delBtn && existing) {
    delBtn.addEventListener('click', () => {
      closeModal();
      deleteScheduleClass(existing.id);
    });
  }
  const dupBtn = m.querySelector('#btnSchDup');
  if (dupBtn && existing) {
    dupBtn.addEventListener('click', () => {
      const nextDayIdx = (state.schedule.days.indexOf(existing.day) + 1) % state.schedule.days.length;
      const copyPrefill = { ...existing, day: state.schedule.days[nextDayIdx] ?? existing.day };
      delete copyPrefill.id;
      closeModal();
      openScheduleClassForm(null, copyPrefill);
    });
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const title = titleInp.value.trim();
    const sid = subjSel ? subjSel.value : '';
    if (!title && !sid) { toast('اكتب اسم المادة أو اخترها من القائمة.', 'error'); titleInp.focus(); return; }
    const start = validTimeStr(startInp.value);
    const end = validTimeStr(endInp.value);
    if (!start || !end || timeToMin(end) <= timeToMin(start)) {
      toast('وقت النهاية يجب أن يكون بعد وقت البداية.', 'error');
      endInp.focus();
      return;
    }
    const day = parseInt(daySel.value, 10);
    const linked = sid ? subjectById(sid) : null;
    const rec = {
      id: existing ? existing.id : uid(),
      day, start, end,
      title: title || (linked ? linked.name : 'محاضرة'),
      subjectId: sid,
      room: form.elements.room.value.trim(),
      teacher: form.elements.teacher.value.trim(),
      kind: form.elements.kind.value,
      color: linked ? safeColor(linked.color) : chosenColor,
      icon: linked ? (linked.icon || '📘') : chosenIcon,
      note: form.elements.note.value.trim(),
      updatedAt: Date.now()
    };
    const nextDays = state.schedule.days.includes(day)
      ? state.schedule.days
      : SCH_DAYS_ORDER.filter(d => state.schedule.days.includes(d) || d === day);
    const nextItems = existing
      ? state.schedule.items.map(it => it.id === existing.id ? rec : it)
      : state.schedule.items.concat([rec]);
    state.schDay = day;
    saveSchedule({ ...state.schedule, days: nextDays, items: nextItems });
    closeModal();
    toast(editing ? 'تم تحديث الحصة في الجدول ✔' : 'تمت إضافة الحصة للجدول ✔', 'success', 2400);
  });
}

async function deleteScheduleClass(classId) {
  const it = state.schedule.items.find(x => x.id === classId);
  if (!it) return;
  const meta = resolveClassMeta(it);
  const ok = await confirmDialog({
    title: 'حذف الحصة من الجدول؟',
    message: `سيتم حذف «${meta.title}» (${SCH_DAY_NAMES[it.day].full} ${fmtTime(it.start)}) من الجدول فقط ولن تتأثر محاضراتك.`,
    confirmText: 'احذف الحصة'
  });
  if (!ok) return;
  saveSchedule({ ...state.schedule, items: state.schedule.items.filter(x => x.id !== classId) });
  window.DriveSync && window.DriveSync.notifyDelete('scheduleItems', [classId]);
  toast('تم حذف الحصة من الجدول.', 'info', 2200);
}

/* ----- إعدادات الجدول (تخصيص الأيام، العنوان، نظام الوقت، التفريغ) ----- */
function openScheduleSettingsModal() {
  const sch = state.schedule;
  const chosenDays = new Set(sch.days);
  const m = openModal({
    html: `
      <div class="modal-head" style="background:var(--purple)">${SCH_GEAR_SVG}<h2>إعدادات الجدول الدراسي</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <form class="modal-body" novalidate>
        <label class="field"><span class="lbl">عنوان الجدول</span>
          <input class="input" name="title" maxlength="80" value="${esc(sch.title)}" placeholder="مثال: جدول الفصل الأول — المرحلة الرابعة">
        </label>
        <label class="field"><span class="lbl">وصف إضافي (الكلية / القسم / الشعبة)</span>
          <input class="input" name="subtitle" maxlength="80" value="${esc(sch.subtitle)}" placeholder="مثال: قسم هندسة الأمن السيبراني • شعبة D">
        </label>
        <div class="field"><span class="lbl">أيام الدوام الظاهرة في الجدول</span>
          <div class="sch-days-pick" id="schDaysPick">
            ${SCH_DAYS_ORDER.map(d => `<button type="button" class="sch-day-chk ${chosenDays.has(d) ? 'on' : ''}" data-dpick="${d}">${SCH_DAY_NAMES[d].full}</button>`).join('')}
          </div>
          <span class="hint">اختر الأيام التي تناسب نظام جامعتك (مثلاً الأحد–الخميس أو السبت–الخميس أو الاثنين–الجمعة).</span>
        </div>
        <label class="field"><span class="lbl">صيغة عرض الوقت</span>
          <select class="input" name="timeFormat">
            <option value="12" ${sch.timeFormat === '12' ? 'selected' : ''}>نظام 12 ساعة (8:30 ص / 2:30 م)</option>
            <option value="24" ${sch.timeFormat === '24' ? 'selected' : ''}>نظام 24 ساعة (08:30 / 14:30)</option>
          </select>
        </label>
        <div class="modal-foot">
          <button class="btn btn-lg btn-mint grow" type="submit">${ic('save')} حفظ الإعدادات</button>
          ${sch.items.length ? `<button class="btn btn-lg btn-coral" type="button" id="btnSchClearAll">${ic('trash-2')} تفريغ الجدول</button>` : ''}
        </div>
      </form>`
  });
  m.querySelector('#schDaysPick').addEventListener('click', e => {
    const b = e.target.closest('[data-dpick]'); if (!b) return;
    const d = parseInt(b.dataset.dpick, 10);
    if (chosenDays.has(d)) {
      if (chosenDays.size <= 1) { toast('يجب إبقاء يوم واحد على الأقل.', 'warn', 2200); return; }
      chosenDays.delete(d);
    } else chosenDays.add(d);
    b.classList.toggle('on', chosenDays.has(d));
  });
  const clearBtn = m.querySelector('#btnSchClearAll');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'تفريغ كل حصص الجدول؟',
        message: `سيتم مسح جميع الحصص (${sch.items.length} حصة) من الجدول للبدء من جديد. لن تُحذف أي محاضرة PDF.`,
        confirmText: 'نعم، فرّغ الجدول'
      });
      if (!ok) return;
      const oldIds = state.schedule.items.map(x => x.id);
      saveSchedule({ ...state.schedule, items: [] });
      if (oldIds.length) window.DriveSync && window.DriveSync.notifyDelete('scheduleItems', oldIds);
      closeModal();
      toast('تم تفريغ الجدول الدراسي.', 'info', 2500);
    });
  }
  const form = m.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const days = SCH_DAYS_ORDER.filter(d => chosenDays.has(d));
    saveSchedule({
      ...state.schedule,
      title: form.elements.title.value.trim() || 'الجدول الدراسي الأسبوعي',
      subtitle: form.elements.subtitle.value.trim(),
      days,
      timeFormat: form.elements.timeFormat.value === '24' ? '24' : '12',
      settingsUpdatedAt: Date.now()
    });
    closeModal();
    toast('تم حفظ إعدادات الجدول ✔', 'success', 2200);
  });
}

/* ----- مشاركة واستيراد الجدول (رابط فوري لزملاء الشعبة + ملف JSON) ----- */
function encodeScheduleShare(sch) {
  const payload = {
    v: 1, t: sch.title, st: sch.subtitle, d: sch.days, f: sch.timeFormat,
    i: sch.items.map(it => {
      const meta = resolveClassMeta(it);
      return [it.day, it.start, it.end, meta.title, it.room, it.teacher, it.kind, meta.color, meta.icon, it.note];
    })
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (let k = 0; k < bytes.length; k++) bin += String.fromCharCode(bytes[k]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeScheduleShare(token) {
  if (!token || typeof token !== 'string') return null;
  let b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  const obj = JSON.parse(new TextDecoder().decode(bytes));
  if (!obj || !Array.isArray(obj.i)) return null;
  return sanitizeSchedule({
    title: obj.t, subtitle: obj.st, days: obj.d, timeFormat: obj.f,
    items: obj.i.map(a => ({
      id: uid(), day: a[0], start: a[1], end: a[2], title: a[3],
      room: a[4] || '', teacher: a[5] || '', kind: a[6] || 'lecture',
      color: a[7] || COLORS[0].hex, icon: a[8] || '📘', note: a[9] || '', subjectId: ''
    }))
  });
}

function autoLinkSubjectsForSchedule(sch) {
  const byNorm = new Map();
  state.subjects.forEach(s => byNorm.set(normalize(s.name), s));
  return {
    ...sch,
    items: sch.items.map(it => {
      if (it.subjectId && subjectById(it.subjectId)) return it;
      const hit = byNorm.get(normalize(it.title));
      return hit ? { ...it, subjectId: hit.id, color: safeColor(hit.color), icon: hit.icon || it.icon } : { ...it, subjectId: '' };
    })
  };
}

function exportScheduleJson() {
  const sch = state.schedule;
  const payload = {
    app: 'pdf-controller-schedule',
    version: 1,
    exportedAt: new Date().toISOString(),
    schedule: {
      ...sch,
      items: sch.items.map(it => {
        const meta = resolveClassMeta(it);
        return { ...it, title: meta.title, color: meta.color, icon: meta.icon };
      })
    }
  };
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  saveBlobAs(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `schedule-${stamp}.json`);
  toast('تم تصدير ملف الجدول بنجاح ✔ أرسله لزملائك لاستيراده فوراً.', 'success', 3800);
}

async function applyImportedSchedule(incoming, sourceLabel) {
  const clean = autoLinkSubjectsForSchedule(sanitizeSchedule(incoming));
  if (!clean.items.length) { toast('الملف أو الرابط لا يحتوي على حصص صالحة.', 'warn'); return; }
  const hasCur = state.schedule.items.length > 0;
  const m = openModal({
    cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--mint)">${ic('calendar')}<h2>استيراد جدول دراسي</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <div class="modal-body">
        <p style="font-weight:800">تم العثور على جدول «${esc(clean.title)}» يحتوي على <span class="badge mono">${clean.items.length}</span> حصة (${esc(sourceLabel)}).</p>
        ${hasCur ? '<p style="font-size:.9rem;color:var(--muted)">لديك جدول حالياً — اختر الاستبدال الكامل أو الدمج مع جدولك:</p>' : ''}
        <div class="modal-foot" style="flex-direction:column">
          <button class="btn btn-mint btn-block" id="btnSchImpReplace">${ic('check')} ${hasCur ? 'استبدال جدولي بهذا الجدول' : 'اعتماد هذا الجدول'}</button>
          ${hasCur ? `<button class="btn btn-yellow btn-block" id="btnSchImpMerge">${ic('plus')} دمج الحصص مع جدولي الحالي</button>` : ''}
          <button class="btn btn-block" data-close>إلغاء</button>
        </div>
      </div>`
  });
  m.querySelector('#btnSchImpReplace').addEventListener('click', () => {
    const nowT = Date.now();
    const oldIds = state.schedule.items.map(x => x.id);
    const stampedClean = { ...clean, settingsUpdatedAt: nowT, items: clean.items.map(x => ({ ...x, updatedAt: nowT })) };
    saveSchedule(stampedClean);
    if (oldIds.length) window.DriveSync && window.DriveSync.notifyDelete('scheduleItems', oldIds);
    closeModal();
    if (location.hash.includes('?share=')) history.replaceState(null, '', '#/schedule');
    toast(`تم استيراد الجدول (${clean.items.length} حصة) بنجاح ✔`, 'success', 3400);
  });
  const mergeBtn = m.querySelector('#btnSchImpMerge');
  if (mergeBtn) {
    mergeBtn.addEventListener('click', () => {
      const mergedDays = SCH_DAYS_ORDER.filter(d => state.schedule.days.includes(d) || clean.days.includes(d));
      const nowT = Date.now();
      const mergedItems = state.schedule.items.concat(clean.items.map(x => ({ ...x, id: uid(), updatedAt: nowT })));
      saveSchedule({ ...state.schedule, days: mergedDays, items: mergedItems });
      closeModal();
      if (location.hash.includes('?share=')) history.replaceState(null, '', '#/schedule');
      toast(`تم دمج ${clean.items.length} حصة مع جدولك ✔`, 'success', 3400);
    });
  }
}

async function importScheduleFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data && data.app === 'pdf-controller-schedule' && data.schedule) {
      applyImportedSchedule(data.schedule, 'ملف جدول');
    } else if (data && data.app === 'pdf-controller' && data.schedule) {
      applyImportedSchedule(data.schedule, 'نسخة احتياطية');
    } else {
      toast('هذا الملف لا يحتوي على جدول دراسي صالح.', 'error');
    }
  } catch (e) { toast('تعذّر قراءة ملف الجدول: ' + friendlyError(e), 'error'); }
}

function openScheduleShareModal() {
  const sch = state.schedule;
  const hasItems = sch.items.length > 0;
  const m = openModal({
    cls: 'modal-sm',
    html: `
      <div class="modal-head" style="background:var(--mint)">${ic('share-2')}<h2>مشاركة واستيراد الجدول</h2>
        <button class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <div class="modal-body">
        <p style="font-size:.92rem;font-weight:700;color:var(--muted)">طالب واحد يرتّب جدول الشعبة ويشاركه مع الكل بضغطة زر — يعمل بالرابط المباشر أو بملف خفيف أو كبوستر صورة.</p>
        <button class="btn btn-yellow btn-block" id="btnSchCopyLink" ${hasItems ? '' : 'disabled'}>${ic('share-2')} نسخ رابط مشاركة الجدول (للتليجرام)</button>
        <button class="btn btn-blue btn-block" id="btnSchDlPng" ${hasItems ? '' : 'disabled'}>${SCH_IMG_SVG} حفظ الجدول كبوستر PNG عالي الدقة</button>
        <button class="btn btn-coral btn-block" id="btnSchDlIcs" ${hasItems ? '' : 'disabled'}>${ic('calendar-plus')} تصدير للتقويم (.ics — Google / Apple)</button>
        <button class="btn btn-mint btn-block" id="btnSchDlJson" ${hasItems ? '' : 'disabled'}>${ic('download')} تصدير ملف الجدول (.json)</button>
        <button class="btn btn-purple btn-block" id="btnSchUpJson">${ic('upload')} استيراد جدول من زميل (.json)</button>
      </div>`
  });
  m.querySelector('#btnSchCopyLink').addEventListener('click', async () => {
    try {
      const token = encodeScheduleShare(state.schedule);
      const base = location.href.split('#')[0];
      const url = `${base}#/schedule?share=${token}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        toast('تم نسخ رابط الجدول ✔ أرسله بكروب الشعبة وأي طالب يفتحه راح يستورد الجدول فوراً!', 'success', 4800);
      } else {
        prompt('انسخ هذا الرابط وأرسله لزملائك:', url);
      }
      closeModal();
    } catch (e) { toast('تعذّر إنشاء الرابط؛ جرّب تصدير ملف الجدول.', 'warn'); }
  });
  m.querySelector('#btnSchDlPng').addEventListener('click', () => { closeModal(); exportSchedulePng(); });
  m.querySelector('#btnSchDlIcs').addEventListener('click', () => { closeModal(); exportScheduleIcs(); });
  m.querySelector('#btnSchDlJson').addEventListener('click', () => { closeModal(); exportScheduleJson(); });
  m.querySelector('#btnSchUpJson').addEventListener('click', () => { closeModal(); $('#schedImportInput').click(); });
}

/* ----- تصدير الجدول الدراسي بصيغة iCalendar (.ics) لتقويم Google و Apple ----- */
function exportScheduleIcs() {
  const sch = state.schedule;
  if (!sch.items.length) { toast('أضف حصصاً للجدول أولاً قبل التصدير.', 'info'); return; }
  const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const byDayCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const p2 = v => String(v).padStart(2, '0');
  const fmtLocal = (dt, hm) => {
    const [hh, mm] = hm.split(':').map(Number);
    return `${dt.getFullYear()}${p2(dt.getMonth() + 1)}${p2(dt.getDate())}T${p2(hh)}${p2(mm)}00`;
  };
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${p2(now.getUTCMonth() + 1)}${p2(now.getUTCDate())}T${p2(now.getUTCHours())}${p2(now.getUTCMinutes())}${p2(now.getUTCSeconds())}Z`;
  const baseDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PDF Library//Weekly Schedule//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc(sch.title)}`
  ];
  sch.items.forEach(it => {
    const meta = resolveClassMeta(it);
    const kInfo = SCH_KINDS[it.kind] || SCH_KINDS.lecture;
    const diff = (it.day - baseDay.getDay() + 7) % 7;
    const occ = new Date(baseDay.getTime() + diff * 86400000);
    const descParts = [kInfo.label];
    if (it.teacher) descParts.push('الأستاذ: ' + it.teacher);
    if (it.note) descParts.push(it.note);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${icsEsc(it.id)}@pdf-library.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${fmtLocal(occ, it.start)}`);
    lines.push(`DTEND:${fmtLocal(occ, it.end)}`);
    lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDayCodes[it.day] || 'SU'}`);
    lines.push(`SUMMARY:${icsEsc(meta.title)}`);
    if (it.room) lines.push(`LOCATION:${icsEsc(it.room)}`);
    if (descParts.length) lines.push(`DESCRIPTION:${icsEsc(descParts.join('\n'))}`);
    lines.push('BEGIN:VALARM');
    lines.push('TRIGGER:-PT15M');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${icsEsc('تذكير: ' + meta.title)}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' });
  const dateStr = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
  saveBlobAs(blob, `schedule-${dateStr}.ics`);
  toast('تم تصدير الجدول (.ics) ✔ افتحه لإضافته إلى Google Calendar أو Apple Calendar مع تنبيهات قبل 15 دقيقة.', 'success', 5500);
}

/* ----- تصدير ملخص الملاحظات والإشارات المرجعية (Markdown أو طباعة PDF) ----- */
function collectStudySummary(lectures) {
  const sections = [];
  let totalNotes = 0, totalBms = 0, totalTapes = 0;
  for (const lec of lectures) {
    const anns = sanitizeAnnotations(lec.annotations);
    const notes = [];
    let lecTapes = 0;
    const pKeys = Object.keys(anns).map(Number).filter(n => n > 0).sort((a, b) => a - b);
    for (const pn of pKeys) {
      for (const it of anns[String(pn)] || []) {
        if (it.t === 'note' && it.text) notes.push({ page: pn, text: it.text });
        else if (it.t === 'tape') lecTapes++;
      }
    }
    const bms = sanitizeBookmarks(lec.bookmarks, lec.pages || 20000);
    if (!notes.length && !bms.length && !lecTapes) continue;
    totalNotes += notes.length;
    totalBms += bms.length;
    totalTapes += lecTapes;
    sections.push({ lecture: lec, notes, bookmarks: bms, tapeCount: lecTapes });
  }
  return { sections, totalNotes, totalBms, totalTapes };
}
function buildNotesSummaryMarkdown(subject, summary) {
  const title = subject ? `ملخص ملاحظات مادة: ${subject.name}` : 'ملخص الملاحظات';
  const out = [`# ${title}`, '', `> إجمالي الملاحظات: ${summary.totalNotes} • الإشارات المرجعية: ${summary.totalBms} • شرائط الحفظ: ${summary.totalTapes}`, ''];
  for (const sec of summary.sections) {
    const tag = sec.lecture.tag ? ` (${sec.lecture.tag})` : '';
    out.push(`## ${sec.lecture.name}${tag}`, '');
    if (sec.bookmarks.length) {
      out.push(`- **صفحات مرجعية:** ${sec.bookmarks.join('، ')}`);
    }
    if (sec.tapeCount) {
      out.push(`- **شرائط اختبار ذاتي:** ${sec.tapeCount}`);
    }
    if (sec.notes.length) {
      out.push('', '### الملاحظات:');
      for (const nt of sec.notes) {
        const indented = nt.text.split(/\r?\n/).join('\n  ');
        out.push(`- **[ص ${nt.page}]** ${indented}`);
      }
    }
    out.push('');
  }
  return out.join('\n');
}
function buildNotesSummaryPrintHtml(subject, summary) {
  const title = subject ? `ملخص ملاحظات: ${subject.name}` : 'ملخص الملاحظات';
  const body = summary.sections.map(sec => {
    const tag = sec.lecture.tag ? ` <span class="tag">${esc(sec.lecture.tag)}</span>` : '';
    const bmHtml = sec.bookmarks.length ? `<div class="meta"><b>صفحات مرجعية:</b> ${sec.bookmarks.map(p => `<span class="pg">ص ${p}</span>`).join(' ')}</div>` : '';
    const tpHtml = sec.tapeCount ? `<div class="meta"><b>شرائط اختبار ذاتي:</b> ${sec.tapeCount}</div>` : '';
    const notesHtml = sec.notes.length
      ? `<ul>${sec.notes.map(nt => `<li><span class="pg">ص ${nt.page}</span><div class="tx">${esc(nt.text).replace(/\r?\n/g, '<br>')}</div></li>`).join('')}</ul>`
      : '';
    return `<section><h2>${esc(sec.lecture.name)}${tag}</h2>${bmHtml}${tpHtml}${notesHtml}</section>`;
  }).join('');
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
  <style>
    body{font-family:'Cairo','Segoe UI',Tahoma,sans-serif;direction:rtl;max-width:820px;margin:0 auto;padding:24px;color:#111;line-height:1.7}
    header{border:3px solid #000;background:#FFDE00;padding:16px 20px;margin-bottom:22px;box-shadow:5px 5px 0 #000}
    h1{margin:0 0 6px;font-size:22px}
    .sum{font-size:13px;font-weight:700}
    section{border:2px solid #000;padding:14px 18px;margin-bottom:16px;page-break-inside:avoid}
    h2{margin:0 0 8px;font-size:17px;border-bottom:2px dashed #000;padding-bottom:6px}
    .tag,.pg{display:inline-block;background:#00F5D4;border:1.5px solid #000;padding:0 6px;font-size:12px;font-weight:800;margin-inline-start:6px}
    .pg{background:#FFF3B0;margin-inline-start:0;margin-inline-end:6px;flex:none}
    .meta{font-size:13px;margin:6px 0}
    ul{list-style:none;padding:0;margin:10px 0 0;display:flex;flex-direction:column;gap:8px}
    li{display:flex;align-items:flex-start;gap:6px;background:#FFFDF5;border:1.5px solid #000;padding:8px 10px}
    .tx{flex:1;overflow-wrap:anywhere}
    @media print{body{padding:0}header{box-shadow:none}}
  </style></head><body>
  <header><h1>${esc(title)}</h1><div class="sum">الملاحظات: ${summary.totalNotes} • الإشارات المرجعية: ${summary.totalBms} • شرائط الحفظ: ${summary.totalTapes}</div></header>
  ${body}</body></html>`;
}
function openNotesExportModal(subject, lectures) {
  const summary = collectStudySummary(lectures || []);
  if (!summary.sections.length) {
    toast('لا توجد ملاحظات أو إشارات مرجعية أو شرائط حفظ لتصديرها بعد.', 'info', 3000);
    return;
  }
  const md = buildNotesSummaryMarkdown(subject, summary);
  const baseName = ((subject ? subject.name : (lectures[0] ? lectures[0].name : 'notes')).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'notes');
  const m = openModal({
    cls: 'modal-sm', stack: true,
    html: `
      <div class="modal-head" style="background:var(--yellow)">${ic('notebook-pen')}<h2>تصدير ملخص الملاحظات</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button>
      </div>
      <div class="modal-body">
        <div class="cloud-stat">
          <div class="line"><span>المحاضرات المشمولة</span><span class="badge mono">${summary.sections.length}</span></div>
          <div class="line"><span>الملاحظات النصية</span><span class="badge mono">${summary.totalNotes}</span></div>
          <div class="line"><span>الصفحات المرجعية</span><span class="badge mono">${summary.totalBms}</span></div>
        </div>
        <button type="button" class="btn btn-mint btn-block" id="btnNotesCopyMd">${ic('copy')} نسخ الملخص (Markdown)</button>
        <button type="button" class="btn btn-yellow btn-block" id="btnNotesDlMd">${ic('download')} تحميل كملف نصي (.md)</button>
        <button type="button" class="btn btn-blue btn-block" id="btnNotesPrint">${ic('printer')} طباعة / حفظ كـ PDF نظيف</button>
      </div>`
  });
  m.querySelector('#btnNotesCopyMd').addEventListener('click', async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(md);
        toast('تم نسخ ملخص الملاحظات بصيغة Markdown ✔', 'success', 2600);
      } else {
        toast('متصفحك لا يدعم النسخ التلقائي — حمّل ملف .md بدلاً من ذلك.', 'warn', 3500);
      }
    } catch (e) { toast('تعذّر النسخ؛ جرّب تحميل ملف .md.', 'warn'); }
  });
  m.querySelector('#btnNotesDlMd').addEventListener('click', () => {
    saveBlobAs(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${baseName}-notes.md`);
    toast('تم تحميل ملخص الملاحظات (.md) ✔', 'success', 2600);
  });
  m.querySelector('#btnNotesPrint').addEventListener('click', () => {
    const html = buildNotesSummaryPrintHtml(subject, summary);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-modals allow-same-origin');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0';
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
    iframe.onload = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) {
        saveBlobAs(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseName}-notes.html`);
      }
      setTimeout(() => iframe.remove(), 60000);
    };
  });
}

/* ----- تصدير الجدول كبوستر فني PNG عالي الدقة (أعمدة الأيام — 2400px أوفلاين) ----- */
async function exportSchedulePng() {
  const sch = state.schedule;
  if (!sch.items.length) { toast('أضف حصصاً للجدول أولاً قبل حفظه كصورة.', 'info'); return; }
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const dark = document.documentElement.dataset.theme === 'dark';
  const darkMap = {
    '#FFDE00': '#6B460B', '#FF5E5B': '#7A1D32', '#00F5D4': '#0E4F48',
    '#A855F7': '#4B216E', '#3B82F6': '#1B3B73', '#FB923C': '#753211', '#A3E635': '#2D5216'
  };
  const days = sch.days;
  const W = 2400;
  const pad = 64;
  const colGap = 24;
  const headH = 185;
  const colHdrH = 84;
  const cardH = 240;
  const cardGap = 22;
  const colW = (W - pad * 2 - colGap * (days.length - 1)) / Math.max(1, days.length);

  const dayLists = days.map(d => sch.items.filter(it => it.day === d).sort((a, b) => timeToMin(a.start) - timeToMin(b.start)));
  const maxCards = Math.max(2, ...dayLists.map(a => a.length));
  const bodyH = colHdrH + 28 + maxCards * cardH + Math.max(0, maxCards - 1) * cardGap + 28;
  const footH = 74;
  const H = pad * 2 + headH + 28 + bodyH + footH;

  // احترام حد ذاكرة Canvas في متصفحات الموبايل (iOS Safari ~16.7M px)
  const MAX_CANVAS_PX = 12000000;
  const kScale = (W * H > MAX_CANVAS_PX) ? Math.sqrt(MAX_CANVAS_PX / (W * H)) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(W * kScale));
  canvas.height = Math.max(1, Math.floor(H * kScale));
  const ctx = canvas.getContext('2d');
  if (kScale < 1) ctx.scale(kScale, kScale);
  ctx.direction = 'rtl';

  const bg = dark ? '#0E131D' : '#FFFDF5';
  const surface = dark ? '#151C2A' : '#FFFFFF';
  const surface2 = dark ? '#1C2536' : '#FFFBF0';
  const border = dark ? '#475B7A' : '#000000';
  const shadow = dark ? '#030508' : '#000000';
  const ink = dark ? '#F8FAFC' : '#000000';
  const muted = dark ? '#94A3B8' : '#475569';
  const heroBg = dark ? '#132444' : '#FFDE00';

  // الخلفية مع النقاط الهندسية
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = dark ? 'rgba(148,163,184,0.12)' : 'rgba(0,0,0,0.11)';
  for (let gx = 24; gx < W; gx += 34) {
    for (let gy = 24; gy < H; gy += 34) {
      ctx.beginPath(); ctx.arc(gx, gy, 2, 0, Math.PI * 2); ctx.fill();
    }
  }

  // هيرو البوستر
  const hx = pad, hy = pad, hw = W - pad * 2;
  ctx.fillStyle = shadow;
  ctx.fillRect(hx + 10, hy + 10, hw, headH);
  ctx.fillStyle = heroBg;
  ctx.fillRect(hx, hy, hw, headH);
  ctx.strokeStyle = border; ctx.lineWidth = 5;
  ctx.strokeRect(hx, hy, hw, headH);

  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ink;
  ctx.font = '900 54px Cairo, Tahoma, sans-serif';
  ctx.fillText('📅  ' + sch.title, hx + hw - 44, hy + (sch.subtitle ? 68 : 92), hw - 520);
  if (sch.subtitle) {
    ctx.font = '700 28px Cairo, Tahoma, sans-serif';
    ctx.fillStyle = dark ? '#CBD5E1' : '#1E293B';
    ctx.fillText(sch.subtitle, hx + hw - 44, hy + 128, hw - 520);
  }
  const totalHrs = Math.round((sch.items.reduce((a, it) => a + Math.max(0, timeToMin(it.end) - timeToMin(it.start)), 0) / 60) * 10) / 10;
  ctx.textAlign = 'left';
  ctx.font = '900 26px Cairo, Tahoma, sans-serif';
  ctx.fillStyle = dark ? '#FDE68A' : '#000000';
  ctx.fillText(`${sch.items.length} حصة  •  ${totalHrs} ساعة أسبوعياً`, hx + 44, hy + 92);

  function drawWrapped(text, rx, ry, maxW, maxLines, lineH) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; }
      else cur = test;
    }
    if (cur) lines.push(cur);
    const out = lines.slice(0, maxLines);
    if (lines.length > maxLines) out[maxLines - 1] = out[maxLines - 1].slice(0, -1) + '…';
    out.forEach((ln, k) => ctx.fillText(ln, rx, ry + k * lineH));
    return out.length;
  }

  // رسم أعمدة الأيام من اليمين إلى اليسار
  const startY = hy + headH + 28;
  days.forEach((d, idxD) => {
    const colX = (W - pad) - (idxD + 1) * colW - idxD * colGap;
    ctx.fillStyle = shadow;
    ctx.fillRect(colX + 8, startY + 8, colW, bodyH);
    ctx.fillStyle = surface;
    ctx.fillRect(colX, startY, colW, bodyH);
    ctx.strokeStyle = border; ctx.lineWidth = 4;
    ctx.strokeRect(colX, startY, colW, bodyH);

    // شريط علوي ملوّن لكل يوم
    ctx.fillStyle = surface2;
    ctx.fillRect(colX, startY, colW, colHdrH);
    ctx.fillStyle = SCH_DAY_NAMES[d].accent;
    ctx.fillRect(colX, startY, colW, 12);
    ctx.strokeStyle = border; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(colX, startY + colHdrH); ctx.lineTo(colX + colW, startY + colHdrH); ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.font = '900 32px Cairo, Tahoma, sans-serif';
    ctx.fillText(SCH_DAY_NAMES[d].full, colX + colW / 2, startY + colHdrH / 2 + 5);

    const list = dayLists[idxD];
    if (!list.length) {
      ctx.fillStyle = muted;
      ctx.font = '700 24px Cairo, Tahoma, sans-serif';
      ctx.fillText('☕ يوم راحة', colX + colW / 2, startY + colHdrH + (bodyH - colHdrH) / 2);
      return;
    }

    let cy = startY + colHdrH + 24;
    list.forEach(it => {
      const meta = resolveClassMeta(it);
      const fillTop = dark ? (darkMap[meta.color.toUpperCase()] || '#1B3B73') : meta.color;
      const kInfo = SCH_KINDS[it.kind] || SCH_KINDS.lecture;
      const bx = colX + 16, bw = colW - 32;

      ctx.fillStyle = shadow;
      ctx.fillRect(bx + 6, cy + 6, bw, cardH);
      ctx.fillStyle = surface2;
      ctx.fillRect(bx, cy, bw, cardH);

      // شريط الوقت الملون أعلى البطاقة
      const topH = 52;
      ctx.fillStyle = fillTop;
      ctx.fillRect(bx, cy, bw, topH);
      ctx.strokeStyle = border; ctx.lineWidth = 3;
      ctx.strokeRect(bx, cy, bw, cardH);
      ctx.beginPath(); ctx.moveTo(bx, cy + topH); ctx.lineTo(bx + bw, cy + topH); ctx.stroke();

      // الوقت بدون انعكاس
      const timeTxt = `\u2067${fmtTime(it.start)} – ${fmtTime(it.end)}\u2069`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = dark ? '#F8FAFC' : '#000000';
      ctx.font = '900 22px Cairo, Tahoma, sans-serif';
      ctx.fillText(timeTxt, bx + bw - 16, cy + topH / 2 + 1);

      ctx.textAlign = 'left';
      ctx.font = '800 18px Cairo, Tahoma, sans-serif';
      ctx.fillText(fmtDuration(it.start, it.end), bx + 16, cy + topH / 2 + 1);

      // العنوان والتفاصيل
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = ink;
      ctx.font = '900 25px Cairo, Tahoma, sans-serif';
      const usedLines = drawWrapped(`${meta.icon} ${meta.title}`, bx + bw - 16, cy + topH + 14, bw - 32, 2, 33);

      const details = [kInfo.label];
      if (it.room) details.push('📍 ' + it.room);
      if (it.teacher) details.push('👤 ' + it.teacher);
      ctx.fillStyle = muted;
      ctx.font = '700 20px Cairo, Tahoma, sans-serif';
      const detLines = drawWrapped(details.join('  •  '), bx + bw - 16, cy + topH + 20 + usedLines * 33, bw - 32, 2, 26);
      if (it.note) {
        ctx.font = '700 18px Cairo, Tahoma, sans-serif';
        drawWrapped('📝 ' + it.note, bx + bw - 16, cy + topH + 24 + usedLines * 33 + detLines * 26, bw - 32, 1, 22);
      }

      cy += cardH + cardGap;
    });
  });

  // تذييل البوستر
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = muted;
  ctx.font = '700 23px Cairo, Tahoma, sans-serif';
  ctx.fillText('مكتبة المحاضرات — جدولك الدراسي الأسبوعي دائماً معك', W / 2, startY + bodyH + 42);

  canvas.toBlob(b => {
    if (!b) { toast('تعذّر إنشاء الصورة.', 'error'); return; }
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    saveBlobAs(b, `schedule-${stamp}.png`);
    toast('تم حفظ بوستر الجدول بجودة عالية ✔', 'success', 3200);
  }, 'image/png');
}

let schLiveTicker = null;
function syncScheduleLiveTicker() {
  clearInterval(schLiveTicker);
  schLiveTicker = null;
  if ((state.route.name === 'schedule' || state.route.name === 'home') && state.schedule.items.length) {
    schLiveTicker = setInterval(() => {
      if (document.hidden || current) return;
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('#view') && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      const sel = window.getSelection ? window.getSelection().toString() : '';
      if (sel) return;
      if (state.route.name === 'schedule' || (state.route.name === 'home' && !state.query)) renderMain();
    }, 60000);
  }
}

function handleScheduleShareInRoute() {
  if (state.route.name === 'schedule' && state.route.share) {
    const token = state.route.share;
    state.route.share = '';
    try {
      const decoded = decodeScheduleShare(token);
      if (decoded) applyImportedSchedule(decoded, 'رابط مشاركة');
      else toast('رابط مشاركة الجدول غير صالح أو ناقص.', 'error');
    } catch (e) { toast('تعذّر قراءة رابط مشاركة الجدول.', 'error'); }
  }
}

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
const pendingUrls = new Set();
function scheduleRevoke(url, ms) {
  pendingUrls.add(url);
  setTimeout(() => { URL.revokeObjectURL(url); pendingUrls.delete(url); }, ms);
}
window.addEventListener('pagehide', () => {
  pendingUrls.forEach(u => URL.revokeObjectURL(u));
  pendingUrls.clear();
  thumbUrlCache.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
  thumbUrlCache.clear();
});

/* ---------------------------------------------------------------------
   عارض PDF.js (Canvas) — يعمل بسلاسة على Android و iOS والكمبيوتر
   - عرض متواصل للصفحات مع رسم كسول (Lazy) لتوفير الذاكرة
   - تكبير/تصغير/ملاءمة العرض + قرص الأصابع (Pinch) + Ctrl+عجلة الماوس
   - حفظ آخر صفحة تلقائياً في IndexedDB واستئناف القراءة منها
   --------------------------------------------------------------------- */
let viewerHist = false;
window.addEventListener('popstate', () => {
  // زر الرجوع في الموبايل يغلق العارض بدل مغادرة التطبيق
  if (viewerHist && current && current.isViewer) { viewerHist = false; closeModal(); }
});

async function toSafePdfBlob(blob) {
  if (!blob) return null;
  if (!(await looksLikePdf(blob))) return null;
  return blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
}

let pdfJsPromise = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfJsPromise) return pdfJsPromise;
  pdfJsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = './lib/pdf.min.js';
    s.onload = () => {
      try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.js', location.href).href; } catch (e) { console.warn(e); }
      resolve(window.pdfjsLib);
    };
    s.onerror = () => { pdfJsPromise = null; s.remove(); reject(new Error('تعذّر تحميل مكتبة PDF.js.')); };
    document.head.appendChild(s);
  });
  return pdfJsPromise;
}

async function viewLecture(id, opts = {}) {
  if (!requireDB()) return;
  const l = state.lectures.find(x => x.id === id); if (!l) return;
  let blob;
  try { blob = await dbGetFile(id); } catch (e) { toast('تعذّر قراءة الملف: ' + friendlyError(e), 'error'); return; }
  if (!blob && l.driveFileId && window.DriveSync) blob = await window.DriveSync.ensureFile(id);
  if (!blob) { toast('الملف غير موجود في قاعدة البيانات.', 'error'); return; }
  const safeBlob = await toSafePdfBlob(blob);
  if (!safeBlob) { toast('هذا الملف ليس PDF صالحاً وتم حظر فتحه حفاظاً على أمانك.', 'error', 6000); return; }
  try { await loadPdfJs(); } catch (e) { /* سيُستخدم العارض البديل أدناه */ }
  if (!window.pdfjsLib) {
    toast('تعذّر تحميل مكتبة PDF.js — سيُستخدم عارض المتصفح المدمج.', 'warn', 6000);
    return viewLectureIframe(id);
  }
  openPdfViewer(l, safeBlob, opts);
}

const ANN_COLORS = [
  { hex: '#FFDE00', name: 'أصفر تظليل' },
  { hex: '#00E676', name: 'أخضر نعناعي' },
  { hex: '#FF4D6D', name: 'أحمر وردي' },
  { hex: '#38BDF8', name: 'أزرق سماوي' },
  { hex: '#C084FC', name: 'بنفسجي' }
];
const ANN_SIZES = [
  { id: 'sm', label: 'رفيع', dot: 6, hl: 0.017, pen: 0.0028, line: 0.0036, rect: 0.003, tape: 0.026 },
  { id: 'md', label: 'متوسط', dot: 10, hl: 0.028, pen: 0.005, line: 0.0055, rect: 0.0046, tape: 0.036 },
  { id: 'lg', label: 'عريض', dot: 14, hl: 0.042, pen: 0.0085, line: 0.0085, rect: 0.0068, tape: 0.05 }
];
const TAPE_ICON_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="1.5"/><path d="M8 6L3 11M14 6L4 16M20 6L8 18M21 11L14 18"/></svg>';
const RECALL_ICON_SVG = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>';

function sanitizeBookmarks(raw, maxPage) {
  if (!Array.isArray(raw)) return [];
  const set = new Set();
  for (const v of raw) {
    const n = Math.floor(Number(v) || 0);
    if (n >= 1 && (!maxPage || n <= maxPage)) set.add(n);
  }
  return Array.from(set).sort((a, b) => a - b);
}

// تبسيط نقاط الرسم الحر والهايلايتر (Ramer-Douglas-Peucker) لتقليل حجم المزامنة 70%+ مع الحفاظ على الشكل
function simplifyPoints(pts, eps = 0.0018) {
  if (!Array.isArray(pts) || pts.length <= 3) return pts || [];
  const n = pts.length;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const epsSq = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a <= 1) continue;
    const x1 = pts[a][0], y1 = pts[a][1];
    const x2 = pts[b][0], y2 = pts[b][1];
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    let maxDistSq = -1, idxMax = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0], py = pts[i][1];
      let dSq;
      if (lenSq < 1e-12) {
        const rx = px - x1, ry = py - y1;
        dSq = rx * rx + ry * ry;
      } else {
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
        const rx = px - (x1 + t * dx), ry = py - (y1 + t * dy);
        dSq = rx * rx + ry * ry;
      }
      if (dSq > maxDistSq) { maxDistSq = dSq; idxMax = i; }
    }
    if (maxDistSq > epsSq && idxMax > a && idxMax < b) {
      keep[idxMax] = 1;
      stack.push([a, idxMax], [idxMax, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) { if (keep[i]) out.push(pts[i]); }
  return out;
}

function mulMat(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ];
}

// تطبيع النص العربي والإنجليزي للبحث داخل PDF مع الاحتفاظ بخريطة فهارس الأحرف الأصلية
function normWithMap(str) {
  const s = String(str || '');
  let norm = '';
  const map = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (/[\u064B-\u065F\u0670\u0640]/.test(ch)) continue;
    let c = ch.toLowerCase();
    if (c === 'أ' || c === 'إ' || c === 'آ' || c === 'ٱ') c = 'ا';
    else if (c === 'ة') c = 'ه';
    else if (c === 'ى') c = 'ي';
    norm += c;
    map.push(i);
  }
  return { norm, map };
}

function sanitizeAnnotations(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r4 = v => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 10000) / 10000;
  for (const [k, arr] of Object.entries(raw)) {
    const pn = parseInt(k, 10);
    if (!pn || pn < 1 || !Array.isArray(arr) || !arr.length) continue;
    const clean = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const t = item.t;
      const c = (typeof item.c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(item.c)) ? item.c : ANN_COLORS[0].hex;
      const id = typeof item.id === 'string' && item.id ? item.id.slice(0, 24) : uid();
      if ((t === 'hl' || t === 'pen') && Array.isArray(item.pts) && item.pts.length >= 1) {
        let pts = item.pts.slice(0, 1800)
          .filter(p => Array.isArray(p) && p.length >= 2)
          .map(p => [r4(p[0]), r4(p[1])]);
        if (pts.length > 80) pts = simplifyPoints(pts, 0.0016);
        if (pts.length) clean.push({ id, t, c, w: Math.max(0.001, Math.min(0.12, Number(item.w) || (t === 'hl' ? 0.028 : 0.005))), pts });
      } else if (t === 'line' || t === 'rect') {
        clean.push({
          id, t, c, w: Math.max(0.001, Math.min(0.05, Number(item.w) || 0.005)),
          x1: r4(item.x1), y1: r4(item.y1), x2: r4(item.x2), y2: r4(item.y2)
        });
      } else if (t === 'tape') {
        const ax = r4(Math.min(item.x1, item.x2)), bx = r4(Math.max(item.x1, item.x2));
        const ay = r4(Math.min(item.y1, item.y2)), by = r4(Math.max(item.y1, item.y2));
        if (bx - ax >= 0.008 && by - ay >= 0.006) {
          clean.push({ id, t: 'tape', c, x1: ax, y1: ay, x2: bx, y2: by });
        }
      } else if (t === 'note' && typeof item.text === 'string' && item.text.trim()) {
        const nt = { id, t: 'note', c, x: r4(item.x), y: r4(item.y), text: item.text.trim().slice(0, 800) };
        const sc = Number(item.s);
        if (sc && Math.abs(sc - 1) > 0.02) nt.s = Math.round(Math.max(0.5, Math.min(2.6, sc)) * 100) / 100;
        const nw = Math.round(Number(item.w) || 0);
        const nh = Math.round(Number(item.h) || 0);
        if (nw >= 210 && nw <= 960) nt.w = nw;
        if (nh >= 165 && nh <= 780) nt.h = nh;
        clean.push(nt);
      }
    }
    if (clean.length) out[String(pn)] = clean;
  }
  return out;
}

function countLectureAnnotations(raw) {
  if (!raw || typeof raw !== 'object') return 0;
  let total = 0;
  for (const arr of Object.values(raw)) {
    if (Array.isArray(arr)) total += arr.length;
  }
  return total;
}

function countLectureTapes(raw) {
  if (!raw || typeof raw !== 'object') return 0;
  let total = 0;
  for (const arr of Object.values(raw)) {
    if (Array.isArray(arr)) {
      for (const it of arr) { if (it && it.t === 'tape') total++; }
    }
  }
  return total;
}

function hexToRgba(hex, alpha) {
  const h = (hex || '#FFDE00').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) || 0;
  const g = parseInt(h.slice(2, 4), 16) || 0;
  const b = parseInt(h.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${alpha})`;
}

function drawAnnotationItem(ctx, W, H, item, forExport) {
  if (!item) return;
  ctx.save();
  if (item.t === 'hl' || item.t === 'pen') {
    const pts = item.pts;
    if (!pts || !pts.length) { ctx.restore(); return; }
    const lw = Math.max(1.5, (item.w || (item.t === 'hl' ? 0.028 : 0.005)) * W);
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (item.t === 'hl') {
      if (forExport) ctx.globalCompositeOperation = 'multiply';
      ctx.strokeStyle = hexToRgba(item.c, 0.44);
      ctx.fillStyle = hexToRgba(item.c, 0.44);
    } else {
      ctx.strokeStyle = hexToRgba(item.c, 0.96);
      ctx.fillStyle = hexToRgba(item.c, 0.96);
    }
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0] * W, pts[0][1] * H, lw / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) * 0.5 * W;
        const my = (pts[i][1] + pts[i + 1][1]) * 0.5 * H;
        ctx.quadraticCurveTo(pts[i][0] * W, pts[i][1] * H, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0] * W, last[1] * H);
      ctx.stroke();
    }
  } else if (item.t === 'line') {
    const lw = Math.max(1.5, (item.w || 0.0055) * W);
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.strokeStyle = hexToRgba(item.c, 0.95);
    ctx.beginPath();
    ctx.moveTo(item.x1 * W, item.y1 * H);
    ctx.lineTo(item.x2 * W, item.y2 * H);
    ctx.stroke();
  } else if (item.t === 'rect') {
    const x = Math.min(item.x1, item.x2) * W;
    const y = Math.min(item.y1, item.y2) * H;
    const rw = Math.abs(item.x2 - item.x1) * W;
    const rh = Math.abs(item.y2 - item.y1) * H;
    const lw = Math.max(1.5, (item.w || 0.0046) * W);
    if (forExport) ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = hexToRgba(item.c, 0.22);
    ctx.fillRect(x, y, rw, rh);
    if (forExport) ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = hexToRgba(item.c, 0.96);
    ctx.lineWidth = lw;
    ctx.strokeRect(x, y, rw, rh);
  } else if (item.t === 'tape') {
    const x = Math.min(item.x1, item.x2) * W;
    const y = Math.min(item.y1, item.y2) * H;
    const rw = Math.abs(item.x2 - item.x1) * W;
    const rh = Math.abs(item.y2 - item.y1) * H;
    const revealed = !!(forExport && item._revealed);
    ctx.globalCompositeOperation = 'source-over';
    if (revealed) {
      ctx.fillStyle = hexToRgba(item.c, 0.12);
      ctx.fillRect(x, y, rw, rh);
      ctx.strokeStyle = hexToRgba(item.c, 0.95);
      ctx.lineWidth = Math.max(1.5, W * 0.0024);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, rw, rh);
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = item.c || '#FFDE00';
      ctx.fillRect(x, y, rw, rh);
      // خطوط مائلة احترافية فوق الشريط (Neo-Brutalism Tape)
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, rw, rh);
      ctx.clip();
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = Math.max(2, W * 0.003);
      const step = Math.max(10, Math.round(W * 0.014));
      for (let d = -rh; d < rw + rh; d += step) {
        ctx.beginPath();
        ctx.moveTo(x + d, y + rh);
        ctx.lineTo(x + d + rh, y);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.8, W * 0.0024);
      ctx.strokeRect(x, y, rw, rh);
    }
  } else if (item.t === 'note' && forExport) {
    // رسم الملاحظة النصية كمربع واضح عند التصدير إلى PDF
    const noteSc = Math.max(0.75, Math.min(1.6, Number(item.s) || 1));
    const fs = Math.max(12, Math.round(W * 0.017 * noteSc));
    const pad = Math.round(fs * 0.55);
    const maxW = Math.min(W * 0.36, 320);
    ctx.font = `700 ${fs}px Cairo, Tahoma, sans-serif`;
    const paragraphs = String(item.text || '').split(/\r?\n/);
    const lines = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); continue; }
      let cur = '';
      for (const w of words) {
        const test = cur ? cur + ' ' + w : w;
        if (ctx.measureText(test).width > maxW - pad * 2 && cur) {
          lines.push(cur);
          cur = w;
        } else cur = test;
      }
      if (cur) lines.push(cur);
    }
    if (!lines.length) lines.push('');
    const maxExportLines = 16;
    const showLines = lines.slice(0, maxExportLines);
    if (lines.length > maxExportLines) showLines[maxExportLines - 1] = showLines[maxExportLines - 1].slice(0, -1) + '…';
    const lh = Math.round(fs * 1.45);
    const boxW = Math.min(maxW, Math.max(90, Math.max(...showLines.map(ln => ctx.measureText(ln).width)) + pad * 2));
    const boxH = showLines.length * lh + pad * 2;
    let bx = item.x * W;
    let by = item.y * H;
    if (bx + boxW > W - 8) bx = Math.max(8, W - boxW - 8);
    if (by + boxH > H - 8) by = Math.max(8, H - boxH - 8);
    // ظل صلب Neo-Brutalism
    ctx.fillStyle = '#000000';
    ctx.fillRect(bx + 4, by + 4, boxW, boxH);
    ctx.fillStyle = item.c || '#FFDE00';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.lineWidth = Math.max(2, W * 0.0028);
    ctx.strokeStyle = '#000000';
    ctx.strokeRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#000000';
    const isAr = /[\u0600-\u06FF]/.test(item.text || '');
    ctx.textAlign = isAr ? 'right' : 'left';
    ctx.textBaseline = 'top';
    const tx = isAr ? (bx + boxW - pad) : (bx + pad);
    showLines.forEach((ln, idx2) => ctx.fillText(ln, tx, by + pad + idx2 * lh));
  }
  ctx.restore();
}

function buildPdfFromJpegs(pagesData) {
  const enc = new TextEncoder();
  const chunks = [];
  let pos = 0;
  const pushStr = s => { const b = enc.encode(s); chunks.push(b); pos += b.length; };
  const pushBytes = b => { chunks.push(b); pos += b.length; };

  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const n = pagesData.length;
  const totalObjs = 2 + n * 3;
  const offsets = new Array(totalObjs + 1).fill(0);

  offsets[1] = pos;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const kids = [];
  for (let i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
  offsets[2] = pos;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kids.join(' ')} ] /Count ${n} >>\nendobj\n`);

  for (let i = 0; i < n; i++) {
    const pg = pagesData[i];
    const pId = 3 + i * 3;
    const imId = 4 + i * 3;
    const cId = 5 + i * 3;
    const ptW = Number(pg.ptW.toFixed(2));
    const ptH = Number(pg.ptH.toFixed(2));

    offsets[pId] = pos;
    pushStr(
      `${pId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] ` +
      `/Resources << /XObject << /Im0 ${imId} 0 R >> >> /Contents ${cId} 0 R >>\nendobj\n`
    );

    offsets[imId] = pos;
    pushStr(
      `${imId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.pxW} /Height ${pg.pxH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`
    );
    pushBytes(pg.jpeg);
    pushStr('\nendstream\nendobj\n');

    const content = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n`;
    offsets[cId] = pos;
    pushStr(`${cId} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
  }

  const xrefPos = pos;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let j = 1; j <= totalObjs; j++) {
    pushStr(String(offsets[j]).padStart(10, '0') + ' 00000 n \n');
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

function openPdfViewer(l, blob, opts = {}) {
  const id = l.id;
  const s = subjectById(l.subjectId);
  const pages = [];
  let pdfDoc = null, loadingTask = null, io = null, ro = null;
  let closed = false, numPages = 0, scale = 1, fitMode = true, generation = 0;
  let baseW = 612, baseH = 792;
  let curPage = opts.gotoPage ? Math.max(1, Number(opts.gotoPage) || 1) : Math.max(1, Number(l.lastPage) || 1);
  let userRot = ((Math.round((Number(l.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
  let dirtyRot = false;
  let openedStamped = false, thumbCaptured = false;
  let nbOpen = false, nbPreview = false, nbData = { lectureId: id, markdown: '', snapshots: [] }, nbSaveTimer = null;
  let autoCropOn = false;
  let voiceList = [], voiceUrls = new Map(), voiceRec = null, voiceStream = null, voiceChunks = [], voiceRecStart = 0, voiceRecTimer = null, voiceRecPage = 1;
  let cropOverlayEl = null;
  const openTs = Date.now();
  const pageViewport = (pg, sc) => pg.getViewport({ scale: sc, rotation: ((pg.rotate || 0) + userRot) % 360 });
  let saveTimer = null, rafPending = false, resizeTimer = null, lastWheel = 0, pinch = null, lastClientW = 0;

  // حالة أدوات التحديد والتلوين والملاحظات والإشارات المرجعية والبحث
  const annotations = sanitizeAnnotations(l.annotations);
  const bookmarks = new Set(sanitizeBookmarks(l.bookmarks));
  let dirtyBm = false;
  const pageTextCache = new Map(); // pageNum -> { items: [{ str, norm, map, transform, width, height, dir, fontName }] }
  let searchOpen = false, searchQuery = '', searchMatches = [], searchIdx = -1, searchSeq = 0, searchTimer = null;
  let drawerOpen = false, drawerTab = 'notes';
  const isMobViewer = () => window.matchMedia('(max-width:700px)').matches;
  const isTouchDev = () => isMobViewer() || window.matchMedia('(pointer:coarse)').matches;
  let mobAnnTrayOpen = false, mobImmersive = false, mobSheetMode = null; // null | 'more' | 'jump'
  let scrollIdleTimer = null, isScrolling = false, singleTapTimer = null, lastTap = null, tapState = null;
  // حالة شرائط الإخفاء ووضع الاختبار الذاتي (Active Recall + تكرار متباعد دائم)
  const revealedTapes = new Set();
  const srsMapInit = getLectureTapeSrs(id);
  const masteredTapes = new Set();
  const srsNowInit = Date.now();
  for (const arr of Object.values(annotations)) {
    if (!Array.isArray(arr)) continue;
    for (const it of arr) {
      if (it && it.t === 'tape' && srsMapInit[it.id] && Number(srsMapInit[it.id].nextReviewAt) > srsNowInit) {
        masteredTapes.add(it.id);
      }
    }
  }
  let recallMode = false;
  let recallFocusId = null;
  let tapeTap = null;
  let shownFirstTapeHint = false;
  // حالة مؤقت المذاكرة (Pomodoro) داخل العارض
  let pomoVisible = false, pomoRunning = false, pomoPhase = 'focus', pomoPreset = 25, pomoSec = 25 * 60, pomoTimer = null;
  let pomoFocusStartSec = 25 * 60;
  const measureCtx = document.createElement('canvas').getContext('2d');
  let tool = 'pan'; // pan | hl | tape | pen | line | rect | note | eraser
  let annColor = prefGet('pdf-ann-color') || ANN_COLORS[0].hex;
  if (!ANN_COLORS.some(x => x.hex.toUpperCase() === annColor.toUpperCase())) annColor = ANN_COLORS[0].hex;
  let sizeIdx = Math.max(0, Math.min(ANN_SIZES.length - 1, parseInt(prefGet('pdf-ann-size') || '1', 10) || 1));
  let dirtyAnn = false;
  let dialogOpen = false;
  let exportCancelled = false;
  const undoStack = [];
  const redoStack = [];
  let activeDraw = null;
  const activePointers = new Set();

  const m = openModal({
    cls: 'modal-viewer', overlayCls: 'viewer-overlay', onClose: cleanup,
    html: `
      <div class="modal-head viewer-head" data-pat="${patternForColor(s ? s.color : '#FFDE00')}" style="--c:${safeColor(s ? s.color : '#FFDE00')}">
        <button class="btn btn-sm" data-close aria-label="إغلاق العارض" title="خروج">${ic('arrow-right')}<span class="vlbl"> خروج</span></button>
        <h2 title="${esc(l.name)}">${esc(l.name)}${l.tag ? ` <span class="badge mono">${esc(l.tag)}</span>` : ''}</h2>
        <span class="v5-chip is-mint mono desk-only-vbtn" id="v5SaveStatus" hidden>✔ محفوظ</span>
        <div class="v5-pg-capsule desk-only-vbtn" role="group" aria-label="التنقل بين الصفحات">
          <button type="button" data-v="prev" aria-label="الصفحة السابقة" title="الصفحة السابقة" disabled>${ic('chevron-right')}</button>
          <input id="pgInput" inputmode="numeric" pattern="[0-9]*" value="${curPage}" aria-label="رقم الصفحة" autocomplete="off">
          <span style="color:var(--muted)">/</span>
          <span class="mono" id="pgTotal">…</span>
          <button type="button" data-v="next" aria-label="الصفحة التالية" title="الصفحة التالية" disabled>${ic('chevron-left')}</button>
        </div>
        <div class="vacts">
          <button class="btn btn-sm desk-only-vbtn" data-v="split-nb" id="pdfNbBtn" aria-label="دفتر الملاحظات بشاشة مقسومة" title="دفتر الملاحظات المربوط بالصفحات (شاشة مقسومة)" aria-pressed="false">${ic('notebook-pen')}<span class="vlbl"> الدفتر</span></button>
          <button class="btn btn-sm desk-only-vbtn" data-v="index" id="pdfIndexBtn" aria-label="فهرس الملاحظات والإشارات" title="فهرس الملاحظات والصفحات والصوتيات" aria-pressed="false">${ic('layers')}<span class="vlbl"> الفهرس</span><span class="mono idx-cnt" id="pdfIdxCnt" hidden>0</span></button>
          <button class="btn btn-sm desk-only-vbtn" data-v="view-pop" id="pdfViewPopBtn" aria-label="إعدادات العرض والورق" title="أوضاع ورق القراءة والتكبير والخيارات" aria-expanded="false">${ic('sliders-horizontal')}<span class="vlbl"> العرض</span></button>
          <button class="btn btn-sm btn-icon mob-only-btn" data-v="search" id="pdfSearchBtn" aria-label="بحث داخل المحاضرة" title="بحث داخل المحاضرة (Ctrl+F)" aria-pressed="false">${ic('search')}</button>
          <button class="btn btn-sm btn-icon mob-only-btn" data-mob="more" id="pdfMoreBtn" aria-label="خيارات إضافية" title="خيارات المحاضرة"><svg class="ic" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><circle cx="12" cy="5" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="19" r="2.2"/></svg></button>
        </div>
      </div>
      <div class="v5-pdf-prog" aria-hidden="true"><i id="pdfReadProg"></i></div>
      <div class="v5-view-pop" id="pdfViewPop" hidden role="region" aria-label="إعدادات عرض المحاضرة">
        <div style="font-size:.78rem;font-weight:900">وضع ورق القراءة (لمسة واحدة):</div>
        <div class="v5-paper-grid">
          <button type="button" class="v5-paper-card" data-set-paper="light" style="background:#FFFFFF;color:#141414">أبيض نقي</button>
          <button type="button" class="v5-paper-card" data-set-paper="sepia" style="background:#F4ECD8;color:#141414">ورق دافئ</button>
          <button type="button" class="v5-paper-card" data-set-paper="slate" style="background:#DFE3EA;color:#141414">رمادي مريح</button>
          <button type="button" class="v5-paper-card" data-set-paper="dark" style="background:#1C1924;color:#F3F1F8">ليلي عميق</button>
        </div>
        <div style="height:1.5px;background:var(--border-soft)"></div>
        <div class="v5-pop-row" style="justify-content:space-between">
          <div style="display:flex;align-items:center;gap:.3rem">
            <button class="btn btn-sm btn-icon" data-v="zout" aria-label="تصغير" title="تصغير (-)">${ic('zoom-out')}</button>
            <span class="badge mono zoomlbl" id="zoomLbl" aria-live="polite">100%</span>
            <button class="btn btn-sm btn-icon" data-v="zin" aria-label="تكبير" title="تكبير (+)">${ic('zoom-in')}</button>
          </div>
          <button class="btn btn-sm btn-yellow" data-v="fit" aria-label="ملاءمة العرض" title="ملاءمة العرض (0)">${ic('move-horizontal')} ملاءمة</button>
        </div>
        <div class="v5-pop-grid">
          <button class="btn btn-sm" data-v="autocrop" id="pdfCropMarginBtn" aria-pressed="false">${ic('crop')} قص الهامش</button>
          <button class="btn btn-sm" data-v="rotate" id="pdfRotBtn">${ic('rotate-cw')} تدوير 90°</button>
          <button class="btn btn-sm" data-v="pomodoro" id="pdfPomoBtn" aria-pressed="false">${ic('timer')} بومودورو</button>
          <button class="btn btn-sm" data-v="bookmark" id="pdfBmBtn" aria-pressed="false">${ic('bookmark')} إشارة</button>
          <button class="btn btn-sm" data-v="search">${ic('search')} بحث بالملف</button>
          <button class="btn btn-sm btn-blue" data-v="dl">${ic('download')} تحميل</button>
        </div>
        <div style="display:flex;gap:.35rem">
          <button class="btn btn-sm grow" data-v="tab">${ic('external-link')} تبويب جديد</button>
          <button class="btn btn-sm btn-icon" data-v="night-pdf" id="pdfNightBtn" aria-label="تبديل الورق السريع" aria-pressed="false" hidden>${ic('contrast')}</button>
        </div>
      </div>
      <div class="pdfbar is-pan" id="pdfBar">
        <div class="v5-ctx-bar" id="v5CtxBar" role="toolbar" aria-label="خيارات أداة التحديد">
          <div class="ann-colors" role="radiogroup" aria-label="لون التحديد">
            ${ANN_COLORS.map(c => `<button type="button" class="ann-col ${c.hex.toUpperCase() === annColor.toUpperCase() ? 'on' : ''}" role="radio" aria-checked="${c.hex.toUpperCase() === annColor.toUpperCase() ? 'true' : 'false'}" data-ann-color="${c.hex}" style="--ac:${c.hex}" aria-label="${c.name}" title="${c.name}"></button>`).join('')}
          </div>
          <button class="ann-btn" data-v="ann-size" id="annSizeBtn" aria-label="سُمك الخط" title="تغيير سُمك الخط"><span class="ann-sz-dot" id="annSzDot"></span></button>
          <span class="ann-sep" aria-hidden="true"></span>
          <button class="ann-btn" data-v="undo" id="annUndoBtn" aria-label="تراجع" title="تراجع (Ctrl+Z)" disabled>${ic('undo-2')}</button>
          <button class="ann-btn" data-v="redo" id="annRedoBtn" aria-label="إعادة" title="إعادة (Ctrl+Y)" disabled>${ic('redo-2')}</button>
          <button class="ann-btn" data-v="clear-page" id="annClearBtn" aria-label="مسح تعديلات الصفحة الحالية" title="مسح تعديلات هذه الصفحة">${ic('trash-2')}</button>
          <button class="ann-btn ann-save" data-v="save-ann" id="annSaveBtn" aria-label="حفظ التعديلات" title="حفظ التعديلات (Ctrl+S)">${ic('save')}</button>
        </div>
        <div class="v5-hw-dock annbar" role="toolbar" aria-label="أدوات القراءة والتحديد">
          <button class="ann-btn on" data-tool="pan" aria-label="وضع القراءة ونسخ النص" title="وضع القراءة ونسخ النص">${ic('hand')}<span>قراءة</span></button>
          <button class="ann-btn" data-tool="hl" aria-label="قلم تظليل (هايلايتر)" title="تظليل (هايلايتر) — اضغط Shift لخط مستقيم">${ic('highlighter')}<span>تظليل</span></button>
          <button class="ann-btn" data-tool="tape" aria-label="شريط إخفاء للحفظ والاختبار الذاتي" title="شريط إخفاء للحفظ والاختبار الذاتي">${TAPE_ICON_SVG}<span>إخفاء</span></button>
          <button class="ann-btn" data-tool="note" aria-label="إضافة ملاحظة نصية" title="إضافة ملاحظة نصية">${ic('sticky-note')}<span>ملاحظة</span></button>
          <button class="ann-btn" data-tool="crop" aria-label="قص لقطة من السلايد" title="قص لقطة من السلايد للدفتر أو بطاقة استذكار">${ic('scissors')}<span>قص</span></button>
          <button class="ann-btn" data-tool="pen" aria-label="قلم كتابة ورسم حر" title="قلم حر">${ic('pencil')}</button>
          <button class="ann-btn" data-tool="line" aria-label="تسطير بخط مستقيم" title="تسطير / خط مستقيم">${ic('underline')}</button>
          <button class="ann-btn" data-tool="rect" aria-label="تحديد مربع" title="تحديد مربع">${ic('square')}</button>
          <button class="ann-btn" data-tool="eraser" aria-label="ممحاة" title="ممحاة">${ic('eraser')}</button>
          <button class="ann-btn ann-recall" data-v="recall" id="annRecallBtn" aria-label="وضع الاختبار الذاتي لشرائط الحفظ" title="وضع الاختبار الذاتي (Active Recall)" aria-pressed="false" hidden>${RECALL_ICON_SVG}<span class="rc-cnt" id="annRecallCnt">0</span></button>
        </div>
      </div>
      <div class="pdf-searchbar" id="pdfSearchBar" hidden role="search" aria-label="بحث داخل المحاضرة">
        <input type="search" class="input" id="pdfFindInput" dir="auto" placeholder="ابحث عن كلمة أو مصطلح داخل المحاضرة…" autocomplete="off" aria-label="كلمة البحث داخل المحاضرة">
        <span class="badge mono find-cnt" id="pdfFindCnt">0/0</span>
        <button class="btn btn-sm btn-icon" data-v="find-prev" id="pdfFindPrev" aria-label="النتيجة السابقة" title="السابق (Shift+Enter)" disabled>${ic('chevron-up')}</button>
        <button class="btn btn-sm btn-icon" data-v="find-next" id="pdfFindNext" aria-label="النتيجة التالية" title="التالي (Enter)" disabled>${ic('chevron-down')}</button>
        <button class="btn btn-sm btn-icon" data-v="search-close" aria-label="إغلاق البحث" title="إغلاق البحث (Esc)">${ic('x')}</button>
      </div>
      <div class="pdf-wrap" id="pdfWrap">
        <div class="pdf-scroll" tabindex="0" aria-label="صفحات المحاضرة"><div class="pdf-pages"></div></div>
        <aside class="pdf-notebook" id="pdfNotebook" hidden aria-label="دفتر ملاحظات المحاضرة"></aside>
        <button type="button" class="mob-page-pill" id="pdfMobPagePill" data-mob="jump" aria-label="رقم الصفحة — اضغط للانتقال السريع" title="اضغط للانتقال لأي صفحة"><span class="bm-star" id="mobPillStar" hidden>★</span><span class="mono" id="mobPillTxt">${curPage}/…</span></button>
        <button type="button" class="mob-recall-pill" id="pdfMobRecallPill" data-v="recall" aria-label="بدء اختبار الحفظ لشرائط الإخفاء" hidden>${RECALL_ICON_SVG}<span>اختبار</span><span class="mono" id="mobRecallCnt">0</span></button>
        <div class="recall-bar" id="pdfRecallBar" hidden role="region" aria-label="شريط الاختبار الذاتي للحفظ"></div>
        <div class="pomo-pill" id="pdfPomoPill" hidden role="region" aria-label="مؤقت المذاكرة"></div>
        <aside class="pdf-drawer" id="pdfDrawer" hidden aria-label="فهرس الملاحظات والإشارات المرجعية"></aside>
        <div class="ann-paper-layer" id="annPaperLayer" hidden></div>
        <div class="pdf-msg"></div>
      </div>
      <nav class="mob-dock" id="pdfMobDock" aria-label="أدوات القراءة للموبايل">
        <button type="button" class="mob-dock-btn on" id="mobBtnPan" data-mob="pan" aria-label="وضع القراءة">${ic('hand')}<span>قراءة</span></button>
        <button type="button" class="mob-dock-btn" id="mobBtnAnn" data-mob="ann" aria-label="أدوات التأشير والتلوين">${ic('highlighter')}<span>تأشير</span><i class="mob-dot" id="mobAnnDot" style="--dot-c:${esc(annColor)}" aria-hidden="true"></i></button>
        <button type="button" class="mob-dock-btn" id="mobBtnNote" data-mob="note" aria-label="إضافة ملاحظة">${ic('sticky-note')}<span>ملاحظة</span></button>
        <button type="button" class="mob-dock-btn" id="mobBtnIdx" data-mob="index" aria-label="فهرس الملاحظات والإشارات">${ic('layers')}<span>الفهرس</span><span class="mono mob-cnt" id="mobIdxCnt" hidden>0</span></button>
        <button type="button" class="mob-dock-btn" id="mobBtnNight" data-mob="night" aria-label="الوضع الليلي للصفحة">${ic('contrast')}<span>ليلي</span></button>
      </nav>
      <div class="mob-sheet-bg" id="pdfMobSheet" hidden>
        <div class="mob-sheet" id="pdfMobSheetCard" role="dialog" aria-modal="true" aria-label="خيارات المحاضرة"></div>
      </div>`
  });
  current.isViewer = true;
  current.handleEscape = () => {
    if (mobSheetMode) {
      closeMobSheet();
      return true;
    }
    if (pdfViewPop && !pdfViewPop.hidden) {
      toggleViewPop(false);
      return true;
    }
    if (dialogOpen) {
      exportCancelled = true;
      hideMsg();
      return true;
    }
    if (adjustNote) {
      cancelAdjustNote();
      return true;
    }
    if (openPaper) {
      closeNotePaper();
      return true;
    }
    if (drawerOpen) {
      toggleDrawer(false);
      return true;
    }
    if (searchOpen) {
      toggleSearch(false);
      return true;
    }
    if (recallMode) {
      setRecallMode(false);
      return true;
    }
    if (mobAnnTrayOpen) {
      setMobAnnTray(false);
      return true;
    }
    if (tool !== 'pan') {
      setTool('pan');
      return true;
    }
    return false;
  };
  document.body.classList.add('viewer-open');
  try { history.pushState({ viewer: 1 }, ''); viewerHist = true; } catch (e) { viewerHist = false; }

  const pdfWrap = m.querySelector('#pdfWrap');
  const pdfBar = m.querySelector('#pdfBar');
  const v5CtxBar = m.querySelector('#v5CtxBar');
  const v5SaveStatus = m.querySelector('#v5SaveStatus');
  const pdfViewPop = m.querySelector('#pdfViewPop');
  const pdfViewPopBtn = m.querySelector('#pdfViewPopBtn');
  const pdfReadProg = m.querySelector('#pdfReadProg');
  const pdfNotebook = m.querySelector('#pdfNotebook');
  function toggleViewPop(force) {
    if (!pdfViewPop) return;
    const open = typeof force === 'boolean' ? force : pdfViewPop.hidden;
    pdfViewPop.hidden = !open;
    if (pdfViewPopBtn) {
      pdfViewPopBtn.classList.toggle('btn-accent', open);
      pdfViewPopBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  }
  const pdfNbBtn = m.querySelector('#pdfNbBtn');
  const pdfCropMarginBtn = m.querySelector('#pdfCropMarginBtn');
  const scrollEl = m.querySelector('.pdf-scroll');
  const pagesEl = m.querySelector('.pdf-pages');
  const paperLayer = m.querySelector('#annPaperLayer');
  const msgEl = m.querySelector('.pdf-msg');
  let openPaper = null; // { pageNum, noteId }
  let adjustNote = null; // { pageNum, noteId, origX, origY, origS, curX, curY, curS }
  let pinAction = null; // { mode: 'drag'|'resize'|'tap', p, pinEl, note, pointerId, ... }
  const pgInput = m.querySelector('#pgInput');
  const pgTotal = m.querySelector('#pgTotal');
  const zoomLbl = m.querySelector('#zoomLbl');
  const prevBtn = m.querySelector('[data-v="prev"]');
  const nextBtn = m.querySelector('[data-v="next"]');
  const pdfNightBtn = m.querySelector('#pdfNightBtn');
  const pdfRotBtn = m.querySelector('#pdfRotBtn');
  const pdfPomoBtn = m.querySelector('#pdfPomoBtn');
  const pdfPomoPill = m.querySelector('#pdfPomoPill');
  const annSizeBtn = m.querySelector('#annSizeBtn');
  const annSzDot = m.querySelector('#annSzDot');
  const annUndoBtn = m.querySelector('#annUndoBtn');
  const annRedoBtn = m.querySelector('#annRedoBtn');
  const annSaveBtn = m.querySelector('#annSaveBtn');
  const pdfSearchBtn = m.querySelector('#pdfSearchBtn');
  const pdfSearchBar = m.querySelector('#pdfSearchBar');
  const pdfFindInput = m.querySelector('#pdfFindInput');
  const pdfFindCnt = m.querySelector('#pdfFindCnt');
  const pdfFindPrev = m.querySelector('#pdfFindPrev');
  const pdfFindNext = m.querySelector('#pdfFindNext');
  const pdfBmBtn = m.querySelector('#pdfBmBtn');
  const pdfIndexBtn = m.querySelector('#pdfIndexBtn');
  const pdfIdxCnt = m.querySelector('#pdfIdxCnt');
  const pdfDrawer = m.querySelector('#pdfDrawer');
  const mobPillStar = m.querySelector('#mobPillStar');
  const mobPillTxt = m.querySelector('#mobPillTxt');
  const mobBtnPan = m.querySelector('#mobBtnPan');
  const mobBtnAnn = m.querySelector('#mobBtnAnn');
  const mobAnnDot = m.querySelector('#mobAnnDot');
  const mobBtnNote = m.querySelector('#mobBtnNote');
  const mobBtnIdx = m.querySelector('#mobBtnIdx');
  const mobIdxCnt = m.querySelector('#mobIdxCnt');
  const mobBtnNight = m.querySelector('#mobBtnNight');
  const pdfMobSheet = m.querySelector('#pdfMobSheet');
  const pdfMobSheetCard = m.querySelector('#pdfMobSheetCard');
  const annRecallBtn = m.querySelector('#annRecallBtn');
  const annRecallCnt = m.querySelector('#annRecallCnt');
  const pdfMobRecallPill = m.querySelector('#pdfMobRecallPill');
  const mobRecallCnt = m.querySelector('#mobRecallCnt');
  const pdfRecallBar = m.querySelector('#pdfRecallBar');

  function setImmersive(on) {
    const canImmersive = isMobViewer() && tool === 'pan' && !recallMode && !mobAnnTrayOpen && !drawerOpen && !searchOpen && !mobSheetMode && !openPaper && !adjustNote && !dialogOpen;
    mobImmersive = !!(on && canImmersive);
    m.classList.toggle('mob-immersive', mobImmersive);
  }

  function setMobAnnTray(open) {
    mobAnnTrayOpen = !!open;
    m.classList.toggle('mob-tray-open', mobAnnTrayOpen);
    if (mobAnnTrayOpen) setImmersive(false);
    syncMobDock();
  }

  function syncMobDock() {
    if (!mobBtnPan) return;
    const isDrawTool = tool === 'hl' || tool === 'tape' || tool === 'pen' || tool === 'line' || tool === 'rect' || tool === 'eraser';
    mobBtnPan.classList.toggle('on', tool === 'pan' && !mobAnnTrayOpen);
    mobBtnAnn.classList.toggle('on', mobAnnTrayOpen || isDrawTool);
    mobBtnNote.classList.toggle('on', tool === 'note');
    mobBtnIdx.classList.toggle('on', drawerOpen);
    if (mobAnnDot) {
      mobAnnDot.style.setProperty('--dot-c', annColor);
      mobAnnDot.classList.toggle('dirty', dirtyAnn);
    }
  }

  function syncMobPagePill() {
    if (mobPillTxt) mobPillTxt.textContent = `${curPage}/${numPages || '…'}`;
    if (mobPillStar) mobPillStar.hidden = !bookmarks.has(curPage);
  }

  function closeMobSheet() {
    mobSheetMode = null;
    pdfMobSheet.hidden = true;
    pdfMobSheetCard.innerHTML = '';
  }

  function renderMobSheet() {
    if (!mobSheetMode) return;
    if (mobSheetMode === 'more') {
      const bmOn = bookmarks.has(curPage);
      const pct = Math.round(scale * 100);
      pdfMobSheetCard.innerHTML = `
        <div class="mob-sheet-handle" aria-hidden="true"></div>
        <div class="mob-sheet-head">
          <span>خيارات المحاضرة</span>
          <button type="button" class="btn btn-sm btn-icon" data-sheet-act="close" aria-label="إغلاق">${ic('x')}</button>
        </div>
        <div class="mob-sheet-zoom">
          <button type="button" class="btn btn-sm btn-icon" data-sheet-act="zout" aria-label="تصغير">${ic('zoom-out')}</button>
          <span class="mono zoom-val" id="mobSheetZoomVal">${pct}%</span>
          <button type="button" class="btn btn-sm btn-icon" data-sheet-act="zin" aria-label="تكبير">${ic('zoom-in')}</button>
          <button type="button" class="btn btn-sm btn-yellow btn-fit" data-sheet-act="fit">${ic('move-horizontal')} ملاءمة العرض</button>
        </div>
        <div class="mob-sheet-list">
          ${getAllTapesList().length ? `<button type="button" class="mob-sheet-item is-mint" data-sheet-act="recall">${RECALL_ICON_SVG}<span>${recallMode ? 'إغلاق وضع الاختبار الذاتي' : `بدء اختبار الحفظ (${getAllTapesList().length} شريط)`}</span></button>` : ''}
          <button type="button" class="mob-sheet-item ${nbOpen ? 'is-on' : ''}" data-sheet-act="split-nb">
            ${ic('notebook-pen')}<span>${nbOpen ? 'إغلاق دفتر الملاحظات' : 'فتح دفتر الملاحظات واللقطات'}</span>
          </button>
          <button type="button" class="mob-sheet-item ${autoCropOn ? 'is-on' : ''}" data-sheet-act="autocrop">
            ${ic('crop')}<span>${autoCropOn ? 'إلغاء قص الهوامش' : 'قص الهوامش البيضاء تلقائياً'}</span>
          </button>
          <button type="button" class="mob-sheet-item" data-sheet-act="voice-tab">
            ${ic('mic')}<span>الملاحظات الصوتية الأوفلاين</span>
          </button>
          <button type="button" class="mob-sheet-item" data-sheet-act="rotate">
            ${ic('rotate-cw')}<span>تدوير الصفحات 90°${userRot ? ` (الحالي: ${userRot}°)` : ''}</span>
          </button>
          <button type="button" class="mob-sheet-item ${pomoRunning ? 'is-on' : ''}" data-sheet-act="pomodoro">
            ${ic('timer')}<span>${pomoRunning ? 'إظهار/إخفاء مؤقت المذاكرة' : 'تشغيل مؤقت المذاكرة (بومودورو)'}</span>
          </button>
          <button type="button" class="mob-sheet-item" data-sheet-act="notes-export">
            ${ic('file-text')}<span>تصدير ملخص الملاحظات والإشارات</span>
          </button>
          <button type="button" class="mob-sheet-item ${bmOn ? 'is-on' : ''}" data-sheet-act="bookmark">
            ${ic('bookmark')}<span>${bmOn ? `إزالة الإشارة المرجعية (ص ${curPage})` : `حفظ الصفحة ${curPage} في الإشارات المرجعية`}</span>
          </button>
          <button type="button" class="mob-sheet-item" data-sheet-act="to-jump">
            ${ic('book-open')}<span>الانتقال السريع إلى صفحة… (${curPage}/${numPages || '…'})</span>
          </button>
          ${(dirtyAnn || dirtyBm) ? `<button type="button" class="mob-sheet-item is-mint" data-sheet-act="save">${ic('save')}<span>حفظ التعديلات والملاحظات الآن</span></button>` : ''}
          <button type="button" class="mob-sheet-item is-blue" data-sheet-act="dl">
            ${ic('download')}<span>تحميل المحاضرة (PDF)</span>
          </button>
          <button type="button" class="mob-sheet-item" data-sheet-act="tab">
            ${ic('external-link')}<span>فتح الملف الأصلي بتبويب جديد</span>
          </button>
        </div>`;
      refreshIcons();
    } else if (mobSheetMode === 'jump') {
      const tot = Math.max(1, numPages || 1);
      pdfMobSheetCard.innerHTML = `
        <div class="mob-sheet-handle" aria-hidden="true"></div>
        <div class="mob-sheet-head">
          <span>الانتقال السريع بين الصفحات</span>
          <button type="button" class="btn btn-sm btn-icon" data-sheet-act="close" aria-label="إغلاق">${ic('x')}</button>
        </div>
        <form class="mob-jump-row" id="mobJumpForm" novalidate>
          <input type="number" class="input" id="mobJumpInput" min="1" max="${tot}" value="${curPage}" inputmode="numeric" aria-label="رقم الصفحة">
          <span class="badge mono">/ ${tot}</span>
          <button type="submit" class="btn btn-sm btn-yellow">انتقال</button>
        </form>
        <input type="range" class="mob-jump-range" id="mobJumpRange" min="1" max="${tot}" value="${curPage}" aria-label="شريط التنقل بين الصفحات">
        <div class="mob-jump-quick">
          <button type="button" class="btn btn-sm" data-jump-to="1" ${curPage <= 1 ? 'disabled' : ''}>الأولى</button>
          <button type="button" class="btn btn-sm" data-jump-to="${Math.max(1, curPage - 1)}" ${curPage <= 1 ? 'disabled' : ''}>السابقة</button>
          <button type="button" class="btn btn-sm" data-jump-to="${Math.min(tot, curPage + 1)}" ${curPage >= tot ? 'disabled' : ''}>التالية</button>
          <button type="button" class="btn btn-sm" data-jump-to="${tot}" ${curPage >= tot ? 'disabled' : ''}>الأخيرة</button>
        </div>`;
      refreshIcons();
      const jForm = pdfMobSheetCard.querySelector('#mobJumpForm');
      const jInp = pdfMobSheetCard.querySelector('#mobJumpInput');
      const jRng = pdfMobSheetCard.querySelector('#mobJumpRange');
      jRng.addEventListener('input', () => { jInp.value = jRng.value; });
      jRng.addEventListener('change', () => { goTo(parseInt(jRng.value, 10) || 1, 'auto'); closeMobSheet(); });
      jForm.addEventListener('submit', ev => {
        ev.preventDefault();
        goTo(parseInt(jInp.value, 10) || curPage, 'auto');
        closeMobSheet();
      });
    }
  }

  function openMobSheet(kind) {
    if (!numPages && kind === 'jump') return;
    setImmersive(false);
    if (mobAnnTrayOpen) setMobAnnTray(false);
    if (drawerOpen) toggleDrawer(false);
    mobSheetMode = kind;
    pdfMobSheet.hidden = false;
    renderMobSheet();
  }

  pdfMobSheet.addEventListener('click', e => {
    if (e.target === pdfMobSheet) { closeMobSheet(); return; }
    const jt = e.target.closest('[data-jump-to]');
    if (jt) { goTo(parseInt(jt.dataset.jumpTo, 10) || 1, 'smooth'); closeMobSheet(); return; }
    const act = e.target.closest('[data-sheet-act]');
    if (!act) return;
    switch (act.dataset.sheetAct) {
      case 'close': closeMobSheet(); break;
      case 'zin': zoomBy(1.25); renderMobSheet(); break;
      case 'zout': zoomBy(0.8); renderMobSheet(); break;
      case 'fit': autoCropOn = false; if (pdfCropMarginBtn) pdfCropMarginBtn.classList.remove('btn-yellow'); fitWidth(); renderMobSheet(); break;
      case 'split-nb': closeMobSheet(); toggleNotebook(); break;
      case 'autocrop': closeMobSheet(); toggleAutoCropMargins(); break;
      case 'voice-tab': closeMobSheet(); drawerTab = 'voice'; toggleDrawer(true); break;
      case 'rotate': rotatePdf(); renderMobSheet(); break;
      case 'pomodoro': closeMobSheet(); togglePomodoro(); break;
      case 'notes-export': closeMobSheet(); openNotesExportModal(s, [{ ...l, annotations: sanitizeAnnotations(annotations), bookmarks: Array.from(bookmarks) }]); break;
      case 'recall': closeMobSheet(); setRecallMode(!recallMode); break;
      case 'bookmark': toggleBookmarkPage(curPage); renderMobSheet(); break;
      case 'to-jump': mobSheetMode = 'jump'; renderMobSheet(); break;
      case 'save': flush(true); closeMobSheet(); break;
      case 'dl': closeMobSheet(); openDownloadDialog(); break;
      case 'tab': closeMobSheet(); openTab(); break;
    }
  });

  function syncRotBtn() {
    if (!pdfRotBtn) return;
    pdfRotBtn.classList.toggle('btn-yellow', userRot !== 0);
    const lbl = userRot ? `تدوير الصفحات 90° (الحالي: ${userRot}°)` : 'تدوير الصفحات 90°';
    pdfRotBtn.title = lbl + ' (R)';
    pdfRotBtn.setAttribute('aria-label', lbl);
  }
  syncRotBtn();

  function rotatePdf() {
    if (!numPages) return;
    userRot = (userRot + 90) % 360;
    dirtyRot = true;
    const tmp = baseW; baseW = baseH; baseH = tmp;
    pages.forEach(p => {
      if (p.bw && p.bh) { const t = p.bw; p.bw = p.bh; p.bh = t; }
    });
    syncRotBtn();
    if (fitMode) {
      scale = fitScale();
      layoutAll();
    } else {
      layoutAll();
    }
    schedulePersist();
    toast(userRot ? `تم تدوير الصفحات إلى ${userRot}°` : 'عادت الصفحات للاتجاه الأصلي', 'info', 1800);
  }

  function playPomoChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ac.currentTime);
      osc.frequency.setValueAtTime(880, ac.currentTime + 0.16);
      gain.gain.setValueAtTime(0.08, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.55);
      osc.connect(gain); gain.connect(ac.destination);
      osc.start(); osc.stop(ac.currentTime + 0.56);
      setTimeout(() => { try { ac.close(); } catch (e) {} }, 700);
    } catch (e) {}
  }
  function fmtPomoTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }
  function stopPomoInterval() {
    if (pomoTimer) { clearInterval(pomoTimer); pomoTimer = null; }
  }
  function commitPartialPomoFocus() {
    if (pomoPhase !== 'focus') return;
    const elapsedSec = Math.max(0, pomoFocusStartSec - pomoSec);
    if (elapsedSec >= 60 && s) {
      const mins = Math.floor(elapsedSec / 60);
      addStudyMinutes(s.id, mins);
      pomoFocusStartSec = pomoSec;
    }
  }
  function renderPomoPill() {
    if (!pdfPomoPill) return;
    pdfPomoPill.hidden = !pomoVisible;
    if (pdfPomoBtn) {
      pdfPomoBtn.classList.toggle('btn-yellow', pomoVisible || pomoRunning);
      pdfPomoBtn.setAttribute('aria-pressed', (pomoVisible || pomoRunning) ? 'true' : 'false');
    }
    if (!pomoVisible) return;
    const isBreak = pomoPhase === 'break';
    pdfPomoPill.classList.toggle('is-break', isBreak);
    pdfPomoPill.innerHTML = `
      <span class="pomo-tag">${isBreak ? 'استراحة ☕' : 'تركيز 🎯'}</span>
      <span class="mono pomo-clock" id="pomoClock">${fmtPomoTime(pomoSec)}</span>
      <button type="button" class="pomo-btn" data-pomo="toggle" aria-label="${pomoRunning ? 'إيقاف مؤقت' : 'تشغيل'}">${ic(pomoRunning ? 'pause' : 'play')}</button>
      <button type="button" class="pomo-btn" data-pomo="preset" title="التبديل بين 25/5 و 50/10" aria-label="تغيير المدة">${pomoPreset}</button>
      <button type="button" class="pomo-btn" data-pomo="reset" aria-label="إعادة ضبط" title="إعادة ضبط">${ic('rotate-ccw')}</button>
      <button type="button" class="pomo-btn" data-pomo="hide" aria-label="إخفاء المؤقت" title="إخفاء">${ic('x')}</button>`;
    refreshIcons();
  }
  function startPomoTick() {
    stopPomoInterval();
    pomoRunning = true;
    pomoTimer = setInterval(() => {
      if (closed) { stopPomoInterval(); return; }
      pomoSec--;
      if (pomoSec <= 0) {
        playPomoChime();
        if (pomoPhase === 'focus') {
          if (s) addStudyMinutes(s.id, Math.max(1, Math.round(pomoFocusStartSec / 60)));
          pomoPhase = 'break';
          pomoSec = (pomoPreset === 50 ? 10 : 5) * 60;
          toast(`أحسنت! أتممت ${pomoPreset} دقيقة تركيز ✔ خذ استراحة قصيرة ☕`, 'success', 5000);
        } else {
          pomoPhase = 'focus';
          pomoSec = pomoPreset * 60;
          pomoFocusStartSec = pomoSec;
          toast('انتهت الاستراحة! لنعد للمذاكرة 💪', 'info', 4000);
        }
        renderPomoPill();
      } else {
        const clk = pdfPomoPill.querySelector('#pomoClock');
        if (clk) clk.textContent = fmtPomoTime(pomoSec);
      }
    }, 1000);
    renderPomoPill();
  }
  function togglePomodoro() {
    pomoVisible = !pomoVisible;
    if (pomoVisible && !pomoRunning && pomoSec === pomoPreset * 60) {
      startPomoTick();
      return;
    }
    renderPomoPill();
  }
  if (pdfPomoPill) {
    pdfPomoPill.addEventListener('click', e => {
      const b = e.target.closest('[data-pomo]');
      if (!b) return;
      switch (b.dataset.pomo) {
        case 'toggle':
          if (pomoRunning) { stopPomoInterval(); pomoRunning = false; renderPomoPill(); }
          else startPomoTick();
          break;
        case 'preset':
          commitPartialPomoFocus();
          stopPomoInterval();
          pomoRunning = false;
          pomoPreset = pomoPreset === 25 ? 50 : 25;
          pomoPhase = 'focus';
          pomoSec = pomoPreset * 60;
          pomoFocusStartSec = pomoSec;
          renderPomoPill();
          break;
        case 'reset':
          commitPartialPomoFocus();
          stopPomoInterval();
          pomoRunning = false;
          pomoSec = (pomoPhase === 'focus' ? pomoPreset : (pomoPreset === 50 ? 10 : 5)) * 60;
          if (pomoPhase === 'focus') pomoFocusStartSec = pomoSec;
          renderPomoPill();
          break;
        case 'hide':
          pomoVisible = false;
          renderPomoPill();
          break;
      }
    });
  }

  const PAPER_THEMES = [
    { id: 'light', label: 'أبيض نقي ☀️' },
    { id: 'sepia', label: 'ورق دافئ (Sepia) 📜' },
    { id: 'slate', label: 'رمادي مريح 🌫️' },
    { id: 'dark', label: 'ليلي عميق 🌙' }
  ];
  let paperTheme = prefGet('pdf-paper-theme-v1') || (prefGet('pdf-night-pages') === '1' ? 'dark' : 'light');
  if (!PAPER_THEMES.some(x => x.id === paperTheme)) paperTheme = 'light';

  function applyPdfPaperTheme(mode, notify) {
    paperTheme = mode;
    scrollEl.classList.remove('pdf-night', 'pdf-theme-sepia', 'pdf-theme-slate', 'pdf-theme-dark');
    if (mode === 'sepia') scrollEl.classList.add('pdf-theme-sepia');
    else if (mode === 'slate') scrollEl.classList.add('pdf-theme-slate');
    else if (mode === 'dark') scrollEl.classList.add('pdf-theme-dark');
    const isOn = mode !== 'light';
    if (pdfNightBtn) {
      pdfNightBtn.classList.toggle('btn-purple', isOn);
      pdfNightBtn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      const curObj = PAPER_THEMES.find(x => x.id === mode) || PAPER_THEMES[0];
      pdfNightBtn.title = `وضع الورق: ${curObj.label} (اضغط للتبديل)`;
    }
    if (mobBtnNight) {
      mobBtnNight.classList.toggle('night-on', isOn);
      mobBtnNight.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
    $$('[data-set-paper]', m).forEach(b => b.classList.toggle('on', b.dataset.setPaper === mode));
    if (notify) {
      const curObj = PAPER_THEMES.find(x => x.id === mode) || PAPER_THEMES[0];
      toast(`وضع القراءة: ${curObj.label}`, 'info', 1800);
    }
  }
  function cyclePdfPaperTheme() {
    const idx = PAPER_THEMES.findIndex(x => x.id === paperTheme);
    const next = PAPER_THEMES[(idx + 1) % PAPER_THEMES.length].id;
    prefSet('pdf-paper-theme-v1', next);
    prefSet('pdf-night-pages', next === 'dark' ? '1' : '0');
    applyPdfPaperTheme(next, true);
  }
  applyPdfPaperTheme(paperTheme, false);

  function toggleAutoCropMargins() {
    if (!numPages) return;
    if (autoCropOn) {
      autoCropOn = false;
      if (pdfCropMarginBtn) { pdfCropMarginBtn.classList.remove('btn-yellow'); pdfCropMarginBtn.setAttribute('aria-pressed', 'false'); }
      fitWidth();
      toast('تمت استعادة عرض الصفحة الكامل.', 'info', 1600);
      return;
    }
    const p = pages[curPage - 1] || pages.find(x => x.rendered && x.canvas);
    if (!p || !p.canvas) { toast('انتظر تحميل الصفحة ثم أعد المحاولة.', 'info', 1800); return; }
    try {
      const sw = 180;
      const sh = Math.max(40, Math.round((p.canvas.height / Math.max(1, p.canvas.width)) * sw));
      const c = document.createElement('canvas');
      c.width = sw; c.height = sh;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(p.canvas, 0, 0, sw, sh);
      const data = ctx.getImageData(0, 0, sw, sh).data;
      let minX = sw, maxX = 0;
      for (let y = 0; y < sh; y += 2) {
        for (let x = 0; x < sw; x++) {
          const i = (y * sw + x) * 4;
          if (data[i] < 242 || data[i + 1] < 242 || data[i + 2] < 242) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      c.width = 0; c.height = 0;
      const contentW = maxX > minX ? (maxX - minX) / sw : 0.92;
      if (contentW >= 0.91) {
        toast('الهوامش في هذه الصفحة صغيرة بالفعل.', 'info', 2000);
        return;
      }
      const boost = clamp(0.95 / Math.max(0.42, contentW), 1.08, 1.65);
      autoCropOn = true;
      if (pdfCropMarginBtn) { pdfCropMarginBtn.classList.add('btn-yellow'); pdfCropMarginBtn.setAttribute('aria-pressed', 'true'); }
      setScale(fitScale() * boost, undefined, undefined, true);
      setTimeout(() => {
        scrollEl.scrollLeft = Math.max(0, (scrollEl.scrollWidth - scrollEl.clientWidth) / 2);
      }, 60);
      toast(`تم قص الهوامش وتكبير المحتوى بنسبة ${Math.round((boost - 1) * 100)}% ✔`, 'success', 2200);
    } catch (e) {
      toast('تعذّر تحليل هوامش الصفحة.', 'warn', 2000);
    }
  }

  /* ----- دفتر الملاحظات بشاشة مقسومة + شرائح الصفحات [ص X] + اللقطات المقصوصة ----- */
  const nbSnapUrls = new Map();
  function renderNotebookPreviewHtml(md) {
    return esc(md || 'لا توجد ملاحظات مكتوبة بعد — بدّل إلى وضع التحرير ودوّن ملخصك!')
      .replace(/\[ص\s*(\d+)\]/g, (_, n) => `<button type="button" class="nb-page-chip" data-nb-jump="${n}">ص ${n}</button>`)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  }
  function renderNotebook() {
    if (!pdfNotebook || !nbOpen) return;
    const snaps = nbData.snapshots || [];
    const snapsHtml = snaps.length ? `
      <div style="font-size:.8rem;font-weight:900;color:var(--muted)">🖼️ لقطات مقصوصة من السلايدات (${snaps.length}):</div>
      <div class="nb-snaps">
        ${snaps.map(sn => {
          let u = nbSnapUrls.get(sn.id);
          if (!u && sn.blob) { u = URL.createObjectURL(sn.blob); nbSnapUrls.set(sn.id, u); }
          return `<div class="nb-snap-card">
            ${u ? `<img src="${u}" data-nb-jump="${sn.pageNum}" alt="لقطة صفحة ${sn.pageNum}" title="اضغط للانتقال إلى صفحة ${sn.pageNum}">` : ''}
            <div class="nb-snap-foot">
              <button type="button" class="nb-page-chip" data-nb-jump="${sn.pageNum}">ص ${sn.pageNum}</button>
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(sn.caption || 'لقطة سلايد')}</span>
              <button type="button" class="btn btn-sm btn-icon" data-nb-card="${esc(sn.id)}" title="تحويل لبطاقة استذكار" aria-label="تحويل لبطاقة">${ic('brain')}</button>
              <button type="button" class="btn btn-sm btn-icon btn-coral" data-nb-del="${esc(sn.id)}" title="حذف اللقطة" aria-label="حذف اللقطة">${ic('trash-2')}</button>
            </div>
          </div>`;
        }).join('')}
      </div>` : '';

    pdfNotebook.innerHTML = `
      <div class="nb-head">
        <h3>${ic('notebook-pen')} دفتر المحاضرة</h3>
        <div style="display:flex;gap:.3rem">
          <button type="button" class="btn btn-sm ${nbPreview ? 'btn-accent' : ''}" data-nb-act="toggle-prev">${nbPreview ? 'تحرير' : 'معاينة'}</button>
          <button type="button" class="btn btn-sm btn-icon" data-nb-act="close" aria-label="إغلاق الدفتر">${ic('x')}</button>
        </div>
      </div>
      <div class="nb-tools">
        <button type="button" class="btn btn-sm btn-yellow" data-nb-act="ins-pg">+ [ص ${curPage}]</button>
        <button type="button" class="btn btn-sm btn-mint" data-nb-act="crop-now">${ic('scissors')} قص لقطة</button>
        <button type="button" class="btn btn-sm" data-nb-act="save-now">${ic('save')} حفظ</button>
      </div>
      <div class="nb-body">
        ${nbPreview
          ? `<div class="nb-preview" dir="auto">${renderNotebookPreviewHtml(nbData.markdown)}</div>`
          : `<textarea class="nb-editor" id="nbEditor" dir="auto" placeholder="اكتب ملخصك هنا… استخدم [ص ${curPage}] لإدراج رابط حي يقفز مباشرة لهذه الصفحة!">${esc(nbData.markdown || '')}</textarea>`}
        ${snapsHtml}
      </div>`;
    refreshIcons();
    const ed = pdfNotebook.querySelector('#nbEditor');
    if (ed) {
      ed.addEventListener('input', () => {
        nbData.markdown = ed.value;
        clearTimeout(nbSaveTimer);
        nbSaveTimer = setTimeout(() => {
          if (window.StudyEngine) window.StudyEngine.saveNotebook(id, nbData.markdown, nbData.snapshots);
        }, 700);
      });
    }
  }
  async function toggleNotebook(force) {
    nbOpen = typeof force === 'boolean' ? force : !nbOpen;
    if (nbOpen && window.StudyEngine) {
      nbData = await window.StudyEngine.getNotebook(id);
    }
    if (pdfNotebook) pdfNotebook.hidden = !nbOpen;
    if (pdfWrap) pdfWrap.classList.toggle('is-split', nbOpen);
    if (pdfBar) pdfBar.classList.toggle('has-split', nbOpen);
    if (pdfNbBtn) {
      pdfNbBtn.classList.toggle('btn-yellow', nbOpen);
      pdfNbBtn.setAttribute('aria-pressed', nbOpen ? 'true' : 'false');
    }
    if (nbOpen) renderNotebook();
  }
  if (pdfNotebook) {
    pdfNotebook.addEventListener('click', async e => {
      const jmp = e.target.closest('[data-nb-jump]');
      if (jmp) { goTo(parseInt(jmp.dataset.nbJump, 10) || 1, 'smooth'); return; }
      const del = e.target.closest('[data-nb-del]');
      if (del && window.StudyEngine) {
        const sid = del.dataset.nbDel;
        await window.StudyEngine.deleteNotebookSnapshot(id, sid);
        nbData.snapshots = (nbData.snapshots || []).filter(x => x.id !== sid);
        renderNotebook();
        return;
      }
      const toCard = e.target.closest('[data-nb-card]');
      if (toCard) {
        const sn = (nbData.snapshots || []).find(x => x.id === toCard.dataset.nbCard);
        if (sn) openAddFlashcardModal(l.subjectId, id, sn.pageNum, sn.blob);
        return;
      }
      const act = e.target.closest('[data-nb-act]');
      if (!act) return;
      switch (act.dataset.nbAct) {
        case 'close': toggleNotebook(false); break;
        case 'toggle-prev': nbPreview = !nbPreview; renderNotebook(); break;
        case 'crop-now':
          setTool('crop');
          toast('اسحب مستطيلاً فوق أي مخطط أو معادلة في السلايد لقصّها ✂️', 'info', 3000);
          break;
        case 'ins-pg': {
          nbPreview = false;
          const tag = `[ص ${curPage}] `;
          const ed = pdfNotebook.querySelector('#nbEditor');
          if (ed) {
            const st = ed.selectionStart || ed.value.length;
            ed.value = ed.value.slice(0, st) + tag + ed.value.slice(st);
            nbData.markdown = ed.value;
            ed.focus();
            ed.setSelectionRange(st + tag.length, st + tag.length);
          } else {
            nbData.markdown = (nbData.markdown ? nbData.markdown + '\n' : '') + tag;
            renderNotebook();
          }
          if (window.StudyEngine) window.StudyEngine.saveNotebook(id, nbData.markdown, nbData.snapshots);
          break;
        }
        case 'save-now':
          if (window.StudyEngine) {
            await window.StudyEngine.saveNotebook(id, nbData.markdown, nbData.snapshots);
            toast('تم حفظ دفتر المحاضرة ✔', 'success', 1800);
          }
          break;
      }
    });
  }

  /* ----- الملاحظات الصوتية الأوفلاين (MediaRecorder + IndexedDB) ----- */
  async function loadVoiceList() {
    voiceList = window.StudyEngine ? await window.StudyEngine.getVoiceNotes(id) : [];
  }
  function stopVoiceRec(saveIt) {
    clearInterval(voiceRecTimer);
    voiceRecTimer = null;
    if (voiceRec && voiceRec.state !== 'inactive') {
      voiceRec._save = !!saveIt;
      try { voiceRec.stop(); } catch (e) {}
    } else if (voiceStream) {
      voiceStream.getTracks().forEach(t => t.stop());
      voiceStream = null;
    }
  }
  async function startVoiceRec() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast('المتصفح لا يدعم التسجيل الصوتي المباشر.', 'warn', 3500);
      return;
    }
    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunks = [];
      voiceRecPage = curPage;
      voiceRecStart = Date.now();
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
        : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '');
      voiceRec = mime ? new MediaRecorder(voiceStream, { mimeType: mime }) : new MediaRecorder(voiceStream);
      voiceRec._save = true;
      voiceRec.ondataavailable = ev => { if (ev.data && ev.data.size > 0) voiceChunks.push(ev.data); };
      voiceRec.onstop = async () => {
        if (voiceStream) { voiceStream.getTracks().forEach(t => t.stop()); voiceStream = null; }
        const shouldSave = voiceRec && voiceRec._save;
        const dur = Math.max(1, Math.round((Date.now() - voiceRecStart) / 1000));
        voiceRec = null;
        if (shouldSave && voiceChunks.length && window.StudyEngine) {
          const blobA = new Blob(voiceChunks, { type: mime || 'audio/webm' });
          await window.StudyEngine.saveVoiceNote({
            lectureId: id, pageNum: voiceRecPage,
            title: `تسجيل ص ${voiceRecPage}`, durationSec: dur, blob: blobA
          });
          await loadVoiceList();
          toast(`تم حفظ الملاحظة الصوتية لصفحة ${voiceRecPage} (${dur} ث) 🎙️`, 'success', 2600);
        }
        voiceChunks = [];
        if (drawerOpen) renderDrawer();
      };
      voiceRec.start();
      voiceRecTimer = setInterval(() => {
        const el = pdfDrawer && pdfDrawer.querySelector('#voiceRecSec');
        if (el) el.textContent = String(Math.max(1, Math.round((Date.now() - voiceRecStart) / 1000))) + ' ث';
      }, 500);
      renderDrawer();
    } catch (e) {
      toast('تعذّر الوصول إلى الميكروفون (تأكد من منح الإذن).', 'error', 3500);
    }
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ----- أدوات التحديد والتلوين: الحالة والواجهة ----- */
  function updateAnnToolbar() {
    $$('[data-tool]', m).forEach(b => {
      const on = b.dataset.tool === tool;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('[data-ann-color]', m).forEach(b => {
      const onCol = b.dataset.annColor.toUpperCase() === annColor.toUpperCase();
      b.classList.toggle('on', onCol);
      b.setAttribute('aria-checked', onCol ? 'true' : 'false');
    });
    const sz = ANN_SIZES[sizeIdx];
    annSzDot.style.width = sz.dot + 'px';
    annSzDot.style.height = sz.dot + 'px';
    annSizeBtn.title = `سُمك الخط: ${sz.label} (اضغط للتغيير)`;
    annUndoBtn.disabled = undoStack.length === 0;
    annRedoBtn.disabled = redoStack.length === 0;
    annSaveBtn.classList.toggle('dirty', dirtyAnn);
    annSaveBtn.classList.toggle('saved', !dirtyAnn && countLectureAnnotations(annotations) > 0);
    annSaveBtn.title = dirtyAnn ? 'توجد تعديلات غير محفوظة — اضغط للحفظ (Ctrl+S)' : 'تم حفظ التعديلات (Ctrl+S)';
    if (pdfBar) pdfBar.classList.toggle('is-pan', tool === 'pan');
    if (v5CtxBar) v5CtxBar.classList.toggle('has-dirty', dirtyAnn);
    if (v5SaveStatus) {
      const hasAnns = countLectureAnnotations(annotations) > 0 || dirtyAnn;
      v5SaveStatus.hidden = !hasAnns;
      v5SaveStatus.classList.toggle('is-coral', dirtyAnn);
      v5SaveStatus.classList.toggle('is-mint', !dirtyAnn);
      v5SaveStatus.textContent = dirtyAnn ? '● تعديل غير محفوظ' : '✔ محفوظ';
    }
    scrollEl.classList.toggle('ann-mode-draw', tool === 'hl' || tool === 'tape' || tool === 'pen' || tool === 'line' || tool === 'rect' || tool === 'crop');
    scrollEl.classList.toggle('ann-mode-eraser', tool === 'eraser');
    scrollEl.classList.toggle('ann-mode-note', tool === 'note');
    scrollEl.classList.toggle('ann-no-select', tool !== 'pan' || !!adjustNote);
    syncMobDock();
  }
  function setTool(nextTool) {
    if (adjustNote) cancelAdjustNote();
    if (nextTool !== 'pan' && recallMode) setRecallMode(false);
    tool = nextTool;
    activeDraw = null;
    if (tool !== 'pan') setImmersive(false);
    updateAnnToolbar();
  }
  updateAnnToolbar();

  function pageAnns(n) {
    return annotations[String(n)] || [];
  }
  function clonePageAnns(n) {
    return JSON.parse(JSON.stringify(pageAnns(n)));
  }
  function setPageAnns(n, arr) {
    const key = String(n);
    if (arr && arr.length) annotations[key] = arr;
    else delete annotations[key];
  }
  function commitPageChange(n, beforeArr, afterArr) {
    setPageAnns(n, afterArr);
    undoStack.push({ page: n, before: beforeArr, after: JSON.parse(JSON.stringify(afterArr)) });
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
    dirtyAnn = true;
    const p = pages[n - 1];
    if (p) { drawPageAnnotations(p); renderPageTapes(p); renderPageNotes(p); }
    updateAnnToolbar();
    updateIndexUI();
    schedulePersist();
  }
  function applyUndoRedoOp(op, nextList) {
    if (adjustNote) cancelAdjustNote();
    setPageAnns(op.page, JSON.parse(JSON.stringify(nextList)));
    dirtyAnn = true;
    const p = pages[op.page - 1];
    if (p) { drawPageAnnotations(p); renderPageTapes(p); renderPageNotes(p); }
    if (openPaper && openPaper.pageNum === op.page) {
      const updated = pageAnns(op.page).find(x => x.t === 'note' && x.id === openPaper.noteId);
      if (updated) openNotePaper(op.page, updated);
      else closeNotePaper();
    }
    if (op.page !== curPage) goTo(op.page, 'smooth');
    updateAnnToolbar();
    updateIndexUI();
    schedulePersist();
  }
  function doUndo() {
    if (!undoStack.length) return;
    const op = undoStack.pop();
    redoStack.push(op);
    applyUndoRedoOp(op, op.before);
  }
  function doRedo() {
    if (!redoStack.length) return;
    const op = redoStack.pop();
    undoStack.push(op);
    applyUndoRedoOp(op, op.after);
  }

  /* ----- الإشارات المرجعية وفهرس الملاحظات ----- */
  function getAllNotesList() {
    const out = [];
    for (let n = 1; n <= numPages; n++) {
      const list = pageAnns(n).filter(x => x.t === 'note');
      list.forEach((nt, idxN) => out.push({ page: n, num: idxN + 1, note: nt }));
    }
    return out;
  }

  function getAllTapesList() {
    const out = [];
    for (let n = 1; n <= numPages; n++) {
      const list = pageAnns(n).filter(x => x.t === 'tape');
      list.forEach((tp, idxT) => out.push({ page: n, num: idxT + 1, tape: tp }));
    }
    return out;
  }

  function refreshAllRenderedTapes() {
    for (const p of pages) {
      if (p.tapesEl || pageAnns(p.n).some(x => x.t === 'tape')) renderPageTapes(p);
    }
  }

  function renderPageTapes(p) {
    const tapes = pageAnns(p.n).filter(x => x.t === 'tape');
    if (!tapes.length) {
      if (p.tapesEl) p.tapesEl.innerHTML = '';
      return;
    }
    if (!p.tapesEl) {
      const d = document.createElement('div');
      d.className = 'ann-tapes';
      if (p.notesEl) p.el.insertBefore(d, p.notesEl);
      else p.el.appendChild(d);
      p.tapesEl = d;
    }
    const pageH = Math.max(1, (p.bh || baseH) * scale);
    p.tapesEl.innerHTML = tapes.map((tp, i) => {
      const x = Math.min(tp.x1, tp.x2);
      const y = Math.min(tp.y1, tp.y2);
      const w = Math.abs(tp.x2 - tp.x1);
      const h = Math.abs(tp.y2 - tp.y1);
      const isOpen = revealedTapes.has(tp.id);
      const isMastered = masteredTapes.has(tp.id);
      const isFocus = recallMode && recallFocusId === tp.id;
      const isTiny = (h * pageH) < 20;
      return `<div role="button" tabindex="0" class="ann-tape${isOpen ? ' is-open' : ''}${isMastered ? ' is-mastered' : ''}${isFocus ? ' is-focus' : ''}${isTiny ? ' is-tiny' : ''}"
        data-tape-id="${esc(tp.id)}" data-tape-page="${p.n}"
        style="left:${(x * 100).toFixed(2)}%;top:${(y * 100).toFixed(2)}%;width:${(w * 100).toFixed(2)}%;height:${(h * 100).toFixed(2)}%;--tc:${esc(tp.c)}"
        aria-pressed="${isOpen ? 'true' : 'false'}"
        title="${isOpen ? 'اضغط لإعادة الإخفاء' : 'اضغط لكشف الجواب'}"
        aria-label="${isOpen ? `شريط ${i + 1} مكشوف — اضغط لإعادة الإخفاء` : `شريط إخفاء ${i + 1} — اضغط لكشف الجواب`}"><span class="tp-mark">؟</span></div>`;
    }).join('');
  }

  function syncRecallTriggersUI() {
    const all = getAllTapesList();
    const tot = all.length;
    // تنظيف المعرفات المحذوفة من حالة الاختبار
    const validIds = new Set(all.map(x => x.tape.id));
    for (const tid of Array.from(revealedTapes)) { if (!validIds.has(tid)) revealedTapes.delete(tid); }
    for (const tid of Array.from(masteredTapes)) { if (!validIds.has(tid)) masteredTapes.delete(tid); }
    pruneLectureTapeSrs(id, validIds);
    if (window.StudyEngine) window.StudyEngine.removeOrphanTapeCards(id, validIds);
    if (recallFocusId && !validIds.has(recallFocusId)) recallFocusId = null;

    if (annRecallBtn) {
      annRecallBtn.hidden = tot === 0;
      annRecallBtn.classList.toggle('on', recallMode);
      annRecallBtn.setAttribute('aria-pressed', recallMode ? 'true' : 'false');
      if (annRecallCnt) annRecallCnt.textContent = recallMode ? `${masteredTapes.size}/${tot}` : String(tot);
    }
    if (pdfMobRecallPill) {
      pdfMobRecallPill.hidden = tot === 0;
      if (mobRecallCnt) mobRecallCnt.textContent = String(tot);
    }
    if (recallMode && tot === 0) {
      setRecallMode(false);
      return;
    }
    if (recallMode) renderRecallBar();
  }

  function focusTapeItem(entry, shouldScroll = true) {
    if (!entry) return;
    recallFocusId = entry.tape.id;
    refreshAllRenderedTapes();
    renderRecallBar();
    if (shouldScroll) {
      const p = pages[entry.page - 1];
      if (p) {
        const yPx = p.el.offsetTop + Math.min(entry.tape.y1, entry.tape.y2) * ((p.bh || baseH) * scale);
        const targetTop = Math.max(0, yPx - scrollEl.clientHeight * 0.34);
        const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        scrollEl.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
        if (entry.page !== curPage) setPage(entry.page);
      }
    }
  }

  function stepRecallFocus(dir, onlyUnmastered) {
    const all = getAllTapesList();
    if (!all.length) return;
    const pool = onlyUnmastered ? all.filter(x => !masteredTapes.has(x.tape.id)) : all;
    if (!pool.length) {
      recallFocusId = null;
      refreshAllRenderedTapes();
      renderRecallBar();
      return;
    }
    const curIdx = all.findIndex(x => x.tape.id === recallFocusId);
    if (curIdx < 0) {
      focusTapeItem(pool[0], true);
      return;
    }
    for (let step = 1; step <= all.length; step++) {
      const idx2 = ((curIdx + dir * step) % all.length + all.length) % all.length;
      const cand = all[idx2];
      if (!onlyUnmastered || !masteredTapes.has(cand.tape.id)) {
        focusTapeItem(cand, true);
        return;
      }
    }
    focusTapeItem(pool[0], true);
  }

  function hideAllTapes(resetMastered) {
    revealedTapes.clear();
    if (resetMastered) masteredTapes.clear();
    refreshAllRenderedTapes();
    if (recallMode) {
      const all = getAllTapesList();
      if (all.length) focusTapeItem(all[0], true);
      else renderRecallBar();
    }
    syncRecallTriggersUI();
  }

  function revealAllTapes() {
    const all = getAllTapesList();
    all.forEach(x => revealedTapes.add(x.tape.id));
    refreshAllRenderedTapes();
    if (recallMode) renderRecallBar();
    syncRecallTriggersUI();
  }

  function toggleTapeReveal(tapeId, pageNum) {
    const isNowOpen = !revealedTapes.has(tapeId);
    if (isNowOpen) revealedTapes.add(tapeId);
    else {
      revealedTapes.delete(tapeId);
      masteredTapes.delete(tapeId);
    }
    if (recallMode) recallFocusId = tapeId;
    const p = pages[pageNum - 1];
    if (p) renderPageTapes(p);
    syncRecallTriggersUI();
  }

  function setRecallMode(on) {
    const all = getAllTapesList();
    if (on && !all.length) {
      toast('ارسم شرائط إخفاء أولاً فوق التعاريف أو القوانين لتبدأ الاختبار الذاتي.', 'info', 3000);
      return;
    }
    recallMode = !!on;
    m.classList.toggle('mob-recall-on', recallMode);
    pdfRecallBar.hidden = !recallMode;
    if (recallMode) {
      setImmersive(false);
      if (mobAnnTrayOpen) setMobAnnTray(false);
      if (drawerOpen) toggleDrawer(false);
      if (mobSheetMode) closeMobSheet();
      if (openPaper) closeNotePaper();
      if (tool !== 'pan') { tool = 'pan'; activeDraw = null; updateAnnToolbar(); }
      // بدء الاختبار بإخفاء الشرائط غير المتقنة والتركيز على أول شريط
      const nextUnmastered = all.find(x => !masteredTapes.has(x.tape.id)) || all[0];
      all.forEach(x => { if (!masteredTapes.has(x.tape.id)) revealedTapes.delete(x.tape.id); });
      focusTapeItem(nextUnmastered, true);
    } else {
      recallFocusId = null;
      pdfRecallBar.innerHTML = '';
      refreshAllRenderedTapes();
    }
    syncRecallTriggersUI();
  }

  function renderRecallBar() {
    if (!recallMode) return;
    const all = getAllTapesList();
    const tot = all.length;
    if (!tot) { setRecallMode(false); return; }
    const mastered = masteredTapes.size;
    const pct = Math.round((mastered / tot) * 100);
    const doneAll = mastered >= tot;
    let curEntry = all.find(x => x.tape.id === recallFocusId);
    if (!curEntry && !doneAll) {
      curEntry = all.find(x => !masteredTapes.has(x.tape.id)) || all[0];
      recallFocusId = curEntry ? curEntry.tape.id : null;
    }
    const curOpen = curEntry ? revealedTapes.has(curEntry.tape.id) : false;
    const curOrder = curEntry ? (all.indexOf(curEntry) + 1) : tot;

    let actsHtml = '';
    if (doneAll) {
      actsHtml = `
        <button type="button" class="btn btn-sm btn-yellow" data-rc="restart">${ic('rotate-ccw')} جولة اختبار جديدة</button>
        <button type="button" class="btn btn-sm btn-mint" data-rc="close">${ic('check')} إنهاء</button>`;
    } else if (!curOpen) {
      actsHtml = `
        <button type="button" class="btn btn-sm btn-yellow" data-rc="reveal">${ic('eye')} كشف الجواب (شريط ${curOrder} • ص ${curEntry.page})</button>`;
    } else {
      actsHtml = `
        <button type="button" class="btn btn-sm btn-mint" data-rc="master">${ic('check-circle-2')} حفظتها ✔</button>
        <button type="button" class="btn btn-sm btn-coral" data-rc="retry">${ic('rotate-ccw')} راجعها لاحقاً</button>`;
    }

    pdfRecallBar.innerHTML = `
      <div class="recall-top">
        <span class="recall-stat">${RECALL_ICON_SVG}<span>${doneAll ? 'أتقنت الكل!' : 'اختبار الحفظ'}</span><span class="badge mono">${mastered}/${tot}</span></span>
        <div class="recall-prog" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <div class="recall-mini">
          <button type="button" class="btn btn-sm btn-icon" data-rc="prev" title="الشريط السابق" aria-label="الشريط السابق">${ic('chevron-up')}</button>
          <button type="button" class="btn btn-sm btn-icon" data-rc="next" title="الشريط التالي" aria-label="الشريط التالي">${ic('chevron-down')}</button>
          <button type="button" class="btn btn-sm btn-icon btn-coral" data-rc="close" title="إغلاق وضع الاختبار" aria-label="إغلاق وضع الاختبار">${ic('x')}</button>
        </div>
      </div>
      <div class="recall-acts">${actsHtml}</div>
      <div class="recall-sub-acts">
        <span>${doneAll ? '🎉 أحسنت! جاهز للامتحان' : (curOpen ? 'قيّم تذكّرك للجواب أو اضغط التالي' : 'تذكّر الإجابة ثم اضغط كشف أو المس الشريط')}</span>
        <span style="display:inline-flex;gap:.3rem">
          <button type="button" data-rc="hide-all">إخفاء الكل</button>
          <button type="button" data-rc="show-all">كشف الكل</button>
        </span>
      </div>`;
    refreshIcons();
  }

  pdfRecallBar.addEventListener('click', e => {
    const b = e.target.closest('[data-rc]');
    if (!b) return;
    const all = getAllTapesList();
    const curEntry = all.find(x => x.tape.id === recallFocusId);
    switch (b.dataset.rc) {
      case 'close': setRecallMode(false); break;
      case 'prev': stepRecallFocus(-1, false); break;
      case 'next': stepRecallFocus(1, false); break;
      case 'hide-all': hideAllTapes(false); break;
      case 'show-all': revealAllTapes(); break;
      case 'restart': hideAllTapes(true); toast('بدأت جولة اختبار جديدة 🎯', 'info', 2000); break;
      case 'reveal':
        if (curEntry) {
          revealedTapes.add(curEntry.tape.id);
          const p = pages[curEntry.page - 1];
          if (p) renderPageTapes(p);
          renderRecallBar();
        }
        break;
      case 'master':
        if (curEntry) {
          revealedTapes.add(curEntry.tape.id);
          masteredTapes.add(curEntry.tape.id);
          const srsRes = recordTapeReview(id, curEntry.tape.id, true);
          const p = pages[curEntry.page - 1];
          if (p) renderPageTapes(p);
          if (masteredTapes.size >= all.length) {
            recallFocusId = null;
            refreshAllRenderedTapes();
            syncRecallTriggersUI();
            toast(`🎉 أحسنت! أتقنت جميع نقاط المحاضرة (${all.length}/${all.length})`, 'success', 3800);
          } else {
            const nextLbl = srsRes.days === 1 ? 'غداً' : (srsRes.days === 2 ? 'بعد يومين' : `بعد ${srsRes.days} أيام`);
            toast(`ممتاز! المراجعة القادمة ${nextLbl}`, 'success', 2000);
            stepRecallFocus(1, true);
            syncRecallTriggersUI();
          }
        }
        break;
      case 'retry':
        if (curEntry) {
          revealedTapes.delete(curEntry.tape.id);
          masteredTapes.delete(curEntry.tape.id);
          recordTapeReview(id, curEntry.tape.id, false);
          const p = pages[curEntry.page - 1];
          if (p) renderPageTapes(p);
          stepRecallFocus(1, true);
          syncRecallTriggersUI();
        }
        break;
    }
  });

  function updateBookmarkBtn() {
    const on = bookmarks.has(curPage);
    pdfBmBtn.classList.toggle('btn-yellow', on);
    pdfBmBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    pdfBmBtn.title = on ? `إزالة الصفحة ${curPage} من الإشارات المرجعية` : `حفظ الصفحة ${curPage} بالإشارات المرجعية`;
    syncMobPagePill();
  }

  function updateIndexUI() {
    const totalNotes = getAllNotesList().length;
    const totalTapes = getAllTapesList().length;
    const totalBms = bookmarks.size;
    const sum = totalNotes + totalTapes + totalBms;
    pdfIdxCnt.textContent = String(sum);
    pdfIdxCnt.hidden = sum === 0;
    if (mobIdxCnt) {
      mobIdxCnt.textContent = String(sum);
      mobIdxCnt.hidden = sum === 0;
    }
    updateBookmarkBtn();
    syncRecallTriggersUI();
    if (drawerOpen) renderDrawer();
  }

  function toggleBookmarkPage(pgNum) {
    const n = pgNum || curPage;
    if (!numPages || n < 1 || n > numPages) return;
    if (bookmarks.has(n)) {
      bookmarks.delete(n);
      toast(`أُزيلت الإشارة المرجعية من الصفحة ${n}.`, 'info', 2000);
    } else {
      bookmarks.add(n);
      toast(`تم حفظ الصفحة ${n} في الإشارات المرجعية ★`, 'success', 2000);
    }
    dirtyBm = true;
    updateIndexUI();
    schedulePersist();
  }

  function toggleDrawer(force) {
    const next = typeof force === 'boolean' ? force : !drawerOpen;
    drawerOpen = next;
    if (drawerOpen) {
      setImmersive(false);
      if (mobAnnTrayOpen) setMobAnnTray(false);
      if (mobSheetMode) closeMobSheet();
    }
    pdfDrawer.hidden = !drawerOpen;
    pdfIndexBtn.classList.toggle('btn-yellow', drawerOpen);
    pdfIndexBtn.setAttribute('aria-pressed', drawerOpen ? 'true' : 'false');
    syncMobDock();
    if (drawerOpen) renderDrawer();
  }

  let outlineItems = null;
  async function loadOutline() {
    try {
      const out = await pdfDoc.getOutline();
      const flat = [];
      const walk = async (items, depth) => {
        for (const it of items) {
          if (closed || !pdfDoc) return;
          let page = 0;
          try {
            let dest = it.dest;
            if (typeof dest === 'string') dest = await pdfDoc.getDestination(dest);
            if (Array.isArray(dest) && dest[0] != null) {
              page = (typeof dest[0] === 'object') ? (await pdfDoc.getPageIndex(dest[0])) + 1 : (parseInt(dest[0], 10) + 1);
            }
          } catch (e) { /* بند بلا وجهة صالحة */ }
          if (page > 0) flat.push({ title: String(it.title || '').trim().slice(0, 160) || ('صفحة ' + page), page, depth });
          if (it.items && it.items.length && depth < 4) await walk(it.items, depth + 1);
          if (flat.length >= 500) return;
        }
      };
      if (out && out.length) await walk(out, 0);
      outlineItems = flat;
    } catch (e) { outlineItems = []; }
    if (!closed && drawerOpen) renderDrawer();
  }

  function renderDrawer() {
    const notes = getAllNotesList();
    const tapes = getAllTapesList();
    const bms = Array.from(bookmarks).filter(n => !numPages || n <= numPages).sort((a, b) => a - b);
    let bodyHtml = '';
    if (drawerTab === 'notes') {
      bodyHtml = notes.length
        ? notes.map(item => `
            <button type="button" class="pdf-idx-item" data-jump-note="${esc(item.note.id)}" data-jump-page="${item.page}">
              <span class="pdf-idx-dot" style="--pc:${esc(item.note.c)}"></span>
              <span class="pdf-idx-tx" dir="auto">${esc(item.note.text)}</span>
              <span class="badge mono">ص ${item.page}</span>
            </button>`).join('')
        : `<div class="pdf-drawer-empty">لا توجد ملاحظات مكتوبة بعد.<br>اختر أداة الملاحظة من الشريط واضغط على أي مكان بالصفحة لإضافة أول ملاحظة.</div>`;
    } else if (drawerTab === 'tapes') {
      if (tapes.length) {
        const byPage = new Map();
        for (const tp of tapes) {
          if (!byPage.has(tp.page)) byPage.set(tp.page, []);
          byPage.get(tp.page).push(tp);
        }
        const rows = Array.from(byPage.entries()).map(([pg, arr]) => {
          const openC = arr.filter(x => revealedTapes.has(x.tape.id)).length;
          return `<button type="button" class="pdf-idx-item" data-jump-page="${pg}">
            <span class="pdf-idx-dot" style="--pc:${esc(arr[0].tape.c)}"></span>
            <span class="pdf-idx-tx">صفحة ${pg} — ${arr.length} شريط حفظ ${openC ? `(مكشوف ${openC})` : '(مخفي)'}</span>
            <span class="badge mono">ص ${pg}</span>
          </button>`;
        }).join('');
        bodyHtml = `
          <button type="button" class="btn btn-sm btn-mint btn-block" data-dtape="start">${RECALL_ICON_SVG} ابدأ اختبار الحفظ (${tapes.length})</button>
          <div style="display:flex;gap:.4rem">
            <button type="button" class="btn btn-sm" style="flex:1" data-dtape="hide">إخفاء الكل</button>
            <button type="button" class="btn btn-sm" style="flex:1" data-dtape="show">كشف الكل</button>
          </div>
          ${rows}`;
      } else {
        bodyHtml = `<div class="pdf-drawer-empty">لا توجد شرائط إخفاء بعد.<br>اختر أداة <b>شريط الإخفاء</b> من شريط التأشير واسحبها فوق أي تعريف أو قانون لتغطيته واختبار حفظك للامتحان.</div>`;
      }
    } else if (drawerTab === 'grid') {
      const cap = Math.min(numPages || 0, 60);
      if (!cap) {
        bodyHtml = `<div class="pdf-drawer-empty">جاري تحميل صفحات المحاضرة…</div>`;
      } else {
        const itemsG = [];
        for (let pn = 1; pn <= cap; pn++) {
          itemsG.push(`<button type="button" class="pdf-pg-thumb ${pn === curPage ? 'is-cur' : ''}" data-jump-page="${pn}">
            <canvas data-grid-pg="${pn}" width="110" height="145"></canvas>
            <span class="mono">${bookmarks.has(pn) ? '★ ' : ''}ص ${pn}</span>
          </button>`);
        }
        bodyHtml = `<div class="pdf-grid-thumbs">${itemsG.join('')}</div>` +
          (numPages > cap ? `<p class="today-sub" style="text-align:center;font-size:.76rem">يُعرض أول ${cap} صفحة للمعاينة السريعة</p>` : '');
      }
    } else if (drawerTab === 'voice') {
      const isRec = !!(voiceRec && voiceRec.state === 'recording');
      const recBtn = isRec
        ? `<button type="button" class="btn btn-sm btn-coral btn-block" data-vact="stop-rec"><span class="voice-rec-dot"></span> إيقاف وحفظ (<span id="voiceRecSec" class="mono">1 ث</span>)</button>`
        : `<button type="button" class="btn btn-sm btn-yellow btn-block" data-vact="start-rec">${ic('mic')} تسجيل ملاحظة صوتية (ص ${curPage})</button>`;
      const listV = voiceList.length ? `<div class="voice-list">${voiceList.map(v => {
        let u = voiceUrls.get(v.id);
        if (!u && v.blob) { u = URL.createObjectURL(v.blob); voiceUrls.set(v.id, u); }
        return `<div class="voice-card">
          <div class="voice-top">
            <button type="button" class="nb-page-chip" data-jump-page="${v.pageNum}">ص ${v.pageNum}</button>
            <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.title)}</span>
            <span class="mono" style="font-size:.74rem;color:var(--muted)">${v.durationSec}ث</span>
            <button type="button" class="btn btn-sm btn-icon" data-vspd="${esc(v.id)}" title="سرعة التشغيل">1x</button>
            <button type="button" class="btn btn-sm btn-icon btn-coral" data-vdel="${esc(v.id)}" aria-label="حذف التسجيل">${ic('trash-2')}</button>
          </div>
          <div class="voice-ctrl">${u ? `<audio controls preload="metadata" src="${u}" data-vaudio="${esc(v.id)}"></audio>` : ''}</div>
        </div>`;
      }).join('')}</div>` : `<div class="pdf-drawer-empty">لا توجد ملاحظات صوتية بعد.<br>سجّل شرح الدكتور أو ملخصك الصوتي وسيُثبّت أوفلاين على هذه الصفحة 🎙️</div>`;
      bodyHtml = recBtn + listV;
    } else if (drawerTab === 'toc') {
      bodyHtml = (outlineItems && outlineItems.length)
        ? outlineItems.map(o => `
            <button type="button" class="pdf-idx-item" data-jump-page="${o.page}" style="padding-inline-start:${(0.6 + o.depth * 0.9).toFixed(1)}rem">
              <span class="pdf-idx-tx" dir="auto">${esc(o.title)}</span>
              <span class="badge mono">ص ${o.page}</span>
            </button>`).join('')
        : `<div class="pdf-drawer-empty">هذا الملف لا يحتوي على فهرس فصول.</div>`;
    } else {
      const addCurBtn = !bookmarks.has(curPage) && numPages
        ? `<button type="button" class="btn btn-sm btn-yellow btn-block" data-bm-add="${curPage}">${ic('bookmark')} حفظ الصفحة الحالية (ص ${curPage})</button>`
        : '';
      bodyHtml = addCurBtn + (bms.length
        ? bms.map(pg => `
            <div class="pdf-bm-row">
              <button type="button" class="pdf-idx-item" data-jump-page="${pg}">
                ${ic('bookmark')}<span class="pdf-idx-tx">صفحة ${pg}${pg === curPage ? ' (الحالية)' : ''}</span>
                <span class="badge mono">${pg}/${numPages || '…'}</span>
              </button>
              <button type="button" class="btn btn-sm btn-icon btn-coral" data-bm-del="${pg}" aria-label="إزالة إشارة صفحة ${pg}" title="إزالة">${ic('x')}</button>
            </div>`).join('')
        : `<div class="pdf-drawer-empty">لا توجد صفحات محفوظة بالإشارات المرجعية بعد.<br>اضغط أيقونة الإشارة المرجعية بالأعلى لحفظ الصفحات المهمة للامتحان.</div>`);
    }

    pdfDrawer.innerHTML = `
      <div class="pdf-drawer-head">
        ${ic('layers')}<span>فهرس الدراسة</span>
        ${(notes.length || bms.length || tapes.length) ? `<button type="button" class="btn btn-sm btn-icon" id="btnExportLecNotes" style="margin-inline-start:auto" aria-label="تصدير ملخص الملاحظات" title="تصدير ملخص الملاحظات (Markdown / طباعة)">${ic('printer')}</button>` : ''}
        <button type="button" class="btn btn-sm btn-icon" id="btnCloseDrawer" ${notes.length || bms.length || tapes.length ? '' : 'style="margin-inline-start:auto"'} aria-label="إغلاق الفهرس">${ic('x')}</button>
      </div>
      <div class="pdf-drawer-tabs" role="tablist">
        <button type="button" role="tab" aria-selected="${drawerTab === 'grid'}" class="${drawerTab === 'grid' ? 'on' : ''}" data-dtab="grid">الصفحات</button>
        <button type="button" role="tab" aria-selected="${drawerTab === 'notes'}" class="${drawerTab === 'notes' ? 'on' : ''}" data-dtab="notes">ملاحظات <span class="mono">${notes.length}</span></button>
        <button type="button" role="tab" aria-selected="${drawerTab === 'tapes'}" class="${drawerTab === 'tapes' ? 'on' : ''}" data-dtab="tapes">شرائط <span class="mono">${tapes.length}</span></button>
        <button type="button" role="tab" aria-selected="${drawerTab === 'voice'}" class="${drawerTab === 'voice' ? 'on' : ''}" data-dtab="voice">صوت <span class="mono">${voiceList.length}</span></button>
        <button type="button" role="tab" aria-selected="${drawerTab === 'bookmarks'}" class="${drawerTab === 'bookmarks' ? 'on' : ''}" data-dtab="bookmarks">إشارات <span class="mono">${bms.length}</span></button>
        ${(outlineItems && outlineItems.length) ? `<button type="button" role="tab" aria-selected="${drawerTab === 'toc'}" class="${drawerTab === 'toc' ? 'on' : ''}" data-dtab="toc">الفصول</button>` : ''}
      </div>
      <div class="pdf-drawer-body">${bodyHtml}</div>`;
    refreshIcons();
    if (drawerTab === 'grid' && pdfDoc) {
      const canvases = Array.from(pdfDrawer.querySelectorAll('canvas[data-grid-pg]'));
      (async () => {
        for (const cv of canvases) {
          if (closed || !drawerOpen || drawerTab !== 'grid' || !cv.isConnected) return;
          const pn = parseInt(cv.dataset.gridPg, 10);
          try {
            const pg = await pdfDoc.getPage(pn);
            const unit = pageViewport(pg, 1);
            const sc = 120 / Math.max(1, unit.width);
            const vp = pageViewport(pg, sc);
            cv.width = Math.max(1, Math.round(vp.width));
            cv.height = Math.max(1, Math.round(vp.height));
            const ctx = cv.getContext('2d', { alpha: false });
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, cv.width, cv.height);
            await pg.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise;
            try { pg.cleanup(); } catch (e) {}
          } catch (e) {}
          await sleep(0);
        }
      })();
    }
  }

  pdfDrawer.addEventListener('click', async e => {
    if (e.target.closest('#btnCloseDrawer')) { toggleDrawer(false); return; }
    if (e.target.closest('#btnExportLecNotes')) {
      openNotesExportModal(s, [{ ...l, annotations: sanitizeAnnotations(annotations), bookmarks: Array.from(bookmarks) }]);
      return;
    }
    const vact = e.target.closest('[data-vact]');
    if (vact) {
      if (vact.dataset.vact === 'start-rec') startVoiceRec();
      else if (vact.dataset.vact === 'stop-rec') stopVoiceRec(true);
      return;
    }
    const vdel = e.target.closest('[data-vdel]');
    if (vdel && window.StudyEngine) {
      await window.StudyEngine.deleteVoiceNote(vdel.dataset.vdel);
      await loadVoiceList();
      renderDrawer();
      toast('تم حذف الملاحظة الصوتية.', 'info', 1800);
      return;
    }
    const vspd = e.target.closest('[data-vspd]');
    if (vspd) {
      const au = pdfDrawer.querySelector(`audio[data-vaudio="${vspd.dataset.vspd}"]`);
      if (au) {
        const nextR = au.playbackRate === 1 ? 1.5 : (au.playbackRate === 1.5 ? 2 : 1);
        au.playbackRate = nextR;
        vspd.textContent = nextR + 'x';
      }
      return;
    }
    const tabBtn = e.target.closest('[data-dtab]');
    if (tabBtn) { drawerTab = tabBtn.dataset.dtab; renderDrawer(); return; }
    const dtapeBtn = e.target.closest('[data-dtape]');
    if (dtapeBtn) {
      if (dtapeBtn.dataset.dtape === 'start') { toggleDrawer(false); setRecallMode(true); }
      else if (dtapeBtn.dataset.dtape === 'hide') { hideAllTapes(false); renderDrawer(); }
      else if (dtapeBtn.dataset.dtape === 'show') { revealAllTapes(); renderDrawer(); }
      return;
    }
    const addBtn = e.target.closest('[data-bm-add]');
    if (addBtn) { toggleBookmarkPage(parseInt(addBtn.dataset.bmAdd, 10)); return; }
    const delBtn = e.target.closest('[data-bm-del]');
    if (delBtn) { toggleBookmarkPage(parseInt(delBtn.dataset.bmDel, 10)); return; }
    const jmp = e.target.closest('[data-jump-page]');
    if (jmp) {
      const pg = parseInt(jmp.dataset.jumpPage, 10);
      const nid = jmp.dataset.jumpNote;
      toggleDrawer(false);
      goTo(pg, 'smooth');
      if (nid) {
        const found = pageAnns(pg).find(x => x.id === nid);
        if (found) setTimeout(() => openNotePaper(pg, found), 180);
      }
    }
  });

  /* ----- طبقة النص (النسخ والتحديد) + البحث داخل الـ PDF ----- */
  async function extractPageText(pageNum, existingPage) {
    if (pageTextCache.has(pageNum)) return pageTextCache.get(pageNum);
    let page = existingPage;
    let shouldCleanup = false;
    if (!page) {
      page = await pdfDoc.getPage(pageNum);
      shouldCleanup = true;
    }
    try {
      const tc = await page.getTextContent();
      const items = [];
      for (const it of (tc.items || [])) {
        if (!it || typeof it.str !== 'string' || !it.str) continue;
        const nm = normWithMap(it.str);
        items.push({
          str: it.str,
          norm: nm.norm,
          map: nm.map,
          transform: it.transform,
          width: Number(it.width) || 0,
          height: Number(it.height) || 0,
          dir: it.dir || 'ltr'
        });
      }
      const entry = { items };
      pageTextCache.set(pageNum, entry);
      return entry;
    } finally {
      if (shouldCleanup && page) { try { page.cleanup(); } catch (e) {} }
    }
  }

  function renderTextLayer(p, vp, entry) {
    if (p.textLayer) { p.textLayer.remove(); p.textLayer = null; }
    if (!entry || !entry.items || !entry.items.length) return;
    const layer = document.createElement('div');
    layer.className = 'pdf-text-layer';
    const frag = document.createDocumentFragment();
    const myScale = vp.scale;
    let lastFontKey = '';
    const pageMatches = searchQuery ? searchMatches.filter(m2 => m2.page === p.n) : [];
    const byItem = new Map();
    for (const mt of pageMatches) {
      const segs = Array.isArray(mt.segments) ? mt.segments : [{ itemIdx: mt.itemIdx, start: mt.start, end: mt.end }];
      for (const seg of segs) {
        if (!byItem.has(seg.itemIdx)) byItem.set(seg.itemIdx, []);
        byItem.get(seg.itemIdx).push({ start: seg.start, end: seg.end, globalIdx: mt.globalIdx });
      }
    }
    byItem.forEach(arr => arr.sort((a, b) => a.start - b.start));

    for (let i = 0; i < entry.items.length; i++) {
      const it = entry.items[i];
      if (!it.transform || it.transform.length < 6) continue;
      const tx = mulMat(vp.transform, it.transform);
      const fontH = Math.hypot(tx[2], tx[3]);
      if (fontH < 1) continue;
      const angle = Math.atan2(tx[1], tx[0]);
      const span = document.createElement('span');
      span.style.left = tx[4].toFixed(2) + 'px';
      span.style.top = (tx[5] - fontH * 0.86).toFixed(2) + 'px';
      span.style.fontSize = fontH.toFixed(2) + 'px';
      if (it.dir === 'rtl') span.dir = 'rtl';

      const hits = byItem.get(i);
      if (hits && hits.length) {
        let pos = 0;
        const s = it.str;
        for (const h of hits) {
          if (h.start > pos) span.appendChild(document.createTextNode(s.slice(pos, h.start)));
          const mk = document.createElement('mark');
          mk.className = 'pdf-hit' + (h.globalIdx === searchIdx ? ' active' : '');
          mk.dataset.midx = String(h.globalIdx);
          mk.textContent = s.slice(h.start, h.end);
          span.appendChild(mk);
          pos = h.end;
        }
        if (pos < s.length) span.appendChild(document.createTextNode(s.slice(pos)));
      } else {
        span.textContent = it.str;
      }

      let tf = '';
      if (Math.abs(angle) > 0.002) tf += `rotate(${angle.toFixed(4)}rad) `;
      if (it.width > 0 && measureCtx) {
        const fKey = fontH.toFixed(1);
        if (fKey !== lastFontKey) { measureCtx.font = `${fKey}px sans-serif`; lastFontKey = fKey; }
        const measured = measureCtx.measureText(it.str).width;
        const target = it.width * myScale;
        if (measured > 0.5 && target > 0.5) {
          const sx = clamp(target / measured, 0.35, 2.8);
          tf += `scaleX(${sx.toFixed(4)})`;
        }
      }
      if (tf) span.style.transform = tf.trim();
      frag.appendChild(span);
    }
    layer.appendChild(frag);
    if (p.canvas && p.canvas.nextSibling) p.el.insertBefore(layer, p.canvas.nextSibling);
    else p.el.appendChild(layer);
    p.textLayer = layer;
  }

  function refreshVisibleTextHighlights() {
    for (const p of pages) {
      if (!p.rendered || !p.vp) continue;
      const entry = pageTextCache.get(p.n);
      if (entry) renderTextLayer(p, p.vp, entry);
    }
  }

  function updateSearchNavUI(searching) {
    if (searching) {
      pdfFindCnt.textContent = '…';
      pdfFindPrev.disabled = true;
      pdfFindNext.disabled = true;
      return;
    }
    const tot = searchMatches.length;
    pdfFindCnt.textContent = tot ? `${searchIdx + 1}/${tot}` : '0/0';
    pdfFindPrev.disabled = tot <= 1;
    pdfFindNext.disabled = tot <= 1;
  }

  function focusSearchMatch(idxM) {
    if (!searchMatches.length) return;
    const tot = searchMatches.length;
    searchIdx = ((idxM % tot) + tot) % tot;
    const mt = searchMatches[searchIdx];
    updateSearchNavUI(false);
    refreshVisibleTextHighlights();
    const p = pages[mt.page - 1];
    if (!p) return;
    if (mt.page !== curPage || !p.rendered) goTo(mt.page, 'smooth');
    const tryScrollMark = attempts => {
      if (closed || !searchOpen || searchIdx < 0) return;
      const activeMark = p.textLayer && p.textLayer.querySelector('mark.pdf-hit.active');
      if (activeMark) {
        try { activeMark.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' }); } catch (e) {}
      } else if (attempts > 0) {
        setTimeout(() => tryScrollMark(attempts - 1), 160);
      }
    };
    setTimeout(() => tryScrollMark(8), 80);
  }

  async function runPdfSearch(rawQ) {
    const seq = ++searchSeq;
    const qNorm = normWithMap(rawQ.trim()).norm;
    searchQuery = qNorm;
    searchMatches = [];
    searchIdx = -1;
    if (!qNorm || !pdfDoc || !numPages) {
      updateSearchNavUI(false);
      refreshVisibleTextHighlights();
      return;
    }
    updateSearchNavUI(true);
    let globalIdx = 0;
    for (let n = 1; n <= numPages; n++) {
      if (closed || seq !== searchSeq) return;
      const entry = await extractPageText(n, null);
      if (closed || seq !== searchSeq) return;
      let joined = '';
      const charMap = [];
      for (let i = 0; i < entry.items.length; i++) {
        const it = entry.items[i];
        if (!it.norm) continue;
        if (joined && !/\s$/.test(joined) && !/^\s/.test(it.norm)) {
          joined += ' ';
          charMap.push(null);
        }
        for (let k = 0; k < it.norm.length; k++) {
          joined += it.norm[k];
          charMap.push({ itemIdx: i, origIdx: it.map[k] });
        }
      }
      if (joined) {
        let from = 0;
        while (true) {
          const hit = joined.indexOf(qNorm, from);
          if (hit < 0) break;
          const segMap = new Map();
          for (let pos = hit; pos < hit + qNorm.length; pos++) {
            const cm = charMap[pos];
            if (!cm) continue;
            const prev = segMap.get(cm.itemIdx);
            if (!prev) segMap.set(cm.itemIdx, { itemIdx: cm.itemIdx, start: cm.origIdx, end: cm.origIdx + 1 });
            else {
              if (cm.origIdx < prev.start) prev.start = cm.origIdx;
              if (cm.origIdx + 1 > prev.end) prev.end = cm.origIdx + 1;
            }
          }
          const segments = Array.from(segMap.values());
          if (segments.length) {
            searchMatches.push({
              page: n,
              itemIdx: segments[0].itemIdx,
              start: segments[0].start,
              end: segments[0].end,
              segments,
              globalIdx: globalIdx++
            });
          }
          from = hit + qNorm.length;
        }
      }
      if (n % 5 === 0) await sleep(0);
    }
    if (closed || seq !== searchSeq) return;
    if (searchMatches.length) {
      const near = searchMatches.findIndex(m2 => m2.page >= curPage);
      focusSearchMatch(near >= 0 ? near : 0);
    } else {
      updateSearchNavUI(false);
      refreshVisibleTextHighlights();
    }
  }

  function toggleSearch(force) {
    const next = typeof force === 'boolean' ? force : !searchOpen;
    searchOpen = next;
    if (searchOpen) setImmersive(false);
    pdfSearchBar.hidden = !searchOpen;
    pdfSearchBtn.classList.toggle('btn-yellow', searchOpen);
    pdfSearchBtn.setAttribute('aria-pressed', searchOpen ? 'true' : 'false');
    if (searchOpen) {
      setTimeout(() => { pdfFindInput.focus(); pdfFindInput.select(); }, 30);
    } else {
      clearTimeout(searchTimer);
      searchSeq++;
      if (searchQuery) {
        searchQuery = '';
        searchMatches = [];
        searchIdx = -1;
        pdfFindInput.value = '';
        updateSearchNavUI(false);
        refreshVisibleTextHighlights();
      }
    }
  }

  pdfFindInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runPdfSearch(pdfFindInput.value), 220);
  });
  pdfFindInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!searchMatches.length && pdfFindInput.value.trim()) runPdfSearch(pdfFindInput.value);
      else if (searchMatches.length) focusSearchMatch(searchIdx + (e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      toggleSearch(false);
    }
  });

  function ensureAnnCanvas(p) {
    if (!p.annCanvas) {
      const c = document.createElement('canvas');
      c.className = 'ann-canvas';
      p.el.appendChild(c);
      p.annCanvas = c;
    }
    const cssW = Math.max(1, Math.round((p.bw || baseW) * scale));
    const cssH = Math.max(1, Math.round((p.bh || baseH) * scale));
    const dpr = Math.min(window.devicePixelRatio || 1, isTouchDev() ? 1.5 : 2);
    const pw = Math.max(1, Math.floor(cssW * dpr));
    const ph = Math.max(1, Math.floor(cssH * dpr));
    if (p.annCanvas.width !== pw || p.annCanvas.height !== ph) {
      p.annCanvas.width = pw;
      p.annCanvas.height = ph;
    }
    return p.annCanvas;
  }

  function drawPageAnnotations(p, previewItem) {
    const list = pageAnns(p.n);
    const hasCanvasItems = list.some(x => x.t !== 'note' && x.t !== 'tape') || !!previewItem;
    if (!hasCanvasItems) {
      if (p.annCanvas) {
        const ctx = p.annCanvas.getContext('2d');
        ctx && ctx.clearRect(0, 0, p.annCanvas.width, p.annCanvas.height);
      }
      return;
    }
    const c = ensureAnnCanvas(p);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    for (const item of list) {
      if (item.t !== 'note' && item.t !== 'tape') drawAnnotationItem(ctx, c.width, c.height, item, false);
    }
    if (previewItem) drawAnnotationItem(ctx, c.width, c.height, previewItem, false);
  }

  function renderPageNotes(p, skipIcons = false) {
    const notes = pageAnns(p.n).filter(x => x.t === 'note');
    if (!notes.length) {
      if (p.notesEl) { p.notesEl.innerHTML = ''; }
      if (openPaper && openPaper.pageNum === p.n) closeNotePaper();
      return;
    }
    if (!p.notesEl) {
      const d = document.createElement('div');
      d.className = 'ann-notes';
      p.el.appendChild(d);
      p.notesEl = d;
    }
    p.notesEl.innerHTML = notes.map((nt, i) => {
      const isAdj = adjustNote && adjustNote.pageNum === p.n && adjustNote.noteId === nt.id;
      const nx = isAdj ? adjustNote.curX : nt.x;
      const ny = isAdj ? adjustNote.curY : nt.y;
      const sc = Math.max(0.5, Math.min(2.6, isAdj ? adjustNote.curS : (Number(nt.s) || 1)));
      return `
      <div role="button" tabindex="0" class="ann-pin ${isAdj ? 'adjusting' : ''}" data-note-id="${esc(nt.id)}" data-note-page="${p.n}" ${isAdj ? `data-sc="${Math.round(sc * 100)}%"` : ''}
        style="left:${(nx * 100).toFixed(2)}%;top:${(ny * 100).toFixed(2)}%;--pc:${esc(nt.c)};--ps:${sc}"
        title="اضغط لفتح الملاحظة أو تعديل مكانها وحجمها" aria-label="ملاحظة ${i + 1}: ${esc(nt.text)}">
        ${ic('sticky-note')}<span class="ann-pin-num">${i + 1}</span>
        <div class="ann-pin-rz" data-note-rz="1" title="اسحب لتكبير أو تصغير أيقونة الملاحظة" aria-hidden="true"></div>
      </div>`;
    }).join('');
    if (!skipIcons) refreshIcons();
    if (openPaper && openPaper.pageNum === p.n) {
      const still = notes.find(x => x.id === openPaper.noteId);
      if (!still) closeNotePaper();
    }
  }

  /* ----- ورقة الملاحظة المخططة + شريط النقل والتكبير المريح للموبايل ----- */
  function closeNotePaper() {
    openPaper = null;
    if (!adjustNote) {
      paperLayer.hidden = true;
      paperLayer.innerHTML = '';
    }
  }

  function syncAdjustPinDom() {
    if (!adjustNote) return;
    const p = pages[adjustNote.pageNum - 1];
    if (!p || !p.notesEl) return;
    const pinEl = p.notesEl.querySelector(`.ann-pin[data-note-id="${CSS.escape(adjustNote.noteId)}"]`);
    if (pinEl) {
      pinEl.style.left = (adjustNote.curX * 100).toFixed(2) + '%';
      pinEl.style.top = (adjustNote.curY * 100).toFixed(2) + '%';
      pinEl.style.setProperty('--ps', String(adjustNote.curS));
      pinEl.dataset.sc = Math.round(adjustNote.curS * 100) + '%';
    }
  }

  function cancelAdjustNote() {
    if (!adjustNote) return;
    const pn = adjustNote.pageNum;
    adjustNote = null;
    scrollEl.classList.remove('ann-mode-adjust');
    updateAnnToolbar();
    paperLayer.hidden = true;
    paperLayer.innerHTML = '';
    const p = pages[pn - 1];
    if (p) renderPageNotes(p);
  }

  function saveAdjustNote() {
    if (!adjustNote) return;
    const a = adjustNote;
    adjustNote = null;
    scrollEl.classList.remove('ann-mode-adjust');
    updateAnnToolbar();
    paperLayer.hidden = true;
    paperLayer.innerHTML = '';
    const changed = a.curX !== a.origX || a.curY !== a.origY || Math.abs(a.curS - a.origS) > 0.01;
    if (changed) {
      const before = clonePageAnns(a.pageNum);
      const after = before.map(it => it.id === a.noteId ? { ...it, x: a.curX, y: a.curY, s: a.curS } : it);
      commitPageChange(a.pageNum, before, after);
      toast('تم حفظ مكان وحجم الملاحظة ✔', 'success', 2000);
    } else {
      const p = pages[a.pageNum - 1];
      if (p) renderPageNotes(p);
    }
  }

  function startAdjustNote(pageNum, note) {
    if (!note) return;
    openPaper = null;
    hideMsg();
    const startS = Math.max(0.5, Math.min(2.6, Number(note.s) || 1));
    adjustNote = {
      pageNum, noteId: note.id,
      origX: note.x, origY: note.y, origS: startS,
      curX: note.x, curY: note.y, curS: startS
    };
    scrollEl.classList.add('ann-mode-adjust');
    updateAnnToolbar();
    const p = pages[pageNum - 1];
    if (p) renderPageNotes(p);

    const presets = [
      { label: 'صغير', val: 0.8 },
      { label: 'وسط', val: 1.0 },
      { label: 'كبير', val: 1.3 }
    ];
    const activeVal = presets.reduce((best, pr) => Math.abs(pr.val - startS) < Math.abs(best - startS) ? pr.val : best, 1.0);

    paperLayer.hidden = false;
    paperLayer.innerHTML = `
      <div class="ann-dock" id="annDock" role="region" aria-label="تعديل مكان وحجم الملاحظة">
        <div class="ann-dock-hint">${ic('move')}<span>اضغط بأي مكان على الصفحة ${pageNum} لنقل الملاحظة إليه (أو اسحبها)</span></div>
        <div class="ann-dock-row">
          <span class="ann-dock-lbl">حجم الدبوس</span>
          <div class="ann-dock-presets" role="radiogroup" aria-label="حجم دبوس الملاحظة">
            ${presets.map(pr => `<button type="button" data-pin-preset="${pr.val}" class="${pr.val === activeVal ? 'on' : ''}">${pr.label}</button>`).join('')}
          </div>
        </div>
        <div class="ann-dock-acts">
          <button type="button" class="btn btn-sm btn-mint" id="btnDockSave">${ic('check')} حفظ الموضع والحجم</button>
          <button type="button" class="btn btn-sm" id="btnDockCancel">إلغاء</button>
        </div>
      </div>`;
    refreshIcons();

    paperLayer.querySelector('.ann-dock-presets').addEventListener('click', e => {
      const b = e.target.closest('[data-pin-preset]');
      if (!b || !adjustNote) return;
      adjustNote.curS = Number(b.dataset.pinPreset) || 1;
      $$('[data-pin-preset]', paperLayer).forEach(x => x.classList.toggle('on', x === b));
      syncAdjustPinDom();
    });
    paperLayer.querySelector('#btnDockSave').addEventListener('click', saveAdjustNote);
    paperLayer.querySelector('#btnDockCancel').addEventListener('click', cancelAdjustNote);
  }

  function openNotePaper(pageNum, note) {
    if (!note) return;
    if (adjustNote) cancelAdjustNote();
    setImmersive(false);
    if (mobAnnTrayOpen) setMobAnnTray(false);
    hideMsg();
    openPaper = { pageNum, noteId: note.id };
    const wrapRect = paperLayer.parentElement.getBoundingClientRect();
    const isNarrow = window.matchMedia('(max-width:700px)').matches;
    const maxW = Math.max(210, wrapRect.width - 16);
    const maxH = Math.max(165, wrapRect.height - 16);
    const initW = isNarrow ? Math.round(wrapRect.width - 16) : clamp(Number(note.w) || Math.min(370, maxW), 210, maxW);
    const initH = isNarrow ? clamp(Number(note.h) || Math.round(wrapRect.height * 0.56), 190, maxH) : clamp(Number(note.h) || Math.min(290, maxH), 165, maxH);
    const initLeft = Math.max(8, Math.round((wrapRect.width - initW) / 2));
    const dockOff = isNarrow ? 72 : 10;
    const initTop = isNarrow ? Math.max(58, Math.round(wrapRect.height - initH - dockOff)) : Math.max(8, Math.round((wrapRect.height - initH) / 2));

    paperLayer.hidden = false;
    paperLayer.innerHTML = `
      <div class="ann-paper" id="annPaperCard" style="--pc:${esc(note.c)};width:${initW}px;height:${initH}px;left:${initLeft}px;top:${initTop}px" role="dialog" aria-label="ملاحظة صفحة ${pageNum}">
        <div class="ann-paper-head" id="annPaperHead" title="${isNarrow ? 'ورقة الملاحظة' : 'اسحب لتحريك الورقة'}">
          <span class="ann-paper-dot" aria-hidden="true"></span>
          <span class="ann-paper-title">ملاحظة <span class="badge mono">ص ${pageNum}</span></span>
          <div class="ann-paper-tools">
            <button type="button" class="ann-paper-ibtn ann-paper-move-btn" id="btnPinAdjust" title="نقل مكان الملاحظة وتغيير حجم أيقونتها" aria-label="نقل مكان الملاحظة وتغيير حجمها">${ic('move')}<span>نقل/حجم</span></button>
            <button type="button" class="ann-paper-ibtn" id="btnPaperShrink" title="تصغير ورقة الملاحظة" aria-label="تصغير ورقة الملاحظة">${ic('minus')}</button>
            <button type="button" class="ann-paper-ibtn" id="btnPaperGrow" title="تكبير ورقة الملاحظة" aria-label="تكبير ورقة الملاحظة">${ic('plus')}</button>
            <button type="button" class="ann-paper-ibtn" id="btnPaperClose" title="إغلاق الورقة" aria-label="إغلاق الورقة">${ic('x')}</button>
          </div>
        </div>
        <div class="ann-paper-body">
          <p class="ann-paper-text" dir="auto">${esc(note.text)}</p>
        </div>
        <div class="ann-paper-foot">
          <button type="button" class="btn btn-sm btn-yellow" id="btnPaperEdit">${ic('pencil')} تعديل</button>
          <button type="button" class="btn btn-sm btn-coral" id="btnPaperDelete">${ic('trash-2')} حذف</button>
        </div>
        <div class="ann-rz ann-rz-e" data-rz="e" aria-hidden="true"></div>
        <div class="ann-rz ann-rz-w" data-rz="w" aria-hidden="true"></div>
        <div class="ann-rz ann-rz-s" data-rz="s" aria-hidden="true"></div>
        <div class="ann-rz ann-rz-se" data-rz="se" aria-hidden="true"></div>
        <div class="ann-rz ann-rz-sw" data-rz="sw" title="اسحب لتكبير أو تصغير الورقة" aria-hidden="true"></div>
      </div>`;
    refreshIcons();

    const card = paperLayer.querySelector('#annPaperCard');
    const head = paperLayer.querySelector('#annPaperHead');

    function persistPaperSize() {
      const curArr = pageAnns(pageNum);
      const idxN = curArr.findIndex(x => x.id === note.id);
      if (idxN >= 0) {
        const fw = Math.round(card.offsetWidth);
        const fh = Math.round(card.offsetHeight);
        if (curArr[idxN].w !== fw || curArr[idxN].h !== fh) {
          curArr[idxN].w = fw;
          curArr[idxN].h = fh;
          dirtyAnn = true;
          updateAnnToolbar();
          schedulePersist();
        }
      }
    }

    function stepPaperSize(dw, dh) {
      const lim = paperLayer.parentElement.getBoundingClientRect();
      const narrow = window.matchMedia('(max-width:700px)').matches;
      const availW = Math.min(960, Math.max(210, Math.floor(lim.width - 14)));
      const availH = Math.min(780, Math.max(165, Math.floor(lim.height - 14)));
      const oldW = card.offsetWidth, oldH = card.offsetHeight;
      const oldLeft = parseFloat(card.style.left) || 0;
      const oldTop = parseFloat(card.style.top) || 0;
      const nw = narrow ? Math.round(lim.width - 16) : clamp(Math.round(oldW + dw), 210, availW);
      const nh = clamp(Math.round(oldH + (narrow ? dh * 1.45 : dh)), 175, availH);
      const nl = narrow ? 8 : clamp(Math.round(oldLeft - (nw - oldW) / 2), 6, Math.max(6, lim.width - nw - 6));
      const nt = narrow ? Math.max(8, Math.round(lim.height - nh - 10)) : clamp(Math.round(oldTop - (nh - oldH) / 2), 6, Math.max(6, lim.height - nh - 6));
      card.style.width = nw + 'px';
      card.style.height = nh + 'px';
      card.style.left = nl + 'px';
      card.style.top = nt + 'px';
      persistPaperSize();
    }

    paperLayer.querySelector('#btnPaperClose').addEventListener('click', closeNotePaper);
    paperLayer.querySelector('#btnPinAdjust').addEventListener('click', () => {
      const fresh = pageAnns(pageNum).find(x => x.id === note.id) || note;
      startAdjustNote(pageNum, fresh);
    });
    paperLayer.querySelector('#btnPaperShrink').addEventListener('click', () => stepPaperSize(-65, -55));
    paperLayer.querySelector('#btnPaperGrow').addEventListener('click', () => stepPaperSize(65, 55));

    // زر التعديل (يفتح نفس واجهة إنشاء الملاحظة)
    paperLayer.querySelector('#btnPaperEdit').addEventListener('click', () => {
      const fresh = pageAnns(pageNum).find(x => x.id === note.id) || note;
      closeNotePaper();
      openNoteDialog(pageNum, fresh.x, fresh.y, fresh);
    });

    // زر الحذف
    paperLayer.querySelector('#btnPaperDelete').addEventListener('click', () => {
      const before = clonePageAnns(pageNum);
      const after = before.filter(it => it.id !== note.id);
      commitPageChange(pageNum, before, after);
      closeNotePaper();
      toast('تم حذف الملاحظة.', 'info', 2200);
    });

    // تحريك الورقة المخططة بالسحب من الشريط العلوي (على الكمبيوتر والشاشات الواسعة فقط لتجنب خربطة الموبايل)
    head.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      if (window.matchMedia('(max-width:700px)').matches) return;
      e.preventDefault();
      try { head.setPointerCapture(e.pointerId); } catch (err) {}
      card.classList.add('dragging');
      const startX = e.clientX, startY = e.clientY;
      const origLeft = parseFloat(card.style.left) || 0;
      const origTop = parseFloat(card.style.top) || 0;
      const onMove = ev => {
        const lim = paperLayer.parentElement.getBoundingClientRect();
        const nl = clamp(origLeft + (ev.clientX - startX), 6, Math.max(6, lim.width - card.offsetWidth - 6));
        const nt = clamp(origTop + (ev.clientY - startY), 6, Math.max(6, lim.height - card.offsetHeight - 6));
        card.style.left = Math.round(nl) + 'px';
        card.style.top = Math.round(nt) + 'px';
      };
      const onUp = () => {
        card.classList.remove('dragging');
        head.removeEventListener('pointermove', onMove);
        head.removeEventListener('pointerup', onUp);
        head.removeEventListener('pointercancel', onUp);
      };
      head.addEventListener('pointermove', onMove);
      head.addEventListener('pointerup', onUp);
      head.addEventListener('pointercancel', onUp);
    });

    // تكبير وتصغير الورقة المخططة من أي حافة أو زاوية سفلية مع حفظ المقاس تلقائياً
    $$('[data-rz]', card).forEach(handle => {
      handle.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        const dir = handle.dataset.rz;
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}
        card.classList.add('resizing');
        const startX = e.clientX, startY = e.clientY;
        const origW = card.offsetWidth, origH = card.offsetHeight;
        const origLeft = parseFloat(card.style.left) || 0;
        const origTop = parseFloat(card.style.top) || 0;
        const origRight = origLeft + origW;
        const onMove = ev => {
          const lim = paperLayer.parentElement.getBoundingClientRect();
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (dir.includes('e')) {
            const maxW2 = Math.min(960, Math.floor(lim.width - origLeft - 6));
            card.style.width = clamp(Math.round(origW + dx), 210, Math.max(210, maxW2)) + 'px';
          } else if (dir.includes('w')) {
            const maxW2 = Math.min(960, Math.floor(origRight - 6));
            const nw = clamp(Math.round(origW - dx), 210, Math.max(210, maxW2));
            card.style.width = nw + 'px';
            card.style.left = Math.round(origRight - nw) + 'px';
          }
          if (dir.includes('s')) {
            const maxH2 = Math.min(780, Math.floor(lim.height - origTop - 6));
            card.style.height = clamp(Math.round(origH + dy), 165, Math.max(165, maxH2)) + 'px';
          }
        };
        const onUp = () => {
          card.classList.remove('resizing');
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onUp);
          handle.removeEventListener('pointercancel', onUp);
          persistPaperSize();
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onUp);
      });
    });
  }

  /* ----- رسائل وحوارات داخل العارض (بدون إغلاق العارض) ----- */
  function showLoading(text) {
    dialogOpen = false;
    msgEl.hidden = false;
    msgEl.innerHTML = `<div class="box"><div class="loading" style="padding:.4rem"><div><div class="sq"></div>${esc(text)}</div></div></div>`;
  }
  function hideMsg() {
    dialogOpen = false;
    msgEl.hidden = true;
    msgEl.innerHTML = '';
  }
  function showError(err) {
    dialogOpen = true;
    const n = err && err.name;
    let text = 'تعذّر فتح الملف.';
    if (n === 'PasswordException') text = 'لم تُدخل كلمة المرور الصحيحة للملف.';
    else if (n === 'InvalidPDFException') text = 'الملف تالف أو ليس PDF صالحاً.';
    else if (n === 'MissingPDFException') text = 'الملف غير موجود.';
    else if (err && err.message) text = 'تعذّر فتح الملف: ' + err.message;
    msgEl.hidden = false;
    msgEl.innerHTML = `<div class="box"><div style="font-size:2.4rem">⚠️</div><h3>${esc(text)}</h3>
      <div class="acts">
        <button class="btn btn-sm" data-v="iframe">${ic('file-text')} عارض المتصفح</button>
        <button class="btn btn-sm" data-v="tab">${ic('external-link')} فتح في تبويب</button>
        <button class="btn btn-sm btn-blue" data-v="dl-orig">${ic('download')} تحميل</button>
      </div></div>`;
    refreshIcons();
  }
  function askPassword(update, reason) {
    dialogOpen = true;
    msgEl.hidden = false;
    msgEl.innerHTML = `<div class="box"><div style="font-size:2.4rem">🔒</div><h3>الملف محمي بكلمة مرور</h3>
      ${reason === 2 ? '<div class="err">كلمة المرور غير صحيحة، حاول مجدداً.</div>' : ''}
      <form novalidate>
        <input class="input" type="password" name="pw" placeholder="أدخل كلمة المرور" autocomplete="off" aria-label="كلمة المرور">
        <button class="btn btn-yellow btn-lg" type="submit">${ic('lock-open')} فتح الملف</button>
      </form></div>`;
    refreshIcons();
    const form = msgEl.querySelector('form');
    const inp = form.elements.pw;
    setTimeout(() => inp.focus(), 30);
    form.addEventListener('submit', e => {
      e.preventDefault();
      const v = inp.value;
      if (!v) { inp.focus(); return; }
      showLoading('جاري فتح الملف…');
      update(v);
    });
  }

  function openNoteDialog(pageNum, x, y, existingNote) {
    activePointers.clear();
    closeNotePaper();
    setImmersive(false);
    if (mobAnnTrayOpen) setMobAnnTray(false);
    dialogOpen = true;
    let chosenColor = existingNote ? existingNote.c : annColor;
    msgEl.hidden = false;
    msgEl.innerHTML = `
      <div class="box" style="text-align:start">
        <h3 style="display:flex;align-items:center;gap:.45rem;width:100%">${ic('sticky-note')} ${existingNote ? 'تعديل الملاحظة' : 'ملاحظة جديدة'} <span class="badge mono" style="margin-inline-start:auto">ص ${pageNum}</span></h3>
        <form novalidate>
          <textarea class="input" name="noteText" dir="auto" maxlength="800" placeholder="اكتب ملاحظتك أو تلخيصك هنا…">${esc(existingNote ? existingNote.text : '')}</textarea>
          <div class="ann-note-colors" role="radiogroup" aria-label="لون الملاحظة">
            ${ANN_COLORS.map(c => `<button type="button" class="ann-col ${c.hex.toUpperCase() === chosenColor.toUpperCase() ? 'on' : ''}" data-nc="${c.hex}" style="--ac:${c.hex}" title="${c.name}" aria-label="${c.name}"></button>`).join('')}
          </div>
          <div class="acts">
            <button class="btn btn-sm btn-mint" type="submit" style="flex:1">${ic('save')} حفظ</button>
            ${existingNote ? `<button class="btn btn-sm btn-coral" type="button" id="btnDelNote">${ic('trash-2')} حذف</button>` : ''}
            <button class="btn btn-sm" type="button" id="btnCancelNote">إلغاء</button>
          </div>
        </form>
      </div>`;
    refreshIcons();
    const form = msgEl.querySelector('form');
    const ta = form.elements.noteText;
    setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 30);
    msgEl.querySelector('.ann-note-colors').addEventListener('click', e => {
      const b = e.target.closest('[data-nc]'); if (!b) return;
      chosenColor = b.dataset.nc;
      $$('[data-nc]', msgEl).forEach(x2 => x2.classList.toggle('on', x2 === b));
    });
    msgEl.querySelector('#btnCancelNote').addEventListener('click', hideMsg);
    const delBtn = msgEl.querySelector('#btnDelNote');
    if (delBtn && existingNote) {
      delBtn.addEventListener('click', () => {
        const before = clonePageAnns(pageNum);
        const after = before.filter(it => it.id !== existingNote.id);
        commitPageChange(pageNum, before, after);
        hideMsg();
        toast('تم حذف الملاحظة.', 'info', 2000);
      });
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      const txt = ta.value.trim();
      if (!txt) { toast('اكتب نص الملاحظة أولاً.', 'warn', 2400); ta.focus(); return; }
      const before = clonePageAnns(pageNum);
      let after;
      let savedNote;
      if (existingNote) {
        savedNote = { ...existingNote, text: txt, c: chosenColor };
        after = before.map(it => it.id === existingNote.id ? savedNote : it);
      } else {
        savedNote = { id: uid(), t: 'note', c: chosenColor, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000, text: txt };
        after = before.concat([savedNote]);
      }
      commitPageChange(pageNum, before, after);
      hideMsg();
      toast(existingNote ? 'تم تحديث الملاحظة ✔' : 'تمت إضافة الملاحظة ✔', 'success', 2000);
      if (existingNote) openNotePaper(pageNum, savedNote);
    });
  }

  function openClearPageDialog() {
    const existing = pageAnns(curPage);
    if (!existing.length) {
      toast('لا توجد تعديلات في الصفحة ' + curPage + ' لمسحها.', 'info', 2400);
      return;
    }
    dialogOpen = true;
    msgEl.hidden = false;
    msgEl.innerHTML = `
      <div class="box">
        <div style="font-size:2.1rem">🧹</div>
        <h3>مسح تعديلات الصفحة ${curPage}؟</h3>
        <p style="font-weight:700">سيتم مسح جميع التظليلات والرسوم والملاحظات في هذه الصفحة فقط (${existing.length} عنصر). يمكنك التراجع لاحقاً بزر التراجع.</p>
        <div class="acts">
          <button class="btn btn-sm btn-coral" id="btnDoClear" style="flex:1">${ic('trash-2')} نعم، امسح الصفحة</button>
          <button class="btn btn-sm" id="btnNoClear">إلغاء</button>
        </div>
      </div>`;
    refreshIcons();
    msgEl.querySelector('#btnNoClear').addEventListener('click', hideMsg);
    msgEl.querySelector('#btnDoClear').addEventListener('click', () => {
      const before = clonePageAnns(curPage);
      commitPageChange(curPage, before, []);
      hideMsg();
      toast('تم مسح تعديلات الصفحة ' + curPage + '.', 'info', 2400);
    });
  }

  function openDownloadDialog() {
    if (!countLectureAnnotations(annotations)) {
      downloadLecture(id);
      return;
    }
    dialogOpen = true;
    msgEl.hidden = false;
    msgEl.innerHTML = `
      <div class="box">
        <div style="font-size:2.1rem">📥</div>
        <h3>تحميل المحاضرة (PDF)</h3>
        <p style="font-weight:700">تحتوي هذه المحاضرة على تعديلات وملاحظات محفوظة. اختر النسخة التي تريد تحميلها:</p>
        <div class="acts" style="flex-direction:column">
          <button class="btn btn-mint btn-block" id="btnDlAnn">${ic('highlighter')} تحميل PDF مع التعديلات والملاحظات</button>
          <button class="btn btn-block" id="btnDlRaw">${ic('file-text')} تحميل الملف الأصلي بدون تعديلات</button>
          <button class="btn btn-sm btn-block" id="btnDlCancel">إلغاء</button>
        </div>
      </div>`;
    refreshIcons();
    msgEl.querySelector('#btnDlCancel').addEventListener('click', hideMsg);
    msgEl.querySelector('#btnDlRaw').addEventListener('click', () => { hideMsg(); downloadLecture(id); });
    msgEl.querySelector('#btnDlAnn').addEventListener('click', () => { exportAnnotatedPdf(); });
  }

  async function exportAnnotatedPdf() {
    if (!pdfDoc || !numPages) return;
    exportCancelled = false;
    dialogOpen = true;
    msgEl.hidden = false;
    msgEl.innerHTML = `
      <div class="box">
        <h3>جاري تصدير PDF مع التعديلات…</h3>
        <div class="progress" style="width:100%"><i id="expBar" style="width:0%"></i></div>
        <div style="font-weight:800" id="expLbl">تجهيز الصفحة 1 من ${numPages}…</div>
        <button class="btn btn-sm btn-coral" id="btnExpCancel">إلغاء</button>
      </div>`;
    msgEl.querySelector('#btnExpCancel').addEventListener('click', () => { exportCancelled = true; });
    const bar = msgEl.querySelector('#expBar');
    const lbl = msgEl.querySelector('#expLbl');
    const expScale = numPages > 45 ? 1.3 : 1.6;
    const outPages = [];
    try {
      for (let n = 1; n <= numPages; n++) {
        if (closed || exportCancelled) { hideMsg(); return; }
        lbl.textContent = `تجهيز الصفحة ${n} من ${numPages}…`;
        bar.style.width = Math.round(((n - 1) / numPages) * 100) + '%';
        const pg = await pdfDoc.getPage(n);
        const unit = pageViewport(pg, 1);
        const vp = pageViewport(pg, expScale);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.floor(vp.width));
        c.height = Math.max(1, Math.floor(vp.height));
        const ctx = c.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise;
        pg.cleanup();
        const anns = pageAnns(n);
        for (const it of anns) {
          if (it.t !== 'note' && it.t !== 'tape') drawAnnotationItem(ctx, c.width, c.height, it, true);
        }
        for (const it of anns) {
          if (it.t === 'tape') drawAnnotationItem(ctx, c.width, c.height, { ...it, _revealed: revealedTapes.has(it.id) }, true);
        }
        for (const it of anns) {
          if (it.t === 'note') drawAnnotationItem(ctx, c.width, c.height, it, true);
        }
        const jpgBlob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
        if (!jpgBlob) throw new Error('نفدت ذاكرة المتصفح أثناء تجهيز الصفحة ' + n + '. جرّب إغلاق التبويبات الأخرى.');
        const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
        outPages.push({ ptW: unit.width, ptH: unit.height, pxW: c.width, pxH: c.height, jpeg: jpgBytes });
        c.width = 0; c.height = 0;
        await sleep(0);
      }
      if (closed || exportCancelled) { hideMsg(); return; }
      bar.style.width = '100%';
      lbl.textContent = 'جاري تجميع ملف الـ PDF…';
      await sleep(10);
      const outPdf = buildPdfFromJpegs(outPages);
      const base = (l.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'lecture');
      saveBlobAs(outPdf, base + '-معدل.pdf');
      hideMsg();
      toast('تم تحميل المحاضرة مع جميع التعديلات بنجاح ✔', 'success', 4000);
    } catch (err) {
      console.error('Export annotated PDF error:', err);
      hideMsg();
      toast('تعذّر تصدير الملف المعدّل: ' + friendlyError(err), 'error', 6500);
    }
  }

  /* ----- حفظ آخر صفحة + التعديلات والملاحظات ----- */
  function flush(manual) {
    clearTimeout(saveTimer);
    if (!numPages) return Promise.resolve();
    const cur = state.lectures.find(x => x.id === id);
    if (!cur) return Promise.resolve();
    const curRot = ((Math.round((Number(cur.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
    const rotChanged = curRot !== userRot || dirtyRot;
    const pageChanged = cur.lastPage !== curPage || cur.pages !== numPages;
    const hadDirtyAnn = dirtyAnn;
    const hadDirtyBm = dirtyBm;
    const needOpened = !openedStamped;
    if (!pageChanged && !hadDirtyAnn && !hadDirtyBm && !rotChanged && !needOpened) {
      if (manual) toast('كل تعديلاتك محفوظة بالفعل ✔', 'success', 2000);
      return Promise.resolve();
    }
    const now = Date.now();
    const cleanAnn = sanitizeAnnotations(annotations);
    const cleanBm = sanitizeBookmarks(Array.from(bookmarks), numPages);
    const rec = { ...cur, lastPage: curPage, pages: numPages, lastOpenedAt: Math.max(Number(cur.lastOpenedAt) || 0, openTs), updatedAt: now };
    if (userRot) rec.rotation = userRot;
    else delete rec.rotation;
    if (pageChanged || rotChanged) rec.progressUpdatedAt = now;
    if (hadDirtyAnn) rec.annotationsUpdatedAt = now;
    if (hadDirtyBm) rec.bookmarksUpdatedAt = now;
    if (Object.keys(cleanAnn).length) rec.annotations = cleanAnn;
    else delete rec.annotations;
    if (cleanBm.length) rec.bookmarks = cleanBm;
    else delete rec.bookmarks;
    return dbPutLecture(rec, null).then(() => {
      state.lectures = state.lectures.map(x => x.id === id ? rec : x);
      openedStamped = true;
      if (hadDirtyAnn) dirtyAnn = false;
      if (hadDirtyBm) dirtyBm = false;
      if (rotChanged) dirtyRot = false;
      updateAnnToolbar();
      // تأخير أطول قليلاً للمزامنة إذا كان التغيير قلب صفحة فقط لتقليل استهلاك البيانات
      const syncDelay = (hadDirtyAnn || hadDirtyBm) ? 2500 : 8000;
      window.DriveSync && window.DriveSync.notifyChange(syncDelay);
      if (manual) toast('تم حفظ التعديلات والملاحظات بنجاح ✔', 'success', 2600);
    }).catch(err => {
      console.warn('تعذّر حفظ التعديلات', err);
      if (hadDirtyAnn) dirtyAnn = true;
      if (hadDirtyBm) dirtyBm = true;
      if (rotChanged) dirtyRot = true;
      updateAnnToolbar();
      toast('تعذّر الحفظ: ' + friendlyError(err), 'error', 5500);
    });
  }
  const schedulePersist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => flush(false), 900); };

  /* ----- الصفحات ----- */
  function updateNav() {
    prevBtn.disabled = !numPages || curPage <= 1;
    nextBtn.disabled = !numPages || curPage >= numPages;
    if (pdfReadProg) {
      const pct = numPages ? Math.min(100, Math.round((curPage / numPages) * 100)) : 0;
      pdfReadProg.style.width = pct + '%';
    }
    updateBookmarkBtn();
  }
  function setPage(n) {
    curPage = n;
    if (document.activeElement !== pgInput) pgInput.value = n;
    updateNav();
    schedulePersist();
  }
  function pageFromScroll() {
    const mid = scrollEl.scrollTop + scrollEl.clientHeight * 0.3;
    let lo = 0, hi = pages.length - 1;
    while (lo < hi) {
      const k = (lo + hi + 1) >> 1;
      if (pages[k].el.offsetTop <= mid) lo = k; else hi = k - 1;
    }
    return lo + 1;
  }
  function goTo(n, behavior) {
    if (!numPages) return;
    n = clamp(Math.round(n) || 1, 1, numPages);
    const p = pages[n - 1];
    const smooth = behavior === 'smooth' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollEl.scrollTo({ top: Math.max(0, p.el.offsetTop - 10), behavior: smooth ? 'smooth' : 'auto' });
    setPage(n);
  }
  function prevPage() {
    const p = pages[curPage - 1];
    if (p && scrollEl.scrollTop - p.el.offsetTop > 40) goTo(curPage, 'smooth'); else goTo(curPage - 1, 'smooth');
  }

  function releasePage(p) {
    p.wanted = false;
    if (p.task) { try { p.task.cancel(); } catch (e) {} p.task = null; }
    if (p.canvas) { p.canvas.width = 0; p.canvas.height = 0; p.canvas.remove(); p.canvas = null; }
    if (p.textLayer) { p.textLayer.remove(); p.textLayer = null; }
    if (p.annCanvas) { p.annCanvas.width = 0; p.annCanvas.height = 0; p.annCanvas.remove(); p.annCanvas = null; }
    p.vp = null;
    p.rendered = false;
  }
  async function renderPage(p) {
    if (closed || p.rendered) return;
    if (p.rendering && p.renderGen === generation) return;
    const gen = generation, myScale = scale;
    p.rendering = true; p.renderGen = gen;
    let page = null;
    try {
      page = await pdfDoc.getPage(p.n);
      if (closed || gen !== generation || !p.wanted) return;
      const unit = pageViewport(page, 1);
      p.bw = unit.width; p.bh = unit.height;
      const vp = pageViewport(page, myScale);
      const cssW = Math.round(vp.width), cssH = Math.round(vp.height);
      p.el.style.width = cssW + 'px'; p.el.style.height = cssH + 'px';
      const touchOpt = isTouchDev();
      const dpr = window.devicePixelRatio || 1;
      let os = touchOpt
        ? Math.min(3.5, Math.max(Math.min(dpr, 3), 1200 / Math.max(1, cssW)))
        : Math.min(dpr, 2.5);
      const MAX_PIXELS = touchOpt ? 9000000 : 16000000;
      if (cssW * cssH * os * os > MAX_PIXELS) os = Math.sqrt(MAX_PIXELS / (cssW * cssH));
      os = Math.max(os, 0.5);
      const canvas = document.createElement('canvas');
      canvas.className = 'pdf-bg-canvas';
      canvas.width = Math.max(1, Math.round(cssW * os));
      canvas.height = Math.max(1, Math.round(cssH * os));
      const sx = canvas.width / vp.width;
      const sy = canvas.height / vp.height;
      const ctx = canvas.getContext('2d', { alpha: false });
      const task = page.render({ canvasContext: ctx, viewport: vp, transform: [sx, 0, 0, sy, 0, 0], background: '#ffffff' });
      p.task = task;
      try { await task.promise; } finally { if (p.task === task) p.task = null; }
      if (closed || gen !== generation || !p.wanted) { canvas.width = 0; canvas.height = 0; return; }
      p.el.insertBefore(canvas, p.el.firstChild);
      p.canvas = canvas; p.vp = vp; p.rendered = true;
      if (p.n === 1 && (!thumbCaptured || dirtyRot)) {
        thumbCaptured = true;
        captureThumbFromCanvas(id, canvas);
      }
      // توليد بطاقات Image Occlusion تلقائياً لأي شرائط إخفاء موجودة على الصفحة
      if (window.StudyEngine) {
        const pageTapes = pageAnns(p.n).filter(x => x.t === 'tape');
        if (pageTapes.length) {
          (async () => {
            let addedAny = false;
            for (const tp of pageTapes) {
              const cid = `occ_${id}_${tp.id}`;
              if (!(state.cardsCache || []).some(c => c.id === cid)) {
                const rec = await window.StudyEngine.upsertTapeOcclusionCard({
                  lectureId: id, subjectId: l.subjectId, pageNum: p.n, tape: tp, srcCanvas: canvas
                });
                if (rec) addedAny = true;
              }
            }
            if (addedAny) state.cardsCache = await window.StudyEngine.getAllCards();
          })();
        }
      }
      drawPageAnnotations(p);
      renderPageTapes(p);
      renderPageNotes(p);
      if (searchQuery || !touchOpt) {
        try {
          const entry = await extractPageText(p.n, page);
          if (!closed && gen === generation && p.wanted && p.rendered) {
            renderTextLayer(p, vp, entry);
          }
        } catch (te) {}
      } else {
        scheduleIdleTextLayers();
      }
    } catch (err) {
      if (!(err && err.name === 'RenderingCancelledException') && !closed) {
        console.error('فشل رسم الصفحة', p.n, err);
        p.el.dataset.n = '⚠ ' + p.n;
      }
    } finally {
      if (page) { try { page.cleanup(); } catch (e) {} }
      if (p.renderGen === gen) {
        p.rendering = false;
        if (!closed && gen === generation && p.wanted && !p.rendered) {
          renderPage(p);
        }
      }
    }
  }
  let idleTextTimer = null;
  function scheduleIdleTextLayers() {
    clearTimeout(idleTextTimer);
    if (closed || !numPages) return;
    idleTextTimer = setTimeout(async () => {
      if (closed || isScrolling) return;
      const gen = generation;
      for (const p of pages) {
        if (closed || gen !== generation || isScrolling) return;
        if (p.wanted && p.rendered && p.vp && !p.textLayer) {
          try {
            const entry = await extractPageText(p.n, null);
            if (!closed && gen === generation && p.wanted && p.rendered && p.vp && !p.textLayer) {
              renderTextLayer(p, p.vp, entry);
            }
          } catch (te) {}
          await sleep(0);
        }
      }
    }, 220);
  }

  function observe() {
    if (io) io.disconnect();
    const margin = isTouchDev() ? '35% 0px 35% 0px' : '60% 0px 60% 0px';
    io = new IntersectionObserver(entries => {
      entries.forEach(en => {
        const p = en.target.__p; if (!p) return;
        if (en.isIntersecting) { p.wanted = true; renderPage(p); drawPageAnnotations(p); renderPageTapes(p); renderPageNotes(p); }
        else { p.wanted = false; releasePage(p); }
      });
    }, { root: scrollEl, rootMargin: margin });
    pages.forEach(p => io.observe(p.el));
  }
  function updateZoomLabel() { zoomLbl.textContent = Math.round(scale * 100) + '%'; }
  function layoutAll() {
    generation++;
    pages.forEach(p => {
      releasePage(p);
      p.el.style.width = Math.round((p.bw || baseW) * scale) + 'px';
      p.el.style.height = Math.round((p.bh || baseH) * scale) + 'px';
      renderPageTapes(p);
      renderPageNotes(p, true);
    });
    refreshIcons();
    observe();
    updateZoomLabel();
  }
  function fitScale() {
    const cs = getComputedStyle(scrollEl);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const avail = scrollEl.clientWidth - pad - 12;
    return clamp(avail / baseW, 0.2, 3);
  }
  function setScale(ns, cx, cy, manual) {
    if (cx === undefined) cx = scrollEl.clientWidth / 2;
    if (cy === undefined) cy = scrollEl.clientHeight / 2;
    ns = clamp(ns, 0.25, 5);
    if (manual !== false) fitMode = false;
    if (Math.abs(ns - scale) < 0.001) return;
    const rx = (scrollEl.scrollLeft + cx) / Math.max(1, scrollEl.scrollWidth);
    const ry = (scrollEl.scrollTop + cy) / Math.max(1, scrollEl.scrollHeight);
    scale = ns;
    layoutAll();
    scrollEl.scrollLeft = rx * scrollEl.scrollWidth - cx;
    scrollEl.scrollTop = ry * scrollEl.scrollHeight - cy;
  }
  const zoomBy = f => setScale(scale * f);
  function fitWidth() { fitMode = true; setScale(fitScale(), undefined, undefined, false); updateZoomLabel(); }

  /* ----- منطق الرسم والتحديد والممحاة ----- */
  function pointToSegDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-10) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  function hitTestItem(item, nx, ny) {
    if (item.t === 'hl' || item.t === 'pen') {
      const thr = Math.max((item.w || 0.01) * 0.85, 0.02);
      const pts = item.pts || [];
      if (pts.length === 1) return Math.hypot(nx - pts[0][0], ny - pts[0][1]) <= thr;
      for (let i = 0; i < pts.length - 1; i++) {
        if (pointToSegDist(nx, ny, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= thr) return true;
      }
      return false;
    }
    if (item.t === 'line') {
      return pointToSegDist(nx, ny, item.x1, item.y1, item.x2, item.y2) <= Math.max((item.w || 0.006) * 1.4, 0.02);
    }
    if (item.t === 'rect' || item.t === 'tape') {
      const minX = Math.min(item.x1, item.x2), maxX = Math.max(item.x1, item.x2);
      const minY = Math.min(item.y1, item.y2), maxY = Math.max(item.y1, item.y2);
      const pad = 0.015;
      return nx >= minX - pad && nx <= maxX + pad && ny >= minY - pad && ny <= maxY + pad;
    }
    if (item.t === 'note') {
      return Math.hypot(nx - item.x, ny - item.y) <= 0.035;
    }
    return false;
  }
  function normCoords(pageEl, e) {
    const r = pageEl.getBoundingClientRect();
    return [
      clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1),
      clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1)
    ];
  }
  function eraseAt(p, nx, ny) {
    const list = pageAnns(p.n);
    if (!list.length) return;
    let hitIdx = -1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (hitTestItem(list[i], nx, ny)) { hitIdx = i; break; }
    }
    if (hitIdx < 0) return;
    const before = clonePageAnns(p.n);
    const after = before.filter((_, idx2) => idx2 !== hitIdx);
    commitPageChange(p.n, before, after);
  }

  pagesEl.addEventListener('pointerdown', e => {
    if (closed || !numPages || dialogOpen) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    activePointers.add(e.pointerId);
    if (activePointers.size > 1) {
      // إصبعان = تكبير/تصغير بالقرص: ألغِ أي رسم فردي جارٍ
      if (activeDraw) {
        const dp = activeDraw.p;
        activeDraw = null;
        drawPageAnnotations(dp);
      }
      return;
    }
    // وضع نقل الملاحظة: ضغطة واحدة على أي مكان بالصفحة تنقل الدبوس فوراً، أو اسحب الدبوس مباشرة
    if (adjustNote) {
      const pageEl = e.target.closest('.pdf-page');
      if (!pageEl || !pageEl.__p) return;
      const p = pageEl.__p;
      if (p.n !== adjustNote.pageNum) {
        toast('يمكنك نقل الملاحظة داخل الصفحة ' + adjustNote.pageNum + ' فقط.', 'info', 2200);
        return;
      }
      const adjPin = e.target.closest('.ann-pin.adjusting');
      if (adjPin) {
        e.preventDefault();
        e.stopPropagation();
        try { adjPin.setPointerCapture(e.pointerId); } catch (err) {}
        adjPin.classList.add('dragging');
        pinAction = {
          mode: 'adj-drag', p, pinEl: adjPin, pointerId: e.pointerId,
          startX: e.clientX, startY: e.clientY, moved: true
        };
        return;
      }
      const [nx, ny] = normCoords(pageEl, e);
      adjustNote.curX = Math.round(clamp(nx, 0.02, 0.98) * 10000) / 10000;
      adjustNote.curY = Math.round(clamp(ny, 0.02, 0.98) * 10000) / 10000;
      syncAdjustPinDom();
      return;
    }

    const pin = e.target.closest('.ann-pin');
    if (pin) {
      e.stopPropagation();
      const pn = parseInt(pin.dataset.notePage, 10);
      const nid = pin.dataset.noteId;
      const found = pageAnns(pn).find(x => x.id === nid);
      if (!found) return;
      if (tool === 'eraser') {
        if (openPaper && openPaper.noteId === nid) closeNotePaper();
        const before = clonePageAnns(pn);
        commitPageChange(pn, before, before.filter(x => x.id !== nid));
        return;
      }
      const pageEl = pin.closest('.pdf-page');
      if (!pageEl || !pageEl.__p) return;
      const p = pageEl.__p;
      if (p.n !== curPage) setPage(p.n);

      // على الموبايل/اللمس: اللمس العادي يفتح الملاحظة فقط ولا يخطف التمرير، والتحريك يتم عبر زر (نقل/حجم) المريح
      if (e.pointerType !== 'mouse') {
        pinAction = {
          mode: 'tap', p, pinEl: pin, note: found, pointerId: e.pointerId,
          startX: e.clientX, startY: e.clientY, moved: false
        };
        return;
      }

      e.preventDefault();
      const isRz = !!e.target.closest('[data-note-rz]');
      try { pin.setPointerCapture(e.pointerId); } catch (err) {}
      if (isRz) {
        const pr = pin.getBoundingClientRect();
        const cx = pr.left + pr.width / 2;
        const cy = pr.top + pr.height / 2;
        const d0 = Math.max(12, Math.hypot(e.clientX - cx, e.clientY - cy));
        const startS = Math.max(0.5, Math.min(2.6, Number(found.s) || 1));
        pin.dataset.sc = Math.round(startS * 100) + '%';
        pin.classList.add('resizing');
        pinAction = {
          mode: 'resize', p, pinEl: pin, note: found, pointerId: e.pointerId,
          startX: e.clientX, startY: e.clientY, cx, cy, d0, startS,
          curS: startS, moved: false
        };
      } else {
        pinAction = {
          mode: 'drag', p, pinEl: pin, note: found, pointerId: e.pointerId,
          startX: e.clientX, startY: e.clientY,
          curX: found.x, curY: found.y, moved: false
        };
      }
      return;
    }
    const tapeEl = e.target.closest('.ann-tape');
    if (tapeEl) {
      const pn = parseInt(tapeEl.dataset.tapePage, 10);
      const tid = tapeEl.dataset.tapeId;
      if (tool === 'eraser') {
        e.preventDefault();
        e.stopPropagation();
        const before = clonePageAnns(pn);
        commitPageChange(pn, before, before.filter(x => x.id !== tid));
        return;
      }
      if (tool === 'pan') {
        e.stopPropagation();
        tapeTap = { id: tid, pageNum: pn, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
        return;
      }
    }
    if (tool === 'pan') return;
    const pageEl = e.target.closest('.pdf-page');
    if (!pageEl || !pageEl.__p) return;
    const p = pageEl.__p;
    if (p.n !== curPage) setPage(p.n);
    const [nx, ny] = normCoords(pageEl, e);

    if (tool === 'note') {
      e.preventDefault();
      openNoteDialog(p.n, nx, ny, null);
      return;
    }
    if (tool === 'eraser') {
      e.preventDefault();
      try { pageEl.setPointerCapture(e.pointerId); } catch (err) {}
      activeDraw = { mode: 'eraser', p, pointerId: e.pointerId };
      eraseAt(p, nx, ny);
      return;
    }
    if (tool === 'crop') {
      e.preventDefault();
      try { pageEl.setPointerCapture(e.pointerId); } catch (err) {}
      if (cropOverlayEl) cropOverlayEl.remove();
      cropOverlayEl = document.createElement('div');
      cropOverlayEl.className = 'crop-box-live';
      cropOverlayEl.style.left = (nx * 100) + '%';
      cropOverlayEl.style.top = (ny * 100) + '%';
      cropOverlayEl.style.width = '0%';
      cropOverlayEl.style.height = '0%';
      pageEl.appendChild(cropOverlayEl);
      activeDraw = { mode: 'crop', p, pointerId: e.pointerId, x1: nx, y1: ny, x2: nx, y2: ny };
      return;
    }

    e.preventDefault();
    try { pageEl.setPointerCapture(e.pointerId); } catch (err) {}
    const sz = ANN_SIZES[sizeIdx];
    const r4 = v => Math.round(v * 10000) / 10000;
    let item;
    if (tool === 'hl' || tool === 'pen') {
      item = { id: uid(), t: tool, c: annColor, w: tool === 'hl' ? sz.hl : sz.pen, pts: [[r4(nx), r4(ny)]] };
    } else if (tool === 'line') {
      item = { id: uid(), t: 'line', c: annColor, w: sz.line, x1: r4(nx), y1: r4(ny), x2: r4(nx), y2: r4(ny) };
    } else if (tool === 'rect') {
      item = { id: uid(), t: 'rect', c: annColor, w: sz.rect, x1: r4(nx), y1: r4(ny), x2: r4(nx), y2: r4(ny) };
    } else if (tool === 'tape') {
      const hh = (sz.tape || 0.036) / 2;
      item = { id: uid(), t: 'tape', c: annColor, x1: r4(nx), y1: r4(clamp(ny - hh, 0, 1)), x2: r4(nx), y2: r4(clamp(ny + hh, 0, 1)) };
    }
    if (!item) return;
    activeDraw = { mode: tool, p, pointerId: e.pointerId, item, startX: r4(nx), startY: r4(ny), tapeHalfH: (sz.tape || 0.036) / 2 };
    drawPageAnnotations(p, item);
  });

  pagesEl.addEventListener('pointermove', e => {
    if (tapeTap && tapeTap.pointerId === e.pointerId) {
      if (activePointers.size > 1 || Math.hypot(e.clientX - tapeTap.startX, e.clientY - tapeTap.startY) >= 10) {
        tapeTap.moved = true;
      }
      return;
    }
    if (pinAction && pinAction.pointerId === e.pointerId) {
      if (activePointers.size > 1) {
        if (pinAction.mode === 'tap') pinAction.moved = true;
        return;
      }
      const dx = e.clientX - pinAction.startX;
      const dy = e.clientY - pinAction.startY;
      if (pinAction.mode === 'tap') {
        if (Math.hypot(dx, dy) >= 12) pinAction.moved = true;
        return;
      }
      e.preventDefault();
      if (pinAction.mode === 'adj-drag' && adjustNote) {
        const [nx, ny] = normCoords(pinAction.p.el, e);
        adjustNote.curX = Math.round(clamp(nx, 0.02, 0.98) * 10000) / 10000;
        adjustNote.curY = Math.round(clamp(ny, 0.02, 0.98) * 10000) / 10000;
        syncAdjustPinDom();
        return;
      }
      const minThr = pinAction.mode === 'resize' ? 3 : 5;
      if (!pinAction.moved && Math.hypot(dx, dy) >= minThr) {
        pinAction.moved = true;
        if (pinAction.mode === 'drag') pinAction.pinEl.classList.add('dragging');
      }
      if (!pinAction.moved) return;
      if (pinAction.mode === 'drag') {
        const [nx, ny] = normCoords(pinAction.p.el, e);
        pinAction.curX = Math.round(clamp(nx, 0.02, 0.98) * 10000) / 10000;
        pinAction.curY = Math.round(clamp(ny, 0.02, 0.98) * 10000) / 10000;
        pinAction.pinEl.style.left = (pinAction.curX * 100).toFixed(2) + '%';
        pinAction.pinEl.style.top = (pinAction.curY * 100).toFixed(2) + '%';
      } else if (pinAction.mode === 'resize') {
        const d1 = Math.hypot(e.clientX - pinAction.cx, e.clientY - pinAction.cy);
        pinAction.curS = Math.round(clamp(pinAction.startS * (d1 / pinAction.d0), 0.5, 2.6) * 100) / 100;
        pinAction.pinEl.style.setProperty('--ps', String(pinAction.curS));
        pinAction.pinEl.dataset.sc = Math.round(pinAction.curS * 100) + '%';
      }
      return;
    }
    if (!activeDraw || activeDraw.pointerId !== e.pointerId) return;
    if (activePointers.size > 1) return;
    e.preventDefault();
    const p = activeDraw.p;
    const [nx, ny] = normCoords(p.el, e);
    if (activeDraw.mode === 'eraser') {
      eraseAt(p, nx, ny);
      return;
    }
    if (activeDraw.mode === 'crop') {
      activeDraw.x2 = nx; activeDraw.y2 = ny;
      if (cropOverlayEl) {
        const ax = Math.min(activeDraw.x1, nx), bx = Math.max(activeDraw.x1, nx);
        const ay = Math.min(activeDraw.y1, ny), by = Math.max(activeDraw.y1, ny);
        cropOverlayEl.style.left = (ax * 100).toFixed(2) + '%';
        cropOverlayEl.style.top = (ay * 100).toFixed(2) + '%';
        cropOverlayEl.style.width = ((bx - ax) * 100).toFixed(2) + '%';
        cropOverlayEl.style.height = ((by - ay) * 100).toFixed(2) + '%';
      }
      return;
    }
    const r4 = v => Math.round(v * 10000) / 10000;
    const item = activeDraw.item;
    if (item.t === 'hl' || item.t === 'pen') {
      const py = (item.t === 'hl' && e.shiftKey) ? activeDraw.startY : r4(ny);
      const px = r4(nx);
      const last = item.pts[item.pts.length - 1];
      if (!last || Math.hypot(px - last[0], py - last[1]) >= 0.0025) {
        item.pts.push([px, py]);
        drawPageAnnotations(p, item);
      }
    } else if (item.t === 'line') {
      let x2 = r4(nx), y2 = r4(ny);
      // استقامة تلقائية خفيفة للتسطير الأفقي أو عند ضغط Shift
      if (e.shiftKey || Math.abs(y2 - item.y1) < 0.012) y2 = item.y1;
      item.x2 = x2; item.y2 = y2;
      drawPageAnnotations(p, item);
    } else if (item.t === 'rect') {
      item.x2 = r4(nx); item.y2 = r4(ny);
      drawPageAnnotations(p, item);
    } else if (item.t === 'tape') {
      const dy = Math.abs(ny - activeDraw.startY);
      item.x1 = activeDraw.startX;
      item.x2 = r4(nx);
      if (dy < 0.022) {
        const cy = (activeDraw.startY + ny) * 0.5;
        item.y1 = r4(clamp(cy - activeDraw.tapeHalfH, 0, 1));
        item.y2 = r4(clamp(cy + activeDraw.tapeHalfH, 0, 1));
      } else {
        item.y1 = activeDraw.startY;
        item.y2 = r4(ny);
      }
      drawPageAnnotations(p, item);
    }
  });

  function finishPointer(e, cancelled) {
    activePointers.delete(e.pointerId);
    if (tapeTap && tapeTap.pointerId === e.pointerId) {
      const tt = tapeTap;
      tapeTap = null;
      if (!cancelled && !tt.moved) toggleTapeReveal(tt.id, tt.pageNum);
      return;
    }
    if (pinAction && pinAction.pointerId === e.pointerId) {
      const pa = pinAction;
      pinAction = null;
      pa.pinEl.classList.remove('dragging', 'resizing');
      if (pa.mode !== 'adj-drag') delete pa.pinEl.dataset.sc;
      try { pa.pinEl.releasePointerCapture(e.pointerId); } catch (err) {}
      if (pa.mode === 'adj-drag') return;
      if (pa.mode === 'tap') {
        if (!cancelled && !pa.moved) openNotePaper(pa.p.n, pa.note);
        return;
      }
      if (cancelled) { renderPageNotes(pa.p); return; }
      if (pa.mode === 'drag') {
        if (pa.moved) {
          const before = clonePageAnns(pa.p.n);
          const after = before.map(it => it.id === pa.note.id ? { ...it, x: pa.curX, y: pa.curY } : it);
          commitPageChange(pa.p.n, before, after);
        } else {
          openNotePaper(pa.p.n, pa.note);
        }
      } else if (pa.mode === 'resize' && pa.moved) {
        const before = clonePageAnns(pa.p.n);
        const after = before.map(it => it.id === pa.note.id ? { ...it, s: pa.curS } : it);
        commitPageChange(pa.p.n, before, after);
      }
      return;
    }
    if (!activeDraw || activeDraw.pointerId !== e.pointerId) return;
    const d = activeDraw;
    activeDraw = null;
    try { d.p.el.releasePointerCapture(e.pointerId); } catch (err) {}
    if (d.mode === 'eraser') return;
    if (d.mode === 'crop') {
      if (cropOverlayEl) { cropOverlayEl.remove(); cropOverlayEl = null; }
      if (cancelled || !d.p.canvas) return;
      const ax = Math.min(d.x1, d.x2), bx = Math.max(d.x1, d.x2);
      const ay = Math.min(d.y1, d.y2), by = Math.max(d.y1, d.y2);
      if ((bx - ax) < 0.03 || (by - ay) < 0.03) return;
      const cv = d.p.canvas;
      const sx = Math.floor(ax * cv.width), sy = Math.floor(ay * cv.height);
      const sw = Math.max(20, Math.floor((bx - ax) * cv.width));
      const sh = Math.max(20, Math.floor((by - ay) * cv.height));
      const out = document.createElement('canvas');
      const sc = Math.min(1, 960 / sw);
      out.width = Math.max(1, Math.round(sw * sc));
      out.height = Math.max(1, Math.round(sh * sc));
      const ctx = out.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(cv, sx, sy, sw, sh, 0, 0, out.width, out.height);
      out.toBlob(async cropBlob => {
        out.width = 0; out.height = 0;
        if (!cropBlob) return;
        setTool('pan');
        const previewUrl = URL.createObjectURL(cropBlob);
        const cm = openModal({
          cls: 'modal-sm', stack: true,
          onClose: () => URL.revokeObjectURL(previewUrl),
          html: `
            <div class="modal-head" style="background:var(--accent)">${ic('scissors')}<h2>لقطة مقصوصة من ص ${d.p.n}</h2>
              <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
            <div class="modal-body">
              <img src="${previewUrl}" alt="اللقطة المقصوصة" style="width:100%;max-height:220px;object-fit:contain;background:#fff;border:2px solid var(--border);border-radius:4px">
              <label class="field"><span class="lbl">عنوان اللقطة (اختياري)</span>
                <input class="input" id="cropCapInp" maxlength="120" placeholder="مثال: مخطط دورة العملية / قانون أوم" autocomplete="off"></label>
              <div class="modal-foot">
                <button type="button" class="btn btn-yellow grow" id="btnCropNb">${ic('notebook-pen')} حفظ في الدفتر</button>
                <button type="button" class="btn btn-mint grow" id="btnCropCard">${ic('brain')} كبطاقة استذكار</button>
              </div>
            </div>`
        });
        cm.querySelector('#btnCropNb').addEventListener('click', async () => {
          const cap = cm.querySelector('#cropCapInp').value.trim();
          closeModal();
          if (window.StudyEngine) {
            await window.StudyEngine.addNotebookSnapshot(id, d.p.n, cropBlob, cap);
            nbData = await window.StudyEngine.getNotebook(id);
            await toggleNotebook(true);
            toast('تم حفظ اللقطة في دفتر المحاضرة ✔', 'success', 2500);
          }
        });
        cm.querySelector('#btnCropCard').addEventListener('click', () => {
          closeModal();
          openAddFlashcardModal(l.subjectId, id, d.p.n, cropBlob);
        });
      }, 'image/jpeg', 0.85);
      return;
    }
    if (cancelled) { drawPageAnnotations(d.p); return; }
    const it = d.item;
    if ((it.t === 'line' || it.t === 'rect') && Math.hypot(it.x2 - it.x1, it.y2 - it.y1) < 0.006) {
      drawPageAnnotations(d.p);
      return;
    }
    if (it.t === 'tape') {
      const ax = Math.min(it.x1, it.x2), bx = Math.max(it.x1, it.x2);
      const ay = Math.min(it.y1, it.y2), by = Math.max(it.y1, it.y2);
      if ((bx - ax) < 0.015) {
        drawPageAnnotations(d.p);
        return;
      }
      it.x1 = ax; it.x2 = bx; it.y1 = ay; it.y2 = by;
    }
    if ((it.t === 'hl' || it.t === 'pen') && Array.isArray(it.pts) && it.pts.length > 4) {
      it.pts = simplifyPoints(it.pts, 0.0018);
    }
    const before = clonePageAnns(d.p.n);
    const after = before.concat([it]);
    commitPageChange(d.p.n, before, after);
    if (it.t === 'tape' && window.StudyEngine && d.p.canvas) {
      window.StudyEngine.upsertTapeOcclusionCard({
        lectureId: id, subjectId: l.subjectId, pageNum: d.p.n, tape: it, srcCanvas: d.p.canvas
      }).then(async () => { state.cardsCache = await window.StudyEngine.getAllCards(); });
    }
    if (it.t === 'tape' && !shownFirstTapeHint && getAllTapesList().length === 1) {
      shownFirstTapeHint = true;
      toast('تم وضع شريط الإخفاء وحفظه كبطاقة Image Occlusion في استوديو المراجعة ✔', 'info', 4200);
    }
  }
  const onWinPointerUp = e => finishPointer(e, false);
  const onWinPointerCancel = e => finishPointer(e, true);
  const onWinBlur = () => { activePointers.clear(); };
  window.addEventListener('pointerup', onWinPointerUp);
  window.addEventListener('pointercancel', onWinPointerCancel);
  window.addEventListener('blur', onWinBlur);
  pagesEl.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tapeEl = e.target.closest('.ann-tape');
    if (tapeEl && tool === 'pan') {
      e.preventDefault();
      toggleTapeReveal(tapeEl.dataset.tapeId, parseInt(tapeEl.dataset.tapePage, 10));
      return;
    }
    const pin = e.target.closest('.ann-pin');
    if (!pin) return;
    e.preventDefault();
    const pn = parseInt(pin.dataset.notePage, 10);
    const found = pageAnns(pn).find(x => x.id === pin.dataset.noteId);
    if (found) openNotePaper(pn, found);
  });

  /* ----- الأحداث ----- */
  function openTab() {
    const u = URL.createObjectURL(blob);
    const w = window.open(u, '_blank');
    if (!w) { URL.revokeObjectURL(u); toast('المتصفح منع النافذة المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع.', 'warn'); }
    else scheduleRevoke(u, 10 * 60 * 1000);
  }
  m.addEventListener('click', e => {
    const mb = e.target.closest('[data-mob]');
    if (mb) {
      switch (mb.dataset.mob) {
        case 'pan':
          setMobAnnTray(false);
          setTool('pan');
          break;
        case 'ann':
          if (mobAnnTrayOpen) {
            setMobAnnTray(false);
          } else {
            if (tool === 'pan' || tool === 'note') setTool('hl');
            setMobAnnTray(true);
          }
          break;
        case 'note':
          setMobAnnTray(false);
          if (tool === 'note') {
            setTool('pan');
          } else {
            setTool('note');
            toast('اضغط بأي مكان على الصفحة لوضع ملاحظة 📝', 'info', 2200);
          }
          break;
        case 'index':
          toggleDrawer();
          break;
        case 'night': {
          cyclePdfPaperTheme();
          break;
        }
        case 'more':
          openMobSheet('more');
          break;
        case 'jump':
          openMobSheet('jump');
          break;
      }
      return;
    }
    const spBtn = e.target.closest('[data-set-paper]');
    if (spBtn) {
      const next = spBtn.dataset.setPaper;
      prefSet('pdf-paper-theme-v1', next);
      prefSet('pdf-night-pages', next === 'dark' ? '1' : '0');
      applyPdfPaperTheme(next, true);
      return;
    }
    if (pdfViewPop && !pdfViewPop.hidden && !e.target.closest('#pdfViewPop') && !e.target.closest('#pdfViewPopBtn')) {
      toggleViewPop(false);
    }
    const tb = e.target.closest('[data-tool]');
    if (tb) { setTool(tb.dataset.tool); return; }
    const cb = e.target.closest('[data-ann-color]');
    if (cb) {
      annColor = cb.dataset.annColor;
      prefSet('pdf-ann-color', annColor);
      if (tool === 'pan' || tool === 'eraser') setTool('hl');
      else updateAnnToolbar();
      return;
    }
    const b = e.target.closest('[data-v]'); if (!b) return;
    switch (b.dataset.v) {
      case 'prev': prevPage(); break;
      case 'next': goTo(curPage + 1, 'smooth'); break;
      case 'zin': zoomBy(1.25); break;
      case 'zout': zoomBy(0.8); break;
      case 'fit':
        autoCropOn = false;
        if (pdfCropMarginBtn) { pdfCropMarginBtn.classList.remove('btn-yellow'); pdfCropMarginBtn.setAttribute('aria-pressed', 'false'); }
        fitWidth();
        break;
      case 'split-nb': toggleViewPop(false); toggleNotebook(); break;
      case 'view-pop': toggleViewPop(); break;
      case 'autocrop': toggleAutoCropMargins(); break;
      case 'rotate': rotatePdf(); break;
      case 'pomodoro': togglePomodoro(); break;
      case 'night-pdf': cyclePdfPaperTheme(); break;
      case 'ann-size':
        sizeIdx = (sizeIdx + 1) % ANN_SIZES.length;
        prefSet('pdf-ann-size', String(sizeIdx));
        updateAnnToolbar();
        break;
      case 'undo': doUndo(); break;
      case 'redo': doRedo(); break;
      case 'clear-page': openClearPageDialog(); break;
      case 'save-ann': flush(true); break;
      case 'recall': setRecallMode(!recallMode); break;
      case 'search': toggleViewPop(false); toggleSearch(); break;
      case 'search-close': toggleSearch(false); break;
      case 'find-prev': focusSearchMatch(searchIdx - 1); break;
      case 'find-next': focusSearchMatch(searchIdx + 1); break;
      case 'bookmark': toggleBookmarkPage(curPage); break;
      case 'index': toggleViewPop(false); toggleDrawer(); break;
      case 'tab': toggleViewPop(false); openTab(); break;
      case 'dl': toggleViewPop(false); openDownloadDialog(); break;
      case 'dl-orig': downloadLecture(id); break;
      case 'iframe': viewerHist = false; closeModal(); viewLectureIframe(id); break;
    }
  });
  pgInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); pgInput.blur(); } });
  pgInput.addEventListener('focus', () => pgInput.select());
  pgInput.addEventListener('change', () => {
    const v = parseInt(pgInput.value, 10);
    if (!numPages || isNaN(v)) { pgInput.value = curPage; return; }
    goTo(v, 'auto'); pgInput.value = curPage;
  });
  scrollEl.addEventListener('scroll', () => {
    if (isTouchDev()) {
      isScrolling = true;
      clearTimeout(scrollIdleTimer);
      scrollIdleTimer = setTimeout(() => {
        isScrolling = false;
        if (!closed) scheduleIdleTextLayers();
      }, 200);
    }
    if (rafPending || !numPages) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (closed) return;
      const n = pageFromScroll();
      if (n !== curPage) setPage(n);
    });
  }, { passive: true });
  scrollEl.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const now = Date.now(); if (now - lastWheel < 90) return; lastWheel = now;
    const r = scrollEl.getBoundingClientRect();
    setScale(scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  // قرص الأصابع (Pinch Zoom) + ضغطتين للتكبير (Double-Tap) + ضغطة لوضع ملء الشاشة (Immersive) على الموبايل
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  scrollEl.addEventListener('touchstart', e => {
    if (!numPages) return;
    if (e.touches.length === 2) {
      tapState = null;
      clearTimeout(singleTapTimer);
      const r = scrollEl.getBoundingClientRect();
      const a = e.touches[0], b = e.touches[1];
      const cx = (a.clientX + b.clientX) / 2 - r.left, cy = (a.clientY + b.clientY) / 2 - r.top;
      pinch = { d0: Math.max(10, dist(a, b)), s0: scale, cx, cy, f: 1 };
      pagesEl.style.willChange = 'transform';
      pagesEl.style.transformOrigin = (scrollEl.scrollLeft + cx - pagesEl.offsetLeft) + 'px ' + (scrollEl.scrollTop + cy - pagesEl.offsetTop) + 'px';
      return;
    }
    if (e.touches.length === 1 && isMobViewer() && tool === 'pan' && !recallMode && !adjustNote && !dialogOpen && !openPaper && !drawerOpen && !mobSheetMode) {
      if (e.target.closest('.ann-pin, .ann-tape, button, input, a')) { tapState = null; return; }
      const t0 = e.touches[0];
      tapState = { x: t0.clientX, y: t0.clientY, t: Date.now(), moved: false };
    } else {
      tapState = null;
    }
  }, { passive: true });
  scrollEl.addEventListener('touchmove', e => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      let f = dist(e.touches[0], e.touches[1]) / pinch.d0;
      f = clamp(f, 0.25 / pinch.s0, 5 / pinch.s0);
      pinch.f = f;
      pagesEl.style.transform = 'scale(' + f + ')';
      return;
    }
    if (tapState && e.touches.length === 1) {
      const t0 = e.touches[0];
      if (Math.hypot(t0.clientX - tapState.x, t0.clientY - tapState.y) > 10) tapState.moved = true;
    }
  }, { passive: false });
  const endPinch = e => {
    if (pinch && e.touches.length < 2) {
      const { f, s0, cx, cy } = pinch;
      pinch = null;
      pagesEl.style.transform = ''; pagesEl.style.transformOrigin = ''; pagesEl.style.willChange = '';
      if (Math.abs(f - 1) > 0.02) setScale(s0 * f, cx, cy, true);
      return;
    }
    if (e.type === 'touchend' && tapState && !tapState.moved && e.touches.length === 0) {
      const ts = tapState;
      tapState = null;
      if (Date.now() - ts.t > 280) return;
      const sel = window.getSelection ? window.getSelection().toString().trim() : '';
      if (sel) return;
      const now = Date.now();
      if (lastTap && (now - lastTap.t) < 270 && Math.hypot(ts.x - lastTap.x, ts.y - lastTap.y) < 38) {
        clearTimeout(singleTapTimer);
        lastTap = null;
        const r = scrollEl.getBoundingClientRect();
        const fs = fitScale();
        if (scale <= fs * 1.15) setScale(Math.min(fs * 1.85, 4), ts.x - r.left, ts.y - r.top, true);
        else fitWidth();
      } else {
        lastTap = { x: ts.x, y: ts.y, t: now };
        clearTimeout(singleTapTimer);
        singleTapTimer = setTimeout(() => {
          lastTap = null;
          if (!closed && tool === 'pan' && !mobAnnTrayOpen && !drawerOpen && !searchOpen && !mobSheetMode && !openPaper && !adjustNote && !dialogOpen) {
            setImmersive(!mobImmersive);
          }
        }, 250);
      }
    } else if (e.type === 'touchcancel') {
      tapState = null;
    }
  };
  scrollEl.addEventListener('touchend', endPinch, { passive: true });
  scrollEl.addEventListener('touchcancel', endPinch, { passive: true });

  const onKey = e => {
    if (closed || !current || !current.isViewer) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); toggleSearch(true); return; }
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); flush(true); return; }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.2); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.2); }
    else if (e.key === '0') { e.preventDefault(); fitWidth(); }
    else if (!mod && e.key.toLowerCase() === 'r') { e.preventDefault(); rotatePdf(); }
    else if (e.key === 'PageDown' || (!mod && e.key === 'ArrowLeft')) { e.preventDefault(); goTo(curPage + 1, 'smooth'); }
    else if (e.key === 'PageUp' || (!mod && e.key === 'ArrowRight')) { e.preventDefault(); prevPage(); }
  };
  document.addEventListener('keydown', onKey);
  const onHide = () => { if (document.visibilityState === 'hidden') flush(false); };
  document.addEventListener('visibilitychange', onHide);
  const onPageHide = () => flush(false);
  window.addEventListener('pagehide', onPageHide);

  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (closed || !numPages) return;
        const w = scrollEl.clientWidth;
        if (w === lastClientW) return;
        lastClientW = w;
        if (fitMode) setScale(fitScale(), undefined, undefined, false);
      }, 150);
    });
    ro.observe(scrollEl);
  }

  /* ----- إغلاق وتحرير الذاكرة ----- */
  function cleanup() {
    if (closed) return;
    closed = true;
    exportCancelled = true;
    document.body.classList.remove('viewer-open');
    clearTimeout(saveTimer); clearTimeout(resizeTimer); clearTimeout(searchTimer); clearTimeout(scrollIdleTimer); clearTimeout(idleTextTimer); clearTimeout(singleTapTimer); clearTimeout(nbSaveTimer); pageTextCache.clear();
    if (cropOverlayEl) { cropOverlayEl.remove(); cropOverlayEl = null; }
    stopVoiceRec(false);
    voiceUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    voiceUrls.clear();
    nbSnapUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    nbSnapUrls.clear();
    if (nbOpen && window.StudyEngine) {
      window.StudyEngine.saveNotebook(id, nbData.markdown, nbData.snapshots);
    }
    commitPartialPomoFocus();
    stopPomoInterval();
    flush(false);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pointerup', onWinPointerUp);
    window.removeEventListener('pointercancel', onWinPointerCancel);
    window.removeEventListener('blur', onWinBlur);
    activePointers.clear();
    try { if (io) io.disconnect(); } catch (e) {}
    try { if (ro) ro.disconnect(); } catch (e) {}
    pages.forEach(releasePage);
    pages.length = 0;
    try { if (loadingTask) loadingTask.destroy(); else if (pdfDoc) pdfDoc.destroy(); } catch (e) {}
    pdfDoc = null; loadingTask = null;
    if (viewerHist) { viewerHist = false; try { history.back(); } catch (e) {} }
    renderAll();
  }

  /* ----- التحميل ----- */
  (async function load() {
    showLoading('جاري فتح المحاضرة…');
    try {
      const data = new Uint8Array(await blob.arrayBuffer());
      if (closed) return;
      const pdfVer = (window.pdfjsLib && pdfjsLib.version) ? String(pdfjsLib.version) : '3.11.174';
      const pdfCdn = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfVer}/`;
      const useStdFonts = navigator.onLine || prefGet('pdf-std-fonts-v1') === pdfVer;
      loadingTask = pdfjsLib.getDocument({
        data,
        isEvalSupported: false,
        standardFontDataUrl: pdfCdn + 'standard_fonts/',
        cMapUrl: pdfCdn + 'cmaps/',
        cMapPacked: true,
        useSystemFonts: !useStdFonts
      });
      loadingTask.onPassword = (update, reason) => { if (!closed) askPassword(update, reason); };
      pdfDoc = await loadingTask.promise;
      if (closed) { try { loadingTask.destroy(); } catch (e) {} return; }
      numPages = pdfDoc.numPages;
      if (navigator.onLine) prefSet('pdf-std-fonts-v1', pdfVer);
      loadOutline();
      const p1 = await pdfDoc.getPage(1);
      const v1 = pageViewport(p1, 1);
      baseW = v1.width; baseH = v1.height;
      try { p1.cleanup(); } catch (e) {}
      if (closed) return;
      pgTotal.textContent = numPages;
      syncMobPagePill();
      for (let n = 1; n <= numPages; n++) {
        const el = document.createElement('div');
        el.className = 'pdf-page'; el.dataset.n = n;
        const p = { n, el, canvas: null, textLayer: null, vp: null, annCanvas: null, tapesEl: null, notesEl: null, task: null, rendered: false, rendering: false, wanted: false, bw: 0, bh: 0, renderGen: -1 };
        el.__p = p;
        pagesEl.appendChild(el);
        pages.push(p);
      }
      curPage = clamp(curPage, 1, numPages);
      scale = fitScale(); fitMode = true; lastClientW = scrollEl.clientWidth;
      hideMsg();
      layoutAll();
      goTo(curPage, 'auto');
      pgInput.value = curPage;
      updateNav();
      updateIndexUI();
      loadVoiceList();
      touchTodayActivity();
      if (opts && opts.autoRecall && getAllTapesList().length) {
        setRecallMode(true);
      }
      if (opts && opts.searchQuery) {
        toggleSearch(true);
        pdfFindInput.value = opts.searchQuery;
        setTimeout(() => runPdfSearch(opts.searchQuery), 160);
      }
      if (window.StudyEngine) {
        window.StudyEngine.getIndexStats().then(st => {
          if (!closed && pdfDoc && !st.indexedIds.has(id)) {
            window.StudyEngine.extractTextFromPdfDoc(id, pdfDoc);
          }
        }).catch(() => {});
      }
      try { scrollEl.focus({ preventScroll: true }); } catch (e) {}
      flush(false);
      if (curPage > 1) toast('نكمل من الصفحة ' + curPage + ' 📖', 'info', 2200);
    } catch (err) {
      if (closed) return;
      console.error(err);
      showError(err);
    }
  })();
}

async function viewLectureIframe(id) {
  if (!requireDB()) return;
  const l = state.lectures.find(x => x.id === id); if (!l) return;
  let blob;
  try { blob = await dbGetFile(id); } catch (e) { toast('تعذّر قراءة الملف: ' + friendlyError(e), 'error'); return; }
  if (!blob && l.driveFileId && window.DriveSync) blob = await window.DriveSync.ensureFile(id);
  if (!blob) { toast('الملف غير موجود في قاعدة البيانات.', 'error'); return; }
  const safeBlob = await toSafePdfBlob(blob);
  if (!safeBlob) { toast('هذا الملف ليس PDF صالحاً وتم حظر فتحه حفاظاً على أمانك.', 'error', 6000); return; }
  const s = subjectById(l.subjectId);
  let url = URL.createObjectURL(safeBlob);
  const m = openModal({
    cls: 'modal-viewer',
    onClose: () => {
      if (url) { URL.revokeObjectURL(url); url = null; }
    },
    html: `
      <div class="modal-head viewer-head" data-pat="${patternForColor(s ? s.color : '#FFDE00')}" style="--c:${safeColor(s ? s.color : '#FFDE00')}">
        ${ic('file-text')}<h2>${esc(l.name)}${l.tag ? ` <span class="badge mono">${esc(l.tag)}</span>` : ''}</h2>
        <div class="vacts">
          <button type="button" class="btn btn-sm" data-vact="tab">${ic('external-link')} فتح في تبويب جديد</button>
          <button type="button" class="btn btn-sm btn-blue" data-vact="dl">${ic('download')} تحميل</button>
          <button type="button" class="btn btn-sm btn-icon btn-coral" data-close aria-label="إغلاق العارض">${ic('x')}</button>
        </div>
      </div>
      <iframe class="viewer-frame" title="${esc(l.name)}" src="${url}"></iframe>`
  });
  const frame = m.querySelector('iframe');
  const baseClose = current.onClose;
  current.onClose = () => { try { frame.src = 'about:blank'; } catch (e) {} baseClose(); };
  m.querySelector('[data-vact="tab"]').addEventListener('click', () => {
    const u2 = URL.createObjectURL(safeBlob);
    const w = window.open(u2, '_blank', 'noopener');
    if (!w) { URL.revokeObjectURL(u2); toast('المتصفح منع النافذة المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع.', 'warn'); }
    else scheduleRevoke(u2, 10 * 60 * 1000);
  });
  m.querySelector('[data-vact="dl"]').addEventListener('click', () => downloadLecture(id));
}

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
    const now = Date.now();
    const rec = { ...l, name, tag: form.elements.tag.value.trim(), subjectId: nextSubjectId, updatedAt: now, metaUpdatedAt: now };
    if (chapter) rec.chapter = chapter; else delete rec.chapter;
    form.querySelector('[type=submit]').disabled = true;
    try {
      await dbPutLecture(rec, null);
      state.lectures = state.lectures.map(x => x.id === id ? rec : x);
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
   نسخ احتياطي: تصدير / استيراد
   ===================================================================== */
const blobToDataURL = blob => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result); r.onerror = () => rej(r.error || new Error('فشل قراءة الملف.'));
  r.readAsDataURL(blob);
});
function dataURLToBlob(d) {
  const i = d.indexOf(',');
  if (i < 0) throw new Error('بيانات ملف غير صالحة.');
  const bin = atob(d.slice(i + 1));
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  return new Blob([bytes], { type: 'application/pdf' });
}

async function exportBackup(subjectId) {
  if (!requireDB()) return;
  if (state.busy) { toast('هناك عملية جارية، انتظر حتى تنتهي.', 'warn'); return; }
  const subj = subjectId ? subjectById(subjectId) : null;
  if (subjectId && !subj) { toast('المادة غير موجودة.', 'error'); return; }
  const subjects = subj ? [subj] : state.subjects.slice();
  const lecs = (subj ? state.lectures.filter(x => x.subjectId === subj.id) : state.lectures).slice();
  if (!subjects.length && !lecs.length) { toast('لا توجد بيانات لتصديرها بعد.', 'info'); return; }
  state.busy = true;
  const prog = progressModal(subj ? 'جاري تجهيز ملف المادة' : 'جاري تجهيز النسخة الاحتياطية');
  try {
    const schPart = subj ? '' : `,"schedule":${JSON.stringify(state.schedule)}`;
    const parts = [`{"app":"pdf-controller","version":1,"scope":"${subj ? 'subject' : 'all'}","exportedAt":${JSON.stringify(new Date().toISOString())}${schPart},"subjects":${JSON.stringify(subjects)},"lectures":[`];
    let n = 0, skipped = 0;
    for (let i = 0; i < lecs.length; i++) {
      const l = lecs[i];
      prog.update(i, lecs.length, 'تجهيز: ' + l.name);
      let blob = await dbGetFile(l.id);
      if (!blob && l.driveFileId && window.DriveSync && navigator.onLine) {
        blob = await window.DriveSync.ensureFile(l.id);
      }
      if (!blob) { skipped++; continue; }
      const dataUrl = await blobToDataURL(blob);
      const cleanLec = { ...l };
      delete cleanLec.data;
      const head = JSON.stringify(cleanLec).slice(0, -1);
      parts.push(new Blob([(n ? ',' : '') + head + ',"data":', JSON.stringify(dataUrl), '}']));
      n++;
      await sleep(0);
    }
    parts.push(']}');
    prog.update(lecs.length, lecs.length, 'جاري إنشاء الملف…');
    const out = new Blob(parts, { type: 'application/json' });
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const fname = subj
      ? `subject-${subj.name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}-${stamp}.json`
      : `pdf-library-backup-${stamp}.json`;
    saveBlobAs(out, fname);
    toast((subj ? `تم تصدير مادة «${subj.name}» مع ${n} محاضرة (${formatSize(out.size)}).` : `تم تصدير ${subjects.length} مادة و${n} محاضرة (${formatSize(out.size)}).`) + (skipped ? ` تعذّر تصدير ${skipped} ملف.` : '') + (subj ? ' شارك الملف مع زملائك أو استورده على جهاز آخر.' : ''), skipped ? 'warn' : 'success', 8000);
  } catch (e) {
    toast('فشل التصدير: ' + friendlyError(e) + ' (قد تكون البيانات كبيرة جداً للتصدير دفعة واحدة).', 'error', 9000);
  } finally {
    state.busy = false; closeModal();
  }
}

async function importBackup(file) {
  if (!requireDB()) return;
  if (state.busy) { toast('هناك عملية جارية، انتظر حتى تنتهي.', 'warn'); return; }
  if (!/\.json$/i.test(file.name) && file.type !== 'application/json') { toast('اختر ملف نسخة احتياطية بصيغة JSON فقط.', 'error'); return; }
  const ok = await confirmDialog({
    title: 'استيراد ملف احتياطي', icon: 'archive', danger: false, confirmText: 'ابدأ الاستيراد',
    message: 'يدعم هذا الاستيراد النسخة الكاملة أو ملف مادة واحدة مشارَك. سيتم دمج المحتوى مع بياناتك الحالية، والعناصر المتطابقة بنفس المعرّف سيتم استبدالها، ولن يُحذف أي شيء آخر.'
  });
  if (!ok) return;
  state.busy = true;
  const prog = progressModal('جاري استيراد النسخة الاحتياطية');
  try {
    let text;
    try { text = await file.text(); } catch (e) { throw new Error('تعذّر قراءة الملف (قد يكون كبيراً جداً).'); }
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('الملف ليس JSON صالحاً أو أنه تالف.'); }
    text = null;
    if (data && data.app === 'pdf-controller-schedule' && data.schedule) {
      state.busy = false; closeModal();
      applyImportedSchedule(data.schedule, 'ملف جدول');
      return;
    }
    if (!data || data.app !== 'pdf-controller' || !Array.isArray(data.subjects) || !Array.isArray(data.lectures)) {
      throw new Error('هذا الملف ليس نسخة احتياطية من هذا التطبيق.');
    }
    const importNow = Date.now();
    const subs = data.subjects.filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && s.name.trim())
      .map(s => {
        const rec = { id: s.id, name: s.name.trim().slice(0, 60), color: safeColor(s.color), icon: typeof s.icon === 'string' ? Array.from(s.icon).slice(0, 3).join('') : '', createdAt: Number(s.createdAt) || importNow, updatedAt: importNow };
        const ed = validExamDate(s.examDate);
        if (ed) rec.examDate = ed;
        return rec;
      });
    const subIds = new Set(subs.map(s => s.id).concat(state.subjects.map(s => s.id)));
    if (subs.length) await dbPutSubjects(subs);
    const lecs = data.lectures;
    let imported = 0, failed = 0;
    for (let i = 0; i < lecs.length; i++) {
      const l = lecs[i];
      prog.update(i, lecs.length, 'استيراد: ' + (l && l.name ? l.name : ''));
      if (!l || typeof l.id !== 'string' || typeof l.data !== 'string' || !subIds.has(l.subjectId)) { failed++; continue; }
      try {
        const blob = dataURLToBlob(l.data);
        if (!(await looksLikePdf(blob))) { failed++; continue; }
        const cleanAnn = sanitizeAnnotations(l.annotations);
        const cleanBm = sanitizeBookmarks(l.bookmarks, Math.max(0, Math.floor(Number(l.pages)) || 0) || 20000);
        const meta = {
          id: l.id, subjectId: l.subjectId, name: String(l.name || 'محاضرة').slice(0, 120), tag: String(l.tag || '').slice(0, 30),
          originalName: String(l.originalName || ''), size: blob.size, type: 'application/pdf',
          createdAt: Number(l.createdAt) || importNow, updatedAt: importNow, metaUpdatedAt: importNow, read: !!l.read,
          lastPage: Math.max(1, Math.floor(Number(l.lastPage)) || 1), pages: Math.max(0, Math.floor(Number(l.pages)) || 0)
        };
        if (Object.keys(cleanAnn).length) { meta.annotations = cleanAnn; meta.annotationsUpdatedAt = importNow; }
        if (cleanBm.length) { meta.bookmarks = cleanBm; meta.bookmarksUpdatedAt = importNow; }
        const rot = ((Math.round((Number(l.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
        if (rot) meta.rotation = rot;
        await dbPutLecture(meta, blob);
        imported++;
      } catch (e) {
        failed++;
        if (e && e.name === 'QuotaExceededError') { toast('المساحة ممتلئة، توقف الاستيراد.', 'error', 8000); break; }
      }
      if (i % 3 === 0) await sleep(0);
    }
    if (data.schedule && typeof data.schedule === 'object' && Array.isArray(data.schedule.items) && data.schedule.items.length) {
      // دمج حصص الجدول المستورد مع الجدول الحالي بدون مسح حصص المستخدم
      const incoming = sanitizeSchedule(data.schedule);
      const curItems = (state.schedule && Array.isArray(state.schedule.items)) ? state.schedule.items : [];
      const mergedMap = new Map(curItems.map(x => [x.id, x]));
      incoming.items.forEach(x => mergedMap.set(x.id, { ...x, updatedAt: importNow }));
      const nextDays = SCH_DAYS_ORDER.filter(d => (state.schedule.days || []).includes(d) || incoming.days.includes(d));
      saveSchedule({ ...state.schedule, days: nextDays.length ? nextDays : incoming.days, items: Array.from(mergedMap.values()) }, true);
    }
    await loadAll();
    renderAll();
    window.DriveSync && window.DriveSync.notifyChange();
    toast(`تم استيراد ${subs.length} مادة و${imported} محاضرة.` + (failed ? ` تعذّر استيراد ${failed} عنصر.` : ''), failed ? 'warn' : 'success', 7000);
    refreshEstimate();
  } catch (e) {
    try { await loadAll(); renderAll(); } catch (_) {}
    toast('فشل الاستيراد: ' + friendlyError(e), 'error', 9000);
  } finally {
    state.busy = false; closeModal();
  }
}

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

// مكتبة PDF.js تُحمّل عند أول فتح محاضرة فقط (loadPdfJs) لتسريع الإقلاع
window.__PDF_APP__ = {
  state, dbPutSubjects, dbPutLecture, dbDeleteLecture, dbDeleteSubject, dbGetFile, dbGetAllFileKeys,
  loadAll, renderAll, refreshEstimate, toast, openModal, closeModal, confirmDialog,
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

initDB().then(() => {
  if (state.db && window.DriveSync) window.DriveSync.init();
  consumeSharedInbox();
  initLaunchQueue();
});
})();
