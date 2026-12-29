/* =====================================================================
   Backup & Restore Engine v3 (.zip Binary Archive + Legacy .json v1/v2)
   - يصدّر ويستورد نسخاً احتياطية بصيغة .zip ثنائية حقيقية (بدون تضخيم Base64 +33%)
   - ضغط DEFLATE لملف manifest.json وتخزين ثنائي مباشر لملفات PDF والصور والصوتيات
   - متوافق عكسياً 100% مع نسخ .json (الإصدارين v1 و v2) ومع ملفات الجدول الدراسي
   ===================================================================== */
(() => {
'use strict';

const core = () => window.__PDF_CORE__;
const te = new TextEncoder();
const td = new TextDecoder();

/* ---------------------------------------------------------------------
   محرك ZIP معياري (PKZIP / CRC-32 / STORE + DEFLATE) بدون مكتبات خارجية
   --------------------------------------------------------------------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d = new Date()) {
  const yr = Math.max(1980, d.getFullYear()) - 1980;
  const dosDate = ((yr & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  const dosTime = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  return { dosTime, dosDate };
}

async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const w = cs.writable.getWriter();
    w.write(bytes);
    w.close();
    const out = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(out);
  } catch (e) { return null; }
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('متصفحك لا يدعم فك ضغط ملفات ZIP المضغوطة (DecompressionStream).');
  }
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(bytes);
  w.close();
  const out = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(out);
}

/**
 * يبني ملف .zip حقيقي من قائمة إدخالات { name, bytes, compress? }
 * يستخدم أجزاء Blob مستقلة لتفادي استهلاك الذاكرة العالي على الموبايل.
 */
async function buildZipBlob(entries) {
  const parts = [];
  const cdParts = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime();

  for (const ent of entries) {
    const nameBytes = te.encode(String(ent.name || 'file'));
    const raw = ent.bytes instanceof Uint8Array ? ent.bytes : new Uint8Array(ent.bytes);
    const crc = crc32(raw);
    let method = 0;
    let payload = raw;
    if (ent.compress && raw.length > 128) {
      const comp = await deflateRaw(raw);
      if (comp && comp.length < raw.length) {
        method = 8;
        payload = comp;
      }
    }

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);          // version needed (2.0)
    lv.setUint16(6, 0x0800, true);      // UTF-8 filename flag
    lv.setUint16(8, method, true);      // 0 = STORE, 8 = DEFLATE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);          // version made by
    cv.setUint16(6, 20, true);          // version needed
    cv.setUint16(8, 0x0800, true);      // UTF-8 flag
    cv.setUint16(10, method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    parts.push(lfh, payload);
    cdParts.push(cdh);
    offset += lfh.length + payload.length;
  }

  let cdSize = 0;
  for (const c of cdParts) cdSize += c.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...parts, ...cdParts, eocd], { type: 'application/zip' });
}

/**
 * يقرأ فهرس ملف .zip ويستخرج الإدخالات عند الطلب (يدعم STORE و DEFLATE)
 */
async function readZipEntries(blob) {
  const buf = await blob.arrayBuffer();
  const u8 = new Uint8Array(buf);
  const view = new DataView(buf);
  if (u8.length < 22) throw new Error('ملف ZIP غير مكتمل أو تالف.');

  // البحث عن سجل End of Central Directory من نهاية الملف
  const minPos = Math.max(0, u8.length - 65557);
  let eocdPos = -1;
  for (let i = u8.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocdPos = i; break; }
  }
  if (eocdPos < 0) throw new Error('هذا الملف ليس أرشيف ZIP صالحاً.');

  const totalEntries = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  if (cdOffset + cdSize > u8.length) throw new Error('فهرس ملف ZIP تالف.');

  const map = new Map();
  let pos = cdOffset;
  for (let i = 0; i < totalEntries && pos + 46 <= cdOffset + cdSize; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commLen = view.getUint16(pos + 32, true);
    const lfhOffset = view.getUint32(pos + 42, true);
    const name = td.decode(u8.subarray(pos + 46, pos + 46 + nameLen));
    map.set(name, { name, method, compSize, uncompSize, lfhOffset });
    pos += 46 + nameLen + extraLen + commLen;
  }

  async function getBytes(name) {
    const info = map.get(name);
    if (!info) return null;
    const off = info.lfhOffset;
    if (off + 30 > u8.length || view.getUint32(off, true) !== 0x04034b50) return null;
    const fnLen = view.getUint16(off + 26, true);
    const exLen = view.getUint16(off + 28, true);
    const dataStart = off + 30 + fnLen + exLen;
    const dataEnd = dataStart + info.compSize;
    if (dataEnd > u8.length) return null;
    const slice = u8.subarray(dataStart, dataEnd);
    if (info.method === 0) return slice;
    if (info.method === 8) return await inflateRaw(slice);
    throw new Error(`طريقة ضغط غير مدعومة داخل ZIP (${info.method}).`);
  }

  async function getBlob(name, mimeType) {
    const bytes = await getBytes(name);
    if (!bytes) return null;
    return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  }

  async function getText(name) {
    const bytes = await getBytes(name);
    if (!bytes) return null;
    return td.decode(bytes);
  }

  return { map, getBytes, getBlob, getText };
}

function extFromMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4') || m.includes('m4a')) return 'm4a';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  return 'webm';
}

function blobToDataURL(b) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

function dataURLToBlob(d, fallbackType = 'application/pdf') {
  const comma = d.indexOf(',');
  const header = comma >= 0 ? d.slice(0, comma) : '';
  const m = header.match(/^data:([^;,]+)/i);
  const mime = (m && m[1]) ? m[1] : fallbackType;
  const bin = atob(comma >= 0 ? d.slice(comma + 1) : d);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime });
}

async function isZipFile(file) {
  if (!file) return false;
  try {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05)) return true;
  } catch (e) {}
  return /\.zip$/i.test(file.name || '');
}

/* ---------------------------------------------------------------------
   تصدير نسخة احتياطية كاملة أو مادة واحدة بصيغة .zip ثنائية خفيفة (v3)
   --------------------------------------------------------------------- */
async function exportBackup(subjectId) {
  const c = core();
  if (!c || !c.requireDB()) return;
  const state = c.state;
  if (state.busy) { c.toast('هناك عملية جارية، انتظر حتى تنتهي.', 'warn'); return; }
  const subj = subjectId ? c.subjectById(subjectId) : null;
  if (subjectId && !subj) return;
  const subjects = subj ? [subj] : state.subjects.slice();
  const lecs = (subj ? state.lectures.filter(x => x.subjectId === subj.id) : state.lectures).slice();
  if (!subjects.length && !lecs.length) { c.toast('لا توجد بيانات لتصديرها بعد.', 'info'); return; }

  state.busy = true;
  const prog = c.progressModal(subj ? 'جاري ضغط ملف المادة (.zip)' : 'جاري تجهيز النسخة الاحتياطية (.zip)');
  try {
    const se = window.StudyEngine;
    const subIdSet = new Set(subjects.map(s => s.id));
    const lecIdSet = new Set(lecs.map(l => l.id));

    const allCards = (se && se.getAllCards) ? await se.getAllCards() : [];
    const expCards = allCards.filter(card => card && ((!subj) || subIdSet.has(card.subjectId) || lecIdSet.has(card.lectureId)));
    const allNbs = (se && se.getAllNotebooks) ? await se.getAllNotebooks() : [];
    const expNbs = allNbs.filter(n => n && lecIdSet.has(n.lectureId) && ((n.markdown && n.markdown.trim()) || (n.snapshots && n.snapshots.length)));
    const allVoices = (se && se.getAllVoiceNotes) ? await se.getAllVoiceNotes() : [];
    const expVoices = allVoices.filter(v => v && lecIdSet.has(v.lectureId));

    const allSrs = c.getSrsBundle();
    const expSrs = {};
    for (const [lid, map] of Object.entries(allSrs || {})) {
      if (!subj || lecIdSet.has(lid)) expSrs[lid] = map;
    }
    const allPlans = (se && se.getExamPlansBundle) ? se.getExamPlansBundle() : {};
    const expPlans = {};
    for (const [sid, p] of Object.entries(allPlans || {})) {
      if (!subj || subIdSet.has(sid)) expPlans[sid] = p;
    }
    const expGloss = (window.V6Features && window.V6Features.getGlossary)
      ? window.V6Features.getGlossary().filter(g => !subj || subIdSet.has(g.subjectId))
      : [];

    const totalWork = Math.max(1, lecs.length + expCards.length + expNbs.length + expVoices.length + 1);
    let doneWork = 0;

    const zipEntries = [];
    const manifestLectures = [];
    let n = 0, skipped = 0;

    for (let i = 0; i < lecs.length; i++) {
      const l = lecs[i];
      prog.update(doneWork++, totalWork, 'حزم محاضرة: ' + l.name);
      let blob = await c.dbGetFile(l.id);
      if (!blob && l.driveFileId && window.DriveSync && navigator.onLine) {
        blob = await window.DriveSync.ensureFile(l.id);
      }
      if (!blob) { skipped++; continue; }
      const filePath = `lectures/${l.id}.pdf`;
      zipEntries.push({ name: filePath, bytes: new Uint8Array(await blob.arrayBuffer()), compress: false });
      const cleanLec = { ...l, filePath };
      delete cleanLec.data;
      delete cleanLec.driveFileId;
      manifestLectures.push(cleanLec);
      n++;
      await c.sleep(0);
    }

    const manifestCards = [];
    for (let i = 0; i < expCards.length; i++) {
      const card = expCards[i];
      prog.update(doneWork++, totalWork, 'حزم بطاقات المراجعة…');
      const cleanCard = { ...card };
      const imgBlob = cleanCard.imageBlob;
      delete cleanCard.imageBlob;
      delete cleanCard.driveImageId;
      if (imgBlob instanceof Blob) {
        const ext = extFromMime(imgBlob.type || 'image/jpeg') === 'webm' ? 'jpg' : extFromMime(imgBlob.type);
        const imagePath = `media/fc_${card.id}.${ext}`;
        zipEntries.push({ name: imagePath, bytes: new Uint8Array(await imgBlob.arrayBuffer()), compress: false });
        cleanCard.imagePath = imagePath;
        cleanCard.imageMime = imgBlob.type || 'image/jpeg';
      }
      manifestCards.push(cleanCard);
      if (i % 5 === 0) await c.sleep(0);
    }

    const manifestNbs = [];
    for (let i = 0; i < expNbs.length; i++) {
      const nb = expNbs[i];
      prog.update(doneWork++, totalWork, 'حزم دفاتر الملاحظات…');
      const snapsOut = [];
      for (const sn of (nb.snapshots || [])) {
        if (!sn || !sn.id) continue;
        const sObj = { id: sn.id, pageNum: sn.pageNum || 1, caption: sn.caption || '', createdAt: sn.createdAt || Date.now() };
        if (sn.blob instanceof Blob) {
          const dataPath = `media/snap_${sn.id}.jpg`;
          zipEntries.push({ name: dataPath, bytes: new Uint8Array(await sn.blob.arrayBuffer()), compress: false });
          sObj.dataPath = dataPath;
          sObj.mimeType = sn.blob.type || 'image/jpeg';
        }
        snapsOut.push(sObj);
      }
      manifestNbs.push({ lectureId: nb.lectureId, markdown: nb.markdown || '', snapshots: snapsOut, updatedAt: nb.updatedAt || Date.now() });
      await c.sleep(0);
    }

    const manifestVoices = [];
    for (let i = 0; i < expVoices.length; i++) {
      const v = expVoices[i];
      prog.update(doneWork++, totalWork, 'حزم الملاحظات الصوتية…');
      if (!(v.blob instanceof Blob)) continue;
      const mime = v.mimeType || v.blob.type || 'audio/webm';
      const filePath = `media/vc_${v.id}.${extFromMime(mime)}`;
      zipEntries.push({ name: filePath, bytes: new Uint8Array(await v.blob.arrayBuffer()), compress: false });
      manifestVoices.push({
        id: v.id, lectureId: v.lectureId, pageNum: v.pageNum || 1,
        title: v.title || 'ملاحظة صوتية', durationSec: v.durationSec || 1,
        mimeType: mime, createdAt: v.createdAt || Date.now(),
        updatedAt: v.updatedAt || v.createdAt || Date.now(), filePath
      });
      await c.sleep(0);
    }

    const manifest = {
      app: 'pdf-controller',
      version: 3,
      format: 'zip',
      scope: subj ? 'subject' : 'all',
      exportedAt: new Date().toISOString(),
      subjects,
      lectures: manifestLectures,
      flashcards: manifestCards,
      notebooks: manifestNbs,
      voiceNotes: manifestVoices
    };
    if (!subj) {
      manifest.schedule = state.schedule;
      manifest.studyStats = c.getStudyBundle();
    }
    if (Object.keys(expSrs).length) manifest.srs = expSrs;
    if (Object.keys(expPlans).length) manifest.examPlans = expPlans;
    if (expGloss.length) manifest.glossary = expGloss;

    prog.update(doneWork++, totalWork, 'ضغط الفهرس وتجهيز الأرشيف (.zip)…');
    zipEntries.unshift({ name: 'manifest.json', bytes: te.encode(JSON.stringify(manifest)), compress: true });

    const out = await buildZipBlob(zipEntries);
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const fname = subj
      ? `subject-${subj.name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40)}-${stamp}.zip`
      : `pdf-library-backup-${stamp}.zip`;
    c.saveBlobAs(out, fname);

    const extraSummary = [
      manifestCards.length ? `${manifestCards.length} بطاقة` : '',
      manifestNbs.length ? `${manifestNbs.length} دفتر` : '',
      manifestVoices.length ? `${manifestVoices.length} صوت` : '',
      expGloss.length ? `${expGloss.length} مصطلح` : ''
    ].filter(Boolean).join('، ');
    const extraTxt = extraSummary ? ` + (${extraSummary})` : '';
    c.toast(
      (subj
        ? `تم تصدير مادة «${subj.name}» (.zip) مع ${n} محاضرة${extraTxt} (${c.formatSize(out.size)}).`
        : `تم تصدير النسخة الاحتياطية (.zip): ${subjects.length} مادة و${n} محاضرة${extraTxt} (${c.formatSize(out.size)}).`) +
      (skipped ? ` تعذّر تصدير ${skipped} ملف.` : ''),
      skipped ? 'warn' : 'success', 8500
    );
  } catch (e) {
    c.toast('فشل التصدير: ' + c.friendlyError(e), 'error', 9000);
  } finally {
    state.busy = false;
    c.closeModal();
  }
}

/* ---------------------------------------------------------------------
   استيراد النسخة الاحتياطية — يدعم .zip (v3) و .json (v1 / v2 / الجدول)
   --------------------------------------------------------------------- */
async function importBackup(file) {
  const c = core();
  if (!c || !c.requireDB()) return;
  const state = c.state;
  if (state.busy) { c.toast('هناك عملية جارية، انتظر حتى تنتهي.', 'warn'); return; }
  const zipMode = await isZipFile(file);
  if (!zipMode && !/\.json$/i.test(file.name) && file.type !== 'application/json') {
    c.toast('اختر ملف نسخة احتياطية بصيغة ZIP أو JSON فقط.', 'error');
    return;
  }
  const ok = await c.confirmDialog({
    title: zipMode ? 'استيراد نسخة احتياطية (.zip)' : 'استيراد نسخة احتياطية (.json)',
    icon: 'archive', danger: false, confirmText: 'ابدأ الاستيراد',
    message: 'يدعم هذا الاستيراد النسخة الكاملة أو ملف مادة مشارَك (بما فيها الأقسام، الصعوبة، القاموس، البطاقات، الدفاتر، والصوتيات). سيتم الدمج مع بياناتك الحالية ولن يُحذف أي شيء آخر.'
  });
  if (!ok) return;

  state.busy = true;
  const prog = c.progressModal(zipMode ? 'جاري فك واستيراد أرشيف .zip' : 'جاري استيراد النسخة الاحتياطية');
  try {
    let zip = null;
    let data = null;
    if (zipMode) {
      zip = await readZipEntries(file);
      const mTxt = await zip.getText('manifest.json');
      if (!mTxt) throw new Error('أرشيف ZIP لا يحتوي على ملف manifest.json الخاص بالتطبيق.');
      try { data = JSON.parse(mTxt); } catch (e) { throw new Error('ملف الفهرس داخل الـ ZIP تالف.'); }
    } else {
      let text;
      try { text = await file.text(); } catch (e) { throw new Error('تعذّر قراءة الملف (قد يكون كبيراً جداً).'); }
      try { data = JSON.parse(text); } catch (e) { throw new Error('الملف ليس JSON صالحاً أو أنه تالف.'); }
      text = null;
      if (data && data.app === 'pdf-controller-schedule' && data.schedule) {
        state.busy = false; c.closeModal();
        if (window.__PDF_SCHEDULE__) window.__PDF_SCHEDULE__.applyImportedSchedule(data.schedule, 'ملف جدول');
        return;
      }
    }

    if (!data || data.app !== 'pdf-controller' || !Array.isArray(data.subjects) || !Array.isArray(data.lectures)) {
      throw new Error('هذا الملف ليس نسخة احتياطية من هذا التطبيق.');
    }

    const se = window.StudyEngine;
    const importNow = Date.now();
    const subs = data.subjects
      .filter(s => s && typeof s.id === 'string' && typeof s.name === 'string' && s.name.trim())
      .map(s => {
        const rec = {
          id: s.id,
          name: s.name.trim().slice(0, 60),
          color: c.safeColor(s.color),
          icon: typeof s.icon === 'string' ? Array.from(s.icon).slice(0, 3).join('') : '',
          createdAt: Number(s.createdAt) || importNow,
          updatedAt: importNow
        };
        const ed = c.validExamDate(s.examDate);
        if (ed) rec.examDate = ed;
        if (typeof s.semester === 'string' && s.semester.trim()) rec.semester = s.semester.trim().slice(0, 40);
        return rec;
      });

    const subIds = new Set(subs.map(s => s.id).concat(state.subjects.map(s => s.id)));
    if (subs.length) await c.dbPutSubjects(subs);

    const lecs = data.lectures;
    const inCards = Array.isArray(data.flashcards) ? data.flashcards : [];
    const inNbs = Array.isArray(data.notebooks) ? data.notebooks : [];
    const inVoices = Array.isArray(data.voiceNotes) ? data.voiceNotes : [];
    const totalWork = Math.max(1, lecs.length + inCards.length + inNbs.length + inVoices.length);
    let doneWork = 0;

    let imported = 0, failed = 0;
    const importedLecIds = new Set(state.lectures.map(x => x.id));
    for (let i = 0; i < lecs.length; i++) {
      const l = lecs[i];
      prog.update(doneWork++, totalWork, 'استيراد محاضرة: ' + (l && l.name ? l.name : ''));
      if (!l || typeof l.id !== 'string' || !subIds.has(l.subjectId)) { failed++; continue; }
      try {
        let blob = null;
        if (zip && typeof l.filePath === 'string') {
          blob = await zip.getBlob(l.filePath, 'application/pdf');
        } else if (typeof l.data === 'string') {
          blob = dataURLToBlob(l.data, 'application/pdf');
        }
        if (!blob || !(await c.looksLikePdf(blob))) { failed++; continue; }
        const cleanAnn = c.sanitizeAnnotations ? c.sanitizeAnnotations(l.annotations) : {};
        const cleanBm = c.sanitizeBookmarks ? c.sanitizeBookmarks(l.bookmarks, Math.max(0, Math.floor(Number(l.pages)) || 0) || 20000) : [];
        const meta = {
          id: l.id, subjectId: l.subjectId,
          name: String(l.name || 'محاضرة').slice(0, 120),
          tag: String(l.tag || '').slice(0, 30),
          originalName: String(l.originalName || ''),
          size: blob.size, type: 'application/pdf',
          createdAt: Number(l.createdAt) || importNow,
          updatedAt: importNow, metaUpdatedAt: importNow,
          read: !!l.read,
          lastPage: Math.max(1, Math.floor(Number(l.lastPage)) || 1),
          pages: Math.max(0, Math.floor(Number(l.pages)) || 0)
        };
        if (typeof l.chapter === 'string' && l.chapter.trim()) meta.chapter = l.chapter.trim().slice(0, 40);
        if (l.difficulty === 'easy' || l.difficulty === 'medium' || l.difficulty === 'hard') meta.difficulty = l.difficulty;
        if (l.important) meta.important = true;
        if (l.lastOpenedAt) meta.lastOpenedAt = Math.max(0, Number(l.lastOpenedAt) || 0);
        if (Object.keys(cleanAnn).length) { meta.annotations = cleanAnn; meta.annotationsUpdatedAt = importNow; }
        if (cleanBm.length) { meta.bookmarks = cleanBm; meta.bookmarksUpdatedAt = importNow; }
        const rot = ((Math.round((Number(l.rotation) || 0) / 90) * 90) % 360 + 360) % 360;
        if (rot) meta.rotation = rot;
        await c.dbPutLecture(meta, blob);
        importedLecIds.add(meta.id);
        imported++;
      } catch (e) {
        failed++;
        if (e && e.name === 'QuotaExceededError') { c.toast('المساحة ممتلئة، توقف الاستيراد.', 'error', 8000); break; }
      }
      if (i % 3 === 0) await c.sleep(0);
    }

    // استيراد بطاقات المراجعة
    let fcImported = 0;
    if (se && se.putCardRecord && inCards.length) {
      for (let i = 0; i < inCards.length; i++) {
        const card = inCards[i];
        prog.update(doneWork++, totalWork, 'استيراد بطاقات المراجعة…');
        if (!card || typeof card.id !== 'string') continue;
        if (card.subjectId && !subIds.has(card.subjectId)) continue;
        try {
          const rec = {
            id: card.id.slice(0, 120),
            kind: card.kind === 'occlusion' ? 'occlusion' : 'qa',
            subjectId: String(card.subjectId || '').slice(0, 80),
            lectureId: String(card.lectureId || '').slice(0, 80),
            pageNum: Math.max(0, parseInt(card.pageNum, 10) || 0),
            front: String(card.front || '').slice(0, 600),
            back: String(card.back || '').slice(0, 1200),
            ease: Math.max(1.3, Math.min(3.5, Number(card.ease) || 2.5)),
            interval: Math.max(0, Number(card.interval) || 0),
            reps: Math.max(0, Math.floor(Number(card.reps) || 0)),
            lapses: Math.max(0, Math.floor(Number(card.lapses) || 0)),
            lastAt: Math.max(0, Number(card.lastAt) || 0),
            nextReviewAt: Math.max(0, Number(card.nextReviewAt) || 0),
            createdAt: Number(card.createdAt) || importNow,
            updatedAt: importNow
          };
          if (card.tapeId) rec.tapeId = String(card.tapeId).slice(0, 80);
          if (card.tapeRect && typeof card.tapeRect === 'object') rec.tapeRect = card.tapeRect;
          if (zip && typeof card.imagePath === 'string') {
            const imgB = await zip.getBlob(card.imagePath, card.imageMime || 'image/jpeg');
            if (imgB) rec.imageBlob = imgB;
          } else if (typeof card.imageData === 'string' && card.imageData.startsWith('data:')) {
            rec.imageBlob = dataURLToBlob(card.imageData, 'image/jpeg');
          }
          await se.putCardRecord(rec);
          fcImported++;
        } catch (e) {}
        if (i % 5 === 0) await c.sleep(0);
      }
    }

    // استيراد دفاتر المحاضرات واللقطات
    let nbImported = 0;
    if (se && se.putNotebookRecord && inNbs.length) {
      for (let i = 0; i < inNbs.length; i++) {
        const nb = inNbs[i];
        prog.update(doneWork++, totalWork, 'استيراد دفاتر الملاحظات…');
        if (!nb || typeof nb.lectureId !== 'string' || !importedLecIds.has(nb.lectureId)) continue;
        try {
          const existing = await se.getNotebook(nb.lectureId);
          const snapMap = new Map(((existing && existing.snapshots) || []).map(s => [s.id, s]));
          for (const sn of (Array.isArray(nb.snapshots) ? nb.snapshots : [])) {
            if (!sn || !sn.id) continue;
            const sRec = {
              id: String(sn.id).slice(0, 80),
              pageNum: Math.max(1, parseInt(sn.pageNum, 10) || 1),
              caption: String(sn.caption || '').slice(0, 140),
              createdAt: Number(sn.createdAt) || importNow
            };
            if (zip && typeof sn.dataPath === 'string') {
              const sb = await zip.getBlob(sn.dataPath, sn.mimeType || 'image/jpeg');
              if (sb) sRec.blob = sb;
            } else if (typeof sn.data === 'string' && sn.data.startsWith('data:')) {
              sRec.blob = dataURLToBlob(sn.data, 'image/jpeg');
            }
            snapMap.set(sRec.id, sRec);
          }
          const md = String(nb.markdown || '').trim() ? String(nb.markdown).slice(0, 60000) : ((existing && existing.markdown) || '');
          await se.putNotebookRecord({
            lectureId: nb.lectureId,
            markdown: md,
            snapshots: Array.from(snapMap.values()).slice(0, 40),
            updatedAt: importNow
          });
          nbImported++;
        } catch (e) {}
        await c.sleep(0);
      }
    }

    // استيراد الملاحظات الصوتية
    let vcImported = 0;
    if (se && se.putVoiceNoteRecord && inVoices.length) {
      for (let i = 0; i < inVoices.length; i++) {
        const v = inVoices[i];
        prog.update(doneWork++, totalWork, 'استيراد الملاحظات الصوتية…');
        if (!v || typeof v.id !== 'string' || !importedLecIds.has(v.lectureId)) continue;
        try {
          let blob = null;
          if (zip && typeof v.filePath === 'string') {
            blob = await zip.getBlob(v.filePath, v.mimeType || 'audio/webm');
          } else if (typeof v.data === 'string' && v.data.startsWith('data:')) {
            blob = dataURLToBlob(v.data, v.mimeType || 'audio/webm');
          }
          if (!blob) continue;
          await se.putVoiceNoteRecord({
            id: v.id.slice(0, 80),
            lectureId: v.lectureId,
            pageNum: Math.max(1, parseInt(v.pageNum, 10) || 1),
            title: String(v.title || 'ملاحظة صوتية').slice(0, 80),
            durationSec: Math.max(1, Math.round(Number(v.durationSec) || 1)),
            mimeType: blob.type || v.mimeType || 'audio/webm',
            blob,
            createdAt: Number(v.createdAt) || importNow,
            updatedAt: importNow
          });
          vcImported++;
        } catch (e) {}
        await c.sleep(0);
      }
    }

    // دمج شرائط الحفظ وإحصائيات الدراسة وخطط الامتحان والقاموس والجدول
    if (data.srs && typeof data.srs === 'object') {
      const curSrs = c.getSrsBundle();
      for (const [lid, map] of Object.entries(data.srs)) {
        if (!importedLecIds.has(lid) || !map || typeof map !== 'object') continue;
        const dst = Object.assign({}, curSrs[lid] || {});
        for (const [tid, rec] of Object.entries(map)) {
          if (!rec || typeof rec !== 'object') continue;
          if (!dst[tid] || (Number(rec.lastAt) || 0) >= (Number(dst[tid].lastAt) || 0)) dst[tid] = rec;
        }
        curSrs[lid] = dst;
      }
      c.applySyncedSrsBundle(curSrs);
    }
    if (data.studyStats && typeof data.studyStats === 'object') {
      const curSt = c.getStudyBundle();
      for (const [k, v] of Object.entries(data.studyStats.bySubject || {})) curSt.bySubject[k] = Math.max(Number(curSt.bySubject[k]) || 0, Number(v) || 0);
      for (const [k, v] of Object.entries(data.studyStats.byDay || {})) curSt.byDay[k] = Math.max(Number(curSt.byDay[k]) || 0, Number(v) || 0);
      c.applySyncedStudyBundle(curSt);
    }
    if (se && se.getExamPlansBundle && se.applySyncedExamPlansBundle && data.examPlans && typeof data.examPlans === 'object') {
      const curPlans = se.getExamPlansBundle();
      for (const [sid, p] of Object.entries(data.examPlans)) {
        if (!subIds.has(sid) || !p || !Array.isArray(p.tasks)) continue;
        curPlans[sid] = { ...p, subjectId: sid, updatedAt: importNow };
      }
      se.applySyncedExamPlansBundle(curPlans);
    }
    let glossImported = 0;
    if (window.V6Features && Array.isArray(data.glossary) && data.glossary.length) {
      for (const g of data.glossary) {
        if (g && g.subjectId && subIds.has(g.subjectId)) {
          if (window.V6Features.upsertGlossaryTerm({ ...g, updatedAt: importNow }, true)) glossImported++;
        }
      }
    }
    if (data.schedule && typeof data.schedule === 'object' && Array.isArray(data.schedule.items) && data.schedule.items.length && window.__PDF_SCHEDULE__) {
      const schMod = window.__PDF_SCHEDULE__;
      const incoming = schMod.sanitizeSchedule(data.schedule);
      const curItems = (state.schedule && Array.isArray(state.schedule.items)) ? state.schedule.items : [];
      const mergedMap = new Map(curItems.map(x => [x.id, x]));
      incoming.items.forEach(x => mergedMap.set(x.id, { ...x, updatedAt: importNow }));
      const nextSch = {
        ...state.schedule,
        title: curItems.length ? state.schedule.title : incoming.title,
        subtitle: state.schedule.subtitle || incoming.subtitle,
        days: Array.from(new Set([...(state.schedule.days || []), ...incoming.days])),
        items: Array.from(mergedMap.values()),
        updatedAt: importNow
      };
      schMod.saveSchedule(nextSch, true, true);
    }

    await c.loadAll();
    if (subs.length === 1 && (!data.scope || data.scope === 'subject')) {
      location.hash = '#/subject/' + encodeURIComponent(subs[0].id);
    }
    c.renderAll();
    c.refreshEstimate();
    window.DriveSync && window.DriveSync.notifyChange();
    const extraSum = [
      fcImported ? `${fcImported} بطاقة` : '',
      nbImported ? `${nbImported} دفتر` : '',
      vcImported ? `${vcImported} صوت` : '',
      glossImported ? `${glossImported} مصطلح` : ''
    ].filter(Boolean).join('، ');
    const extraTxt = extraSum ? ` + (${extraSum})` : '';
    c.toast(`تم استيراد ${subs.length} مادة و${imported} محاضرة${extraTxt}${failed ? ` (تعذّر استيراد ${failed})` : ''}.`, failed ? 'warn' : 'success', 7500);
  } catch (e) {
    c.toast('فشل الاستيراد: ' + c.friendlyError(e), 'error', 9000);
  } finally {
    state.busy = false;
    c.closeModal();
  }
}

window.__PDF_BACKUP__ = {
  buildZipBlob,
  readZipEntries,
  blobToDataURL,
  dataURLToBlob,
  exportBackup,
  importBackup
};
})();
