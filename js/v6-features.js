/* =====================================================================
   V6 Student Powerhouse Features — مكتبة المحاضرات (100% Offline-First)
   - #5 محاكي الامتحان الحقيقي بوقت (Timed Exam Simulator)
   - #6 أدوات PDF أوفلاين (تحويل صور الكاميرا إلى PDF + دمج + تنظيم الصفحات)
   - #7 قاموس مصطلحات المادة (Personal Glossary) + تحويل تلقائي لبطاقات SM-2
   - #9 زر «لدي 5 دقائق فقط» (5-Min Micro-Study Sprint) + تقييم صعوبة المحاضرات
   ===================================================================== */
(() => {
'use strict';

const app = () => window.__PDF_APP__;
const se = () => window.StudyEngine;
const esc = s => (app() && app().esc) ? app().esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = name => (app() && app().ic) ? app().ic(name) : '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

const GLOSSARY_KEY = 'pdf-glossary-v1';
const EXAM_HIST_KEY = 'pdf-exam-sim-hist-v1';

/* =====================================================================
   أدوات مساعدة مشتركة
   ===================================================================== */
let pdfLibPromise = null;
function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  if (pdfLibPromise) return pdfLibPromise;
  pdfLibPromise = new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = './lib/pdf-lib.min.js';
    sc.async = true;
    sc.onload = () => {
      if (window.PDFLib) resolve(window.PDFLib);
      else { pdfLibPromise = null; reject(new Error('تعذّر تهيئة مكتبة pdf-lib')); }
    };
    sc.onerror = () => {
      pdfLibPromise = null;
      reject(new Error('تعذّر تحميل مكتبة pdf-lib (تأكد من الاتصال أول مرة لحفظها أوفلاين)'));
    };
    document.head.appendChild(sc);
  });
  return pdfLibPromise;
}

function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function shuffleArr(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function calcGrade(pct) {
  if (pct >= 95) return { letter: 'A+', cls: 'is-mint', msg: 'أداء أسطوري! جاهز تماماً للامتحان 🏆' };
  if (pct >= 90) return { letter: 'A', cls: 'is-mint', msg: 'ممتاز جداً! استيعاب عميق للمادة 🌟' };
  if (pct >= 85) return { letter: 'B+', cls: 'is-lime', msg: 'رائع! ركّز على نقاط الضعف البسيطة للوصول للعلامة الكاملة.' };
  if (pct >= 80) return { letter: 'B', cls: 'is-lime', msg: 'جيد جداً! مراجعة سريعة للأخطاء ترفعك إلى A.' };
  if (pct >= 70) return { letter: 'C+', cls: 'is-accent', msg: 'جيد، لكن توجد ثغرات مهم معالجتها قبل الامتحان.' };
  if (pct >= 60) return { letter: 'C', cls: 'is-accent', msg: 'مقبول — أنصح بإعادة اختبار نقاط الضعف فوراً.' };
  return { letter: 'F', cls: 'is-coral', msg: 'تحتاج مراجعة مركّزة الآن — ابدأ بإعادة الأسئلة التي أخطأت بها.' };
}

function loadExamHist() {
  try {
    const arr = JSON.parse(localStorage.getItem(EXAM_HIST_KEY) || '[]');
    return Array.isArray(arr) ? arr.slice(0, 12) : [];
  } catch (e) { return []; }
}
function saveExamAttempt(rec) {
  try {
    const arr = loadExamHist();
    arr.unshift(rec);
    localStorage.setItem(EXAM_HIST_KEY, JSON.stringify(arr.slice(0, 12)));
  } catch (e) {}
}

/* =====================================================================
   تقييم صعوبة المحاضرات وأولويتها (Feature #9)
   ===================================================================== */
const DIFF_META = {
  '': { label: 'عادي', short: '', cls: '', weight: 1.0 },
  easy: { label: 'سهل', short: 'سهل', cls: 'is-easy', weight: 0.8 },
  medium: { label: 'متوسط', short: 'متوسط', cls: 'is-med', weight: 1.15 },
  hard: { label: 'صعب 🔥', short: '🔥 صعب', cls: 'is-hard', weight: 1.6 }
};

function sanitizeDifficulty(d) {
  return (d === 'easy' || d === 'medium' || d === 'hard') ? d : '';
}

function getLectureWeight(l) {
  if (!l) return 1.0;
  const base = (DIFF_META[sanitizeDifficulty(l.difficulty)] || DIFF_META['']).weight;
  return base + (l.important ? 0.5 : 0);
}

function lecturePriorityBadgesHtml(l) {
  if (!l) return '';
  const parts = [];
  if (l.important) parts.push('<span class="v6-badge is-imp" title="محاضرة مهمة للامتحان النهائي">★ فاينل</span>');
  const d = sanitizeDifficulty(l.difficulty);
  if (d && DIFF_META[d]) {
    parts.push(`<span class="v6-badge ${DIFF_META[d].cls}" title="مستوى الصعوبة: ${DIFF_META[d].label}">${DIFF_META[d].short}</span>`);
  }
  return parts.join('');
}

async function updateLectureFlags(lectureId, patch) {
  const a = app();
  if (!a || !a.state) return;
  const l = a.state.lectures.find(x => x.id === lectureId);
  if (!l) return;
  const now = Date.now();
  const next = {
    ...l,
    ...patch,
    difficulty: sanitizeDifficulty('difficulty' in patch ? patch.difficulty : l.difficulty),
    important: !!('important' in patch ? patch.important : l.important),
    metaUpdatedAt: now,
    updatedAt: now
  };
  await a.dbPutLecture(next);
  Object.assign(l, next);
  if (se() && l.subjectId) {
    const sub = a.state.subjects.find(s => s.id === l.subjectId);
    if (sub && sub.examDate) se().generateExamPlanForSubject(sub.id);
  }
  window.DriveSync && window.DriveSync.notifyChange();
  a.renderAll();
}

async function toggleLectureImportant(lectureId) {
  const a = app();
  const l = a && a.state && a.state.lectures.find(x => x.id === lectureId);
  if (!l) return;
  const nextImp = !l.important;
  await updateLectureFlags(lectureId, { important: nextImp });
  a.toast(nextImp ? '★ تم تعليم المحاضرة كمهمة للفاينل (أولوية أعلى بالمخطّط)' : 'تمت إزالة علامة الفاينل', 'info', 2600);
}

async function cycleLectureDifficulty(lectureId) {
  const a = app();
  const l = a && a.state && a.state.lectures.find(x => x.id === lectureId);
  if (!l) return;
  const order = ['', 'easy', 'medium', 'hard'];
  const idx = order.indexOf(sanitizeDifficulty(l.difficulty));
  const nextD = order[(idx + 1) % order.length];
  await updateLectureFlags(lectureId, { difficulty: nextD });
  a.toast(`مستوى صعوبة المحاضرة: ${DIFF_META[nextD].label}`, 'info', 2400);
}

/* =====================================================================
   Feature #7 — قاموس مصطلحات المادة (Personal Glossary)
   ===================================================================== */
function sanitizeGlossaryEntry(g) {
  if (!g || typeof g !== 'object' || !g.id || !g.subjectId) return null;
  const term = String(g.term || '').trim().slice(0, 140);
  const meaning = String(g.meaning || '').trim().slice(0, 400);
  if (!term) return null;
  const createdAt = Number(g.createdAt) || Date.now();
  const updatedAt = Math.max(createdAt, Number(g.updatedAt) || createdAt);
  return {
    id: String(g.id).slice(0, 80),
    subjectId: String(g.subjectId).slice(0, 80),
    lectureId: String(g.lectureId || '').slice(0, 80),
    pageNum: Math.max(0, parseInt(g.pageNum, 10) || 0),
    term,
    meaning,
    note: String(g.note || '').trim().slice(0, 300),
    cardId: String(g.cardId || '').slice(0, 80),
    createdAt,
    updatedAt
  };
}

function getGlossary() {
  try {
    const raw = JSON.parse(localStorage.getItem(GLOSSARY_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.map(sanitizeGlossaryEntry).filter(Boolean);
  } catch (e) { return []; }
}

function saveGlossaryList(list, notify = true) {
  try {
    const clean = (Array.isArray(list) ? list : []).map(sanitizeGlossaryEntry).filter(Boolean);
    localStorage.setItem(GLOSSARY_KEY, JSON.stringify(clean));
    if (notify && window.DriveSync) window.DriveSync.notifyChange(3500);
    return clean;
  } catch (e) { return []; }
}

function getSubjectGlossary(subjectId) {
  return getGlossary().filter(g => g.subjectId === subjectId).sort((a, b) => b.updatedAt - a.updatedAt);
}

function upsertGlossaryTerm(entry, fromSync = false) {
  const list = getGlossary();
  const now = Date.now();
  const id = entry.id || uid();
  const idx = list.findIndex(x => x.id === id);
  const rec = sanitizeGlossaryEntry({
    ...(idx >= 0 ? list[idx] : {}),
    ...entry,
    id,
    createdAt: idx >= 0 ? list[idx].createdAt : (entry.createdAt || now),
    updatedAt: entry.updatedAt || now
  });
  if (!rec) return null;
  if (idx >= 0) list[idx] = rec;
  else list.unshift(rec);
  saveGlossaryList(list, !fromSync);
  return rec;
}

function deleteGlossaryTerm(id, fromSync = false) {
  const list = getGlossary().filter(x => x.id !== id);
  saveGlossaryList(list, false);
  if (!fromSync && window.DriveSync) window.DriveSync.notifyDelete('glossary', id);
}

function cleanupGlossaryForSubject(subjectId, fromSync = false) {
  const all = getGlossary();
  const keep = [];
  for (const g of all) {
    if (g.subjectId === subjectId) {
      if (!fromSync && window.DriveSync) window.DriveSync.notifyDelete('glossary', g.id);
    } else keep.push(g);
  }
  saveGlossaryList(keep, false);
}

function cleanupGlossaryForLecture(lectureId, fromSync = false) {
  // نبقي المصطلح بالمادة لكن نفرّغ رابط المحاضرة المحذوفة حتى لا تضيع ترجمات الطالب
  const all = getGlossary();
  let changed = false;
  for (const g of all) {
    if (g.lectureId === lectureId) {
      g.lectureId = '';
      g.pageNum = 0;
      g.updatedAt = Date.now();
      changed = true;
    }
  }
  if (changed) saveGlossaryList(all, !fromSync);
}

function applySyncedGlossary(list) {
  saveGlossaryList(list, false);
}

async function convertGlossaryTermsToCards(terms) {
  const a = app();
  const eng = se();
  if (!a || !eng) return 0;
  const list = getGlossary();
  const map = new Map(list.map(g => [g.id, g]));
  let created = 0;
  for (const g of terms) {
    if (!g || !g.term || !g.meaning || g.cardId) continue;
    const card = await eng.createQaCard({
      subjectId: g.subjectId,
      lectureId: g.lectureId || '',
      pageNum: g.pageNum || 1,
      front: `ما معنى المصطلح: ${g.term}؟`,
      back: g.note ? `${g.meaning}\n(${g.note})` : g.meaning
    });
    if (card && card.id) {
      const target = map.get(g.id);
      if (target) {
        target.cardId = card.id;
        target.updatedAt = Date.now();
      }
      created++;
    }
  }
  if (created > 0) {
    saveGlossaryList(Array.from(map.values()), true);
    a.state.cardsCache = await eng.getAllCards();
    a.renderAll();
  }
  return created;
}

function openAddGlossaryTermModal(opts = {}) {
  const a = app();
  if (!a || !a.state) return;
  const existing = opts.existing || null;
  const subs = a.state.subjects.slice().sort((x, y) => x.createdAt - y.createdAt);
  const defSub = existing ? existing.subjectId : (opts.subjectId || (subs[0] ? subs[0].id : ''));
  if (!subs.length) { a.toast('أضف مادة دراسية أولاً.', 'warn'); return; }

  const m = a.openModal({
    cls: 'modal-sm', stack: true,
    html: `
      <div class="modal-head" style="background:var(--mint)">${ic('book-marked')}<h2>${existing ? 'تعديل مصطلح بالقاموس' : 'إضافة مصطلح لقاموس المادة'}</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <form class="modal-body" id="v6GlossForm" novalidate>
        <label class="field"><span class="lbl">المادة الدراسية</span>
          <select class="input" name="subjectId">${subs.map(s => `<option value="${esc(s.id)}" ${s.id === defSub ? 'selected' : ''}>${esc((s.icon || '📘') + ' ' + s.name)}</option>`).join('')}</select>
        </label>
        <label class="field"><span class="lbl">المصطلح (إنجليزي أو عربي)</span>
          <input class="input" name="term" dir="auto" required maxlength="140" value="${esc(existing ? existing.term : (opts.term || ''))}" placeholder="مثال: Deadlock / Homeostasis">
        </label>
        <label class="field"><span class="lbl">المعنى أو التعريف المختصر</span>
          <textarea class="input" name="meaning" rows="2" dir="auto" required maxlength="400" placeholder="الشرح بالعربية بشكل مختصر وواضح…">${esc(existing ? existing.meaning : '')}</textarea>
        </label>
        <label class="field"><span class="lbl">ملاحظة أو مثال (اختياري)</span>
          <input class="input" name="note" dir="auto" maxlength="300" value="${esc(existing ? existing.note : '')}" placeholder="مثال سريع أو تلميح للامتحان…">
        </label>
        ${!existing ? `<label style="display:flex;align-items:center;gap:.5rem;font-size:.86rem;font-weight:800;cursor:pointer">
          <input type="checkbox" name="makeCard" checked style="width:18px;height:18px;accent-color:var(--accent)">
          <span>أنشئ بطاقة استذكار SM-2 لهذا المصطلح تلقائياً أيضاً</span>
        </label>` : ''}
        <div class="modal-foot">
          <button type="submit" class="btn btn-lg btn-accent grow">${ic('check')} ${existing ? 'حفظ التعديل' : 'حفظ بالقاموس'}</button>
          <button type="button" class="btn btn-lg" data-close>إلغاء</button>
        </div>
      </form>`
  });
  const form = m.querySelector('#v6GlossForm');
  const focusEl = form.elements.term.value.trim() ? form.elements.meaning : form.elements.term;
  setTimeout(() => focusEl && focusEl.focus(), 40);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const term = form.elements.term.value.trim();
    const meaning = form.elements.meaning.value.trim();
    if (!term) { a.toast('أدخل المصطلح أولاً.', 'warn'); form.elements.term.focus(); return; }
    if (!meaning) { a.toast('أدخل المعنى بالعربية أولاً.', 'warn'); form.elements.meaning.focus(); return; }
    const saved = upsertGlossaryTerm({
      id: existing ? existing.id : undefined,
      subjectId: form.elements.subjectId.value,
      lectureId: existing ? existing.lectureId : (opts.lectureId || ''),
      pageNum: existing ? existing.pageNum : (opts.pageNum || 0),
      term,
      meaning,
      note: form.elements.note.value.trim()
    });
    let cardNote = '';
    if (!existing && form.elements.makeCard && form.elements.makeCard.checked && saved) {
      const n = await convertGlossaryTermsToCards([saved]);
      if (n > 0) cardNote = ' + بطاقة SM-2';
    }
    a.closeModal();
    if (opts.onSaved) opts.onSaved(saved);
    else a.renderAll();
    a.toast(`تم حفظ «${term}» في قاموس المادة${cardNote} ✔`, 'success', 2800);
  });
}

function openGlossaryModal(subjectId) {
  const a = app();
  if (!a || !a.state) return;
  const sub = a.state.subjects.find(s => s.id === subjectId);
  if (!sub) return;
  let q = '';

  const m = a.openModal({
    cls: 'modal-gloss',
    html: `
      <div class="modal-head" style="background:var(--mint)">${ic('book-marked')}<h2>قاموس مصطلحات: ${esc(sub.name)}</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body" id="v6GlossBody"></div>`
  });

  const body = m.querySelector('#v6GlossBody');
  const lecMap = new Map(a.state.lectures.map(l => [l.id, l]));

  function renderBody() {
    const allTerms = getSubjectGlossary(subjectId);
    const nq = q.trim().toLowerCase();
    const shown = nq
      ? allTerms.filter(g => g.term.toLowerCase().includes(nq) || g.meaning.toLowerCase().includes(nq) || (g.note || '').toLowerCase().includes(nq))
      : allTerms;
    const unconverted = allTerms.filter(g => !g.cardId && g.meaning);

    body.innerHTML = `
      <div class="v6-gloss-bar">
        <div class="v6-gloss-search">
          ${ic('search')}
          <input type="search" class="input" id="v6GlossSearch" value="${esc(q)}" placeholder="ابحث داخل مصطلحات المادة…" dir="auto">
        </div>
        <button type="button" class="btn btn-sm btn-accent" data-ga="add">${ic('plus')} مصطلح جديد</button>
        ${unconverted.length ? `<button type="button" class="btn btn-sm btn-yellow" data-ga="to-cards">${ic('brain')} تحويل لبطاقات SM-2 (${unconverted.length})</button>` : ''}
        ${allTerms.length ? `<button type="button" class="btn btn-sm" data-ga="print" title="طباعة قاموس المادة كملخص نظيف">${ic('printer')} طباعة</button>` : ''}
      </div>
      ${!allTerms.length ? `
        <div class="v6-empty">
          <strong>القاموس فارغ حالياً</strong>
          <p>حدّد أي مصطلح إنجليزي أثناء قراءة أي محاضرة PDF واضغط <b>«+ أضف للقاموس»</b>، أو أضف مصطلحاتك يدوياً هنا لتحويلها لاحقاً إلى بطاقات SM-2 بضغطة زر!</p>
        </div>` : !shown.length ? `
        <div class="v6-empty"><strong>لا توجد مصطلحات تطابق «${esc(q)}»</strong></div>` : `
        <div class="v6-gloss-list">
          ${shown.map(g => {
            const lec = g.lectureId ? lecMap.get(g.lectureId) : null;
            return `
              <article class="v6-gloss-row">
                <div class="v6-gloss-main">
                  <div class="v6-gloss-top">
                    <strong class="v6-gloss-term" dir="auto">${esc(g.term)}</strong>
                    ${g.cardId ? '<span class="v5-chip is-mint">SM-2 ✔</span>' : ''}
                    ${lec && g.pageNum ? `<button type="button" class="nb-page-chip" data-ga="jump" data-lid="${esc(lec.id)}" data-pg="${g.pageNum}" title="${esc(lec.name)}">${esc(lec.tag || 'PDF')} · ص ${g.pageNum}</button>` : ''}
                  </div>
                  <div class="v6-gloss-mean" dir="auto">${esc(g.meaning)}</div>
                  ${g.note ? `<div class="v6-gloss-note" dir="auto">💡 ${esc(g.note)}</div>` : ''}
                </div>
                <div class="v6-gloss-acts">
                  <button type="button" class="btn btn-sm btn-icon" data-ga="edit" data-gid="${esc(g.id)}" title="تعديل" aria-label="تعديل">${ic('pencil')}</button>
                  <button type="button" class="btn btn-sm btn-icon btn-coral" data-ga="del" data-gid="${esc(g.id)}" title="حذف" aria-label="حذف">${ic('trash-2')}</button>
                </div>
              </article>`;
          }).join('')}
        </div>`}
      <div class="modal-foot">
        <span class="mono" style="font-size:.8rem;color:var(--muted);margin-inline-end:auto">${allTerms.length} مصطلح محفوظ</span>
        <button type="button" class="btn" data-close>إغلاق</button>
      </div>`;
    a.refreshIcons();
    const inp = body.querySelector('#v6GlossSearch');
    if (inp) {
      inp.addEventListener('input', () => {
        q = inp.value;
        renderBody();
        const fresh = body.querySelector('#v6GlossSearch');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(q.length, q.length); }
      });
    }
  }

  body.addEventListener('click', async e => {
    const btn = e.target.closest('[data-ga]');
    if (!btn) return;
    const act = btn.dataset.ga;
    if (act === 'add') {
      openAddGlossaryTermModal({ subjectId, onSaved: () => renderBody() });
    } else if (act === 'edit') {
      const g = getSubjectGlossary(subjectId).find(x => x.id === btn.dataset.gid);
      if (g) openAddGlossaryTermModal({ subjectId, existing: g, onSaved: () => renderBody() });
    } else if (act === 'del') {
      deleteGlossaryTerm(btn.dataset.gid);
      renderBody();
      a.toast('تم حذف المصطلح.', 'info', 2000);
    } else if (act === 'jump') {
      a.closeModal();
      if (a.viewLecture) a.viewLecture(btn.dataset.lid, { gotoPage: parseInt(btn.dataset.pg, 10) || 1 });
    } else if (act === 'to-cards') {
      const unconverted = getSubjectGlossary(subjectId).filter(g => !g.cardId && g.meaning);
      const n = await convertGlossaryTermsToCards(unconverted);
      renderBody();
      a.toast(`تم تحويل ${n} مصطلح إلى بطاقات SM-2 في استوديو المراجعة 🧠✔`, 'success', 3400);
    } else if (act === 'print') {
      const terms = getSubjectGlossary(subjectId);
      const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>قاموس مصطلحات — ${esc(sub.name)}</title>
        <style>body{font-family:Cairo,Tahoma,sans-serif;background:#F2F0EC;color:#141414;padding:24px;line-height:1.65;max-width:860px;margin:0 auto}
        header{background:#FF90E8;border:3px solid #141414;border-radius:6px;box-shadow:5px 5px 0 #141414;padding:16px 20px;margin-bottom:18px}
        h1{margin:0;font-size:1.5rem;font-weight:900}table{width:100%;border-collapse:collapse;background:#fff;border:2.5px solid #141414}
        th,td{border:2px solid #141414;padding:9px 12px;text-align:right;vertical-align:top}th{background:#D4FF33;font-weight:900}
        .t{font-weight:900;direction:ltr;text-align:left}@media print{body{background:#fff;padding:0}header{box-shadow:none}}</style></head>
        <body><header><h1>📖 قاموس مصطلحات: ${esc(sub.name)} (${terms.length})</h1></header>
        <table><thead><tr><th style="width:32%">المصطلح</th><th>المعنى والشرح</th></tr></thead>
        <tbody>${terms.map(g => `<tr><td class="t">${esc(g.term)}${g.pageNum ? ` <small>(ص ${g.pageNum})</small>` : ''}</td><td><b>${esc(g.meaning)}</b>${g.note ? `<div style="font-size:.86rem;color:#444;margin-top:4px">${esc(g.note)}</div>` : ''}</td></tr>`).join('')}</tbody>
        </table></body></html>`;
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const w = window.open(u, '_blank');
      if (!w && a.saveBlobAs) a.saveBlobAs(blob, `glossary-${sub.name.slice(0, 30)}.html`);
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    }
  });

  renderBody();
}

/* =====================================================================
   Feature #5 — محاكي الامتحان الحقيقي بوقت (Timed Exam Simulator)
   ===================================================================== */
function openExamSimulatorModal(defaultSubjectId = 'all') {
  const a = app();
  const eng = se();
  if (!a || !eng) return;

  let phase = 'setup'; // setup | run | result
  let selectedSub = defaultSubjectId || 'all';
  let desiredCount = 15;
  let durationMin = 10; // 0 = untimed
  let includeGlossary = true;

  let queue = [];
  let idx = 0;
  let revealed = false;
  let answers = []; // { item, status: 'correct'|'wrong'|'skip', sec }
  let totalSec = 0;
  let secLeft = 0;
  let startedAt = 0;
  let qStartedAt = 0;
  let timerId = null;
  let sm2Applied = false;
  const imgUrls = new Map();

  function revokeImgs() {
    imgUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    imgUrls.clear();
  }
  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }
  function buildPool(subId, withGloss) {
    const cards = (a.state.cardsCache || []).filter(c => subId === 'all' || c.subjectId === subId);
    const items = cards.map(c => ({
      source: 'card',
      id: c.id,
      card: c,
      subjectId: c.subjectId,
      lectureId: c.lectureId || '',
      pageNum: c.pageNum || 1,
      kind: c.kind === 'occlusion' && c.tapeRect ? 'occlusion' : 'qa',
      front: c.front || 'بطاقة إخفاء مرئية',
      back: c.back || '',
      imageBlob: c.imageBlob || null,
      tapeRect: c.tapeRect || null
    }));
    if (withGloss) {
      const gloss = getGlossary().filter(g => (subId === 'all' || g.subjectId === subId) && g.meaning && !g.cardId);
      gloss.forEach(g => items.push({
        source: 'glossary',
        id: 'g_' + g.id,
        glossary: g,
        subjectId: g.subjectId,
        lectureId: g.lectureId || '',
        pageNum: g.pageNum || 1,
        kind: 'qa',
        front: `عرّف / ما معنى المصطلح: ${g.term}؟`,
        back: g.note ? `${g.meaning}\n(${g.note})` : g.meaning,
        imageBlob: null,
        tapeRect: null
      }));
    }
    return items;
  }

  function onKey(e) {
    if (phase !== 'run') return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!revealed) { revealed = true; render(); }
    } else if (revealed && (e.key === '1' || e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      gradeCurrent('correct');
    } else if (revealed && (e.key === '2' || e.key === 'n' || e.key === 'N')) {
      e.preventDefault();
      gradeCurrent('wrong');
    }
  }

  const m = a.openModal({
    cls: 'modal-sim',
    onClose: () => {
      stopTimer();
      revokeImgs();
      document.removeEventListener('keydown', onKey);
    },
    html: `
      <div class="modal-head" style="background:var(--accent)">${ic('trophy')}<h2>محاكي الامتحان التجريبي بوقت</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body" id="v6SimBody"></div>`
  });
  document.addEventListener('keydown', onKey);
  const body = m.querySelector('#v6SimBody');

  function finishExam(timedOut = false) {
    stopTimer();
    phase = 'result';
    // أي أسئلة متبقية عند انتهاء الوقت تُحسب كغير مجابة (wrong)
    while (idx < queue.length) {
      answers.push({ item: queue[idx], status: 'wrong', sec: 0 });
      idx++;
    }
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const elapsedMin = Math.max(1, Math.round(elapsedSec / 60));
    if (a.addStudyMinutes) a.addStudyMinutes(selectedSub === 'all' ? '__general__' : selectedSub, elapsedMin);
    const correct = answers.filter(x => x.status === 'correct').length;
    const pct = queue.length ? Math.round((correct / queue.length) * 100) : 0;
    const grade = calcGrade(pct);
    const subObj = selectedSub === 'all' ? null : a.state.subjects.find(s => s.id === selectedSub);
    saveExamAttempt({
      at: Date.now(),
      subjectName: subObj ? subObj.name : 'كل المواد',
      total: queue.length,
      correct,
      pct,
      grade: grade.letter,
      elapsedSec
    });
    if (eng.playCalmChime) eng.playCalmChime(timedOut ? 'alert' : 'complete');
    if (timedOut && eng.notifyTimerComplete) {
      eng.notifyTimerComplete('انتهى وقت الامتحان التجريبي ⏰', `النتيجة: ${grade.letter} (${pct}%) — ${correct}/${queue.length}`);
    }
    render();
  }

  function startRun(customQueue) {
    const pool = customQueue || shuffleArr(buildPool(selectedSub, includeGlossary));
    const lim = desiredCount === 0 ? pool.length : Math.min(desiredCount, pool.length);
    queue = customQueue ? customQueue.slice() : pool.slice(0, lim);
    if (!queue.length) {
      a.toast('أضف بطاقات استذكار أو شرائط إخفاء أو مصطلحات قاموس أولاً لبدء الامتحان!', 'warn', 4200);
      return;
    }
    idx = 0;
    revealed = false;
    answers = [];
    sm2Applied = false;
    phase = 'run';
    startedAt = Date.now();
    qStartedAt = startedAt;
    totalSec = durationMin * 60;
    secLeft = totalSec;
    stopTimer();
    if (totalSec > 0) {
      timerId = setInterval(() => {
        secLeft--;
        const clk = body.querySelector('#v6SimClock');
        if (clk) {
          clk.textContent = fmtClock(secLeft);
          clk.classList.toggle('is-urgent', secLeft <= 60);
        }
        if (secLeft <= 0) finishExam(true);
      }, 1000);
    }
    render();
  }

  function gradeCurrent(status) {
    if (phase !== 'run' || !queue[idx]) return;
    const qSec = Math.max(1, Math.round((Date.now() - qStartedAt) / 1000));
    answers.push({ item: queue[idx], status, sec: qSec });
    idx++;
    revealed = false;
    qStartedAt = Date.now();
    if (idx >= queue.length) finishExam(false);
    else render();
  }

  function render() {
    if (phase === 'setup') {
      const pool = buildPool(selectedSub, includeGlossary);
      const subs = a.state.subjects.slice().sort((x, y) => x.createdAt - y.createdAt);
      const hist = loadExamHist().slice(0, 3);
      body.innerHTML = `
        <p class="today-sub">اختبر نفسك تحت ضغط وقت حقيقي بدون تلميحات، واحصل في النهاية على درجتك وقائمة نقاط الضعف لإعادة مراجعتها فوراً.</p>
        <div class="v6-sim-grid">
          <label class="field"><span class="lbl">المجموعة / المادة</span>
            <select class="input" id="v6SimSubSel">
              <option value="all" ${selectedSub === 'all' ? 'selected' : ''}>كل المواد (${buildPool('all', includeGlossary).length} سؤال)</option>
              ${subs.map(s => `<option value="${esc(s.id)}" ${selectedSub === s.id ? 'selected' : ''}>${esc((s.icon || '📘') + ' ' + s.name)} (${buildPool(s.id, includeGlossary).length})</option>`).join('')}
            </select>
          </label>
          <div class="field"><span class="lbl">عدد الأسئلة (المتاح: <span class="mono">${pool.length}</span>)</span>
            <div class="v6-chip-row">
              ${[10, 15, 20, 25, 0].map(n => `<button type="button" class="btn btn-sm ${desiredCount === n ? 'btn-accent' : ''}" data-sc="${n}">${n === 0 ? 'الكل' : n}</button>`).join('')}
            </div>
          </div>
          <div class="field"><span class="lbl">مدة الامتحان</span>
            <div class="v6-chip-row">
              ${[5, 10, 15, 20, 30, 0].map(tm => `<button type="button" class="btn btn-sm ${durationMin === tm ? 'btn-yellow' : ''}" data-st="${tm}">${tm === 0 ? 'مفتوح' : tm + ' د'}</button>`).join('')}
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:.5rem;font-size:.85rem;font-weight:800;cursor:pointer">
            <input type="checkbox" id="v6SimGlossCb" ${includeGlossary ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent)">
            <span>تضمين مصطلحات القاموس ضمن أسئلة الاختبار</span>
          </label>
        </div>
        ${hist.length ? `
          <div class="v6-hist-box">
            <div style="font-size:.8rem;font-weight:900;color:var(--muted);margin-bottom:.35rem">آخر محاولاتك:</div>
            <div class="v6-hist-row">
              ${hist.map(h => `<span class="v5-chip"><b>${esc(h.grade)}</b> (${h.pct}%) • ${esc(h.subjectName)}</span>`).join('')}
            </div>
          </div>` : ''}
        <div class="modal-foot">
          <button type="button" class="btn btn-lg btn-mint grow" id="v6SimStartBtn" ${pool.length ? '' : 'disabled'}>${ic('play')} ابدأ الامتحان الآن (${desiredCount === 0 ? pool.length : Math.min(desiredCount, pool.length)} سؤال)</button>
          <button type="button" class="btn btn-lg" data-close>إغلاق</button>
        </div>`;
      a.refreshIcons();
      const sel = body.querySelector('#v6SimSubSel');
      if (sel) sel.addEventListener('change', () => { selectedSub = sel.value; render(); });
      const gcb = body.querySelector('#v6SimGlossCb');
      if (gcb) gcb.addEventListener('change', () => { includeGlossary = gcb.checked; render(); });
      const sb = body.querySelector('#v6SimStartBtn');
      if (sb) sb.addEventListener('click', () => startRun());
      return;
    }

    if (phase === 'run') {
      const item = queue[idx];
      const sub = a.state.subjects.find(s => s.id === item.subjectId);
      const pct = Math.round((idx / Math.max(1, queue.length)) * 100);
      let imgUrl = '';
      if (item.imageBlob) {
        imgUrl = imgUrls.get(item.id) || URL.createObjectURL(item.imageBlob);
        imgUrls.set(item.id, imgUrl);
      }
      const r = item.tapeRect || { x: 0.2, y: 0.4, w: 0.4, h: 0.15 };
      body.innerHTML = `
        <div class="v6-sim-top">
          <div style="display:flex;align-items:center;gap:.45rem;flex-wrap:wrap">
            <span class="v5-chip mono">سؤال ${String(idx + 1).padStart(2, '0')} / ${String(queue.length).padStart(2, '0')}</span>
            ${sub ? `<span class="v5-chip">${esc((sub.icon || '📘') + ' ' + sub.name)}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:.45rem">
            ${totalSec > 0 ? `<span class="v6-clock mono ${secLeft <= 60 ? 'is-urgent' : ''}" id="v6SimClock">${fmtClock(secLeft)}</span>` : '<span class="v5-chip mono">وقت مفتوح</span>'}
            <button type="button" class="btn btn-sm" id="v6SimFinishEarly">تسليم الآن</button>
          </div>
        </div>
        <div class="progress" style="margin:.2rem 0 .4rem"><i style="width:${pct}%"></i></div>
        <div class="fc-box v6-sim-card">
          ${item.kind === 'occlusion' && imgUrl ? `
            <div class="fc-occ-wrap">
              <img src="${imgUrl}" alt="سؤال إخفاء مرئي">
              <div class="fc-occ-mask ${revealed ? 'is-revealed' : ''}" style="left:${(r.x * 100).toFixed(2)}%;top:${(r.y * 100).toFixed(2)}%;width:${(r.w * 100).toFixed(2)}%;height:${(r.h * 100).toFixed(2)}%">${revealed ? '' : '؟'}</div>
            </div>
          ` : `
            <div class="fc-q" dir="auto">${esc(item.front)}</div>
            ${imgUrl ? `<div class="fc-occ-wrap"><img src="${imgUrl}" alt="صورة السؤال"></div>` : ''}
            ${revealed ? `<div class="fc-a" dir="auto">${esc(item.back || '—')}</div>` : '<div class="today-sub">استحضر الإجابة في ذهنك ثم اضغط «اكشف الإجابة» لتقييم نفسك بصدق</div>'}
          `}
        </div>
        ${!revealed ? `
          <div style="display:flex;gap:.5rem;flex-wrap:wrap">
            <button type="button" class="btn btn-lg btn-accent grow" data-sr="reveal">${ic('eye')} اكشف الإجابة <span class="v5-chip mono" style="font-size:.7rem">SPACE</span></button>
            <button type="button" class="btn btn-lg" data-sr="skip">تخطي</button>
          </div>
        ` : `
          <div class="v6-sim-grade-row">
            <button type="button" class="btn btn-lg btn-mint grow" data-sr="correct">${ic('check-circle-2')} إجابتي صحيحة [1]</button>
            <button type="button" class="btn btn-lg btn-coral grow" data-sr="wrong">${ic('x')} أخطأت / غير متأكد [2]</button>
          </div>
        `}`;
      a.refreshIcons();
      const fe = body.querySelector('#v6SimFinishEarly');
      if (fe) fe.addEventListener('click', () => finishExam(false));
      return;
    }

    // phase === 'result'
    const correct = answers.filter(x => x.status === 'correct').length;
    const weak = answers.filter(x => x.status !== 'correct');
    const pct = answers.length ? Math.round((correct / answers.length) * 100) : 0;
    const grade = calcGrade(pct);
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const avgSec = answers.length ? Math.round(elapsedSec / answers.length) : 0;
    const hasSm2Cards = answers.some(x => x.item.source === 'card');

    body.innerHTML = `
      <div class="v6-res-hero">
        <div class="v6-grade-stamp ${grade.cls} mono">${grade.letter}</div>
        <div style="flex:1;min-width:190px">
          <div style="font-size:1.35rem;font-weight:900">نتيجتك: <span class="mono">${pct}%</span> (${correct} / ${answers.length})</div>
          <p class="today-sub" style="margin:.2rem 0 .45rem">${esc(grade.msg)}</p>
          <div style="display:flex;gap:.45rem;flex-wrap:wrap">
            <span class="v5-chip mono">الزمن: ${fmtClock(elapsedSec)}</span>
            <span class="v5-chip mono">المعدل: ${avgSec} ث/سؤال</span>
            <span class="v5-chip ${weak.length ? 'is-coral' : 'is-mint'}">نقاط الضعف: ${weak.length}</span>
          </div>
        </div>
      </div>
      ${weak.length ? `
        <div class="v6-weak-box">
          <div style="font-size:.9rem;font-weight:900;margin-bottom:.45rem">📌 قائمة نقاط الضعف للمراجعة الفورية (${weak.length}):</div>
          <div class="v6-weak-list">
            ${weak.map(w => {
              const sub = a.state.subjects.find(s => s.id === w.item.subjectId);
              return `<div class="v6-weak-row">
                <div style="min-width:0;flex:1">
                  <div style="font-weight:900;font-size:.88rem" dir="auto">${esc(w.item.front)}</div>
                  ${w.item.back ? `<div style="font-size:.8rem;font-weight:700;color:var(--muted)" dir="auto">الإجابة: ${esc(w.item.back)}</div>` : ''}
                  ${sub ? `<span style="font-size:.74rem;font-weight:800;color:var(--muted)">${esc((sub.icon || '📘') + ' ' + sub.name)}</span>` : ''}
                </div>
                ${w.item.lectureId ? `<button type="button" class="btn btn-sm" data-sres="jump" data-lid="${esc(w.item.lectureId)}" data-pg="${w.item.pageNum || 1}">${ic('book-open')} ص ${w.item.pageNum || 1}</button>` : ''}
              </div>`;
            }).join('')}
          </div>
        </div>` : `
        <div class="v6-empty" style="background:var(--surface-read)"><strong>🎉 ممتاز! لا توجد أي نقاط ضعف في هذا الاختبار!</strong></div>`}
      <div class="modal-foot" style="flex-wrap:wrap">
        ${weak.length ? `<button type="button" class="btn btn-coral grow" data-sres="retry-weak">${ic('flame')} إعادة اختبار نقاط الضعف فقط (${weak.length})</button>` : ''}
        ${hasSm2Cards && !sm2Applied ? `<button type="button" class="btn btn-yellow grow" data-sres="apply-sm2">${ic('brain')} تحديث جدولة SM-2 بالنتيجة</button>` : ''}
        <button type="button" class="btn btn-accent" data-sres="again">${ic('rotate-ccw')} اختبار جديد</button>
        <button type="button" class="btn" data-close>إغلاق</button>
      </div>`;
    a.refreshIcons();
  }

  body.addEventListener('click', async e => {
    const sc = e.target.closest('[data-sc]');
    if (sc) { desiredCount = parseInt(sc.dataset.sc, 10) || 0; render(); return; }
    const st = e.target.closest('[data-st]');
    if (st) { durationMin = parseInt(st.dataset.st, 10) || 0; render(); return; }
    const sr = e.target.closest('[data-sr]');
    if (sr) {
      const act = sr.dataset.sr;
      if (act === 'reveal') { revealed = true; render(); }
      else if (act === 'correct' || act === 'wrong' || act === 'skip') gradeCurrent(act);
      return;
    }
    const resBtn = e.target.closest('[data-sres]');
    if (!resBtn) return;
    const act = resBtn.dataset.sres;
    if (act === 'retry-weak') {
      const weakItems = answers.filter(x => x.status !== 'correct').map(x => x.item);
      startRun(shuffleArr(weakItems));
    } else if (act === 'again') {
      phase = 'setup';
      render();
    } else if (act === 'jump') {
      a.closeModal();
      if (a.viewLecture) a.viewLecture(resBtn.dataset.lid, { gotoPage: parseInt(resBtn.dataset.pg, 10) || 1 });
    } else if (act === 'apply-sm2') {
      let updated = 0;
      for (const ans of answers) {
        if (ans.item.source === 'card' && ans.item.card) {
          await eng.reviewCard(ans.item.card.id, ans.status === 'correct' ? 3 : 1);
          updated++;
        }
      }
      sm2Applied = true;
      a.state.cardsCache = await eng.getAllCards();
      a.renderAll();
      render();
      a.toast(`تم تحديث جدولة SM-2 لـ ${updated} بطاقة حسب أدائك ✔`, 'success', 3200);
    }
  });

  render();
}

/* =====================================================================
   Feature #9 (الجزء الثاني) — زر «لدي 5 دقائق فقط» (5-Minute Micro-Sprint)
   ===================================================================== */
function openFiveMinSprintModal() {
  const a = app();
  const eng = se();
  if (!a || !eng) return;

  let secLeft = 5 * 60;
  let running = true;
  let timerId = null;
  let cardIdx = 0;
  let revealed = false;
  let ratedCount = 0;
  const imgUrls = new Map();

  // اختيار أهم 5 بطاقات (المستحقة أولاً، ثم الأقل إتقاناً)
  const now = Date.now();
  const allCards = (a.state.cardsCache || []).slice();
  const sprintCards = allCards.sort((x, y) => {
    const xd = (!x.nextReviewAt || x.nextReviewAt <= now) ? 0 : 1;
    const yd = (!y.nextReviewAt || y.nextReviewAt <= now) ? 0 : 1;
    return (xd - yd) || ((x.nextReviewAt || 0) - (y.nextReviewAt || 0));
  }).slice(0, 5);

  // اختيار أهم محاضرة غير مقروءة (مهمة للفاينل > صعبة > آخر ما فتحته)
  const topUnread = a.state.lectures.filter(l => !l.read).sort((x, y) => {
    const pw = getLectureWeight(y) - getLectureWeight(x);
    if (Math.abs(pw) > 0.05) return pw;
    return (Number(y.lastOpenedAt) || 0) - (Number(x.lastOpenedAt) || 0);
  })[0] || null;

  // حتى 4 مصطلحات سريعة من القاموس
  const quickGloss = shuffleArr(getGlossary()).slice(0, 4);
  const revealedGloss = new Set();

  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }
  function cleanup() {
    stopTimer();
    imgUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    imgUrls.clear();
  }

  const m = a.openModal({
    cls: 'modal-sim',
    onClose: cleanup,
    html: `
      <div class="modal-head" style="background:var(--yellow)">${ic('zap')}<h2>جلسة سريعة — لدي 5 دقائق فقط!</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body" id="v6SprintBody"></div>`
  });
  const body = m.querySelector('#v6SprintBody');

  function startTick() {
    stopTimer();
    running = true;
    timerId = setInterval(() => {
      secLeft--;
      const clk = body.querySelector('#v6SprintClock');
      if (clk) clk.textContent = fmtClock(secLeft);
      if (secLeft <= 0) {
        stopTimer();
        running = false;
        if (a.addStudyMinutes) a.addStudyMinutes('__general__', 5);
        if (eng.playCalmChime) eng.playCalmChime('complete');
        if (eng.notifyTimerComplete) eng.notifyTimerComplete('أنجزت سبرنت الـ 5 دقائق! ⚡', `أتممت مراجعة ${ratedCount} بطاقة سريعة.`);
        a.toast('أحسنت! أنجزت جلسة الـ 5 دقائق وتمت إضافتها لسجلك ⚡✔', 'success', 4500);
        render();
      }
    }, 1000);
  }

  function render() {
    const card = sprintCards[cardIdx] || null;
    let cardSection = '';
    if (card) {
      let imgUrl = '';
      if (card.imageBlob) {
        imgUrl = imgUrls.get(card.id) || URL.createObjectURL(card.imageBlob);
        imgUrls.set(card.id, imgUrl);
      }
      const occ = card.kind === 'occlusion' && card.tapeRect && imgUrl;
      const r = card.tapeRect || { x: 0.2, y: 0.4, w: 0.4, h: 0.15 };
      cardSection = `
        <div class="v6-sprint-sec">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.45rem">
            <strong>1) مراجعة خاطفة (${cardIdx + 1}/${sprintCards.length})</strong>
            <span class="v5-chip is-accent">أهم البطاقات الآن</span>
          </div>
          <div class="fc-box" style="padding:.85rem">
            ${occ ? `
              <div class="fc-occ-wrap"><img src="${imgUrl}" alt="بطاقة إخفاء"><div class="fc-occ-mask ${revealed ? 'is-revealed' : ''}" style="left:${(r.x * 100).toFixed(2)}%;top:${(r.y * 100).toFixed(2)}%;width:${(r.w * 100).toFixed(2)}%;height:${(r.h * 100).toFixed(2)}%">${revealed ? '' : '؟'}</div></div>
            ` : `
              <div class="fc-q" style="font-size:1.05rem" dir="auto">${esc(card.front)}</div>
              ${revealed ? `<div class="fc-a" style="font-size:.95rem" dir="auto">${esc(card.back || '—')}</div>` : ''}
            `}
          </div>
          ${!revealed
            ? `<button type="button" class="btn btn-accent btn-block" style="margin-top:.55rem" data-sp="reveal">${ic('eye')} اكشف الإجابة</button>`
            : `<div style="display:flex;gap:.45rem;margin-top:.55rem">
                <button type="button" class="btn btn-coral grow" data-sp="rate" data-q="1">أعده</button>
                <button type="button" class="btn btn-mint grow" data-sp="rate" data-q="3">تذكرته ✔</button>
                <button type="button" class="btn btn-yellow grow" data-sp="rate" data-q="4">سهل جداً</button>
              </div>`}
        </div>`;
    } else if (sprintCards.length) {
      cardSection = `<div class="v6-sprint-sec" style="background:var(--surface-read)"><strong>🎉 أنهيت الـ ${sprintCards.length} بطاقات السريعة بنجاح!</strong></div>`;
    }

    const subOfTop = topUnread ? a.state.subjects.find(s => s.id === topUnread.subjectId) : null;
    const lecSection = topUnread ? `
      <div class="v6-sprint-sec">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:.5rem;flex-wrap:wrap">
          <div>
            <div style="font-size:.78rem;font-weight:900;color:var(--muted)">2) أهم محاضرة تصفّحها الآن:</div>
            <div style="font-weight:900;font-size:.98rem;margin-top:.15rem">${esc(topUnread.name)} ${lecturePriorityBadgesHtml(topUnread)}</div>
            <div style="font-size:.78rem;color:var(--muted);font-weight:700">${esc(subOfTop ? (subOfTop.icon || '📘') + ' ' + subOfTop.name : '')} • ص ${topUnread.lastPage || 1}</div>
          </div>
          <button type="button" class="btn btn-sm btn-accent" data-sp="open-lec" data-lid="${esc(topUnread.id)}">${ic('book-open')} افتح الآن</button>
        </div>
      </div>` : '';

    const glossSection = quickGloss.length ? `
      <div class="v6-sprint-sec">
        <div style="font-size:.82rem;font-weight:900;margin-bottom:.4rem">3) مصطلحات خاطفة (اضغط لكشف المعنى):</div>
        <div class="v6-sprint-gloss">
          ${quickGloss.map(g => {
            const rev = revealedGloss.has(g.id);
            return `<button type="button" class="v6-sg-pill ${rev ? 'is-rev' : ''}" data-sp="gloss" data-gid="${esc(g.id)}">
              <b dir="auto">${esc(g.term)}</b>
              <span>${rev ? esc(g.meaning) : 'اضغط للكشف…'}</span>
            </button>`;
          }).join('')}
        </div>
      </div>` : '';

    body.innerHTML = `
      <div class="v6-sprint-head">
        <span class="v6-clock mono" id="v6SprintClock">${fmtClock(secLeft)}</span>
        <div style="display:flex;gap:.4rem">
          <button type="button" class="btn btn-sm ${running ? 'btn-coral' : 'btn-mint'}" data-sp="toggle">${ic(running ? 'pause' : 'play')} ${running ? 'إيقاف' : 'متابعة'}</button>
          <button type="button" class="btn btn-sm" data-sp="reset">${ic('rotate-ccw')} 5:00</button>
        </div>
      </div>
      ${cardSection}
      ${lecSection}
      ${glossSection}
      ${!cardSection && !lecSection && !glossSection ? '<div class="v6-empty"><strong>أضف محاضرات أو بطاقات لبدء سبرنت الـ 5 دقائق!</strong></div>' : ''}`;
    a.refreshIcons();
  }

  body.addEventListener('click', async e => {
    const b = e.target.closest('[data-sp]');
    if (!b) return;
    const act = b.dataset.sp;
    if (act === 'toggle') {
      if (running) { stopTimer(); running = false; render(); }
      else { startTick(); render(); }
    } else if (act === 'reset') {
      secLeft = 5 * 60;
      startTick();
      render();
    } else if (act === 'reveal') {
      revealed = true;
      render();
    } else if (act === 'rate') {
      const card = sprintCards[cardIdx];
      if (card) {
        await eng.reviewCard(card.id, parseInt(b.dataset.q, 10) || 3);
        ratedCount++;
        a.state.cardsCache = await eng.getAllCards();
      }
      cardIdx++;
      revealed = false;
      render();
    } else if (act === 'open-lec') {
      const lid = b.dataset.lid;
      a.closeModal();
      if (a.viewLecture) a.viewLecture(lid);
    } else if (act === 'gloss') {
      const gid = b.dataset.gid;
      if (revealedGloss.has(gid)) revealedGloss.delete(gid);
      else revealedGloss.add(gid);
      render();
    }
  });

  startTick();
  render();
}

/* =====================================================================
   Feature #6 — أدوات PDF أوفلاين (صور الكاميرا إلى PDF + دمج + تنظيم صفحات)
   ===================================================================== */
function imageFileToJpegBytes(file, rotationDeg = 0, enhanceScan = false) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const MAX_DIM = 1900;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, MAX_DIM / Math.max(w, h));
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
        const rot = ((rotationDeg % 360) + 360) % 360;
        const swap = rot === 90 || rot === 270;
        const cw = swap ? h : w;
        const ch = swap ? w : h;
        const cv = document.createElement('canvas');
        cv.width = cw;
        cv.height = ch;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, cw, ch);
        if (enhanceScan) {
          ctx.filter = 'contrast(1.32) brightness(1.07) saturate(0.85)';
        }
        ctx.translate(cw / 2, ch / 2);
        ctx.rotate((rot * Math.PI) / 180);
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        cv.toBlob(async blob => {
          URL.revokeObjectURL(url);
          if (!blob) return reject(new Error('فشل معالجة الصورة'));
          const buf = await blob.arrayBuffer();
          resolve({ bytes: new Uint8Array(buf), width: cw, height: ch });
        }, 'image/jpeg', 0.86);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذّر قراءة الصورة')); };
    img.src = url;
  });
}

function openPdfToolsModal(defaultSubjectId = '', defaultTab = 'images') {
  const a = app();
  if (!a || !a.state) return;
  const subs = a.state.subjects.slice().sort((x, y) => x.createdAt - y.createdAt);
  if (!subs.length) { a.toast('أضف مادة دراسية أولاً قبل استخدام أدوات PDF.', 'warn'); return; }

  let tab = defaultTab || 'images'; // images | merge | organize
  let targetSubId = defaultSubjectId && subs.some(s => s.id === defaultSubjectId) ? defaultSubjectId : subs[0].id;
  let busy = false;

  // حالة تبويب الصور -> PDF
  let imgItems = []; // { id, file, url, name, rot }
  let imgTitle = 'محاضرة مصوّرة';
  let imgTag = '';
  let imgChap = '';
  let imgPageMode = 'a4'; // a4 | auto
  let imgEnhance = true;

  // حالة تبويب الدمج
  let mergeQueue = []; // lecture ids in order
  let mergeTitle = 'محاضرات مدمجة';
  let mergeTag = 'مدمج';
  let mergeShowAll = false;

  // حالة تبويب تنظيم الصفحات
  let orgLecId = '';
  let orgPages = []; // { origIdx (0-based), rot (0/90/180/270), deleted: false }
  let orgLoading = false;

  function cleanupImgs() {
    imgItems.forEach(it => { try { URL.revokeObjectURL(it.url); } catch (e) {} });
    imgItems = [];
  }

  const m = a.openModal({
    cls: 'modal-pdftools',
    onClose: cleanupImgs,
    html: `
      <div class="modal-head" style="background:var(--accent)">${ic('files')}<h2>أدوات PDF أوفلاين (صور ⇄ PDF / دمج / تنظيم)</h2>
        <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${ic('x')}</button></div>
      <div class="modal-body" id="v6PdfBody"></div>`
  });
  const body = m.querySelector('#v6PdfBody');

  async function loadOrgLecture(lid) {
    orgLecId = lid;
    orgPages = [];
    if (!lid) { render(); return; }
    orgLoading = true;
    render();
    try {
      const PDFLib = await loadPdfLib();
      const blob = await a.dbGetFile(lid);
      if (!blob) throw new Error('ملف المحاضرة غير موجود محلياً');
      const buf = await blob.arrayBuffer();
      const doc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
      const n = doc.getPageCount();
      orgPages = Array.from({ length: n }, (_, i) => ({ origIdx: i, rot: 0, deleted: false }));
    } catch (err) {
      a.toast('تعذّر قراءة صفحات الـ PDF: ' + (err.message || err), 'error', 4200);
      orgLecId = '';
    } finally {
      orgLoading = false;
      render();
    }
  }

  function render() {
    const subOpts = subs.map(s => `<option value="${esc(s.id)}" ${s.id === targetSubId ? 'selected' : ''}>${esc((s.icon || '📘') + ' ' + s.name)}</option>`).join('');
    const tabsBar = `
      <div class="tabs" style="margin-bottom:.75rem" role="tablist">
        <button type="button" class="tab ${tab === 'images' ? 'on' : ''}" data-ptab="images">${ic('camera')} صور إلى PDF</button>
        <button type="button" class="tab ${tab === 'merge' ? 'on' : ''}" data-ptab="merge">${ic('layers')} دمج محاضرات</button>
        <button type="button" class="tab ${tab === 'organize' ? 'on' : ''}" data-ptab="organize">${ic('sliders-horizontal')} تنظيم صفحات</button>
      </div>`;

    let inner = '';
    if (tab === 'images') {
      inner = `
        <p class="today-sub">صوّر السبورة أو الملزمة الورقية أو اختر صوراً من معرضك لتحويلها إلى ملف PDF مرتّب داخل المادة — يعمل أوفلاين 100%.</p>
        <div class="v6-two-col">
          <label class="field"><span class="lbl">المادة المستهدفة</span><select class="input" id="v6PtSub">${subOpts}</select></label>
          <label class="field"><span class="lbl">اسم المحاضرة الناتجة</span><input class="input" id="v6ImgTitle" value="${esc(imgTitle)}" maxlength="140"></label>
        </div>
        <div class="v6-two-col">
          <label class="field"><span class="lbl">الوسم (اختياري)</span><input class="input" id="v6ImgTag" value="${esc(imgTag)}" placeholder="م1 / ملخص" maxlength="40"></label>
          <label class="field"><span class="lbl">حجم الصفحة</span>
            <select class="input" id="v6ImgSize">
              <option value="a4" ${imgPageMode === 'a4' ? 'selected' : ''}>A4 قياسي (مناسب للطباعة)</option>
              <option value="auto" ${imgPageMode === 'auto' ? 'selected' : ''}>تلقائي بأبعاد كل صورة</option>
            </select>
          </label>
        </div>
        <div style="display:flex;gap:.55rem;flex-wrap:wrap;align-items:center">
          <label class="btn btn-yellow" style="cursor:pointer">${ic('camera')} اختيار صور / كاميرا
            <input type="file" id="v6ImgPicker" accept="image/*" multiple hidden>
          </label>
          <label style="display:flex;align-items:center;gap:.45rem;font-size:.84rem;font-weight:800;cursor:pointer">
            <input type="checkbox" id="v6ImgEnh" ${imgEnhance ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--accent)">
            <span>تحسين المسح الضوئي (وضوح السبورة والورق)</span>
          </label>
        </div>
        ${imgItems.length ? `
          <div class="v6-img-list">
            ${imgItems.map((it, i) => `
              <div class="v6-img-item">
                <span class="mono v6-pg-num">${i + 1}</span>
                <img src="${it.url}" alt="" style="transform:rotate(${it.rot}deg)">
                <span class="v6-img-name">${esc(it.name)}${it.rot ? ` (${it.rot}°)` : ''}</span>
                <div style="display:flex;gap:.25rem">
                  <button type="button" class="btn btn-sm btn-icon" data-ia="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="أعلى" aria-label="أعلى">${ic('arrow-up')}</button>
                  <button type="button" class="btn btn-sm btn-icon" data-ia="dn" data-i="${i}" ${i === imgItems.length - 1 ? 'disabled' : ''} title="أسفل" aria-label="أسفل">${ic('arrow-down')}</button>
                  <button type="button" class="btn btn-sm btn-icon" data-ia="rot" data-i="${i}" title="تدوير 90°" aria-label="تدوير">${ic('rotate-cw')}</button>
                  <button type="button" class="btn btn-sm btn-icon btn-coral" data-ia="del" data-i="${i}" title="حذف" aria-label="حذف">${ic('x')}</button>
                </div>
              </div>`).join('')}
          </div>` : `<div class="v6-empty">اختر صورة واحدة أو أكثر للبدء بإنشاء ملف الـ PDF.</div>`}
        <div class="modal-foot">
          <button type="button" class="btn btn-lg btn-mint grow" id="v6BuildImgPdf" ${(!imgItems.length || busy) ? 'disabled' : ''}>${ic('file-plus')} ${busy ? 'جاري إنشاء الـ PDF…' : `إنشاء وحفظ PDF (${imgItems.length} صفحة)`}</button>
          <button type="button" class="btn btn-lg" data-close>إغلاق</button>
        </div>`;
    } else if (tab === 'merge') {
      const avail = a.state.lectures.filter(l => mergeShowAll || l.subjectId === targetSubId);
      const lecMap = new Map(a.state.lectures.map(l => [l.id, l]));
      mergeQueue = mergeQueue.filter(id => lecMap.has(id));
      inner = `
        <p class="today-sub">اختر محاضرتين أو أكثر لدمجها في ملف PDF واحد مرتّب (ممتاز لجمع سلايدات الامتحان في ملف واحد).</p>
        <div class="v6-two-col">
          <label class="field"><span class="lbl">المادة المستهدفة</span><select class="input" id="v6PtSub">${subOpts}</select></label>
          <label class="field"><span class="lbl">اسم الملف المدمج</span><input class="input" id="v6MergeTitle" value="${esc(mergeTitle)}" maxlength="140"></label>
        </div>
        <label style="display:flex;align-items:center;gap:.45rem;font-size:.82rem;font-weight:800;cursor:pointer">
          <input type="checkbox" id="v6MergeAllCb" ${mergeShowAll ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent)">
          <span>إظهار محاضرات كل المواد للاختيار منها</span>
        </label>
        <div class="v6-merge-cols">
          <div class="v6-merge-box">
            <div class="v6-box-hd">المحاضرات المتاحة (${avail.length})</div>
            <div class="v6-scroll-list">
              ${avail.length ? avail.map(l => {
                const picked = mergeQueue.includes(l.id);
                return `<button type="button" class="v6-pick-row ${picked ? 'is-on' : ''}" data-ma="toggle" data-lid="${esc(l.id)}">
                  <span>${picked ? '✔' : '+'}</span>
                  <span style="flex:1;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(l.name)}</span>
                  <span class="mono" style="font-size:.74rem;color:var(--muted)">${l.pages ? l.pages + ' ص' : ''}</span>
                </button>`;
              }).join('') : '<div class="today-sub" style="padding:.5rem">لا توجد محاضرات في هذه المادة.</div>'}
            </div>
          </div>
          <div class="v6-merge-box">
            <div class="v6-box-hd">ترتيب الدمج (${mergeQueue.length})</div>
            <div class="v6-scroll-list">
              ${mergeQueue.length ? mergeQueue.map((lid, i) => {
                const l = lecMap.get(lid);
                return `<div class="v6-q-row">
                  <span class="mono v6-pg-num">${i + 1}</span>
                  <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800;font-size:.84rem">${esc(l ? l.name : '')}</span>
                  <button type="button" class="btn btn-sm btn-icon" data-ma="up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>${ic('arrow-up')}</button>
                  <button type="button" class="btn btn-sm btn-icon" data-ma="dn" data-i="${i}" ${i === mergeQueue.length - 1 ? 'disabled' : ''}>${ic('arrow-down')}</button>
                  <button type="button" class="btn btn-sm btn-icon btn-coral" data-ma="rm" data-i="${i}">${ic('x')}</button>
                </div>`;
              }).join('') : '<div class="today-sub" style="padding:.5rem">اضغط على محاضرتين أو أكثر لإضافتهما للترتيب.</div>'}
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-lg btn-mint grow" id="v6RunMerge" ${(mergeQueue.length < 2 || busy) ? 'disabled' : ''}>${ic('layers')} ${busy ? 'جاري الدمج…' : `دمج وحفظ (${mergeQueue.length} ملفات)`}</button>
          <button type="button" class="btn btn-lg" data-close>إغلاق</button>
        </div>`;
    } else {
      const subLecs = a.state.lectures.filter(l => l.subjectId === targetSubId);
      const keptCount = orgPages.filter(p => !p.deleted).length;
      inner = `
        <p class="today-sub">احذف الصفحات الفارغة أو الزائدة، دوّر الصفحات المقلوبة، أو أعد ترتيب صفحات أي محاضرة PDF أوفلاين.</p>
        <div class="v6-two-col">
          <label class="field"><span class="lbl">المادة</span><select class="input" id="v6PtSub">${subOpts}</select></label>
          <label class="field"><span class="lbl">اختر المحاضرة</span>
            <select class="input" id="v6OrgLecSel">
              <option value="">— اختر محاضرة —</option>
              ${subLecs.map(l => `<option value="${esc(l.id)}" ${l.id === orgLecId ? 'selected' : ''}>${esc(l.name)}${l.pages ? ` (${l.pages} ص)` : ''}</option>`).join('')}
            </select>
          </label>
        </div>
        ${orgLoading ? '<div class="v6-empty">جاري قراءة صفحات الملف…</div>' :
          orgPages.length ? `
          <div class="v6-org-grid">
            ${orgPages.map((p, i) => `
              <div class="v6-org-card ${p.deleted ? 'is-del' : ''}">
                <div class="v6-org-top">
                  <span class="mono">ص ${p.origIdx + 1}</span>
                  ${p.rot ? `<span class="v5-chip is-accent mono">${p.rot}°</span>` : ''}
                </div>
                <div class="v6-org-acts">
                  <button type="button" class="btn btn-sm btn-icon" data-oa="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="تقديم">${ic('chevron-right')}</button>
                  <button type="button" class="btn btn-sm btn-icon" data-oa="dn" data-i="${i}" ${i === orgPages.length - 1 ? 'disabled' : ''} title="تأخير">${ic('chevron-left')}</button>
                  <button type="button" class="btn btn-sm btn-icon" data-oa="rot" data-i="${i}" title="تدوير 90°">${ic('rotate-cw')}</button>
                  <button type="button" class="btn btn-sm btn-icon ${p.deleted ? 'btn-mint' : 'btn-coral'}" data-oa="del" data-i="${i}" title="${p.deleted ? 'استعادة' : 'حذف الصفحة'}">${ic(p.deleted ? 'rotate-ccw' : 'trash-2')}</button>
                </div>
              </div>`).join('')}
          </div>` : '<div class="v6-empty">اختر محاضرة من القائمة أعلاه لاستعراض وتعديل صفحاتها.</div>'}
        <div class="modal-foot">
          <button type="button" class="btn btn-lg btn-mint grow" id="v6SaveOrgCopy" ${(!keptCount || busy) ? 'disabled' : ''}>${ic('file-plus')} ${busy ? 'جاري الحفظ…' : `حفظ كنسخة مرتّبة (${keptCount} ص)`}</button>
          <button type="button" class="btn btn-lg" data-close>إغلاق</button>
        </div>`;
    }

    body.innerHTML = tabsBar + inner;
    a.refreshIcons();

    const subSel = body.querySelector('#v6PtSub');
    if (subSel) subSel.addEventListener('change', () => { targetSubId = subSel.value; orgLecId = ''; orgPages = []; render(); });
    const titleInp = body.querySelector('#v6ImgTitle');
    if (titleInp) titleInp.addEventListener('input', () => { imgTitle = titleInp.value; });
    const tagInp = body.querySelector('#v6ImgTag');
    if (tagInp) tagInp.addEventListener('input', () => { imgTag = tagInp.value; });
    const szSel = body.querySelector('#v6ImgSize');
    if (szSel) szSel.addEventListener('change', () => { imgPageMode = szSel.value; });
    const enhCb = body.querySelector('#v6ImgEnh');
    if (enhCb) enhCb.addEventListener('change', () => { imgEnhance = enhCb.checked; });
    const picker = body.querySelector('#v6ImgPicker');
    if (picker) {
      picker.addEventListener('change', () => {
        const files = Array.from(picker.files || []).filter(f => f.type.startsWith('image/'));
        files.forEach(f => imgItems.push({ id: uid(), file: f, url: URL.createObjectURL(f), name: f.name, rot: 0 }));
        if (imgItems.length && imgTitle === 'محاضرة مصوّرة') {
          const base = files[0] ? files[0].name.replace(/\.[^.]+$/, '') : '';
          if (base) imgTitle = base.slice(0, 60);
        }
        render();
      });
    }
    const buildBtn = body.querySelector('#v6BuildImgPdf');
    if (buildBtn) buildBtn.addEventListener('click', runImagesToPdf);

    const mTitle = body.querySelector('#v6MergeTitle');
    if (mTitle) mTitle.addEventListener('input', () => { mergeTitle = mTitle.value; });
    const mAll = body.querySelector('#v6MergeAllCb');
    if (mAll) mAll.addEventListener('change', () => { mergeShowAll = mAll.checked; render(); });
    const mRun = body.querySelector('#v6RunMerge');
    if (mRun) mRun.addEventListener('click', runMergePdfs);

    const orgSel = body.querySelector('#v6OrgLecSel');
    if (orgSel) orgSel.addEventListener('change', () => loadOrgLecture(orgSel.value));
    const orgSave = body.querySelector('#v6SaveOrgCopy');
    if (orgSave) orgSave.addEventListener('click', runSaveOrganizedPdf);
  }

  async function saveNewGeneratedLecture(bytes, name, tag, chapter, pageCount) {
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const now = Date.now();
    const lec = {
      id: uid(),
      subjectId: targetSubId,
      name: (name || 'محاضرة جديدة').trim().slice(0, 140),
      tag: (tag || '').trim().slice(0, 40),
      chapter: (chapter || '').trim().slice(0, 40),
      originalName: `${(name || 'lecture').replace(/[\\/:*?"<>|]+/g, '_')}.pdf`,
      size: blob.size,
      type: 'application/pdf',
      pages: pageCount,
      lastPage: 1,
      read: false,
      annotations: {},
      bookmarks: [],
      createdAt: now,
      updatedAt: now,
      metaUpdatedAt: now
    };
    await a.dbPutLecture(lec, blob);
    a.state.lectures.push(lec);
    window.DriveSync && window.DriveSync.notifyChange();
    a.refreshEstimate && a.refreshEstimate();
    a.renderAll();
    return lec;
  }

  async function runImagesToPdf() {
    if (!imgItems.length || busy) return;
    busy = true;
    render();
    try {
      const PDFLib = await loadPdfLib();
      const doc = await PDFLib.PDFDocument.create();
      for (const it of imgItems) {
        const { bytes, width, height } = await imageFileToJpegBytes(it.file, it.rot, imgEnhance);
        const embedded = await doc.embedJpg(bytes);
        if (imgPageMode === 'a4') {
          const isLand = width > height * 1.15;
          const pw = isLand ? 841.89 : 595.28;
          const ph = isLand ? 595.28 : 841.89;
          const pad = 18;
          const scale = Math.min((pw - pad * 2) / width, (ph - pad * 2) / height);
          const dw = width * scale, dh = height * scale;
          const page = doc.addPage([pw, ph]);
          page.drawImage(embedded, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
        } else {
          const page = doc.addPage([width, height]);
          page.drawImage(embedded, { x: 0, y: 0, width, height });
        }
      }
      const pageCount = imgItems.length;
      const pdfBytes = await doc.save();
      const lec = await saveNewGeneratedLecture(pdfBytes, imgTitle, imgTag, imgChap, pageCount);
      a.closeModal();
      a.toast(`تم إنشاء «${lec.name}» (${pageCount} صفحة) وحفظه بالمادة 📷✔`, 'success', 4000);
    } catch (err) {
      a.toast('فشل إنشاء الـ PDF: ' + (err.message || err), 'error', 4500);
      busy = false;
      render();
    }
  }

  async function runMergePdfs() {
    if (mergeQueue.length < 2 || busy) return;
    busy = true;
    render();
    try {
      const PDFLib = await loadPdfLib();
      const outDoc = await PDFLib.PDFDocument.create();
      for (const lid of mergeQueue) {
        const blob = await a.dbGetFile(lid);
        if (!blob) continue;
        const srcDoc = await PDFLib.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
        const copied = await outDoc.copyPages(srcDoc, srcDoc.getPageIndices());
        copied.forEach(p => outDoc.addPage(p));
      }
      const totalPgs = outDoc.getPageCount();
      if (!totalPgs) throw new Error('لم يتم العثور على صفحات صالحة للدمج');
      const pdfBytes = await outDoc.save();
      const lec = await saveNewGeneratedLecture(pdfBytes, mergeTitle, mergeTag, '', totalPgs);
      a.closeModal();
      a.toast(`تم دمج ${mergeQueue.length} ملفات في «${lec.name}» (${totalPgs} صفحة) ✔`, 'success', 4200);
    } catch (err) {
      a.toast('فشل الدمج: ' + (err.message || err), 'error', 4500);
      busy = false;
      render();
    }
  }

  async function runSaveOrganizedPdf() {
    const kept = orgPages.filter(p => !p.deleted);
    if (!orgLecId || !kept.length || busy) return;
    busy = true;
    render();
    try {
      const PDFLib = await loadPdfLib();
      const orig = a.state.lectures.find(l => l.id === orgLecId);
      const blob = await a.dbGetFile(orgLecId);
      if (!blob) throw new Error('تعذّر قراءة ملف المحاضرة');
      const srcDoc = await PDFLib.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
      const outDoc = await PDFLib.PDFDocument.create();
      const copied = await outDoc.copyPages(srcDoc, kept.map(p => p.origIdx));
      copied.forEach((pg, i) => {
        if (kept[i].rot) {
          const cur = pg.getRotation().angle || 0;
          pg.setRotation(PDFLib.degrees((cur + kept[i].rot) % 360));
        }
        outDoc.addPage(pg);
      });
      const pdfBytes = await outDoc.save();
      const newName = (orig ? orig.name : 'محاضرة') + ' (مرتّبة)';
      const lec = await saveNewGeneratedLecture(pdfBytes, newName, orig ? orig.tag : '', orig ? orig.chapter : '', kept.length);
      a.closeModal();
      a.toast(`تم حفظ «${lec.name}» (${kept.length} صفحة) ✔`, 'success', 4000);
    } catch (err) {
      a.toast('فشل تنظيم الصفحات: ' + (err.message || err), 'error', 4500);
      busy = false;
      render();
    }
  }

  body.addEventListener('click', e => {
    const pt = e.target.closest('[data-ptab]');
    if (pt && !busy) { tab = pt.dataset.ptab; render(); return; }
    const ia = e.target.closest('[data-ia]');
    if (ia) {
      const i = parseInt(ia.dataset.i, 10);
      const act = ia.dataset.ia;
      if (act === 'up' && i > 0) [imgItems[i - 1], imgItems[i]] = [imgItems[i], imgItems[i - 1]];
      else if (act === 'dn' && i < imgItems.length - 1) [imgItems[i + 1], imgItems[i]] = [imgItems[i], imgItems[i + 1]];
      else if (act === 'rot') imgItems[i].rot = (imgItems[i].rot + 90) % 360;
      else if (act === 'del') { try { URL.revokeObjectURL(imgItems[i].url); } catch (er) {} imgItems.splice(i, 1); }
      render();
      return;
    }
    const ma = e.target.closest('[data-ma]');
    if (ma) {
      const act = ma.dataset.ma;
      if (act === 'toggle') {
        const lid = ma.dataset.lid;
        const pos = mergeQueue.indexOf(lid);
        if (pos >= 0) mergeQueue.splice(pos, 1);
        else mergeQueue.push(lid);
      } else {
        const i = parseInt(ma.dataset.i, 10);
        if (act === 'up' && i > 0) [mergeQueue[i - 1], mergeQueue[i]] = [mergeQueue[i], mergeQueue[i - 1]];
        else if (act === 'dn' && i < mergeQueue.length - 1) [mergeQueue[i + 1], mergeQueue[i]] = [mergeQueue[i], mergeQueue[i + 1]];
        else if (act === 'rm') mergeQueue.splice(i, 1);
      }
      render();
      return;
    }
    const oa = e.target.closest('[data-oa]');
    if (oa) {
      const i = parseInt(oa.dataset.i, 10);
      const act = oa.dataset.oa;
      if (act === 'up' && i > 0) [orgPages[i - 1], orgPages[i]] = [orgPages[i], orgPages[i - 1]];
      else if (act === 'dn' && i < orgPages.length - 1) [orgPages[i + 1], orgPages[i]] = [orgPages[i], orgPages[i + 1]];
      else if (act === 'rot') orgPages[i].rot = (orgPages[i].rot + 90) % 360;
      else if (act === 'del') orgPages[i].deleted = !orgPages[i].deleted;
      render();
    }
  });

  render();
}

window.V6Features = {
  DIFF_META,
  sanitizeDifficulty,
  getLectureWeight,
  lecturePriorityBadgesHtml,
  updateLectureFlags,
  toggleLectureImportant,
  cycleLectureDifficulty,
  // القاموس
  GLOSSARY_KEY,
  sanitizeGlossaryEntry,
  getGlossary,
  getSubjectGlossary,
  upsertGlossaryTerm,
  deleteGlossaryTerm,
  cleanupGlossaryForSubject,
  cleanupGlossaryForLecture,
  applySyncedGlossary,
  convertGlossaryTermsToCards,
  openAddGlossaryTermModal,
  openGlossaryModal,
  // محاكي الامتحان و 5 دقائق
  openExamSimulatorModal,
  openFiveMinSprintModal,
  // أدوات PDF أوفلاين
  loadPdfLib,
  openPdfToolsModal
};
})();
