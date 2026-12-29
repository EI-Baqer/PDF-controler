/* =====================================================================
   Study Engine V5 — مكتبة المحاضرات (100% Offline-First)
   - محرك بحث عميق داخل محتوى كل ملفات PDF (IndexedDB search_index)
   - بطاقات استذكار مرئية Image Occlusion + Q&A + خوارزمية SM-2 + تصدير Anki
   - المخطّط الذكي للامتحانات + مؤشر الجاهزية (0–100%)
   - دفتر الملاحظات المربوط بالصفحات + الملاحظات الصوتية الأوفلاين
   - غرفة التركيز مع أصوات طبيعية مولّدة بـ Web Audio API (مطر / ضوضاء بنية / وردية)
   - مولّد ملزمة ليلة الامتحان الجاهزة للطباعة
   ===================================================================== */
(() => {
'use strict';

const app = () => window.__PDF_APP__;
const db = () => app() && app().state && app().state.db;
const hasStore = name => !!(db() && db().objectStoreNames && db().objectStoreNames.contains(name));
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = tx => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error || new Error('Aborted'));
});
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function normText(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ').trim();
}

function todayIso(offsetDays = 0) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  const p = v => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* =====================================================================
   1) طبقة التخزين IndexedDB (search_index / flashcards / voice_notes / notebooks)
   ===================================================================== */
async function idbGet(store, key) {
  if (!hasStore(store)) return null;
  try { return await reqP(db().transaction(store, 'readonly').objectStore(store).get(key)); }
  catch (e) { return null; }
}
async function idbGetAll(store) {
  if (!hasStore(store)) return [];
  try { return await reqP(db().transaction(store, 'readonly').objectStore(store).getAll()); }
  catch (e) { return []; }
}
async function idbGetByIndex(store, idxName, val) {
  if (!hasStore(store)) return [];
  try {
    const os = db().transaction(store, 'readonly').objectStore(store);
    return await reqP(os.index(idxName).getAll(IDBKeyRange.only(val)));
  } catch (e) {
    const all = await idbGetAll(store);
    return all.filter(x => x && x[idxName] === val);
  }
}
async function idbPut(store, val) {
  if (!hasStore(store)) return;
  const tx = db().transaction(store, 'readwrite');
  tx.objectStore(store).put(val);
  await txDone(tx);
}
async function idbDelete(store, key) {
  if (!hasStore(store)) return;
  const tx = db().transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await txDone(tx);
}

async function cleanupForLecture(lectureId, fromSync = false) {
  if (!db() || !lectureId) return;
  try { await idbDelete('search_index', lectureId); } catch (e) {}
  try {
    const nb = await idbGet('notebooks', lectureId);
    if (!fromSync && nb && Array.isArray(nb.snapshots) && window.DriveSync) {
      for (const sn of nb.snapshots) {
        if (sn && sn.driveImageId) window.DriveSync.notifyDelete('driveFile', sn.id, sn.driveImageId);
      }
    }
    await idbDelete('notebooks', lectureId);
  } catch (e) {}
  try {
    const cards = await idbGetByIndex('flashcards', 'lectureId', lectureId);
    for (const c of cards) {
      await idbDelete('flashcards', c.id);
      if (!fromSync && window.DriveSync) window.DriveSync.notifyDelete('flashcard', c.id, c.driveImageId || null);
    }
  } catch (e) {}
  try {
    const voices = await idbGetByIndex('voice_notes', 'lectureId', lectureId);
    for (const v of voices) {
      await idbDelete('voice_notes', v.id);
      if (!fromSync && window.DriveSync) window.DriveSync.notifyDelete('voiceNote', v.id, v.driveFileId || null);
    }
  } catch (e) {}
  try {
    if (window.V6Features && window.V6Features.cleanupGlossaryForLecture) {
      window.V6Features.cleanupGlossaryForLecture(lectureId, fromSync);
    }
  } catch (e) {}
}

async function cleanupForSubject(subjectId, lectureIds = [], fromSync = false) {
  if (!db() || !subjectId) return;
  for (const lid of lectureIds) await cleanupForLecture(lid, fromSync);
  try {
    const cards = await idbGetByIndex('flashcards', 'subjectId', subjectId);
    for (const c of cards) {
      await idbDelete('flashcards', c.id);
      if (!fromSync && window.DriveSync) window.DriveSync.notifyDelete('flashcard', c.id, c.driveImageId || null);
    }
  } catch (e) {}
  try {
    const plans = loadExamPlans();
    if (plans[subjectId]) { delete plans[subjectId]; saveExamPlans(plans); }
  } catch (e) {}
  try {
    if (window.V6Features && window.V6Features.cleanupGlossaryForSubject) {
      window.V6Features.cleanupGlossaryForSubject(subjectId, fromSync);
    }
  } catch (e) {}
}

/* =====================================================================
   2) محرك الفهرسة والبحث العميق داخل كل ملفات PDF (Full-Text Search)
   ===================================================================== */
const indexingInFlight = new Set();

async function extractTextFromPdfDoc(lectureId, pdfDoc, maxPages = 350) {
  if (!lectureId || !pdfDoc || !hasStore('search_index')) return null;
  if (indexingInFlight.has(lectureId)) return null;
  indexingInFlight.add(lectureId);
  try {
    const total = Math.min(pdfDoc.numPages || 0, maxPages);
    const pages = [];
    for (let n = 1; n <= total; n++) {
      try {
        const pg = await pdfDoc.getPage(n);
        const tc = await pg.getTextContent();
        const raw = (tc.items || []).map(it => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
        try { pg.cleanup(); } catch (e) {}
        if (raw) {
          pages.push({ n, text: raw.slice(0, 12000), norm: normText(raw.slice(0, 12000)) });
        }
      } catch (e) {}
      if (n % 4 === 0) await sleep(0);
    }
    const rec = { lectureId, pages, totalPages: pdfDoc.numPages || total, updatedAt: Date.now() };
    await idbPut('search_index', rec);
    return rec;
  } finally {
    indexingInFlight.delete(lectureId);
  }
}

async function indexLecturePdf(lectureId, blob) {
  if (!lectureId || !blob || !hasStore('search_index')) return null;
  const a = app();
  if (!a || !a.loadPdfJs) return null;
  try {
    await a.loadPdfJs();
    if (!window.pdfjsLib) return null;
    const data = new Uint8Array(await blob.arrayBuffer());
    const task = window.pdfjsLib.getDocument({ data, isEvalSupported: false });
    const doc = await task.promise;
    const rec = await extractTextFromPdfDoc(lectureId, doc);
    try { doc.destroy(); } catch (e) {}
    return rec;
  } catch (e) {
    return null;
  }
}

async function getIndexStats() {
  const a = app();
  const lecs = (a && a.state && a.state.lectures) || [];
  const rows = await idbGetAll('search_index');
  const set = new Set(rows.map(r => r.lectureId));
  let indexedCount = 0;
  for (const l of lecs) if (set.has(l.id)) indexedCount++;
  return { indexedCount, totalCount: lecs.length, indexedIds: set };
}

async function indexAllUnindexed(onProgress) {
  const a = app();
  if (!a || !a.state || !a.dbGetFile) return 0;
  const stats = await getIndexStats();
  const missing = a.state.lectures.filter(l => !stats.indexedIds.has(l.id));
  let done = 0;
  for (let i = 0; i < missing.length; i++) {
    const l = missing[i];
    if (onProgress) onProgress(i, missing.length, l.name);
    try {
      const blob = await a.dbGetFile(l.id);
      if (blob) {
        const res = await indexLecturePdf(l.id, blob);
        if (res) done++;
      }
    } catch (e) {}
    await sleep(10);
  }
  if (onProgress) onProgress(missing.length, missing.length, '');
  return done;
}

function buildSnippetHtml(text, rawQuery) {
  const tokens = normText(rawQuery).split(' ').filter(t => t.length >= 2);
  if (!tokens.length) return esc(text.slice(0, 180));
  const norm = normText(text);
  const firstTok = tokens[0];
  let idx = norm.indexOf(firstTok);
  if (idx < 0) idx = 0;
  // خريطة تقريبية لموقع البداية في النص الأصلي
  const ratio = norm.length ? (idx / norm.length) : 0;
  const approxPos = Math.max(0, Math.floor(ratio * text.length) - 55);
  const start = Math.max(0, approxPos);
  const end = Math.min(text.length, start + 210);
  let slice = (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
  let html = esc(slice);
  // تمييز الكلمات المطابقة بدون regex خطير
  for (const tok of tokens.slice(0, 4)) {
    const safe = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      html = html.replace(new RegExp(safe, 'gi'), m => `<mark>${m}</mark>`);
    } catch (e) {}
  }
  return html;
}

async function searchFullText(rawQuery, subjectId = null) {
  const qNorm = normText(rawQuery);
  if (!qNorm || qNorm.length < 2) return [];
  const a = app();
  if (!a || !a.state) return [];
  const lecMap = new Map(a.state.lectures.map(l => [l.id, l]));
  const subMap = new Map(a.state.subjects.map(s => [s.id, s]));
  const rows = await idbGetAll('search_index');
  const tokens = qNorm.split(' ').filter(t => t.length >= 2);
  const hits = [];

  for (const row of rows) {
    const lec = lecMap.get(row.lectureId);
    if (!lec) continue;
    if (subjectId && lec.subjectId !== subjectId) continue;
    const sub = subMap.get(lec.subjectId);
    for (const pg of (row.pages || [])) {
      if (!pg || !pg.norm) continue;
      let ok = true;
      for (const tok of tokens) {
        if (!pg.norm.includes(tok)) { ok = false; break; }
      }
      if (!ok) continue;
      hits.push({
        lectureId: lec.id,
        lectureName: lec.name,
        lectureTag: lec.tag || '',
        subjectId: lec.subjectId,
        subjectName: sub ? sub.name : 'بدون مادة',
        subjectColor: sub ? sub.color : '#FF90E8',
        subjectIcon: sub ? (sub.icon || '📘') : '📘',
        page: pg.n,
        snippetHtml: buildSnippetHtml(pg.text, rawQuery)
      });
      if (hits.length >= 45) return hits;
    }
  }
  return hits;
}

/* =====================================================================
   3) استوديو البطاقات المرئية (Image Occlusion + Q&A + SM-2 + Anki)
   ===================================================================== */
function previewSm2Intervals(card) {
  const ease = Math.max(1.3, Number(card && card.ease) || 2.5);
  const reps = Math.max(0, Number(card && card.reps) || 0);
  const iv = Math.max(0, Number(card && card.interval) || 0);
  const fmt = d => d < 1 ? '10 د' : (d === 1 ? 'غداً' : (d === 2 ? 'يومان' : (d <= 10 ? `${d} أيام` : `${d} يوماً`)));
  const hardD = reps <= 1 ? 1 : Math.max(1, Math.round(iv * 1.2));
  const goodD = reps === 0 ? 1 : (reps === 1 ? 4 : Math.max(2, Math.round(iv * ease)));
  const easyD = reps === 0 ? 3 : (reps === 1 ? 7 : Math.max(4, Math.round(iv * ease * 1.3)));
  return { again: '10 د', hard: fmt(hardD), good: fmt(goodD), easy: fmt(easyD) };
}

async function rateCard(cardId, quality) {
  const card = await idbGet('flashcards', cardId);
  if (!card) return null;
  let ease = Math.max(1.3, Number(card.ease) || 2.5);
  let reps = Math.max(0, Number(card.reps) || 0);
  let iv = Math.max(0, Number(card.interval) || 0);
  let lapses = Math.max(0, Number(card.lapses) || 0);
  const now = Date.now();
  let nextReviewAt;

  if (quality <= 1) {
    reps = 0;
    iv = 0;
    lapses++;
    ease = Math.max(1.3, +(ease - 0.2).toFixed(2));
    nextReviewAt = now + 10 * 60 * 1000; // بعد 10 دقائق
  } else if (quality === 2) {
    reps = Math.max(1, reps);
    iv = reps <= 1 ? 1 : Math.max(1, Math.round(iv * 1.2));
    ease = Math.max(1.3, +(ease - 0.15).toFixed(2));
    nextReviewAt = now + iv * 86400000;
  } else if (quality === 3) {
    reps++;
    iv = reps === 1 ? 1 : (reps === 2 ? 4 : Math.max(2, Math.round(iv * ease)));
    nextReviewAt = now + iv * 86400000;
  } else {
    reps++;
    iv = reps === 1 ? 3 : (reps === 2 ? 7 : Math.max(4, Math.round(iv * ease * 1.3)));
    ease = Math.min(3.0, +(ease + 0.15).toFixed(2));
    nextReviewAt = now + iv * 86400000;
  }

  const updated = { ...card, ease, reps, interval: iv, lapses, lastAt: now, nextReviewAt, updatedAt: now };
  await idbPut('flashcards', updated);
  // مزامنة حالة شريط الحفظ الأصلي إن كانت البطاقة من نوع occlusion
  if (card.kind === 'occlusion' && card.lectureId && card.tapeId && app() && app().recordTapeReview) {
    app().recordTapeReview(card.lectureId, card.tapeId, quality >= 2);
  } else if (app() && app().touchTodayActivity) {
    app().touchTodayActivity();
  }
  window.DriveSync && window.DriveSync.notifyChange(3500);
  return updated;
}

async function upsertTapeOcclusionCard({ lectureId, subjectId, pageNum, tape, srcCanvas }) {
  if (!hasStore('flashcards') || !lectureId || !tape || !srcCanvas || !srcCanvas.width || !srcCanvas.height) return null;
  try {
    const W = srcCanvas.width, H = srcCanvas.height;
    const tx1 = Math.min(tape.x1, tape.x2), tx2 = Math.max(tape.x1, tape.x2);
    const ty1 = Math.min(tape.y1, tape.y2), ty2 = Math.max(tape.y1, tape.y2);
    // هامش سياقي حول شريط الإخفاء حتى يقرأ الطالب الجملة أو المعادلة المحيطة به
    const padX = Math.max(0.14, (tx2 - tx1) * 0.45);
    const padY = Math.max(0.10, (ty2 - ty1) * 1.8);
    const cx1 = Math.max(0, tx1 - padX);
    const cx2 = Math.min(1, tx2 + padX);
    const cy1 = Math.max(0, ty1 - padY);
    const cy2 = Math.min(1, ty2 + padY);

    const sx = Math.floor(cx1 * W), sy = Math.floor(cy1 * H);
    const sw = Math.max(24, Math.floor((cx2 - cx1) * W));
    const sh = Math.max(24, Math.floor((cy2 - cy1) * H));

    const maxW = 720;
    const scale = Math.min(1, maxW / sw);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(sw * scale));
    out.height = Math.max(1, Math.round(sh * scale));
    const ctx = out.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
    const blob = await new Promise(res => out.toBlob(res, 'image/jpeg', 0.82));
    out.width = 0; out.height = 0;
    if (!blob) return null;

    const cw = Math.max(0.001, cx2 - cx1);
    const ch = Math.max(0.001, cy2 - cy1);
    const relRect = {
      x: Math.max(0, Math.min(1, (tx1 - cx1) / cw)),
      y: Math.max(0, Math.min(1, (ty1 - cy1) / ch)),
      w: Math.max(0.02, Math.min(1, (tx2 - tx1) / cw)),
      h: Math.max(0.02, Math.min(1, (ty2 - ty1) / ch))
    };

    const cardId = `occ_${lectureId}_${tape.id}`;
    const existing = await idbGet('flashcards', cardId);
    const now = Date.now();
    const rec = existing
      ? { ...existing, subjectId, pageNum, imageBlob: blob, tapeRect: relRect, updatedAt: now }
      : {
          id: cardId, kind: 'occlusion', subjectId, lectureId, tapeId: tape.id, pageNum,
          front: `تذكّر الجزء المخفي (صفحة ${pageNum})`, back: '',
          imageBlob: blob, tapeRect: relRect,
          ease: 2.5, interval: 0, reps: 0, lapses: 0, nextReviewAt: 0, createdAt: now, updatedAt: now
        };
    await idbPut('flashcards', rec);
    window.DriveSync && window.DriveSync.notifyChange(3500);
    return rec;
  } catch (e) {
    return null;
  }
}

async function removeOrphanTapeCards(lectureId, validTapeIds) {
  if (!hasStore('flashcards') || !lectureId) return;
  const set = new Set(validTapeIds || []);
  const cards = await idbGetByIndex('flashcards', 'lectureId', lectureId);
  for (const c of cards) {
    if (c.kind === 'occlusion' && c.tapeId && !set.has(c.tapeId)) {
      await idbDelete('flashcards', c.id);
      window.DriveSync && window.DriveSync.notifyDelete('flashcard', c.id, c.driveImageId || null);
    }
  }
}

async function deleteCard(id, fromSync = false) {
  if (!hasStore('flashcards') || !id) return;
  const existing = fromSync ? null : await idbGet('flashcards', id);
  await idbDelete('flashcards', id);
  if (!fromSync && window.DriveSync) {
    window.DriveSync.notifyDelete('flashcard', id, existing && existing.driveImageId ? existing.driveImageId : null);
  }
}

async function putCardRecord(rec) {
  if (!hasStore('flashcards') || !rec || !rec.id) return;
  await idbPut('flashcards', rec);
}

async function createQaCard({ subjectId, lectureId = '', front, back, imageBlob = null, pageNum = 0 }) {
  const now = Date.now();
  const rec = {
    id: 'qa_' + uid(),
    kind: 'qa',
    subjectId: subjectId || '',
    lectureId: lectureId || '',
    pageNum: Number(pageNum) || 0,
    front: String(front || '').trim().slice(0, 600),
    back: String(back || '').trim().slice(0, 1200),
    imageBlob: imageBlob || null,
    ease: 2.5, interval: 0, reps: 0, lapses: 0, nextReviewAt: 0,
    createdAt: now, updatedAt: now
  };
  await idbPut('flashcards', rec);
  window.DriveSync && window.DriveSync.notifyChange(3000);
  return rec;
}

async function getAllCards(subjectId = null) {
  const list = subjectId ? await idbGetByIndex('flashcards', 'subjectId', subjectId) : await idbGetAll('flashcards');
  return list.sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
}

async function getDueCards(subjectId = null) {
  const now = Date.now();
  const list = await getAllCards(subjectId);
  return list.filter(c => !c.nextReviewAt || c.nextReviewAt <= now);
}

async function exportAnkiTsv(subjectId = null) {
  const a = app();
  const cards = await getAllCards(subjectId);
  const qa = cards.filter(c => c.front || c.back);
  if (!qa.length) {
    a && a.toast('لا توجد بطاقات لتصديرها إلى Anki بعد.', 'info');
    return;
  }
  const subMap = new Map(((a && a.state && a.state.subjects) || []).map(s => [s.id, s.name]));
  const clean = s => String(s || '').replace(/\t/g, ' ').replace(/\r?\n/g, '<br>').trim();
  const lines = ['#separator:tab', '#html:true', '#columns:Front\tBack\tTags'];
  for (const c of qa) {
    const tag = (subMap.get(c.subjectId) || 'محاضراتي').replace(/\s+/g, '_');
    const front = clean(c.front || `شريط حفظ صفحة ${c.pageNum || 1}`);
    const back = clean(c.back || (c.kind === 'occlusion' ? `راجع صفحة ${c.pageNum || 1} في المحاضرة` : ''));
    lines.push(`${front}\t${back}\t${tag}`);
  }
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/tab-separated-values;charset=utf-8' });
  const fname = `anki-flashcards-${todayIso()}.tsv`;
  a && a.saveBlobAs ? a.saveBlobAs(blob, fname) : null;
  a && a.toast(`تم تصدير ${qa.length} بطاقة جاهزة للاستيراد في Anki ✔`, 'success', 4000);
}

/* =====================================================================
   4) دفتر الملاحظات المربوط بالصفحات + الملاحظات الصوتية الأوفلاين
   ===================================================================== */
async function getAllNotebooks() {
  return idbGetAll('notebooks');
}
async function putNotebookRecord(rec) {
  if (!hasStore('notebooks') || !rec || !rec.lectureId) return;
  await idbPut('notebooks', rec);
}
async function deleteNotebookRecord(lectureId) {
  if (!hasStore('notebooks') || !lectureId) return;
  await idbDelete('notebooks', lectureId);
}
async function getNotebook(lectureId) {
  const rec = await idbGet('notebooks', lectureId);
  return rec || { lectureId, markdown: '', snapshots: [], updatedAt: 0 };
}
async function saveNotebook(lectureId, markdown, snapshots, fromSync = false) {
  const rec = {
    lectureId,
    markdown: String(markdown || '').slice(0, 60000),
    snapshots: Array.isArray(snapshots) ? snapshots.slice(0, 40) : [],
    updatedAt: Date.now()
  };
  await idbPut('notebooks', rec);
  if (!fromSync && window.DriveSync) window.DriveSync.notifyChange(4500);
  return rec;
}
async function addNotebookSnapshot(lectureId, pageNum, blob, caption = '') {
  const nb = await getNotebook(lectureId);
  const snap = { id: uid(), pageNum: Number(pageNum) || 1, caption: String(caption || '').slice(0, 140), blob, createdAt: Date.now() };
  nb.snapshots = (nb.snapshots || []).concat([snap]);
  await saveNotebook(lectureId, nb.markdown, nb.snapshots);
  return snap;
}
async function deleteNotebookSnapshot(lectureId, snapId) {
  const nb = await getNotebook(lectureId);
  const target = (nb.snapshots || []).find(s => s && s.id === snapId);
  nb.snapshots = (nb.snapshots || []).filter(s => s.id !== snapId);
  await saveNotebook(lectureId, nb.markdown, nb.snapshots);
  if (window.DriveSync) {
    window.DriveSync.notifyDelete('notebookSnap', snapId, target && target.driveImageId ? target.driveImageId : null);
  }
}

async function getAllVoiceNotes() {
  return idbGetAll('voice_notes');
}
async function putVoiceNoteRecord(rec) {
  if (!hasStore('voice_notes') || !rec || !rec.id) return;
  await idbPut('voice_notes', rec);
}
async function getVoiceNotes(lectureId) {
  const list = await idbGetByIndex('voice_notes', 'lectureId', lectureId);
  return list.sort((a, b) => (a.pageNum - b.pageNum) || (b.createdAt - a.createdAt));
}
async function saveVoiceNote({ lectureId, pageNum, title, durationSec, blob }) {
  const now = Date.now();
  const rec = {
    id: 'vc_' + uid(),
    lectureId,
    pageNum: Number(pageNum) || 1,
    title: String(title || `ملاحظة صوتية — ص ${pageNum || 1}`).slice(0, 80),
    durationSec: Math.max(1, Math.round(Number(durationSec) || 1)),
    mimeType: (blob && blob.type) || 'audio/webm',
    blob,
    createdAt: now,
    updatedAt: now
  };
  await idbPut('voice_notes', rec);
  window.DriveSync && window.DriveSync.notifyChange(3000);
  return rec;
}
async function deleteVoiceNote(id, fromSync = false) {
  if (!hasStore('voice_notes') || !id) return;
  const existing = fromSync ? null : await idbGet('voice_notes', id);
  await idbDelete('voice_notes', id);
  if (!fromSync && window.DriveSync) {
    window.DriveSync.notifyDelete('voiceNote', id, existing && existing.driveFileId ? existing.driveFileId : null);
  }
}

/* =====================================================================
   5) المخطّط الذكي للامتحانات + مؤشر الجاهزية (0–100%)
   ===================================================================== */
const EXAM_PLAN_KEY = 'pdf-exam-plans-v1';

function loadExamPlans() {
  try {
    const raw = JSON.parse(localStorage.getItem(EXAM_PLAN_KEY) || '{}');
    return (raw && typeof raw === 'object') ? raw : {};
  } catch (e) { return {}; }
}
function saveExamPlans(obj) {
  try { localStorage.setItem(EXAM_PLAN_KEY, JSON.stringify(obj)); } catch (e) {}
}

function computeSubjectReadiness(subjectId, cardsCache = null) {
  const a = app();
  if (!a || !a.state) return { score: 0, level: 'lo', readPct: 0, masteryPct: 0, totalLecs: 0, readLecs: 0 };
  const lecs = a.state.lectures.filter(l => l.subjectId === subjectId);
  const totalLecs = lecs.length;
  if (!totalLecs) return { score: 0, level: 'lo', readPct: 0, masteryPct: 0, totalLecs: 0, readLecs: 0 };

  let progressSum = 0;
  let readLecs = 0;
  let totalTapes = 0, masteredTapes = 0;
  let recentOpen = false;
  const fiveDaysAgo = Date.now() - 5 * 86400000;

  for (const l of lecs) {
    if (l.read) { readLecs++; progressSum += 1; }
    else if (l.pages > 0 && l.lastPage > 1) progressSum += Math.min(0.85, (l.lastPage / l.pages) * 0.85);
    if ((Number(l.lastOpenedAt) || 0) >= fiveDaysAgo) recentOpen = true;
    if (a.getLectureTapeStats) {
      const ts = a.getLectureTapeStats(l);
      totalTapes += ts.total;
      masteredTapes += ts.mastered;
    }
  }

  let totalCards = 0, masteredCards = 0;
  if (Array.isArray(cardsCache)) {
    const now = Date.now();
    for (const c of cardsCache) {
      if (c.subjectId !== subjectId || c.kind === 'occlusion') continue;
      totalCards++;
      if (c.nextReviewAt && c.nextReviewAt > now) masteredCards++;
    }
  }

  const readPct = Math.round((progressSum / totalLecs) * 100);
  const activeTotal = totalTapes + totalCards;
  const activeMastered = masteredTapes + masteredCards;
  const masteryPct = activeTotal > 0 ? Math.round((activeMastered / activeTotal) * 100) : readPct;
  const studyMins = a.getStudyMinutes ? a.getStudyMinutes(subjectId) : 0;
  const recencyPct = recentOpen ? 100 : (studyMins >= 25 ? 70 : (readLecs > 0 ? 40 : 0));

  const score = activeTotal > 0
    ? Math.round(readPct * 0.50 + masteryPct * 0.35 + recencyPct * 0.15)
    : Math.round(readPct * 0.85 + recencyPct * 0.15);

  const clamped = Math.max(0, Math.min(100, score));
  const level = clamped >= 75 ? 'hi' : (clamped >= 40 ? 'mid' : 'lo');
  return { score: clamped, level, readPct, masteryPct, totalLecs, readLecs };
}

function generateExamPlanForSubject(subjectId) {
  const a = app();
  if (!a || !a.state) return null;
  const sub = a.state.subjects.find(s => s.id === subjectId);
  if (!sub || !sub.examDate) return null;

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const exDt = new Date(sub.examDate + 'T00:00:00');
  const daysLeft = Math.round((exDt.getTime() - today.getTime()) / 86400000);
  if (daysLeft < 0) return null;

  const lecWeight = l => (window.V6Features && window.V6Features.getLectureWeight)
    ? window.V6Features.getLectureWeight(l)
    : ((l && l.difficulty === 'hard' ? 1.6 : (l && l.difficulty === 'easy' ? 0.8 : 1.0)) + (l && l.important ? 0.5 : 0));

  const unread = a.state.lectures
    .filter(l => l.subjectId === subjectId && !l.read)
    .sort((x, y) => {
      // الأولوية للمحاضرات المهمة للفاينل والصعبة أولاً، ثم الترتيب الطبيعي حسب رقم المحاضرة
      const wd = lecWeight(y) - lecWeight(x);
      if (Math.abs(wd) > 0.05) return wd;
      const nx = parseInt(String(x.tag || '').replace(/\D+/g, ''), 10) || 9999;
      const ny = parseInt(String(y.tag || '').replace(/\D+/g, ''), 10) || 9999;
      return (nx - ny) || (x.createdAt - y.createdAt);
    });

  // نترك اليوم الأخير للمراجعة الشاملة إن كان متبقياً أكثر من يومين
  const studyDays = daysLeft <= 1 ? 1 : Math.max(1, daysLeft - 1);
  const totalWeight = unread.reduce((s, l) => s + lecWeight(l), 0) || 1;
  const tasks = [];
  let accW = 0;
  unread.forEach(l => {
    const w = lecWeight(l);
    const dayOff = Math.min(studyDays - 1, Math.floor((accW * studyDays) / totalWeight));
    accW += w;
    tasks.push({
      id: `t_${subjectId}_${l.id}`,
      date: todayIso(dayOff),
      kind: 'lecture',
      lectureId: l.id,
      title: l.name,
      tag: l.tag || '',
      difficulty: l.difficulty || '',
      important: !!l.important,
      weight: Math.round(w * 10) / 10,
      done: false
    });
  });

  // مهمة مراجعة شاملة قبل الامتحان بيوم
  const revOff = daysLeft >= 2 ? (daysLeft - 1) : 0;
  tasks.push({
    id: `t_${subjectId}_final_rev`,
    date: todayIso(revOff),
    kind: 'revision',
    lectureId: '',
    title: `مراجعة شاملة وبطاقات «${sub.name}» قبل الامتحان`,
    tag: 'مراجعة',
    done: false
  });

  const plans = loadExamPlans();
  const nowTs = Date.now();
  plans[subjectId] = { subjectId, examDate: sub.examDate, generatedAt: nowTs, updatedAt: nowTs, tasks };
  saveExamPlans(plans);
  window.DriveSync && window.DriveSync.notifyChange(4000);
  return plans[subjectId];
}

function ensureAndGetTodayPlanTasks() {
  const a = app();
  if (!a || !a.state) return [];
  const plans = loadExamPlans();
  const today = todayIso(0);
  const out = [];
  const lecMap = new Map(a.state.lectures.map(l => [l.id, l]));

  for (const sub of a.state.subjects) {
    if (!sub.examDate) continue;
    const exDt = new Date(sub.examDate + 'T00:00:00');
    const nowDt = new Date(); nowDt.setHours(0, 0, 0, 0);
    const daysLeft = Math.round((exDt.getTime() - nowDt.getTime()) / 86400000);
    if (daysLeft < 0) continue;

    let plan = plans[sub.id];
    if (!plan || plan.examDate !== sub.examDate) {
      plan = generateExamPlanForSubject(sub.id);
    }
    if (!plan || !Array.isArray(plan.tasks)) continue;

    for (const t of plan.tasks) {
      if (t.kind === 'lecture' && !lecMap.has(t.lectureId)) continue;
      const lec = t.lectureId ? lecMap.get(t.lectureId) : null;
      const isDone = t.done || (lec ? !!lec.read : false);
      if (t.date <= today) {
        out.push({
          ...t,
          subjectId: sub.id,
          subjectName: sub.name,
          subjectIcon: sub.icon || '📘',
          subjectColor: sub.color || '#FF90E8',
          overdue: t.date < today && !isDone,
          done: isDone
        });
      }
    }
  }
  return out.sort((x, y) => ((x.done ? 1 : 0) - (y.done ? 1 : 0)) || ((y.overdue ? 1 : 0) - (x.overdue ? 1 : 0)));
}

function togglePlanTask(subjectId, taskId) {
  const plans = loadExamPlans();
  const p = plans[subjectId];
  if (!p || !Array.isArray(p.tasks)) return;
  p.tasks = p.tasks.map(t => t.id === taskId ? { ...t, done: !t.done } : t);
  p.updatedAt = Date.now();
  saveExamPlans(plans);
  window.DriveSync && window.DriveSync.notifyChange(3500);
}

function getExamPlansBundle() {
  return loadExamPlans();
}
function applySyncedExamPlansBundle(obj) {
  saveExamPlans((obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {});
}

function rebalanceAllPlans() {
  const a = app();
  if (!a || !a.state) return 0;
  let count = 0;
  for (const sub of a.state.subjects) {
    if (sub.examDate && generateExamPlanForSubject(sub.id)) count++;
  }
  return count;
}

/* =====================================================================
   6) غرفة التركيز + مولّد الأصوات الهادئة الأوفلاين (Studio DSP Web Audio)
   - 5 أجواء صوتية فائقة الهدوء والدفء بدون أي ملفات صوتية أو تشويش حاد
   ===================================================================== */
const FOCUS_GOAL_KEY = 'pdf-focus-goal-v1';
const focusState = {
  presetMin: 25,
  breakMin: 5,
  phase: 'focus', // focus | break
  secLeft: 25 * 60,
  running: false,
  timerId: null,
  subjectId: '',
  soundMode: 'off', // off | lofi_pad | ocean | soft_rain | fireplace | alpha_waves
  volume: 0.32,
  audioCtx: null,
  gainNode: null,
  sourceNodes: [],
  auxTimers: [],
  reverbCache: null,
  listeners: new Set()
};

function emitFocus() {
  const isPlaying = focusState.running || focusState.soundMode !== 'off';
  const mm = String(Math.floor(Math.max(0, focusState.secLeft) / 60)).padStart(2, '0');
  const ss = String(Math.max(0, focusState.secLeft) % 60).padStart(2, '0');
  const clockStr = `${mm}:${ss}`;

  const btn = document.getElementById('focusTopBtn');
  if (btn) btn.classList.toggle('is-playing', isPlaying);
  const topLed = document.getElementById('focusTopLed');
  if (topLed) { topLed.hidden = !isPlaying; topLed.classList.toggle('is-live', isPlaying); }
  const topClock = document.getElementById('focusTopClock');
  if (topClock) { topClock.hidden = !focusState.running; topClock.textContent = clockStr; }

  const railBtn = document.getElementById('railFocusBtn');
  if (railBtn) railBtn.classList.toggle('is-playing', isPlaying);
  const railLed = document.getElementById('railFocusLed');
  if (railLed) { railLed.hidden = !isPlaying; railLed.classList.toggle('is-live', isPlaying); }

  // تحديث وحدة التركيز المدمجة مباشرة في شاشة اليوم (03 / مؤقت التركيز المباشر)
  const v5Clock = document.getElementById('v5FocusClock');
  if (v5Clock) v5Clock.textContent = clockStr;
  const v5Led = document.getElementById('v5FocusLed');
  if (v5Led) {
    v5Led.classList.toggle('is-live', focusState.running);
    v5Led.classList.toggle('is-idle', !focusState.running);
  }
  const v5Tog = document.getElementById('v5FocusToggle');
  if (v5Tog) {
    v5Tog.classList.toggle('btn-coral', focusState.running);
    v5Tog.classList.toggle('btn-yellow', !focusState.running);
    v5Tog.textContent = focusState.running ? '⏸ إيقاف' : '▶ تركيز';
  }
  const v5Snd = document.getElementById('v5FocusSound');
  if (v5Snd) {
    v5Snd.classList.toggle('btn-mint', focusState.soundMode !== 'off');
    v5Snd.setAttribute('aria-pressed', focusState.soundMode !== 'off' ? 'true' : 'false');
  }

  focusState.listeners.forEach(fn => { try { fn(focusState); } catch (e) {} });
}

function stopAmbientSound() {
  (focusState.auxTimers || []).forEach(t => { clearInterval(t); clearTimeout(t); });
  focusState.auxTimers = [];
  const oldNodes = focusState.sourceNodes.slice();
  focusState.sourceNodes = [];
  const oldGain = focusState.gainNode;
  focusState.gainNode = null;
  if (oldGain && focusState.audioCtx) {
    try {
      const now = focusState.audioCtx.currentTime;
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
      oldGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    } catch (e) {}
    setTimeout(() => {
      oldNodes.forEach(n => { try { n.stop && n.stop(); n.disconnect && n.disconnect(); } catch (e) {} });
      try { oldGain.disconnect(); } catch (e) {}
    }, 290);
  } else {
    oldNodes.forEach(n => { try { n.stop && n.stop(); n.disconnect && n.disconnect(); } catch (e) {} });
  }
  focusState.soundMode = 'off';
  emitFocus();
}

function makeSeamlessStereoNoise(ctx, secs, kind) {
  const len = Math.floor(ctx.sampleRate * secs);
  const fadeLen = Math.floor(ctx.sampleRate * 0.6);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    const tmp = new Float32Array(len + fadeLen);
    if (kind === 'brown') {
      let last = 0;
      for (let i = 0; i < tmp.length; i++) {
        last = (last + 0.018 * (Math.random() * 2 - 1)) / 1.018;
        tmp[i] = Math.max(-0.9, Math.min(0.9, last * 2.4));
      }
    } else {
      // مزيج ناعم بين الوردي والبني بدون أي حدة
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
      for (let i = 0; i < tmp.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.065;
        b6 = w * 0.115926;
        br = (br + 0.015 * w) / 1.015;
        tmp[i] = pink * 0.55 + br * 1.15;
      }
    }
    for (let i = 0; i < len; i++) out[i] = tmp[i];
    // دمج ناعم لنهاية وبداية المقطع (Zero-Click Loop)
    for (let i = 0; i < fadeLen; i++) {
      const t = i / fadeLen;
      const gA = Math.cos(t * Math.PI * 0.5);
      const gB = Math.sin(t * Math.PI * 0.5);
      out[i] = tmp[len + i] * gA + tmp[i] * gB;
    }
  }
  return buf;
}

function getVelvetReverb(ctx) {
  if (focusState.reverbCache && focusState.reverbCache.ctx === ctx) return focusState.reverbCache.buf;
  const dur = 3.2;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.8);
      const n = (Math.random() * 2 - 1) * env;
      lp = lp * 0.82 + n * 0.18; // صدى دافئ ناعم بدون رنين حاد
      out[i] = lp * 0.85;
    }
  }
  focusState.reverbCache = { ctx, buf };
  return buf;
}

function startAmbientSound(mode) {
  stopAmbientSound();
  if (!mode || mode === 'off') return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { app() && app().toast('المتصفح لا يدعم Web Audio API.', 'warn'); return; }
  try {
    if (!focusState.audioCtx) focusState.audioCtx = new AC();
    if (focusState.audioCtx.state === 'suspended') focusState.audioCtx.resume();
    const ctx = focusState.audioCtx;
    const now = ctx.currentTime;

    // سلسلة معالجة دافئة ومحمية من الحدة أو التشويش
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(Math.max(0.02, focusState.volume), now + 0.85);

    const warmth = ctx.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = 3200;
    warmth.Q.value = 0.5;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;

    master.connect(warmth);
    warmth.connect(comp);
    comp.connect(ctx.destination);
    focusState.gainNode = master;
    focusState.sourceNodes.push(warmth, comp);

    if (mode === 'lofi_pad') {
      // 🎹 أنغام لوفي دافئة (كوردات بيانو كهربائي ناعمة + صدى مخملي، بلا إيقاع مزعج)
      const conv = ctx.createConvolver();
      conv.buffer = getVelvetReverb(ctx);
      const revGain = ctx.createGain();
      revGain.gain.value = 0.55;
      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.55;
      const padLp = ctx.createBiquadFilter();
      padLp.type = 'lowpass';
      padLp.frequency.value = 720;
      padLp.Q.value = 0.6;

      padLp.connect(dryGain);
      padLp.connect(conv);
      conv.connect(revGain);
      dryGain.connect(master);
      revGain.connect(master);
      focusState.sourceNodes.push(conv, revGain, dryGain, padLp);

      // Fmaj9 -> G6 -> Em7 -> Am9 -> Dm9 -> Cmaj9 (تدرجات هادئة ومريحة للأعصاب)
      const chords = [
        [174.61, 220.00, 261.63, 329.63, 392.00],
        [196.00, 246.94, 293.66, 329.63, 440.00],
        [164.81, 196.00, 246.94, 293.66, 392.00],
        [110.00, 196.00, 246.94, 261.63, 329.63],
        [146.83, 220.00, 261.63, 329.63, 392.00],
        [130.81, 196.00, 246.94, 293.66, 329.63]
      ];
      let cIdx = 0;
      const playChord = () => {
        if (focusState.soundMode !== 'lofi_pad' || !focusState.audioCtx) return;
        const t0 = ctx.currentTime + 0.05;
        const notes = chords[cIdx % chords.length];
        cIdx++;
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const osc2 = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc2.type = 'triangle';
          const detune = (i % 2 === 0 ? 1 : -1) * 0.45;
          osc.frequency.setValueAtTime(freq, t0);
          osc2.frequency.setValueAtTime(freq + detune, t0);
          const g2 = ctx.createGain();
          g2.gain.value = 0.14;
          const startAt = t0 + i * 0.08;
          g.gain.setValueAtTime(0.0001, startAt);
          g.gain.linearRampToValueAtTime(0.11 / notes.length * 3.1, startAt + 1.5);
          g.gain.exponentialRampToValueAtTime(0.0001, startAt + 7.8);
          osc.connect(g);
          osc2.connect(g2); g2.connect(g);
          g.connect(padLp);
          osc.start(startAt); osc2.start(startAt);
          osc.stop(startAt + 8.0); osc2.stop(startAt + 8.0);
        });
      };
      focusState.soundMode = mode;
      playChord();
      focusState.auxTimers.push(setInterval(playChord, 6800));
      emitFocus();
      return;
    }

    if (mode === 'ocean') {
      // 🌊 أمواج بحر بطيئة بإيقاع تنفّس طبيعي (دورة 9 ثوانٍ)
      const buf = makeSeamlessStereoNoise(ctx, 10, 'soft');
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 280;
      lp.Q.value = 0.7;

      const swellGain = ctx.createGain();
      swellGain.gain.value = 0.46;

      // LFO لتدفق الموج وتراجعه بسلاسة
      const lfoF = ctx.createOscillator();
      lfoF.type = 'sine'; lfoF.frequency.value = 0.11;
      const lfoFG = ctx.createGain();
      lfoFG.gain.value = 165;
      lfoF.connect(lfoFG); lfoFG.connect(lp.frequency);

      const lfoA = ctx.createOscillator();
      lfoA.type = 'sine'; lfoA.frequency.value = 0.11;
      const lfoAG = ctx.createGain();
      lfoAG.gain.value = 0.24;
      lfoA.connect(lfoAG); lfoAG.connect(swellGain.gain);

      src.connect(lp); lp.connect(swellGain); swellGain.connect(master);
      src.start(); lfoF.start(); lfoA.start();
      focusState.sourceNodes.push(src, lp, swellGain, lfoF, lfoFG, lfoA, lfoAG);
    } else if (mode === 'soft_rain') {
      // 🌧️ مطر ناعم خلف نافذة الغرفة (دافئ ومخملي — صفر صفير أو أصوات إلكترونية)
      const buf = makeSeamlessStereoNoise(ctx, 9, 'soft');
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 470; lp.Q.value = 0.5;
      const hs = ctx.createBiquadFilter();
      hs.type = 'highshelf'; hs.frequency.value = 1200; hs.gain.value = -14;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.62;

      const breeze = ctx.createOscillator();
      breeze.type = 'sine'; breeze.frequency.value = 0.075;
      const breezeG = ctx.createGain();
      breezeG.gain.value = 95;
      breeze.connect(breezeG); breezeG.connect(lp.frequency);

      src.connect(lp); lp.connect(hs); hs.connect(rainGain); rainGain.connect(master);
      src.start(); breeze.start();
      focusState.sourceNodes.push(src, lp, hs, rainGain, breeze, breezeG);
    } else if (mode === 'fireplace') {
      // 🔥 مدفأة شتوية دافئة (دفء ناعم + طقطقة خشب خفيفة جداً)
      const buf = makeSeamlessStereoNoise(ctx, 8, 'brown');
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 185; lp.Q.value = 0.8;
      const hearthGain = ctx.createGain();
      hearthGain.gain.value = 0.68;

      const fl1 = ctx.createOscillator();
      fl1.type = 'sine'; fl1.frequency.value = 0.34;
      const fl1G = ctx.createGain(); fl1G.gain.value = 38;
      fl1.connect(fl1G); fl1G.connect(lp.frequency);

      src.connect(lp); lp.connect(hearthGain); hearthGain.connect(master);
      src.start(); fl1.start();
      focusState.sourceNodes.push(src, lp, hearthGain, fl1, fl1G);

      // طقطقة خشب طبيعية ناعمة متباعدة (ضوضاء مرشّحة قصيرة جداً)
      const crackleBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.012), ctx.sampleRate);
      const cd = crackleBuf.getChannelData(0);
      for (let i = 0; i < cd.length; i++) cd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / cd.length, 3);
      const scheduleCrackle = () => {
        if (focusState.soundMode !== 'fireplace' || !focusState.audioCtx) return;
        if (Math.random() < 0.55) {
          try {
            const cs = ctx.createBufferSource();
            cs.buffer = crackleBuf;
            const bp = ctx.createBiquadFilter();
            bp.type = 'bandpass'; bp.frequency.value = 950 + Math.random() * 900; bp.Q.value = 2.2;
            const cg = ctx.createGain();
            cg.gain.value = 0.045 + Math.random() * 0.055;
            cs.connect(bp); bp.connect(cg); cg.connect(master);
            cs.start();
          } catch (e) {}
        }
      };
      focusState.auxTimers.push(setInterval(scheduleCrackle, 650));
    } else if (mode === 'alpha_waves') {
      // 🌙 تناغم ألفا للتركيز العميق (نغمة دافئة متناغمة + تموّج ألفا ناعم جداً)
      const conv = ctx.createConvolver();
      conv.buffer = getVelvetReverb(ctx);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 430; lp.Q.value = 0.5;
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.45;

      // تموّج ألفا خفيف جداً 10Hz بعمق 4% فقط ليبقى مريحاً وسلساً
      const alphaLfo = ctx.createOscillator();
      alphaLfo.type = 'sine'; alphaLfo.frequency.value = 10;
      const alphaDepth = ctx.createGain();
      alphaDepth.gain.value = 0.018;
      alphaLfo.connect(alphaDepth); alphaDepth.connect(droneGain.gain);
      alphaLfo.start();

      // نفس بطيء جداً لتنفس النغمة
      const slowLfo = ctx.createOscillator();
      slowLfo.type = 'sine'; slowLfo.frequency.value = 0.08;
      const slowDepth = ctx.createGain();
      slowDepth.gain.value = 90;
      slowLfo.connect(slowDepth); slowDepth.connect(lp.frequency);
      slowLfo.start();

      const freqs = [130.81, 196.00, 261.63, 293.66];
      freqs.forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f + (idx % 2 === 0 ? 0.35 : -0.35);
        const og = ctx.createGain();
        og.gain.value = idx === 0 ? 0.28 : 0.14;
        o.connect(og); og.connect(lp);
        o.start();
        focusState.sourceNodes.push(o, og);
      });

      lp.connect(conv); conv.connect(droneGain); droneGain.connect(master);
      lp.connect(droneGain);
      focusState.sourceNodes.push(conv, lp, droneGain, alphaLfo, alphaDepth, slowLfo, slowDepth);
    }

    focusState.soundMode = mode;
    emitFocus();
  } catch (e) {
    app() && app().toast('تعذّر تشغيل الصوت المحيطي.', 'warn');
  }
}

function setFocusVolume(v) {
  focusState.volume = Math.max(0.02, Math.min(0.85, Number(v) || 0.32));
  if (focusState.gainNode && focusState.audioCtx) {
    try { focusState.gainNode.gain.setTargetAtTime(focusState.volume, focusState.audioCtx.currentTime, 0.08); } catch (e) {}
  }
}

function getDailyFocusGoal() {
  const n = parseInt(localStorage.getItem(FOCUS_GOAL_KEY) || '90', 10);
  return (n >= 15 && n <= 600) ? n : 90;
}
function setDailyFocusGoal(mins) {
  const n = Math.max(15, Math.min(600, parseInt(mins, 10) || 90));
  try { localStorage.setItem(FOCUS_GOAL_KEY, String(n)); } catch (e) {}
  emitFocus();
}

const FOCUS_NOTIF_KEY = 'pdf-focus-notif-v1';
let titleFlashTimer = null;
let savedDocTitle = '';

function isFocusNotifEnabled() {
  try {
    return localStorage.getItem(FOCUS_NOTIF_KEY) === '1' && ('Notification' in window) && Notification.permission === 'granted';
  } catch (e) { return false; }
}

async function toggleFocusNotif() {
  const a = app();
  if (!('Notification' in window)) {
    a && a.toast('متصفحك لا يدعم إشعارات النظام — ستعمل النغمة الصوتية الهادئة بدلاً منها.', 'info', 3600);
    return false;
  }
  if (isFocusNotifEnabled()) {
    try { localStorage.setItem(FOCUS_NOTIF_KEY, '0'); } catch (e) {}
    emitFocus();
    a && a.toast('تم إيقاف إشعارات الخلفية للمؤقت.', 'info', 2200);
    return false;
  }
  let perm = Notification.permission;
  if (perm === 'default') {
    try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; }
  }
  if (perm !== 'granted') {
    a && a.toast('لم يتم منح إذن الإشعارات من المتصفح — يمكنك تفعيله من إعدادات الموقع.', 'warn', 4200);
    return false;
  }
  try { localStorage.setItem(FOCUS_NOTIF_KEY, '1'); } catch (e) {}
  emitFocus();
  playCalmChime('complete');
  a && a.toast('🔔 تم تفعيل الإشعارات المحلية ونغمة التنبيه الهادئة ✔', 'success', 2800);
  return true;
}

function playCalmChime(kind = 'complete') {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = focusState.audioCtx && focusState.audioCtx.state !== 'closed' ? focusState.audioCtx : new AC();
    if (ctx.state === 'suspended') ctx.resume();
    const ownsCtx = ctx !== focusState.audioCtx;
    const now = ctx.currentTime + 0.02;
    // وتر دافئ ناعم يشبه جرس التأمّل (C5 - E5 - G5 - B5) أو نغمة تنبيه لطيفة
    const notes = kind === 'break'
      ? [392.00, 493.88, 587.33]
      : (kind === 'alert' ? [440.00, 523.25, 440.00] : [523.25, 659.25, 783.99, 987.77]);
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.18, now);
    master.connect(ctx.destination);
    notes.forEach((freq, idx) => {
      const t0 = now + idx * 0.16;
      const dur = 1.45;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, t0);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2, t0);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.08, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.45 / (1 + idx * 0.15), t0 + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc1.connect(g);
      osc2.connect(g2); g2.connect(g);
      g.connect(master);
      osc1.start(t0); osc2.start(t0);
      osc1.stop(t0 + dur + 0.05); osc2.stop(t0 + dur + 0.05);
    });
    if (ownsCtx) setTimeout(() => { try { ctx.close(); } catch (e) {} }, 2600);
  } catch (e) {}
}

function flashTabTitle(alertTitle) {
  if (!document.hidden) return;
  if (!savedDocTitle) savedDocTitle = document.title;
  clearInterval(titleFlashTimer);
  let flip = false;
  titleFlashTimer = setInterval(() => {
    if (!document.hidden) {
      clearInterval(titleFlashTimer);
      titleFlashTimer = null;
      if (savedDocTitle) document.title = savedDocTitle;
      savedDocTitle = '';
      return;
    }
    flip = !flip;
    document.title = flip ? alertTitle : savedDocTitle;
  }, 1100);
}

function notifyTimerComplete(title, body) {
  flashTabTitle('⏰ ' + title);
  if (!isFocusNotifEnabled()) return;
  try {
    const n = new Notification(title, {
      body: body || '',
      icon: './assets/icon-192.png',
      badge: './assets/icon-192.png',
      tag: 'pdf-focus-timer',
      silent: true
    });
    n.onclick = () => { try { window.focus(); n.close(); } catch (e) {} };
    setTimeout(() => { try { n.close(); } catch (e) {} }, 9000);
  } catch (e) {}
}

function startFocusTimer() {
  if (focusState.running) return;
  focusState.running = true;
  clearInterval(focusState.timerId);
  focusState.timerId = setInterval(() => {
    focusState.secLeft--;
    if (focusState.secLeft <= 0) {
      clearInterval(focusState.timerId);
      focusState.running = false;
      if (focusState.phase === 'focus') {
        const a = app();
        if (a && a.addStudyMinutes) a.addStudyMinutes(focusState.subjectId || '__general__', focusState.presetMin);
        playCalmChime('complete');
        notifyTimerComplete(`انتهت جلسة التركيز (${focusState.presetMin} د) 🎯`, `أحسنت! خذ استراحة ${focusState.breakMin} دقائق.`);
        a && a.toast(`أحسنت! أنهيت جلسة تركيز ${focusState.presetMin} دقيقة 🎯 — خذ استراحة ${focusState.breakMin} دقائق.`, 'success', 6500);
        focusState.phase = 'break';
        focusState.secLeft = focusState.breakMin * 60;
      } else {
        playCalmChime('break');
        notifyTimerComplete('انتهت الاستراحة ☕', 'جاهز لجولة تركيز جديدة!');
        app() && app().toast('انتهت الاستراحة — جاهز لجولة تركيز جديدة! 🚀', 'info', 4500);
        focusState.phase = 'focus';
        focusState.secLeft = focusState.presetMin * 60;
      }
      if (app() && app().renderAll) app().renderAll();
    }
    emitFocus();
  }, 1000);
  emitFocus();
}

function pauseFocusTimer() {
  focusState.running = false;
  clearInterval(focusState.timerId);
  focusState.timerId = null;
  emitFocus();
}

function resetFocusTimer(presetMin, breakMin) {
  pauseFocusTimer();
  if (presetMin) focusState.presetMin = presetMin;
  if (breakMin) focusState.breakMin = breakMin;
  focusState.phase = 'focus';
  focusState.secLeft = focusState.presetMin * 60;
  emitFocus();
}

/* =====================================================================
   7) مولّد ملزمة ليلة الامتحان الجاهزة للطباعة (Exam-Night Cheat Sheet)
   ===================================================================== */
const blobToDataUrl = b => new Promise(res => {
  if (!b) return res('');
  const r = new FileReader();
  r.onload = () => res(r.result || '');
  r.onerror = () => res('');
  r.readAsDataURL(b);
});

async function generateExamCheatSheet(subjectId) {
  const a = app();
  if (!a || !a.state) return;
  const sub = a.state.subjects.find(s => s.id === subjectId);
  if (!sub) return;
  const lecs = a.state.lectures.filter(l => l.subjectId === subjectId).sort((x, y) => x.createdAt - y.createdAt);
  const cards = await getAllCards(subjectId);
  const readiness = computeSubjectReadiness(subjectId, cards);

  const sections = [];
  for (const l of lecs) {
    const nb = await getNotebook(l.id);
    const notes = [];
    for (const [pg, arr] of Object.entries(l.annotations || {})) {
      if (!Array.isArray(arr)) continue;
      for (const it of arr) {
        if (it && it.t === 'note' && it.text) notes.push({ page: Number(pg), text: it.text });
      }
    }
    const bms = Array.isArray(l.bookmarks) ? l.bookmarks : [];
    const hasContent = (nb.markdown && nb.markdown.trim()) || (nb.snapshots && nb.snapshots.length) || notes.length || bms.length;
    if (!hasContent) continue;

    const snapsHtml = [];
    for (const sn of (nb.snapshots || [])) {
      const url = await blobToDataUrl(sn.blob);
      if (url) {
        snapsHtml.push(`<figure class="snap"><img src="${url}" alt="لقطة صفحة ${sn.pageNum}"><figcaption>صفحة ${sn.pageNum}${sn.caption ? ' — ' + esc(sn.caption) : ''}</figcaption></figure>`);
      }
    }
    sections.push(`
      <section class="lec-sec">
        <h2>${esc(l.name)} ${l.tag ? `<span class="tag">${esc(l.tag)}</span>` : ''}</h2>
        ${bms.length ? `<div class="bms">🔖 الصفحات المهمة: ${bms.map(p => `<span class="chip">ص ${p}</span>`).join(' ')}</div>` : ''}
        ${nb.markdown && nb.markdown.trim() ? `<div class="md-box">${esc(nb.markdown).replace(/\n/g, '<br>')}</div>` : ''}
        ${notes.length ? `<div class="notes-grid">${notes.map(n => `<div class="note-card"><b>ص ${n.page}:</b> ${esc(n.text)}</div>`).join('')}</div>` : ''}
        ${snapsHtml.length ? `<div class="snaps-grid">${snapsHtml.join('')}</div>` : ''}
      </section>`);
  }

  const cardsHtml = [];
  for (const c of cards) {
    const imgUrl = c.imageBlob ? await blobToDataUrl(c.imageBlob) : '';
    cardsHtml.push(`
      <div class="fc-print">
        <div class="q"><b>س:</b> ${esc(c.front || `بطاقة ص ${c.pageNum || 1}`)}</div>
        ${imgUrl ? `<img src="${imgUrl}" alt="بطاقة مراجعة">` : ''}
        ${c.back ? `<div class="a"><b>ج:</b> ${esc(c.back)}</div>` : ''}
      </div>`);
  }

  if (!sections.length && !cardsHtml.length) {
    a.toast('أضف ملاحظات أو لقطات أو إشارات مرجعية أو بطاقات في هذه المادة أولاً لتوليد الملزمة.', 'warn', 5000);
    return;
  }

  const docHtml = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>ملزمة ليلة الامتحان — ${esc(sub.name)}</title>
<style>
  *{box-sizing:border-box}body{font-family:Cairo,Tahoma,sans-serif;background:#F2F0EC;color:#141414;margin:0;padding:24px;line-height:1.65}
  .wrap{max-width:900px;margin:0 auto;background:#fff;border:3px solid #141414;box-shadow:6px 6px 0 #141414;padding:28px;border-radius:6px}
  .hdr{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:3px solid #141414;padding-bottom:14px;margin-bottom:20px}
  .hdr h1{margin:0;font-size:1.7rem;font-weight:900}
  .pills{display:flex;gap:8px;flex-wrap:wrap}
  .pill{padding:3px 10px;border:2px solid #141414;background:#FF90E8;font-weight:900;font-size:.85rem;border-radius:4px}
  .pill.lime{background:#D4FF33}
  .print-btn{padding:8px 16px;background:#D4FF33;border:2.5px solid #141414;box-shadow:3px 3px 0 #141414;font-weight:900;cursor:pointer;font-family:inherit;border-radius:4px}
  .lec-sec{margin-bottom:24px;padding-bottom:16px;border-bottom:2px dashed #ccc;break-inside:avoid}
  .lec-sec h2{margin:0 0 10px;font-size:1.2rem;display:flex;align-items:center;gap:8px}
  .tag,.chip{padding:1px 7px;background:#FFE4F9;border:1.5px solid #141414;border-radius:3px;font-size:.8rem;font-weight:800}
  .bms{margin-bottom:10px;font-weight:800;font-size:.9rem}
  .md-box{background:#F8F7F4;border:2px solid #141414;padding:12px 14px;border-radius:4px;margin-bottom:12px;font-weight:700}
  .notes-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;margin-bottom:12px}
  .note-card{background:#FFF9DB;border:2px solid #141414;padding:10px;border-radius:4px;font-size:.9rem}
  .snaps-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
  .snap{margin:0;border:2px solid #141414;padding:6px;border-radius:4px;background:#fff}
  .snap img{width:100%;height:auto;display:block}
  .snap figcaption{font-size:.8rem;font-weight:800;margin-top:4px;color:#444}
  .fc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin-top:12px}
  .fc-print{border:2px solid #141414;padding:10px;border-radius:4px;background:#F2F0EC;break-inside:avoid}
  .fc-print img{max-width:100%;margin:6px 0;border:1.5px solid #141414}
  .fc-print .a{margin-top:6px;padding-top:6px;border-top:1.5px dashed #141414}
  @media print{body{background:#fff;padding:0}.wrap{border:0;box-shadow:none;padding:0}.print-btn{display:none}}
</style></head><body><div class="wrap">
  <div class="hdr">
    <div>
      <h1>${esc((sub.icon || '📘') + ' ملزمة ليلة الامتحان — ' + sub.name)}</h1>
      <div class="pills" style="margin-top:8px">
        <span class="pill">الجاهزية: ${readiness.score}%</span>
        <span class="pill lime">المحاضرات: ${readiness.readLecs}/${readiness.totalLecs}</span>
        ${sub.examDate ? `<span class="pill">الامتحان: ${esc(sub.examDate)}</span>` : ''}
      </div>
    </div>
    <button class="print-btn" onclick="window.print()">🖨️ طباعة / حفظ PDF</button>
  </div>
  ${sections.join('')}
  ${cardsHtml.length ? `<section><h2>🧠 بطاقات المراجعة السريعة (${cardsHtml.length})</h2><div class="fc-grid">${cardsHtml.join('')}</div></section>` : ''}
</div></body></html>`;

  const blob = new Blob([docHtml], { type: 'text/html;charset=utf-8' });
  const fname = `exam-sheet-${sub.name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}-${todayIso()}.html`;
  if (a.saveBlobAs) a.saveBlobAs(blob, fname);
  try {
    const u = URL.createObjectURL(blob);
    window.open(u, '_blank');
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch (e) {}
  a.toast('تم توليد ملزمة ليلة الامتحان الجاهزة للطباعة بنجاح ✔', 'success', 4500);
}

/* =====================================================================
   تصدير الواجهة العامة لـ StudyEngine
   ===================================================================== */
window.StudyEngine = {
  normText, todayIso,
  cleanupForLecture, cleanupForSubject,
  // البحث العميق
  extractTextFromPdfDoc, indexLecturePdf, indexAllUnindexed, searchFullText, getIndexStats,
  // البطاقات و SM-2 و Anki
  previewSm2Intervals, rateCard, reviewCard: rateCard, upsertTapeOcclusionCard, removeOrphanTapeCards,
  createQaCard, deleteCard, putCardRecord, getAllCards, getDueCards, exportAnkiTsv,
  // دفتر الملاحظات والصوتيات
  getAllNotebooks, putNotebookRecord, deleteNotebookRecord, getNotebook, saveNotebook, addNotebookSnapshot, deleteNotebookSnapshot,
  getAllVoiceNotes, putVoiceNoteRecord, getVoiceNotes, saveVoiceNote, deleteVoiceNote,
  // المخطّط الذكي والجاهزية
  computeSubjectReadiness, generateExamPlanForSubject, ensureAndGetTodayPlanTasks, togglePlanTask, rebalanceAllPlans,
  getExamPlansBundle, applySyncedExamPlansBundle,
  // غرفة التركيز والأصوات والإشعارات
  focusState, startAmbientSound, stopAmbientSound, setFocusVolume,
  startFocusTimer, pauseFocusTimer, resetFocusTimer, getDailyFocusGoal, setDailyFocusGoal,
  playCalmChime, isFocusNotifEnabled, toggleFocusNotif, notifyTimerComplete,
  onFocusChange: fn => { focusState.listeners.add(fn); return () => focusState.listeners.delete(fn); },
  // ملزمة ليلة الامتحان
  generateExamCheatSheet
};
})();
