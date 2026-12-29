/* =====================================================================
   PDF.js Studio Viewer & Annotations Engine — مكتبة المحاضرات V5/V6
   مستخرج من app.js (القارئ + التظليل + الشرائط + الدفتر المقسوم + صفحتين + المقارنة)
   ===================================================================== */
(() => {
'use strict';

const core = window.__PDF_CORE__;
const {
  $, $$, state, thumbUrlCache, TAPE_ICON_SVG,
  esc, ic, uid, sleep, safeColor, patternForColor,
  toast, openModal, closeModal, getCurrentModal,
  subjectById, renderAll, refreshIcons, requireDB,
  dbGetFile, dbPutLecture, downloadLecture, saveBlobAs,
  captureThumbFromCanvas, looksLikePdf, openAddFlashcardModal,
  addStudyMinutes, touchTodayActivity, recordTapeReview,
  pruneLectureTapeSrs, getLectureTapeSrs,
  prefGet, prefSet, friendlyError
} = core;
const openNotesExportModal = (...args) => window.__PDF_SCHEDULE__ && window.__PDF_SCHEDULE__.openNotesExportModal(...args);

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
  const _curPop = getCurrentModal(); if (viewerHist && _curPop && _curPop.isViewer) { viewerHist = false; closeModal(); }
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
          <button class="btn btn-sm" data-v="spread" id="pdfSpreadBtn" aria-pressed="false" title="عرض صفحتين متقابلتين على الشاشة الواسعة">${ic('columns-2')} صفحتين</button>
          <button class="btn btn-sm" data-v="compare" id="pdfCompareBtn" aria-pressed="false" title="فتح ملف PDF ثانٍ جنباً إلى جنب (مثل الأسئلة مع الشرح)">${ic('files')} مقارنة PDF</button>
          <button class="btn btn-sm" data-v="glossary" id="pdfGlossBtn" title="إضافة مصطلح أو عرض قاموس المادة">${ic('book-marked')} القاموس</button>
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
        <aside class="pdf-compare" id="pdfCompare" hidden aria-label="مقارنة ملف PDF ثانٍ"></aside>
        <button type="button" class="v6-sel-pill" id="v6SelGlossBtn" hidden>${ic('book-marked')} + أضف للقاموس</button>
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
  const _curEntry = getCurrentModal();
  if (_curEntry) { _curEntry.isViewer = true; _curEntry.handleEscape = () => {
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
  }; }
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
  const pdfCompare = m.querySelector('#pdfCompare');
  const pdfSpreadBtn = m.querySelector('#pdfSpreadBtn');
  const pdfCompareBtn = m.querySelector('#pdfCompareBtn');
  const v6SelGlossBtn = m.querySelector('#v6SelGlossBtn');
  let spreadMode = false;
  let cmpOpen = false;
  let cmpLecId = '';
  let cmpPdfDoc = null;
  let cmpLoadingTask = null;
  let cmpNumPages = 0;
  let cmpPage = 1;
  let cmpScale = 1;
  let cmpSyncPages = false;
  let cmpRenderToken = 0;
  let pendingSelTerm = '';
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
          <button type="button" class="mob-sheet-item" data-sheet-act="glossary">
            ${ic('book-marked')}<span>إضافة مصطلح / قاموس المادة</span>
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
      case 'glossary': closeMobSheet(); if (window.V6Features) window.V6Features.openAddGlossaryTermModal({ subjectId: l.subjectId, lectureId: id, pageNum: curPage, term: pendingSelTerm }); break;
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
    if (window.StudyEngine && window.StudyEngine.playCalmChime) {
      window.StudyEngine.playCalmChime(pomoPhase === 'focus' ? 'complete' : 'break');
      return;
    }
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
          window.StudyEngine && window.StudyEngine.notifyTimerComplete && window.StudyEngine.notifyTimerComplete(`انتهت جلسة البومودورو (${pomoPreset} د) 🎯`, 'أحسنت! خذ استراحة قصيرة ☕');
          toast(`أحسنت! أتممت ${pomoPreset} دقيقة تركيز ✔ خذ استراحة قصيرة ☕`, 'success', 5000);
        } else {
          pomoPhase = 'focus';
          pomoSec = pomoPreset * 60;
          pomoFocusStartSec = pomoSec;
          window.StudyEngine && window.StudyEngine.notifyTimerComplete && window.StudyEngine.notifyTimerComplete('انتهت الاستراحة ☕', 'لنعد للمذاكرة 💪');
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
    if (nbOpen && cmpOpen) toggleComparePdf(false);
    if (nbOpen && window.StudyEngine) {
      nbData = await window.StudyEngine.getNotebook(id);
    }
    if (pdfNotebook) pdfNotebook.hidden = !nbOpen;
    if (pdfWrap) pdfWrap.classList.toggle('is-split', nbOpen || cmpOpen);
    if (pdfBar) pdfBar.classList.toggle('has-split', nbOpen || cmpOpen);
    if (pdfNbBtn) {
      pdfNbBtn.classList.toggle('btn-yellow', nbOpen);
      pdfNbBtn.setAttribute('aria-pressed', nbOpen ? 'true' : 'false');
    }
    if (nbOpen) renderNotebook();
  }

  /* ----- ميزة V6 #8: عرض صفحتين متقابلتين + مقارنة ملفين PDF جنباً إلى جنب ----- */
  function toggleSpreadMode(force) {
    if (!numPages) return;
    const next = typeof force === 'boolean' ? force : !spreadMode;
    if (next && window.innerWidth < 760) {
      toast('عرض الصفحتين المتقابلتين مخصّص للشاشات الواسعة (اللابتوب والتابلت).', 'info', 2600);
      return;
    }
    spreadMode = next;
    pagesEl.classList.toggle('is-spread', spreadMode);
    if (pdfSpreadBtn) {
      pdfSpreadBtn.classList.toggle('btn-yellow', spreadMode);
      pdfSpreadBtn.setAttribute('aria-pressed', spreadMode ? 'true' : 'false');
    }
    fitWidth();
    toast(spreadMode ? '📖 تم تفعيل عرض صفحتين متقابلتين' : 'تمت العودة لعرض الصفحة الواحدة', 'info', 2000);
  }

  function destroyCompareDoc() {
    cmpRenderToken++;
    try { if (cmpLoadingTask) cmpLoadingTask.destroy(); else if (cmpPdfDoc) cmpPdfDoc.destroy(); } catch (e) {}
    cmpLoadingTask = null;
    cmpPdfDoc = null;
    cmpNumPages = 0;
  }

  async function renderCompareCanvas() {
    if (!cmpOpen || !cmpPdfDoc || !pdfCompare) return;
    const tok = ++cmpRenderToken;
    const host = pdfCompare.querySelector('#v6CmpStage');
    const lbl = pdfCompare.querySelector('#v6CmpPgLbl');
    const inp = pdfCompare.querySelector('#v6CmpPgInp');
    if (lbl) lbl.textContent = `/ ${cmpNumPages}`;
    if (inp && document.activeElement !== inp) inp.value = cmpPage;
    if (!host) return;
    host.innerHTML = '<div class="v6-cmp-msg">جاري رسم الصفحة…</div>';
    try {
      const pg = await cmpPdfDoc.getPage(clamp(cmpPage, 1, cmpNumPages));
      if (tok !== cmpRenderToken || closed || !cmpOpen) { try { pg.cleanup(); } catch (e) {} return; }
      const baseVp = pg.getViewport({ scale: 1 });
      const availW = Math.max(240, host.clientWidth - 22);
      const effScale = clamp((availW / baseVp.width) * cmpScale, 0.35, 3);
      const vp = pg.getViewport({ scale: effScale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cv = document.createElement('canvas');
      cv.className = 'v6-cmp-canvas';
      cv.width = Math.max(1, Math.round(vp.width * dpr));
      cv.height = Math.max(1, Math.round(vp.height * dpr));
      cv.style.width = Math.round(vp.width) + 'px';
      cv.style.height = Math.round(vp.height) + 'px';
      const ctx = cv.getContext('2d', { alpha: false });
      await pg.render({ canvasContext: ctx, viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0], background: '#ffffff' }).promise;
      try { pg.cleanup(); } catch (e) {}
      if (tok !== cmpRenderToken || closed || !cmpOpen) return;
      host.innerHTML = '';
      host.appendChild(cv);
    } catch (err) {
      if (tok === cmpRenderToken && host) host.innerHTML = '<div class="v6-cmp-msg">تعذّر عرض هذه الصفحة.</div>';
    }
  }

  async function loadCompareLecture(targetId) {
    destroyCompareDoc();
    cmpLecId = targetId || '';
    cmpPage = 1;
    cmpScale = 1;
    renderCompareChrome();
    if (!cmpLecId) return;
    const host = pdfCompare && pdfCompare.querySelector('#v6CmpStage');
    if (host) host.innerHTML = '<div class="v6-cmp-msg">جاري فتح ملف المقارنة…</div>';
    try {
      let cBlob = await dbGetFile(cmpLecId);
      const rec = state.lectures.find(x => x.id === cmpLecId);
      if (!cBlob && rec && rec.driveFileId && window.DriveSync) cBlob = await window.DriveSync.ensureFile(cmpLecId);
      if (!cBlob) throw new Error('الملف غير متوفر محلياً');
      const data = new Uint8Array(await cBlob.arrayBuffer());
      const pdfVer = (window.pdfjsLib && window.pdfjsLib.version) ? String(window.pdfjsLib.version) : '3.11.174';
      const pdfCdn = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfVer}/`;
      cmpLoadingTask = pdfjsLib.getDocument({
        data, isEvalSupported: false,
        standardFontDataUrl: pdfCdn + 'standard_fonts/',
        cMapUrl: pdfCdn + 'cmaps/', cMapPacked: true,
        useSystemFonts: !navigator.onLine
      });
      cmpPdfDoc = await cmpLoadingTask.promise;
      if (closed || !cmpOpen) { destroyCompareDoc(); return; }
      cmpNumPages = cmpPdfDoc.numPages;
      cmpPage = cmpSyncPages ? clamp(curPage, 1, cmpNumPages) : 1;
      renderCompareChrome();
      renderCompareCanvas();
    } catch (err) {
      if (host) host.innerHTML = `<div class="v6-cmp-msg">تعذّر فتح الملف: ${esc(err.message || err)}</div>`;
    }
  }

  function renderCompareChrome() {
    if (!pdfCompare || !cmpOpen) return;
    const sameSub = state.lectures.filter(x => x.subjectId === l.subjectId && x.id !== id);
    const otherSub = state.lectures.filter(x => x.subjectId !== l.subjectId);
    const optHtml = [
      '<option value="">— اختر محاضرة للمقارنة (أسئلة / ملخص / حلول) —</option>',
      sameSub.length ? `<optgroup label="نفس المادة">${sameSub.map(x => `<option value="${esc(x.id)}" ${x.id === cmpLecId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>` : '',
      otherSub.length ? `<optgroup label="مواد أخرى">${otherSub.map(x => { const sb = subjectById(x.subjectId); return `<option value="${esc(x.id)}" ${x.id === cmpLecId ? 'selected' : ''}>${esc((sb ? sb.name + ' — ' : '') + x.name)}</option>`; }).join('')}</optgroup>` : ''
    ].join('');
    pdfCompare.innerHTML = `
      <div class="nb-head">
        <h3>${ic('files')} مقارنة ملف PDF ثانٍ</h3>
        <button type="button" class="btn btn-sm btn-icon" data-cmp="close" aria-label="إغلاق المقارنة">${ic('x')}</button>
      </div>
      <div class="v6-cmp-bar">
        <select class="input" id="v6CmpSel" aria-label="اختر ملف PDF للمقارنة">${optHtml}</select>
        <div class="v6-cmp-nav">
          <button type="button" class="btn btn-sm btn-icon" data-cmp="prev" ${cmpPage <= 1 ? 'disabled' : ''}>${ic('chevron-right')}</button>
          <input type="number" class="input" id="v6CmpPgInp" min="1" max="${Math.max(1, cmpNumPages)}" value="${cmpPage}" style="width:54px;text-align:center;padding:.2rem">
          <span class="mono" id="v6CmpPgLbl" style="font-size:.78rem">/ ${cmpNumPages || '—'}</span>
          <button type="button" class="btn btn-sm btn-icon" data-cmp="next" ${!cmpNumPages || cmpPage >= cmpNumPages ? 'disabled' : ''}>${ic('chevron-left')}</button>
          <button type="button" class="btn btn-sm btn-icon" data-cmp="zout" title="تصغير">${ic('zoom-out')}</button>
          <button type="button" class="btn btn-sm btn-icon" data-cmp="zin" title="تكبير">${ic('zoom-in')}</button>
          <label class="v6-cmp-sync" title="تزامن رقم الصفحة تلقائياً مع المحاضرة الرئيسية">
            <input type="checkbox" id="v6CmpSyncCb" ${cmpSyncPages ? 'checked' : ''}>
            <span>ربط الصفحات</span>
          </label>
        </div>
      </div>
      <div class="v6-cmp-stage" id="v6CmpStage">${cmpLecId ? '' : '<div class="v6-cmp-msg">اختر أي محاضرة أو ملف أسئلة من القائمة أعلاه لعرضه جنباً إلى جنب مع محاضرتك الحالية.</div>'}</div>`;
    refreshIcons();
    const sel = pdfCompare.querySelector('#v6CmpSel');
    if (sel) sel.addEventListener('change', () => loadCompareLecture(sel.value));
    const inp = pdfCompare.querySelector('#v6CmpPgInp');
    if (inp) inp.addEventListener('change', () => {
      if (!cmpNumPages) return;
      cmpPage = clamp(parseInt(inp.value, 10) || 1, 1, cmpNumPages);
      renderCompareCanvas();
    });
    const scb = pdfCompare.querySelector('#v6CmpSyncCb');
    if (scb) scb.addEventListener('change', () => {
      cmpSyncPages = scb.checked;
      if (cmpSyncPages && cmpNumPages) {
        cmpPage = clamp(curPage, 1, cmpNumPages);
        renderCompareCanvas();
      }
    });
  }

  function toggleComparePdf(force) {
    const next = typeof force === 'boolean' ? force : !cmpOpen;
    if (next && window.innerWidth < 760) {
      toast('مقارنة ملفين PDF مصمّمة للشاشات الواسعة (اللابتوب والتابلت).', 'info', 2600);
      return;
    }
    cmpOpen = next;
    if (cmpOpen && nbOpen) toggleNotebook(false);
    if (!cmpOpen) destroyCompareDoc();
    if (pdfCompare) pdfCompare.hidden = !cmpOpen;
    if (pdfWrap) {
      pdfWrap.classList.toggle('is-split', nbOpen || cmpOpen);
      pdfWrap.classList.toggle('is-compare', cmpOpen);
    }
    if (pdfBar) pdfBar.classList.toggle('has-split', nbOpen || cmpOpen);
    if (pdfCompareBtn) {
      pdfCompareBtn.classList.toggle('btn-yellow', cmpOpen);
      pdfCompareBtn.setAttribute('aria-pressed', cmpOpen ? 'true' : 'false');
    }
    if (cmpOpen) {
      const sameOther = state.lectures.find(x => x.subjectId === l.subjectId && x.id !== id) || state.lectures.find(x => x.id !== id);
      if (!cmpLecId && sameOther) loadCompareLecture(sameOther.id);
      else renderCompareChrome();
    }
    if (fitMode) setTimeout(() => { if (!closed) fitWidth(); }, 80);
  }

  if (pdfCompare) {
    pdfCompare.addEventListener('click', e => {
      const b = e.target.closest('[data-cmp]');
      if (!b) return;
      switch (b.dataset.cmp) {
        case 'close': toggleComparePdf(false); break;
        case 'prev': if (cmpPage > 1) { cmpPage--; renderCompareChrome(); renderCompareCanvas(); } break;
        case 'next': if (cmpPage < cmpNumPages) { cmpPage++; renderCompareChrome(); renderCompareCanvas(); } break;
        case 'zin': cmpScale = clamp(cmpScale * 1.18, 0.5, 2.5); renderCompareCanvas(); break;
        case 'zout': cmpScale = clamp(cmpScale / 1.18, 0.5, 2.5); renderCompareCanvas(); break;
      }
    });
  }

  /* ----- زر عائم ذكي «+ أضف للقاموس» عند تحديد أي مصطلح داخل نص الـ PDF ----- */
  function hideSelGlossBtn() {
    pendingSelTerm = '';
    if (v6SelGlossBtn) v6SelGlossBtn.hidden = true;
  }
  function checkPdfSelection() {
    if (closed || tool !== 'pan' || !v6SelGlossBtn) { hideSelGlossBtn(); return; }
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideSelGlossBtn(); return; }
    const txt = sel.toString().replace(/\s+/g, ' ').trim();
    if (!txt || txt.length < 2 || txt.length > 110) { hideSelGlossBtn(); return; }
    const range = sel.getRangeAt(0);
    const anc = range.commonAncestorContainer;
    const nodeEl = anc && anc.nodeType === 1 ? anc : (anc && anc.parentElement);
    if (!nodeEl || !pagesEl.contains(nodeEl)) { hideSelGlossBtn(); return; }
    const rect = range.getBoundingClientRect();
    const wrapRect = pdfWrap.getBoundingClientRect();
    if (!rect.width && !rect.height) { hideSelGlossBtn(); return; }
    pendingSelTerm = txt;
    const left = clamp(rect.left - wrapRect.left + rect.width / 2 - 70, 10, Math.max(10, wrapRect.width - 155));
    const top = Math.max(10, rect.top - wrapRect.top - 42);
    v6SelGlossBtn.style.left = Math.round(left) + 'px';
    v6SelGlossBtn.style.top = Math.round(top) + 'px';
    v6SelGlossBtn.hidden = false;
  }
  let selCheckTimer = null;
  const onSelChange = () => {
    clearTimeout(selCheckTimer);
    selCheckTimer = setTimeout(checkPdfSelection, 160);
  };
  document.addEventListener('selectionchange', onSelChange);
  if (v6SelGlossBtn) {
    v6SelGlossBtn.addEventListener('mousedown', e => e.preventDefault());
    v6SelGlossBtn.addEventListener('click', () => {
      const term = pendingSelTerm;
      hideSelGlossBtn();
      try { window.getSelection && window.getSelection().removeAllRanges(); } catch (e) {}
      if (window.V6Features) {
        window.V6Features.openAddGlossaryTermModal({ subjectId: l.subjectId, lectureId: id, pageNum: curPage, term });
      }
    });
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
    if (cmpOpen && cmpSyncPages && cmpPdfDoc && cmpNumPages) {
      const nextCmp = clamp(n, 1, cmpNumPages);
      if (nextCmp !== cmpPage) {
        cmpPage = nextCmp;
        renderCompareChrome();
        renderCompareCanvas();
      }
    }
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
    if (spreadMode) return clamp((avail - 18) / (baseW * 2), 0.2, 2.2);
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
      case 'spread': toggleViewPop(false); toggleSpreadMode(); break;
      case 'compare': toggleViewPop(false); toggleComparePdf(); break;
      case 'glossary':
        toggleViewPop(false);
        if (window.V6Features) window.V6Features.openGlossaryModal(l.subjectId);
        break;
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
    const _curKey = getCurrentModal(); if (closed || !_curKey || !_curKey.isViewer) return;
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
    clearTimeout(saveTimer); clearTimeout(resizeTimer); clearTimeout(searchTimer); clearTimeout(scrollIdleTimer); clearTimeout(idleTextTimer); clearTimeout(singleTapTimer); clearTimeout(nbSaveTimer); clearTimeout(selCheckTimer); pageTextCache.clear();
    destroyCompareDoc();
    document.removeEventListener('selectionchange', onSelChange);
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
  const _curIf = getCurrentModal();
  if (_curIf) { const baseClose = _curIf.onClose; _curIf.onClose = () => { try { frame.src = 'about:blank'; } catch (e) {} baseClose(); }; }
  m.querySelector('[data-vact="tab"]').addEventListener('click', () => {
    const u2 = URL.createObjectURL(safeBlob);
    const w = window.open(u2, '_blank', 'noopener');
    if (!w) { URL.revokeObjectURL(u2); toast('المتصفح منع النافذة المنبثقة. اسمح بالنوافذ المنبثقة لهذا الموقع.', 'warn'); }
    else scheduleRevoke(u2, 10 * 60 * 1000);
  });
  m.querySelector('[data-vact="dl"]').addEventListener('click', () => downloadLecture(id));
}


const api = {
  loadPdfJs,
  viewLecture,
  openPdfViewer,
  viewLectureIframe,
  sanitizeAnnotations,
  sanitizeBookmarks,
  countLectureAnnotations,
  countLectureTapes
};
window.__PDF_VIEWER__ = api;
if (window.__PDF_APP__) {
  Object.assign(window.__PDF_APP__, {
    loadPdfJs, viewLecture, sanitizeAnnotations, sanitizeBookmarks
  });
}
if (window.__PDF_CORE__) {
  Object.assign(window.__PDF_CORE__, {
    sanitizeAnnotations, sanitizeBookmarks
  });
}
})();
