/* =====================================================================
   Schedule & Study Notes Export Module — مكتبة المحاضرات V5/V6
   مستخرج من app.js لتنظيم الكود وسهولة الصيانة
   ===================================================================== */
(() => {
'use strict';

const core = window.__PDF_CORE__;
const {
  $, $$, COLORS, state,
  esc, ic, uid, normalize, safeColor, patternForColor,
  toast, openModal, closeModal, confirmDialog, getCurrentModal,
  subjectById, renderAll, renderMain, refreshIcons, saveBlobAs, friendlyError
} = core;
const sanitizeAnnotations = raw => (window.__PDF_VIEWER__ ? window.__PDF_VIEWER__.sanitizeAnnotations(raw) : (raw || {}));
const sanitizeBookmarks = (raw, max) => (window.__PDF_VIEWER__ ? window.__PDF_VIEWER__.sanitizeBookmarks(raw, max) : []);

/* =====================================================================
   صفحة الجدول الدراسي الإبداعي (Creative University Planner — v32)
   - 3 طرق عرض فنية متناسقة: أعمدة الأيام (Board) + الخط الزمني الحقيقي (Timeline) + عرض اليوم
   - رسومات SVG أصلية، فواصل الاستراحة التلقائية، مؤشر الوقت الحالي المتحرك
   - تصدير بوستر PNG عالي الدقة (2400px) + مشاركة رابط فوري + ربط مباشر بالمحاضرات
   ===================================================================== */
const SCH_KEY = 'pdf-schedule-v1';
const SCH_DAYS_ORDER = [6, 0, 1, 2, 3, 4, 5]; // السبت -> الجمعة
const SCH_DAY_NAMES = {
  6: { full: 'السبت', short: 'سبت', accent: '#FF90E8' },
  0: { full: 'الأحد', short: 'أحد', accent: '#FF6B6B' },
  1: { full: 'الاثنين', short: 'اثنين', accent: '#D4FF33' },
  2: { full: 'الثلاثاء', short: 'ثلاثاء', accent: '#34E8C0' },
  3: { full: 'الأربعاء', short: 'أربعاء', accent: '#3870FF' },
  4: { full: 'الخميس', short: 'خميس', accent: '#FF8A3D' },
  5: { full: 'الجمعة', short: 'جمعة', accent: '#C084FC' }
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
  <rect x="14" y="22" width="30" height="26" rx="4" fill="#FF90E8" stroke="#141414" stroke-width="3"/>
  <path d="M44 27 H50 C54 27, 54 41, 50 41 H44" stroke="#141414" stroke-width="3" fill="none"/>
  <rect x="10" y="48" width="38" height="6" rx="2" fill="#34E8C0" stroke="#141414" stroke-width="3"/>
  <circle cx="29" cy="35" r="4" fill="#D4FF33" stroke="#141414" stroke-width="2"/>
</svg>`;

function buildSchHeroArtSvg(todayName) {
  return `<svg viewBox="0 0 185 155" fill="none" aria-hidden="true">
    <!-- نجوم وبريق هندسي -->
    <path d="M20 28 L23 35 L30 38 L23 41 L20 48 L17 41 L10 38 L17 35 Z" fill="#FF90E8" stroke="#141414" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="164" cy="24" r="6" fill="#34E8C0" stroke="#141414" stroke-width="2.4"/>
    <rect x="14" y="106" width="13" height="13" rx="2" transform="rotate(-14 14 106)" fill="#C084FC" stroke="#141414" stroke-width="2.4"/>
    <!-- بطاقة التقويم الرئيسية -->
    <rect x="44" y="26" width="110" height="104" rx="4" fill="#141414" transform="translate(5 5)"/>
    <rect x="44" y="26" width="110" height="104" rx="4" fill="#FFFFFF" stroke="#141414" stroke-width="3.2"/>
    <rect x="44" y="26" width="110" height="30" rx="3" fill="#3870FF" stroke="#141414" stroke-width="3.2"/>
    <!-- حلقات التقويم -->
    <rect x="64" y="16" width="10" height="18" rx="3" fill="#D4FF33" stroke="#141414" stroke-width="2.6"/>
    <rect x="122" y="16" width="10" height="18" rx="3" fill="#D4FF33" stroke="#141414" stroke-width="2.6"/>
    <!-- اسم اليوم داخل التقويم -->
    <text x="99" y="47" text-anchor="middle" fill="#FFFFFF" font-family="Cairo,sans-serif" font-weight="900" font-size="14">${esc(todayName)}</text>
    <!-- كتل المحاضرات الملونة داخل التقويم -->
    <rect x="55" y="66" width="42" height="16" rx="2" fill="#34E8C0" stroke="#141414" stroke-width="2.2"/>
    <rect x="103" y="66" width="40" height="16" rx="2" fill="#D4FF33" stroke="#141414" stroke-width="2.2"/>
    <rect x="55" y="88" width="58" height="16" rx="2" fill="#FF90E8" stroke="#141414" stroke-width="2.2"/>
    <rect x="119" y="88" width="24" height="16" rx="2" fill="#C084FC" stroke="#141414" stroke-width="2.2"/>
    <rect x="55" y="110" width="88" height="11" rx="2" fill="#EAE5DC" stroke="#141414" stroke-width="2"/>
    <!-- ساعة صغيرة عائمة بزاوية التقويم -->
    <circle cx="42" cy="118" r="24" fill="#D4FF33" stroke="#141414" stroke-width="3"/>
    <circle cx="42" cy="118" r="18" fill="#F2F0EC" stroke="#141414" stroke-width="2"/>
    <path d="M42 118 V107 M42 118 L50 122" stroke="#141414" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="42" cy="118" r="2.6" fill="#FF6B6B"/>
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
    body{font-family:'Cairo','Segoe UI',Tahoma,sans-serif;direction:rtl;max-width:840px;margin:0 auto;padding:24px;background:#F2F0EC;color:#141414;line-height:1.7}
    header{border:3px solid #141414;border-radius:6px;background:#FF90E8;padding:16px 20px;margin-bottom:22px;box-shadow:5px 5px 0 #141414}
    h1{margin:0 0 6px;font-size:22px;font-weight:900}
    .sum{font-size:13px;font-weight:800}
    section{background:#FFFFFF;border:2px solid #141414;border-radius:6px;box-shadow:4px 4px 0 #141414;padding:14px 18px;margin-bottom:16px;page-break-inside:avoid}
    h2{margin:0 0 8px;font-size:17px;border-bottom:2px dashed #141414;padding-bottom:6px;font-weight:900}
    .tag,.pg{display:inline-block;background:#34E8C0;border:1.5px solid #141414;border-radius:4px;padding:0 7px;font-size:12px;font-weight:800;margin-inline-start:6px}
    .pg{background:#D4FF33;margin-inline-start:0;margin-inline-end:6px;flex:none}
    .meta{font-size:13px;margin:6px 0}
    ul{list-style:none;padding:0;margin:10px 0 0;display:flex;flex-direction:column;gap:8px}
    li{display:flex;align-items:flex-start;gap:6px;background:#F8F7F4;border:1.5px solid #141414;border-radius:4px;padding:8px 10px}
    .tx{flex:1;overflow-wrap:anywhere}
    @media print{body{background:#fff;padding:0}header,section{box-shadow:none}}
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
    '#FF90E8': '#5D335B', '#D4FF33': '#4B5720', '#34E8C0': '#165249',
    '#3870FF': '#28427D', '#FF6B6B': '#6E2B3B', '#C084FC': '#4D3370', '#FF8A3D': '#693B22',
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

  const bg = dark ? '#262130' : '#F2F0EC';
  const surface = dark ? '#322C40' : '#FFFFFF';
  const surface2 = dark ? '#3F3750' : '#EAE5DC';
  const border = dark ? '#6C6284' : '#141414';
  const shadow = dark ? '#130F1A' : '#141414';
  const ink = dark ? '#F5F3FA' : '#141414';
  const muted = dark ? '#C2B9D4' : '#52525B';
  const heroBg = dark ? '#46314D' : '#FF90E8';

  // الخلفية مع النقاط الهندسية
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = dark ? 'rgba(245,243,250,0.09)' : 'rgba(20,20,20,0.10)';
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
    ctx.fillStyle = dark ? '#E2DCF0' : '#27272A';
    ctx.fillText(sch.subtitle, hx + hw - 44, hy + 128, hw - 520);
  }
  const totalHrs = Math.round((sch.items.reduce((a, it) => a + Math.max(0, timeToMin(it.end) - timeToMin(it.start)), 0) / 60) * 10) / 10;
  ctx.textAlign = 'left';
  ctx.font = '900 26px Cairo, Tahoma, sans-serif';
  ctx.fillStyle = dark ? '#CFF25C' : '#141414';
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
      if (document.hidden || getCurrentModal()) return;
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


const api = {
  SCH_KEY,
  defaultSchedule,
  sanitizeSchedule,
  loadScheduleFromStorage,
  saveSchedule,
  getTodayScheduleItems,
  homeScheduleStripHtml,
  scrollToScheduleDayCol,
  scheduleView,
  openScheduleClassForm,
  deleteScheduleClass,
  openScheduleSettingsModal,
  openScheduleShareModal,
  applyImportedSchedule,
  importScheduleFile,
  exportSchedulePng,
  openNotesExportModal,
  syncScheduleLiveTicker,
  handleScheduleShareInRoute
};
window.__PDF_SCHEDULE__ = api;
if (window.__PDF_APP__) {
  Object.assign(window.__PDF_APP__, {
    saveSchedule, sanitizeSchedule, defaultSchedule, SCH_KEY
  });
}
})();
