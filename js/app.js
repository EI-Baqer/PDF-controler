(() => {
'use strict';

/* =====================================================================
   ثوابت وأدوات مساعدة
   ===================================================================== */
const DB_NAME = 'pdf-controller-db';
const DB_VERSION = 1;
const COLORS = [
  { hex: '#FFDE00', name: 'أصفر مشرق', pat: 'dots' },
  { hex: '#FF5E5B', name: 'مرجاني دافئ', pat: 'diag' },
  { hex: '#00F5D4', name: 'نعناعي هادئ', pat: 'grid' },
  { hex: '#A855F7', name: 'بنفسجي نيون', pat: 'cross' },
  { hex: '#3B82F6', name: 'كوبالت أزرق', pat: 'hatch' },
  { hex: '#FB923C', name: 'برتقالي عنبر', pat: 'wave' },
  { hex: '#A3E635', name: 'ليموني حيوي', pat: 'checker' }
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
  selectMode: false, selected: new Set()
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
async function dbDeleteLecture(id) {
  const tx = state.db.transaction(['lectures', 'files'], 'readwrite');
  tx.objectStore('lectures').delete(id);
  tx.objectStore('files').delete(id);
  await txDone(tx);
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
  const tx = state.db.transaction(['subjects', 'lectures', 'files'], 'readwrite');
  tx.objectStore('subjects').delete(id);
  ids.forEach(lid => { tx.objectStore('lectures').delete(lid); tx.objectStore('files').delete(lid); });
  await txDone(tx);
}
const dbGetFile = id => reqP(state.db.transaction('files', 'readonly').objectStore('files').get(id));
const dbGetAllFileKeys = () => reqP(state.db.transaction('files', 'readonly').objectStore('files').getAllKeys());
async function loadAll() {
  state.subjects = await dbGetAll('subjects');
  state.lectures = await dbGetAll('lectures');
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
    if (state.route.name === 'home' && !state.query) renderMain();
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
const TAPE_SRS_KEY = 'pdf-tape-srs-v1';
const SRS_INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];

function loadJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}
function saveJsonLS(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
}

/* ----- سجل دقائق المذاكرة (Pomodoro) لكل مادة ----- */
function addStudyMinutes(subjectId, mins) {
  if (!subjectId || !(mins > 0)) return;
  const log = loadJsonLS(STUDY_LOG_KEY, {});
  const cur = (log && typeof log === 'object' && !Array.isArray(log)) ? log : {};
  cur[subjectId] = Math.round(((Number(cur[subjectId]) || 0) + mins) * 10) / 10;
  saveJsonLS(STUDY_LOG_KEY, cur);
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
    return { box: nextBox, days };
  }
  map[tapeId] = { box: 0, reps: Number(prev.reps) || 0, nextReviewAt: 0, lastAt: now };
  all[lectureId] = map;
  saveJsonLS(TAPE_SRS_KEY, all);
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
  if (a === 'subject' && b) {
    let id = b; try { id = decodeURIComponent(b); } catch (e) {}
    if (subjectById(id)) return { name: 'subject', id };
  }
  return { name: 'home' };
}
const isMobileLayout = () => window.matchMedia('(max-width:960px)').matches;
function isSidebarOpen() {
  return isMobileLayout() ? $('#sidebar').classList.contains('open') : $('.app').classList.contains('sidebar-open');
}
function closeSidebar() {
  const sb = $('#sidebar');
  const hadFocusInside = sb.contains(document.activeElement);
  sb.classList.remove('open');
  $('#backdrop').classList.remove('show');
  $('.app').classList.remove('sidebar-open');
  syncSidebarA11y();
  if (hadFocusInside) { const mb = $('.menu-btn'); if (mb) { try { mb.focus(); } catch (e) {} } }
}
function openSidebar() {
  if (isMobileLayout()) {
    $('#sidebar').classList.add('open');
    $('#backdrop').classList.add('show');
    $('.app').classList.remove('sidebar-open');
  } else {
    $('.app').classList.add('sidebar-open');
    $('#sidebar').classList.remove('open');
    $('#backdrop').classList.remove('show');
  }
  syncSidebarA11y();
  if (isMobileLayout()) {
    const first = $('#sidebar a[href], #sidebar button');
    if (first) setTimeout(() => { try { first.focus(); } catch (e) {} }, 60);
  }
}
function toggleSidebar() {
  if (isSidebarOpen()) closeSidebar();
  else openSidebar();
}
function syncSidebarA11y() {
  const sb = $('#sidebar');
  const mobile = isMobileLayout();
  const open = isSidebarOpen();
  if (!open) {
    sb.setAttribute('inert', '');
    sb.setAttribute('aria-hidden', 'true');
  } else {
    sb.removeAttribute('inert');
    sb.removeAttribute('aria-hidden');
  }
  if (mobile && open) $('#backdrop').classList.add('show');
  else $('#backdrop').classList.remove('show');
  const mb = $('.menu-btn');
  if (mb) mb.setAttribute('aria-expanded', open ? 'true' : 'false');
}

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
  if (state.route.name === 'home') $('#navHome').setAttribute('aria-current', 'page');
  else $('#navHome').removeAttribute('aria-current');
  const navSch = $('#navSchedule');
  if (navSch) {
    if (state.route.name === 'schedule') navSch.setAttribute('aria-current', 'page');
    else navSch.removeAttribute('aria-current');
  }
  const stb = $('#sideTodayBadge');
  if (stb) {
    const tCnt = getTodayScheduleItems().length;
    stb.textContent = String(tCnt);
    stb.hidden = tCnt === 0;
  }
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
}

function renderMain() {
  const el = $('#view');
  const q = state.query;
  let html;
  if (state.dbError) html = dbErrorView();
  else if (q && (state.route.name === 'home' || state.route.name === 'schedule' || state.scope === 'all')) html = searchView();
  else if (state.route.name === 'schedule') html = scheduleView();
  else if (state.route.name === 'subject') html = subjectView();
  else html = homeView();
  el.innerHTML = html;
  updateTopbar();
  refreshIcons();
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

function homeView() {
  const subjects = state.subjects.slice().sort((a, b) => a.createdAt - b.createdAt);
  const c = counts();
  const readCount = state.lectures.filter(l => l.read).length;
  const free = state.estimate && state.estimate.quota ? Math.max(0, state.estimate.quota - (state.estimate.usage || 0)) : null;
  const quota = free !== null ? 'المتبقي: ' + formatSize(free) : 'محفوظة محلياً في متصفحك';
  const hero = `
    <section class="card hero">
      <div class="deco" aria-hidden="true">📄</div>
      <span class="sticker" style="align-self:flex-start">PDF Library</span>
      <h1>أهلاً بك في مكتبة محاضراتك 👋</h1>
      <p>نظّم محاضرات الجامعة حسب المواد، تابع ما قرأته، واعرض ملفاتك مباشرة. كل شيء محفوظ على جهازك بشكل دائم ولا يحتاج إنترنت.</p>
      <div class="acts">
        <button class="btn btn-lg btn-coral" data-action="add-subject">${ic('plus')} إضافة مادة جديدة</button>
        <a class="btn btn-lg btn-mint" href="#/schedule">${ic('calendar')} الجدول الدراسي</a>
        <button class="btn btn-lg" data-action="import">${ic('upload')} استيراد نسخة احتياطية</button>
      </div>
    </section>` + homeScheduleStripHtml();
  const stats = `
    <div class="grid grid-stats" style="margin-top:1.6rem">
      <div class="card stat" style="background:var(--yellow)"><div class="k">${ic('folder')} إجمالي المواد</div><div class="v">${state.subjects.length}</div><div class="s">مادة دراسية</div></div>
      <div class="card stat" style="background:var(--mint)"><div class="k">${ic('file-text')} إجمالي المحاضرات</div><div class="v">${state.lectures.length}</div><div class="s">ملف PDF</div></div>
      <div class="card stat" style="background:var(--purple)"><div class="k">${ic('check-circle-2')} تمت قراءتها</div><div class="v">${readCount}</div><div class="s">من أصل ${state.lectures.length}</div></div>
      <div class="card stat" style="background:var(--blue)"><div class="k">${ic('hard-drive')} المساحة المستخدمة</div><div class="v" style="font-size:1.8rem">${esc(formatSize(totalSize()))}</div><div class="s">${esc(quota)}${getTotalStudyMinutes() > 0 ? ` • دراسة: ${esc(fmtStudyTime(getTotalStudyMinutes()))}` : ''}</div></div>
    </div>`;
  if (!subjects.length) {
    return hero + stats + `<h2 class="section-title">موادك <span class="bar"></span></h2>` + emptyView({
      title: 'لا توجد مواد بعد',
      text: 'ابدأ بإنشاء أول مادة دراسية، ثم ارفع محاضراتك إليها بالسحب والإفلات.',
      actions: `<button class="btn btn-lg btn-yellow" data-action="add-subject">${ic('plus')} أنشئ أول مادة</button>`
    });
  }
  const cards = subjects.map(s => {
    const total = c[s.id] || 0;
    const read = state.lectures.filter(l => l.subjectId === s.id && l.read).length;
    const pct = total ? Math.round(read / total * 100) : 0;
    const exam = getExamCountdown(s.examDate, total - read);
    const examHtml = exam ? `<span class="badge exam-badge ${exam.cls}" title="موعد الامتحان: ${esc(s.examDate)}">${ic('alarm-clock')} ${esc(exam.label)}${exam.pace ? ` • ${esc(exam.pace)}` : ''}</span>` : '';
    return `<a class="card hover subj-card" href="#/subject/${encodeURIComponent(s.id)}" style="--c:${safeColor(s.color)};text-decoration:none">
      <div class="top" data-pat="${patternForColor(s.color)}"><div class="big" aria-hidden="true">${esc(s.icon || '📘')}</div><h3>${esc(s.name)}</h3></div>
      <div class="bot">
        <div class="row"><span class="badge">${ic('file-text')} <span class="mono">${total}</span> محاضرة</span><span class="mono badge">${pct}%</span></div>
        <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <div class="row" style="gap:.35rem;flex-wrap:wrap"><span style="font-size:.82rem;font-weight:700">تمت قراءة <span class="mono">${read}/${total}</span></span>${examHtml}</div>
      </div></a>`;
  }).join('');
  return hero + stats +
    `<h2 class="section-title">${ic('layers')} موادك <span class="bar"></span></h2><div class="grid">${cards}</div>`;
}

function subjectVisibleList(s) {
  let list = state.lectures.filter(l => l.subjectId === s.id && matchesQuery(l, state.query, false));
  if (state.filter === 'read') list = list.filter(l => l.read);
  if (state.filter === 'unread') list = list.filter(l => !l.read);
  return sortLectures(list);
}

function bulkBarHtml() {
  const n = state.selected.size;
  return `
    <div class="bulk-bar" id="bulkBar" role="toolbar" aria-label="إجراءات المحاضرات المحددة">
      <span class="bulk-count"><span class="mono" id="bulkCount">${n}</span> محددة</span>
      <button type="button" class="btn btn-sm" data-action="select-all">${ic('check-check')} تحديد الكل</button>
      <button type="button" class="btn btn-sm btn-mint" data-action="bulk-read">${ic('check-circle-2')} مقروءة</button>
      <button type="button" class="btn btn-sm" data-action="bulk-unread">${ic('circle')} غير مقروءة</button>
      <button type="button" class="btn btn-sm btn-yellow" data-action="bulk-tag">${ic('tag')} وسم</button>
      <button type="button" class="btn btn-sm btn-purple" data-action="bulk-move">${ic('folder-input')} نقل</button>
      <button type="button" class="btn btn-sm btn-coral" data-action="bulk-delete">${ic('trash-2')} حذف</button>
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
  if (!s) return homeView();
  const all = state.lectures.filter(l => l.subjectId === s.id);
  const read = all.filter(l => l.read).length;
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
    <section class="card subj-head" data-pat="${patternForColor(s.color)}" style="--c:${safeColor(s.color)}">
      <div class="big" aria-hidden="true">${esc(s.icon || '📘')}</div>
      <div class="info">
        <h1>${esc(s.name)}</h1>
        <div class="chips">
          <span class="badge">${ic('file-text')} <span class="mono">${all.length}</span> محاضرة</span>
          <span class="badge">${ic('check')} <span class="mono">${read}/${all.length}</span> مقروءة</span>
          <span class="badge">${ic('hard-drive')} <span class="mono">${esc(formatSize(size))}</span></span>
          ${studyMins > 0 ? `<span class="badge" title="إجمالي وقت المذاكرة المسجّل بمؤقت بومودورو">${ic('timer')} <span>${esc(fmtStudyTime(studyMins))}</span></span>` : ''}
          ${exam ? `<span class="badge exam-badge ${exam.cls}" title="موعد الامتحان: ${esc(s.examDate)}">${ic('alarm-clock')} ${esc(exam.label)}${exam.pace ? ` • ${esc(exam.pace)}` : ''}</span>` : ''}
        </div>
      </div>
      <div class="acts">
        <button class="btn btn-sm" data-action="edit-subject" data-id="${esc(s.id)}">${ic('pencil')} تعديل</button>
        ${hasStudySummary ? `<button class="btn btn-sm btn-yellow" data-action="export-notes" data-id="${esc(s.id)}">${ic('notebook-pen')} ملخص الملاحظات</button>` : ''}
        <button class="btn btn-sm btn-mint" data-action="export-subject" data-id="${esc(s.id)}">${ic('share-2')} تصدير المادة</button>
        <button class="btn btn-sm btn-coral" data-action="delete-subject" data-id="${esc(s.id)}">${ic('trash-2')} حذف المادة</button>
      </div>
    </section>`;
  const dz = `
    <div class="dropzone" id="dropzone" role="button" tabindex="0" aria-label="رفع ملفات PDF">
      <div class="dz-ic">${ic('file-up')}</div>
      <h3>اسحب ملفات PDF وأفلتها هنا</h3>
      <p>أو اضغط لاختيار الملفات من جهازك — ملفات <span class="mono">.pdf</span> فقط</p>
      <span class="btn btn-yellow" aria-hidden="true">${ic('upload')} اختيار ملفات</span>
    </div>`;
  const tab = (v, label, n) => `<button type="button" class="tab ${state.filter === v ? 'on' : ''}" aria-pressed="${state.filter === v ? 'true' : 'false'}" data-action="set-filter" data-value="${v}">${label} <span class="mono">${n}</span></button>`;
  const tools = `
    <div class="toolbar">
      <div class="tabs" role="group" aria-label="تصفية حسب حالة الدراسة">
        ${tab('all', 'الكل', all.length)}${tab('unread', 'غير مقروءة', all.length - read)}${tab('read', 'تمت القراءة', read)}
      </div>
      <label class="sort">ترتيب:
        <select class="input" id="sortSelect" aria-label="ترتيب المحاضرات">
          <option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>الأحدث أولاً</option>
          <option value="oldest" ${state.sort === 'oldest' ? 'selected' : ''}>الأقدم أولاً</option>
          <option value="name" ${state.sort === 'name' ? 'selected' : ''}>الاسم (أ-ي)</option>
          <option value="tag" ${state.sort === 'tag' ? 'selected' : ''}>رقم/وسم المحاضرة</option>
        </select>
      </label>
      ${all.length ? `<button type="button" class="btn btn-sm ${state.selectMode ? 'btn-yellow' : ''}" data-action="toggle-select-mode" aria-pressed="${state.selectMode ? 'true' : 'false'}">${ic('check-square')} تحديد متعدد</button>` : ''}
    </div>`;
  let body;
  if (!all.length) {
    body = emptyView({ title: 'لا توجد محاضرات في هذه المادة', text: 'ارفع أول ملف PDF بالسحب والإفلات في المنطقة أعلاه أو اضغط الزر أدناه.',
      actions: `<button class="btn btn-lg btn-yellow" data-action="pick-files">${ic('upload')} رفع محاضرة</button>` });
  } else if (!list.length) {
    body = emptyView({ title: 'لا توجد نتائج مطابقة', text: state.query ? `لم نجد محاضرات تطابق «${state.query}» في هذه المادة.` : 'لا توجد محاضرات بهذه الحالة.',
      actions: `<button class="btn btn-lg" data-action="reset-filters">${ic('rotate-ccw')} إعادة ضبط التصفية</button>` +
        (state.query ? `<button class="btn btn-lg btn-mint" data-action="set-scope" data-value="all">${ic('search')} ابحث في كل المواد</button>` : '') });
  } else {
    body = `<div class="grid">${list.map(l => lectureCard(l, false)).join('')}</div>`;
  }
  return head + dz + tools + body + (state.selectMode && all.length ? bulkBarHtml() : '');
}

function searchView() {
  const q = state.query;
  const list = sortLectures(state.lectures.filter(l => matchesQuery(l, q, true)));
  const title = `<h1 class="section-title">${ic('search')} نتائج البحث عن «${esc(q)}» <span class="badge mono">${list.length}</span> <span class="bar"></span></h1>`;
  if (!list.length) return title + emptyView({ title: 'لا توجد نتائج', text: 'جرّب كلمات مختلفة أو تحقق من الإملاء. البحث يشمل اسم المحاضرة، الوسم، واسم الملف الأصلي واسم المادة.',
    actions: `<button class="btn btn-lg btn-yellow" data-action="clear-search">${ic('x')} مسح البحث</button>` });
  return title + `<div class="grid">${list.map(l => lectureCard(l, true)).join('')}</div>`;
}

function lectureCard(l, showSubject) {
  const selectable = state.selectMode && !showSubject;
  const s = subjectById(l.subjectId) || { color: '#FFFFFF', icon: '📄', name: 'بدون مادة' };
  const left = showSubject
    ? `<span aria-hidden="true">${esc(s.icon || '📘')}</span><a class="t" href="#/subject/${encodeURIComponent(l.subjectId)}" title="${esc(s.name)}" style="text-decoration:underline">${esc(s.name)}</a>`
    : `${ic('file-text')}<span class="t">PDF</span>`;
  const tag = l.tag ? `<span class="badge strip-tag" title="رقم / وسم المحاضرة"><span class="mono">${esc(l.tag)}</span></span>` : '';
  const lpNum = Math.max(0, parseInt(l.lastPage, 10) || 0);
  const pgNum = Math.max(0, parseInt(l.pages, 10) || 0);
  const resume = lpNum > 1 ? (pgNum ? `${lpNum}/${pgNum}` : String(lpNum)) : '';
  const annCount = countLectureAnnotations(l.annotations);
  const tapeStats = getLectureTapeStats(l);
  const tapeCount = tapeStats.total;
  const bmCount = Array.isArray(l.bookmarks) ? l.bookmarks.length : 0;
  return `
    <article class="card lec ${l.read ? 'is-read' : ''} ${selectable ? 'selectable' : ''} ${selectable && state.selected.has(l.id) ? 'is-selected' : ''}" data-id="${esc(l.id)}" style="--c:${safeColor(s.color)}">
      ${selectable ? `<input type="checkbox" class="sel-cb" ${state.selected.has(l.id) ? 'checked' : ''} aria-label="تحديد ${esc(l.name)}" tabindex="0">` : ''}
      <div class="strip" data-pat="${patternForColor(s.color)}"><div class="l">${left}</div>${tag}</div>
      <div class="body">
        <h3>${esc(l.name)}</h3>
        <div class="meta">
          <span title="حجم الملف">${ic('hard-drive')}<span class="mono">${esc(formatSize(l.size))}</span></span>
          <span title="تاريخ الإضافة">${ic('calendar')}<span class="mono">${esc(formatDate(l.createdAt))}</span></span>
          ${resume ? `<span title="آخر صفحة وصلت إليها">${ic('bookmark')}<span class="mono">${esc(resume)}</span></span>` : ''}
          ${annCount ? `<span title="تعديلات وملاحظات محفوظة">${ic('highlighter')}<span class="mono">${annCount}</span></span>` : ''}
          ${tapeCount ? `<span title="شرائط حفظ: ${tapeStats.mastered}/${tapeCount} متقنة${tapeStats.due ? ` • ${tapeStats.due} مستحقة للمراجعة` : ''}">${TAPE_ICON_SVG}<span class="mono">${tapeStats.mastered ? `${tapeStats.mastered}/${tapeCount}` : tapeCount}</span></span>` : ''}
          ${bmCount ? `<span title="صفحات محفوظة بالإشارات المرجعية">${ic('bookmark')}<span class="mono">${bmCount}</span></span>` : ''}
        </div>
        <button class="btn btn-sm status ${l.read ? 'btn-mint' : ''}" data-action="toggle-read" data-id="${esc(l.id)}" aria-pressed="${l.read ? 'true' : 'false'}">
          ${l.read ? ic('check-circle-2') + ' تمت القراءة' : ic('circle') + ' غير مقروءة'}
        </button>
        <div class="acts">
          <button class="btn btn-sm btn-yellow btn-view" data-action="view" data-id="${esc(l.id)}">${ic(l.lastPage > 1 ? 'book-open' : 'eye')} ${l.lastPage > 1 ? 'متابعة القراءة' : 'عرض'}</button>
          <button class="btn btn-sm btn-icon" data-action="rename" data-id="${esc(l.id)}" title="تعديل / نقل المحاضرة" aria-label="تعديل أو نقل المحاضرة">${ic('pencil')}</button>
          <button class="btn btn-sm btn-icon btn-blue" data-action="download" data-id="${esc(l.id)}" title="تحميل" aria-label="تحميل">${ic('download')}</button>
          <button class="btn btn-sm btn-icon btn-coral" data-action="delete" data-id="${esc(l.id)}" title="حذف" aria-label="حذف">${ic('trash-2')}</button>
        </div>
      </div>
    </article>`;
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
        <label class="field"><span class="lbl">موعد الامتحان القادم (اختياري)</span>
          <input class="input mono" type="date" name="examDate" value="${esc(validExamDate(subject && subject.examDate))}">
          <span class="hint">يظهر عدّاد تنازلي ووتيرة الدراسة اليومية المقترحة تلقائياً لكل مادة.</span>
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
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    const now = Date.now();
    const rec = subject
      ? { ...subject, name, color, icon: chosenIcon, updatedAt: now }
      : { id: uid(), name, color, icon: chosenIcon, createdAt: now, updatedAt: now };
    if (examDate) rec.examDate = examDate;
    else delete rec.examDate;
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
  try {
    const tagNum = f => { const t = guessLectureTag(f.name); return t ? parseInt(t.slice(1), 10) : Infinity; };
    const sortedFiles = valid.slice().sort((a, b) => (tagNum(a) - tagNum(b)) || AR_COLLATOR.compare(a.name, b.name));
    let items = [];
    if (sortedFiles.length === 1) {
      const one = await askLectureInfo(sortedFiles[0], 1, 1);
      if (one.action === 'save') items = [{ f: sortedFiles[0], name: one.name, tag: one.tag }];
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
      try {
        const blob = new Blob([f], { type: 'application/pdf' });
        await dbPutLecture(meta, blob);
        state.lectures.push(meta);
        saved++;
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
      fin({ action: 'save', name, tag: form.elements.tag.value.trim() });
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
window.addEventListener('pagehide', () => { pendingUrls.forEach(u => URL.revokeObjectURL(u)); pendingUrls.clear(); });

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

async function viewLecture(id) {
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
  openPdfViewer(l, safeBlob);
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

function openPdfViewer(l, blob) {
  const id = l.id;
  const s = subjectById(l.subjectId);
  const pages = [];
  let pdfDoc = null, loadingTask = null, io = null, ro = null;
  let closed = false, numPages = 0, scale = 1, fitMode = true, generation = 0;
  let baseW = 612, baseH = 792;
  let curPage = Math.max(1, Number(l.lastPage) || 1);
  let userRot = ((Math.round((Number(l.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
  let dirtyRot = false;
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
        ${ic('file-text')}<h2>${esc(l.name)}${l.tag ? ` <span class="badge mono">${esc(l.tag)}</span>` : ''}</h2>
        <div class="vacts">
          <button class="btn btn-sm btn-icon" data-v="search" id="pdfSearchBtn" aria-label="بحث داخل المحاضرة" title="بحث داخل المحاضرة (Ctrl+F)" aria-pressed="false">${ic('search')}</button>
          <button class="btn btn-sm btn-icon desk-only-vbtn" data-v="bookmark" id="pdfBmBtn" aria-label="إضافة إشارة مرجعية للصفحة" title="حفظ الصفحة بالإشارات المرجعية" aria-pressed="false">${ic('bookmark')}</button>
          <button class="btn btn-sm desk-only-vbtn" data-v="index" id="pdfIndexBtn" aria-label="فهرس الملاحظات والإشارات" title="فهرس الملاحظات والإشارات المرجعية" aria-pressed="false">${ic('layers')}<span class="vlbl"> الفهرس</span><span class="mono idx-cnt" id="pdfIdxCnt" hidden>0</span></button>
          <button class="btn btn-sm btn-blue desk-only-vbtn" data-v="dl" aria-label="تحميل" title="تحميل المحاضرة">${ic('download')}<span class="vlbl"> تحميل</span></button>
          <button class="btn btn-sm btn-icon desk-only-vbtn" data-v="tab" aria-label="فتح الملف الأصلي في تبويب جديد" title="فتح الملف الأصلي بدون تعديلات في تبويب جديد">${ic('external-link')}</button>
          <button class="btn btn-sm btn-icon mob-only-btn" data-mob="more" id="pdfMoreBtn" aria-label="خيارات إضافية" title="خيارات المحاضرة"><svg class="ic" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><circle cx="12" cy="5" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="12" cy="19" r="2.2"/></svg></button>
          <button class="btn btn-sm btn-icon btn-coral" data-close aria-label="إغلاق العارض" title="إغلاق">${ic('x')}</button>
        </div>
      </div>
      <div class="pdfbar">
        <div class="grp">
          <button class="btn btn-sm btn-icon" data-v="prev" aria-label="الصفحة السابقة" title="الصفحة السابقة" disabled>${ic('chevron-up')}</button>
          <label class="pageind">صفحة <input id="pgInput" inputmode="numeric" pattern="[0-9]*" value="${curPage}" aria-label="رقم الصفحة" autocomplete="off"> من <span class="mono" id="pgTotal">…</span></label>
          <button class="btn btn-sm btn-icon" data-v="next" aria-label="الصفحة التالية" title="الصفحة التالية" disabled>${ic('chevron-down')}</button>
        </div>
        <div class="annbar" role="toolbar" aria-label="أدوات التحديد والتلوين والملاحظات">
          <button class="ann-btn on" data-tool="pan" aria-label="وضع القراءة ونسخ النص" title="وضع القراءة ونسخ النص">${ic('hand')}</button>
          <button class="ann-btn" data-tool="hl" aria-label="قلم تظليل (هايلايتر)" title="تظليل (هايلايتر) — اضغط Shift لخط مستقيم">${ic('highlighter')}</button>
          <button class="ann-btn" data-tool="tape" aria-label="شريط إخفاء للحفظ والاختبار الذاتي" title="شريط إخفاء (اسحب فوق أي تعريف أو قانون لتغطيته واختبار نفسك)">${TAPE_ICON_SVG}</button>
          <button class="ann-btn" data-tool="note" aria-label="إضافة ملاحظة نصية" title="إضافة ملاحظة نصية">${ic('sticky-note')}</button>
          <button class="ann-btn" data-tool="eraser" aria-label="ممحاة" title="ممحاة (اضغط أو مرّر على التحديد لمسحه)">${ic('eraser')}</button>
          <button class="ann-btn" data-tool="pen" aria-label="قلم كتابة ورسم حر" title="قلم حر">${ic('pencil')}</button>
          <button class="ann-btn" data-tool="line" aria-label="تسطير بخط مستقيم" title="تسطير / خط مستقيم">${ic('underline')}</button>
          <button class="ann-btn" data-tool="rect" aria-label="تحديد مربع" title="تحديد مربع">${ic('square')}</button>
          <span class="ann-sep" aria-hidden="true"></span>
          <div class="ann-colors" role="radiogroup" aria-label="لون التحديد">
            ${ANN_COLORS.map(c => `<button type="button" class="ann-col ${c.hex.toUpperCase() === annColor.toUpperCase() ? 'on' : ''}" role="radio" aria-checked="${c.hex.toUpperCase() === annColor.toUpperCase() ? 'true' : 'false'}" data-ann-color="${c.hex}" style="--ac:${c.hex}" aria-label="${c.name}" title="${c.name}"></button>`).join('')}
          </div>
          <button class="ann-btn" data-v="ann-size" id="annSizeBtn" aria-label="سُمك الخط" title="تغيير سُمك الخط"><span class="ann-sz-dot" id="annSzDot"></span></button>
          <span class="ann-sep" aria-hidden="true"></span>
          <button class="ann-btn" data-v="undo" id="annUndoBtn" aria-label="تراجع" title="تراجع (Ctrl+Z)" disabled>${ic('undo-2')}</button>
          <button class="ann-btn" data-v="redo" id="annRedoBtn" aria-label="إعادة" title="إعادة (Ctrl+Y)" disabled>${ic('redo-2')}</button>
          <button class="ann-btn" data-v="clear-page" id="annClearBtn" aria-label="مسح تعديلات الصفحة الحالية" title="مسح تعديلات هذه الصفحة">${ic('trash-2')}</button>
          <button class="ann-btn ann-save" data-v="save-ann" id="annSaveBtn" aria-label="حفظ التعديلات" title="حفظ التعديلات (Ctrl+S)">${ic('save')}</button>
          <button class="ann-btn ann-recall" data-v="recall" id="annRecallBtn" aria-label="وضع الاختبار الذاتي لشرائط الحفظ" title="وضع الاختبار الذاتي (Active Recall)" aria-pressed="false" hidden>${RECALL_ICON_SVG}<span class="rc-cnt" id="annRecallCnt">0</span></button>
        </div>
        <div class="grp">
          <button class="btn btn-sm btn-icon" data-v="zout" aria-label="تصغير" title="تصغير (-)">${ic('zoom-out')}</button>
          <span class="badge mono zoomlbl" id="zoomLbl" aria-live="polite">100%</span>
          <button class="btn btn-sm btn-icon" data-v="zin" aria-label="تكبير" title="تكبير (+)">${ic('zoom-in')}</button>
          <button class="btn btn-sm btn-yellow" data-v="fit" aria-label="ملاءمة العرض" title="ملاءمة العرض (0)">${ic('move-horizontal')}<span class="fitlbl"> ملاءمة العرض</span></button>
          <button class="btn btn-sm btn-icon" data-v="rotate" id="pdfRotBtn" aria-label="تدوير الصفحات 90°" title="تدوير الصفحات 90° (R)">${ic('rotate-cw')}</button>
          <button class="btn btn-sm btn-icon" data-v="pomodoro" id="pdfPomoBtn" aria-label="مؤقت المذاكرة (بومودورو)" title="مؤقت المذاكرة (بومودورو)" aria-pressed="false">${ic('timer')}</button>
          <button class="btn btn-sm btn-icon" data-v="night-pdf" id="pdfNightBtn" aria-label="وضع القراءة الليلي للصفحات" title="وضع القراءة الليلي للصفحات" aria-pressed="false">${ic('contrast')}</button>
        </div>
      </div>
      <div class="pdf-searchbar" id="pdfSearchBar" hidden role="search" aria-label="بحث داخل المحاضرة">
        <input type="search" class="input" id="pdfFindInput" dir="auto" placeholder="ابحث عن كلمة أو مصطلح داخل المحاضرة…" autocomplete="off" aria-label="كلمة البحث داخل المحاضرة">
        <span class="badge mono find-cnt" id="pdfFindCnt">0/0</span>
        <button class="btn btn-sm btn-icon" data-v="find-prev" id="pdfFindPrev" aria-label="النتيجة السابقة" title="السابق (Shift+Enter)" disabled>${ic('chevron-up')}</button>
        <button class="btn btn-sm btn-icon" data-v="find-next" id="pdfFindNext" aria-label="النتيجة التالية" title="التالي (Enter)" disabled>${ic('chevron-down')}</button>
        <button class="btn btn-sm btn-icon" data-v="search-close" aria-label="إغلاق البحث" title="إغلاق البحث (Esc)">${ic('x')}</button>
      </div>
      <div class="pdf-wrap">
        <div class="pdf-scroll" tabindex="0" aria-label="صفحات المحاضرة"><div class="pdf-pages"></div></div>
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
      case 'fit': fitWidth(); renderMobSheet(); break;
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

  function applyPdfNight(on) {
    scrollEl.classList.toggle('pdf-night', !!on);
    if (pdfNightBtn) {
      pdfNightBtn.classList.toggle('btn-purple', !!on);
      pdfNightBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      pdfNightBtn.title = on ? 'إيقاف الوضع الليلي للصفحات' : 'وضع القراءة الليلي للصفحات';
    }
    if (mobBtnNight) {
      mobBtnNight.classList.toggle('night-on', !!on);
      mobBtnNight.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  applyPdfNight(prefGet('pdf-night-pages') === '1');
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
    scrollEl.classList.toggle('ann-mode-draw', tool === 'hl' || tool === 'tape' || tool === 'pen' || tool === 'line' || tool === 'rect');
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
        <button type="button" role="tab" aria-selected="${drawerTab === 'notes'}" class="${drawerTab === 'notes' ? 'on' : ''}" data-dtab="notes">ملاحظات <span class="mono">${notes.length}</span></button>
        <button type="button" role="tab" aria-selected="${drawerTab === 'tapes'}" class="${drawerTab === 'tapes' ? 'on' : ''}" data-dtab="tapes">شرائط <span class="mono">${tapes.length}</span></button>
        <button type="button" role="tab" aria-selected="${drawerTab === 'bookmarks'}" class="${drawerTab === 'bookmarks' ? 'on' : ''}" data-dtab="bookmarks">إشارات <span class="mono">${bms.length}</span></button>
        ${(outlineItems && outlineItems.length) ? `<button type="button" role="tab" aria-selected="${drawerTab === 'toc'}" class="${drawerTab === 'toc' ? 'on' : ''}" data-dtab="toc">الفصول</button>` : ''}
      </div>
      <div class="pdf-drawer-body">${bodyHtml}</div>`;
    refreshIcons();
  }

  pdfDrawer.addEventListener('click', e => {
    if (e.target.closest('#btnCloseDrawer')) { toggleDrawer(false); return; }
    if (e.target.closest('#btnExportLecNotes')) {
      openNotesExportModal(s, [{ ...l, annotations: sanitizeAnnotations(annotations), bookmarks: Array.from(bookmarks) }]);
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
    if (!pageChanged && !hadDirtyAnn && !hadDirtyBm && !rotChanged) {
      if (manual) toast('كل تعديلاتك محفوظة بالفعل ✔', 'success', 2000);
      return Promise.resolve();
    }
    const now = Date.now();
    const cleanAnn = sanitizeAnnotations(annotations);
    const cleanBm = sanitizeBookmarks(Array.from(bookmarks), numPages);
    const rec = { ...cur, lastPage: curPage, pages: numPages, updatedAt: now };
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
    if (it.t === 'tape' && !shownFirstTapeHint && getAllTapesList().length === 1) {
      shownFirstTapeHint = true;
      toast('تم وضع شريط الإخفاء ✔ بوضع القراءة اضغط عليه لكشفه، أو ابدأ «اختبار الحفظ» 🎯', 'info', 4200);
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
          const nextOn = !scrollEl.classList.contains('pdf-night');
          prefSet('pdf-night-pages', nextOn ? '1' : '0');
          applyPdfNight(nextOn);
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
      case 'fit': fitWidth(); break;
      case 'rotate': rotatePdf(); break;
      case 'pomodoro': togglePomodoro(); break;
      case 'night-pdf': {
        const nextOn = !scrollEl.classList.contains('pdf-night');
        prefSet('pdf-night-pages', nextOn ? '1' : '0');
        applyPdfNight(nextOn);
        break;
      }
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
      case 'search': toggleSearch(); break;
      case 'search-close': toggleSearch(false); break;
      case 'find-prev': focusSearchMatch(searchIdx - 1); break;
      case 'find-next': focusSearchMatch(searchIdx + 1); break;
      case 'bookmark': toggleBookmarkPage(curPage); break;
      case 'index': toggleDrawer(); break;
      case 'tab': openTab(); break;
      case 'dl': openDownloadDialog(); break;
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
    clearTimeout(saveTimer); clearTimeout(resizeTimer); clearTimeout(searchTimer); clearTimeout(scrollIdleTimer); clearTimeout(idleTextTimer); clearTimeout(singleTapTimer); pageTextCache.clear();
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
    const now = Date.now();
    const rec = { ...l, name, tag: form.elements.tag.value.trim(), subjectId: nextSubjectId, updatedAt: now, metaUpdatedAt: now };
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

  document.addEventListener('click', e => {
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
      case 'add-subject': closeSidebar(); openSubjectForm(null); break;
      case 'edit-subject': openSubjectForm(subjectById(id)); break;
      case 'delete-subject': deleteSubject(id); break;
      case 'view': viewLecture(id); break;
      case 'rename': renameLecture(id); break;
      case 'download': downloadLecture(id); break;
      case 'delete': deleteLecture(id); break;
      case 'toggle-read': toggleRead(id); break;
      case 'pick-files': fileInput.click(); break;
      case 'export': closeSidebar(); exportBackup(); break;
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
      case 'import': closeSidebar(); importInput.click(); break;
      case 'set-filter': state.filter = t.dataset.value; renderMain(); break;
      case 'set-scope': state.scope = t.dataset.value; renderMain(); break;
      case 'reset-filters': state.filter = 'all'; state.query = ''; search.value = ''; renderMain(); break;
      case 'clear-search': state.query = ''; search.value = ''; renderMain(); search.focus(); break;
      case 'retry-db': initDB(); break;
    }
  });
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.id === 'dropzone') { e.preventDefault(); fileInput.click(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('sch-ticket')) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape') {
      if (current && current.handleEscape && current.handleEscape()) return;
      if (current && !current.locked) closeModal();
      else if (!current) closeSidebar();
    }
  });
  $('#subjectList').addEventListener('click', e => { if (e.target.closest('a')) closeSidebar(); });
  $('#navHome').addEventListener('click', closeSidebar);
  const navSchEl = $('#navSchedule'); if (navSchEl) navSchEl.addEventListener('click', closeSidebar);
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

  // السحب والإفلات
  const clearDz = () => $$('.dropzone').forEach(x => x.classList.remove('dragover'));
  document.addEventListener('dragover', e => {
    e.preventDefault();
    const z = e.target.closest && e.target.closest('.dropzone');
    $$('.dropzone').forEach(x => x.classList.toggle('dragover', x === z));
    if (e.dataTransfer) e.dataTransfer.dropEffect = z ? 'copy' : 'none';
  });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) clearDz(); });
  document.addEventListener('drop', e => {
    e.preventDefault(); clearDz();
    const z = e.target.closest && e.target.closest('.dropzone');
    if (z && state.route.name === 'subject' && e.dataTransfer) handleFiles(Array.from(e.dataTransfer.files || []), state.route.id);
  });

  window.addEventListener('hashchange', () => {
    state.route = parseHash();
    state.query = ''; search.value = ''; state.scope = 'current'; state.filter = 'all';
    state.selectMode = false; state.selected.clear();
    closeSidebar();
    renderAll();
    handleScheduleShareInRoute();
    window.scrollTo(0, 0);
  });
  window.addEventListener('resize', () => {
  const wasDeskOpen = $('.app').classList.contains('sidebar-open');
  const wasMobOpen = $('#sidebar').classList.contains('open');
  if (isMobileLayout()) {
    if (wasDeskOpen) { $('.app').classList.remove('sidebar-open'); $('#sidebar').classList.add('open'); }
  } else {
    if (wasMobOpen) { $('#sidebar').classList.remove('open'); $('.app').classList.add('sidebar-open'); }
    $('#backdrop').classList.remove('show');
  }
  syncSidebarA11y();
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
  esc, ic, refreshIcons, formatSize, formatDate, requireDB,
  safeColor, sanitizeAnnotations, sanitizeBookmarks,
  saveSchedule, sanitizeSchedule, defaultSchedule, SCH_KEY
};

function applyTheme(theme, persist) {
  const dark = theme === 'dark';
  if (dark) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  if (persist) prefSet('pdf-theme', dark ? 'dark' : 'light');
  const meta = $('#metaThemeColor');
  if (meta) meta.setAttribute('content', dark ? '#0E131D' : '#FFDE00');
  const btn = $('#themeBtn');
  if (btn) {
    btn.classList.toggle('btn-yellow', dark);
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    const lbl = dark ? 'التبديل إلى الوضع الفاتح' : 'تفعيل الوضع الليلي';
    btn.setAttribute('aria-label', lbl);
    btn.title = lbl;
    btn.innerHTML = ic(dark ? 'sun' : 'moon');
    refreshIcons();
  }
}
function toggleTheme() {
  const nextDark = document.documentElement.dataset.theme !== 'dark';
  applyTheme(nextDark ? 'dark' : 'light', true);
}
function initTheme() {
  const saved = prefGet('pdf-theme');
  const preferDark = saved === 'dark' || (!saved && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  applyTheme(preferDark ? 'dark' : 'light', false);
  window.addEventListener('storage', e => {
    if (e.key === 'pdf-theme') applyTheme(e.newValue === 'dark' ? 'dark' : 'light', false);
    if (e.key === SCH_KEY) { state.schedule = loadScheduleFromStorage(); renderAll(); }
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
  const badge = $('#usersBadge');
  const numEl = $('#usersCount');
  if (!badge || !numEl) return;
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (n <= 0) { badge.hidden = true; return; }
  numEl.textContent = formatUsersCount(n);
  badge.title = `إجمالي مستخدمي التطبيق: ${formatUsersCount(n)} مستخدم — اضغط للتحديث`;
  badge.hidden = false;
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
syncSidebarA11y();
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
