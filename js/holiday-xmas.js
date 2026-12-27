/* =====================================================================
   ثيم أعياد الميلاد والكرسمس — Winter Wonderland + Interactive Snowman + Mobile 60fps Edition (v27)
   - وحدة مستقلة بالكامل (Plug & Play) مفعّلة بالكامل افتراضياً بدون أزرار إضافية
   - تفاصيل مخصّصة ومختلفة لكل صفحة وواجهة (الرئيسية، المادة، البحث،
     القائمة الجانبية، عارض PDF، ورقة الملاحظات، الحالات الفارغة، والنوافذ)
   - للإزالة النهائية بعد انتهاء الأعياد:
       1) احذف سطر <script src="./js/holiday-xmas.js" defer></script> من index.html
       2) احذف js/holiday-xmas.js وحدّث CACHE_VERSION في sw.js
   ===================================================================== */
(() => {
  'use strict';

  const HOLIDAY_ENABLED = true;
  if (!HOLIDAY_ENABLED) return;

  /* ---- دورة حياة الثيم ----
     • يعمل للجميع (بدون زر إيقاف) من 10 ديسمبر حتى نهاية 1 يناير 2027 + مهلة يومين (2 و3 يناير).
     • بعد انتهاء المهلة (منتصف ليل 4 يناير 2027): كل من يفتح التطبيق تظهر له رسالة وداع
       جميلة مرة واحدة، ثم يُغلق الثيم نهائياً عنده ولا يعود أبداً. */
  const LS_XMAS_ENDED = 'pdf-xmas-ended-v1';
  const THEME_END = new Date(2027, 0, 4, 0, 0, 0).getTime();
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function isHolidaySeason() {
    const now = new Date();
    const m = now.getMonth(); // 0=Jan, 11=Dec
    const d = now.getDate();
    return (m === 11 && d >= 10) || (m === 0 && d <= 3);
  }

  if (lsGet(LS_XMAS_ENDED) === '1') return; // انتهى الثيم نهائياً عند هذا المستخدم

  if (Date.now() >= THEME_END) {
    // مرحلة الوداع: لا زينة، فقط رسالة واحدة ثم إنهاء دائم
    showFarewellWhenReady();
    return;
  }

  if (!isHolidaySeason()) return;

  function showFarewellWhenReady() {
    let tries = 0;
    const attempt = () => {
      const app = window.__PDF_APP__;
      const busy = !app || document.body.classList.contains('viewer-open') ||
        document.querySelector('#modalRoot .overlay') || document.querySelector('#view .loading');
      if (busy) {
        if (++tries > 400) return; // ~10 دقائق ثم نتوقف (ستظهر في الزيارة القادمة)
        setTimeout(attempt, 1500);
        return;
      }
      lsSet(LS_XMAS_ENDED, '1'); // مرة واحدة فقط لكل شخص
      const m = app.openModal({
        cls: 'modal-sm',
        html: `
          <div class="modal-head" style="background:var(--yellow)">
            <span aria-hidden="true" style="font-size:1.4rem">🎄</span><h2>شكراً لأنك كنت معنا ✨</h2>
            <button type="button" class="btn btn-sm btn-icon" data-close aria-label="إغلاق">${app.ic('x')}</button>
          </div>
          <div class="modal-body">
            <p style="font-weight:800;line-height:1.9;text-align:center">
              انتهى موسم الأعياد وانتهت معه زينة الكرسمس ورأس السنة ❄️<br>
              نتمنى أن تكون قد استمتعت بأجوائها، وأن يكون عامك الجديد مليئاً بالتوفيق والتفوّق الدراسي 🌟<br>
              <b>سنة سعيدة، ونراك في كل موسم دراسي قادم 📚💛</b>
            </p>
            <div class="modal-foot">
              <button type="button" class="btn btn-lg btn-mint grow" data-close autofocus>🚀 تابع دراستك</button>
            </div>
          </div>`
      });
      return m;
    };
    if (document.readyState === 'complete') setTimeout(attempt, 800);
    else window.addEventListener('load', () => setTimeout(attempt, 800), { once: true });
  }

  const root = document.documentElement;
  const reducedMotionMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const prefersReduced = () => !!(reducedMotionMQ && reducedMotionMQ.matches);
  const isSnowOn = () => !prefersReduced();

  /* -------------------------------------------------------------------
     1) التنسيقات الكاملة (Light & Deep Jewel Dark Mode)
     ------------------------------------------------------------------- */
  const CSS = `
/* ===== متغيرات موسم الأعياد ===== */
html.xmas-on{
  --xm-red:#C81E3A;
  --xm-red-2:#E11D48;
  --xm-pine:#126046;
  --xm-pine-2:#0E4F3A;
  --xm-gold:#D99B16;
  --xm-gold-2:#FBBF24;
  --xm-ice:#38BDF8;
  --xm-snow:#FFFFFF;
  --xm-frost:rgba(255,255,255,.82);
  --xm-glow:rgba(217,155,22,.32);
}
html.xmas-on[data-theme="dark"]{
  --xm-red:#9F1239;
  --xm-red-2:#BE123C;
  --xm-pine:#0E5947;
  --xm-pine-2:#0B4135;
  --xm-gold:#FBBF24;
  --xm-gold-2:#FDE68A;
  --xm-ice:#7DD3FC;
  --xm-snow:#E2E8F0;
  --xm-frost:rgba(226,232,240,.22);
  --xm-glow:rgba(251,191,36,.28);
}

/* شفق قطبي خفيف جداً بالوضع الداكن فقط */
#xmas-aurora{
  position:fixed;top:0;left:0;right:0;height:240px;pointer-events:none;z-index:0;
  opacity:0;transition:opacity .45s ease;
  background:
    radial-gradient(60% 90% at 22% 0%, rgba(16,185,129,.18), transparent 72%),
    radial-gradient(55% 85% at 78% 0%, rgba(251,191,36,.13), transparent 72%),
    radial-gradient(45% 75% at 50% 0%, rgba(56,189,248,.12), transparent 70%);
  filter:blur(18px);
}
html.xmas-on[data-theme="dark"] #xmas-aurora{
  opacity:1;
  animation:xmAurora 16s ease-in-out infinite alternate;
}
@keyframes xmAurora{
  0%{transform:translateX(-2%) scaleY(1);opacity:.78}
  50%{transform:translateX(2%) scaleY(1.08);opacity:1}
  100%{transform:translateX(-1%) scaleY(.96);opacity:.84}
}

/* طبقة الثلج ثلاثية العمق */
#xmas-snow-canvas{
  position:fixed;inset:0;width:100vw;height:100vh;
  pointer-events:none;z-index:25;opacity:1;transition:opacity .35s ease;
}
html:not(.xmas-on) #xmas-snow-canvas,
body.viewer-open #xmas-snow-canvas{
  opacity:0;
}

/* =====================================================================
   أ) الشريط العلوي (Topbar): حبل أضواء العيد الزجاجي + بريق البحث
   ===================================================================== */
html.xmas-on .topbar{position:sticky;top:0;overflow:visible}
.xmas-garland{
  position:absolute;left:0;right:0;bottom:-21px;height:22px;
  pointer-events:none;z-index:31;overflow:hidden;display:none;
}
html.xmas-on .xmas-garland{display:block}
.xmas-garland svg{width:100%;height:22px;display:block}
.xmas-bulb{transform-box:fill-box;transform-origin:center;animation:xmBulb var(--dur,4s) ease-in-out var(--del,0s) infinite}
@keyframes xmBulb{
  0%,100%{opacity:.54;filter:drop-shadow(0 0 1px currentColor)}
  50%{opacity:1;filter:drop-shadow(0 0 6px currentColor)}
}
html.xmas-on .topbar .search input:focus{
  box-shadow:5px 5px 0 var(--shadow),0 0 0 3px var(--xm-glow);
}

/* =====================================================================
   ب) شريط V5 الصناعي + الشريط العلوي: قبعة سانتا على الشعار + أجراس العيد + شريط Candy Cane
   ===================================================================== */
.logo,.v5-rail-brand{position:relative;overflow:visible}
.xmas-hat{
  position:absolute;top:-16px;inset-inline-end:-12px;width:34px;height:30px;
  pointer-events:none;z-index:4;display:none;
  transform:rotate(12deg);transform-origin:bottom center;
  animation:xmHatSway 5.5s ease-in-out infinite;
  filter:drop-shadow(1.5px 1.5px 0 rgba(0,0,0,.5));
}
.v5-rail-brand .xmas-hat{
  top:-13px;inset-inline-end:-10px;width:30px;height:26px;
}
.v5-rail-brand .xmas-hat svg{width:30px;height:26px}
html.xmas-on .xmas-hat{display:block}
@keyframes xmHatSway{
  0%,100%{transform:rotate(10deg)}
  50%{transform:rotate(17deg)}
}
.xmas-bells{
  display:none;width:26px;height:26px;flex:none;pointer-events:none;
  transform-origin:top center;
}
html.xmas-on .xmas-bells{display:inline-flex;align-items:center;justify-content:center}
html.xmas-on .side-head:hover .xmas-bells,
html.xmas-on .v5-tb-brand:hover .xmas-bells{animation:xmBellRing .8s ease-in-out}
@keyframes xmBellRing{
  0%,100%{transform:rotate(0deg)}
  20%{transform:rotate(14deg)}
  45%{transform:rotate(-12deg)}
  70%{transform:rotate(8deg)}
  88%{transform:rotate(-5deg)}
}

/* =====================================================================
   ب-2) بانر الكرسمس التفاعلي المتكامل لـ V5 (الشجرة + رجل الثلج + عدّاد السنة الجديدة)
   ===================================================================== */
.v5-xmas-stage{
  position:relative;overflow:hidden;
  padding:1rem 1.45rem;
  border-bottom:2px solid var(--v5-line,var(--border));
  background-color:var(--accent-soft);
  background-image:
    radial-gradient(circle at 12% 24%, rgba(255,255,255,.55) 0 1.6px, transparent 2px),
    radial-gradient(circle at 38% 18%, rgba(255,255,255,.45) 0 1.4px, transparent 2px),
    radial-gradient(circle at 66% 22%, rgba(255,255,255,.5) 0 1.6px, transparent 2px);
  display:flex;align-items:center;justify-content:space-between;gap:1.25rem;flex-wrap:wrap;
  min-height:142px;
}
html.xmas-on[data-theme="dark"] .v5-xmas-stage{
  background-color:#352945;
  background-image:
    radial-gradient(circle at 14% 22%, rgba(247,156,230,.5) 0 1.5px, transparent 2px),
    radial-gradient(circle at 42% 16%, rgba(255,255,255,.5) 0 1.3px, transparent 2px),
    radial-gradient(circle at 72% 24%, rgba(207,242,92,.5) 0 1.4px, transparent 2px),
    radial-gradient(circle at 86% 18%, rgba(253,230,138,.55) 0 1.4px, transparent 2px);
}
.v5-xmas-copy{
  position:relative;z-index:2;
  display:flex;flex-direction:column;align-items:flex-start;gap:.55rem;
  flex:1 1 300px;min-width:0;
}
.v5-xmas-art{
  position:relative;z-index:2;
  display:flex;align-items:flex-end;gap:.85rem;flex:none;
}
.v5-xmas-tree-slot{
  width:118px;height:130px;cursor:pointer;display:flex;align-items:flex-end;justify-content:center;
  transition:transform .16s ease;margin-bottom:-1rem;
}
.v5-xmas-tree-slot:hover{transform:translateY(-3px) scale(1.04)}
.v5-xmas-tree-slot.shake{animation:xmTreeShake .55s ease-in-out}
.v5-xmas-tree-slot svg{width:100%;height:100%;display:block;filter:drop-shadow(3px 3px 0 rgba(0,0,0,.32))}
.v5-xmas-snowman-box{
  width:96px;height:96px;border-radius:8px;
  background:var(--xm-red);border:2.5px solid #141414;
  box-shadow:4px 4px 0 var(--shadow);
  transform:rotate(5deg);cursor:pointer;display:grid;place-items:center;
  overflow:visible;transition:filter .15s ease,transform .15s ease;
}
.v5-xmas-snowman-box:hover{filter:brightness(1.06);transform:rotate(2deg) translateY(-2px)}
.v5-xmas-snowman-box .xmas-deco-snowman{
  width:84px;height:84px;transform:rotate(-5deg);
}
.v5-xmas-snowman-box.nose-drop .sm-whole{animation:xmSmBody 2.25s ease-in-out forwards}
.v5-xmas-snowman-box.nose-drop .sm-hat{animation:xmSmHat 2.25s ease-in-out forwards}
.v5-xmas-snowman-box.nose-drop .sm-eyes{animation:xmSmEyes 2.25s ease-in-out forwards}
.v5-xmas-snowman-box.nose-drop .sm-mouth-happy{animation:xmSmSmile 2.25s linear forwards}
.v5-xmas-snowman-box.nose-drop .sm-mouth-oh{animation:xmSmOh 2.25s linear forwards}
.v5-xmas-snowman-box.nose-drop .sm-arm-pick{animation:xmSmPickArm 2.25s ease-in-out forwards}
.v5-xmas-snowman-box.nose-drop .sm-arm-other{animation:xmSmOtherArm 2.25s ease-in-out forwards}
.v5-xmas-snowman-box.nose-drop .sm-carrot{animation:xmSmCarrot 2.25s ease-in-out forwards}

/* شريط Candy Cane أيضاً لشريط قراءة V5 وبطاقات المادة */
html.xmas-on .v5-pdf-prog>i{
  background-image:repeating-linear-gradient(-45deg,var(--xm-red) 0 9px,#FFFDF5 9px 18px)!important;
  background-size:25.45px 25.45px;
  animation:xmCandy 2.8s linear infinite;
}
html.xmas-on .subj-head-v3{
  position:relative;overflow:hidden;
}
html.xmas-on .subj-head-v3 .xmas-holly{top:2px;inset-inline-end:8px;width:48px;height:30px;opacity:.92;z-index:1}
html.xmas-on .v5-c02,
html.xmas-on .rev-hero,
html.xmas-on .me-mini-stat{
  position:relative;overflow:hidden;
}
html.xmas-on .v5-c02 .xmas-gift-bow{top:auto;bottom:5px;inset-inline-end:10px;width:28px;height:20px;opacity:.88;z-index:1}
html.xmas-on .rev-hero .xmas-gift-bow{top:6px;inset-inline-end:8px;width:38px;height:26px}
html.xmas-on .me-mini-stat .xmas-gift-bow{top:4px;inset-inline-end:4px;width:28px;height:20px;opacity:.85}
.xmas-ledger-seal{display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;flex:none;vertical-align:middle}
.xmas-ledger-seal svg{width:19px;height:19px;display:block}

@media (max-width:780px){
  .v5-xmas-stage{padding:.65rem .8rem;gap:.5rem;min-height:0}
  .v5-xmas-copy{flex:1 1 100%;gap:.4rem;align-items:stretch}
  .v5-xmas-stage .xmas-greet-pill{justify-content:center;font-size:.78rem;padding:.18rem .55rem}
  .v5-xmas-stage .xmas-countdown{width:100%;justify-content:space-between;padding:.3rem .5rem;gap:.35rem}
  .v5-xmas-stage .xmas-cd-box{min-width:2.15rem;padding:.12rem .26rem}
  .v5-xmas-stage .xmas-cd-box b{font-size:.88rem}
  .v5-xmas-art{width:100%;justify-content:center;gap:.75rem;margin-top:.1rem}
  .v5-xmas-tree-slot{width:64px;height:70px;margin-bottom:-.65rem}
  .v5-xmas-snowman-box{width:56px;height:56px;border-radius:6px}
  .v5-xmas-snowman-box .xmas-deco-snowman{width:48px;height:48px}
}
html.xmas-on .side-head{
  position:relative;
  background-image:
    radial-gradient(rgba(255,255,255,.28) 1.3px,transparent 1.3px),
    radial-gradient(rgba(255,255,255,.16) 1px,transparent 1px);
  background-size:18px 18px, 12px 12px;
  background-position:0 0, 6px 6px;
}
html.xmas-on[data-theme="dark"] .side-head{
  background-color:var(--side-head-bg);border-bottom-color:var(--accent,var(--border));
}
/* شريط Candy Cane لمؤشر التخزين وأشرطة التقدم (مع استثناء تحذير امتلاء المساحة الأحمر) */
html.xmas-on .progress>i,
html.xmas-on .meter:not(.high)>i{
  background-image:repeating-linear-gradient(
    -45deg,
    var(--xm-red) 0 9px,
    #FFFDF5 9px 18px
  )!important;
  background-size:25.45px 25.45px;
  animation:xmCandy 2.8s linear infinite;
}
html.xmas-on[data-theme="dark"] .progress>i,
html.xmas-on[data-theme="dark"] .meter:not(.high)>i{
  background-image:repeating-linear-gradient(
    -45deg,
    #9F1239 0 9px,
    #D99B16 9px 18px
  )!important;
}
@keyframes xmCandy{
  from{background-position:0 0}
  to{background-position:25.45px 0}
}

/* =====================================================================
   ج) الصفحة الرئيسية (Home): مشهد القرية + شجرة SVG تفاعلية + عدّاد تنازلي
   ===================================================================== */
html.xmas-on .hero{
  padding-inline-end:clamp(1.6rem, 27vw, 20.5rem);
  background-color:var(--hero-bg);
  background-image:
    radial-gradient(circle at 12% 18%, rgba(255,255,255,.45) 0 1.6px, transparent 2px),
    radial-gradient(circle at 28% 32%, rgba(255,255,255,.35) 0 1.4px, transparent 2px),
    radial-gradient(circle at 65% 15%, rgba(255,255,255,.4) 0 1.6px, transparent 2px);
  box-shadow:6px 6px 0 var(--shadow),inset 0 4px 0 var(--xm-frost);
}
html.xmas-on[data-theme="dark"] .hero{
  background-color:var(--hero-bg);
  background-image:
    radial-gradient(circle at 14% 20%, rgba(247,156,230,.55) 0 1.4px, transparent 2px),
    radial-gradient(circle at 38% 14%, rgba(255,255,255,.55) 0 1.2px, transparent 2px),
    radial-gradient(circle at 62% 24%, rgba(207,242,92,.55) 0 1.4px, transparent 2px),
    radial-gradient(circle at 82% 16%, rgba(253,230,138,.55) 0 1.3px, transparent 2px);
  border-color:var(--border);
}

/* المربع الأحمر المائل بالزاوية العلوية: رجل ثلج صغير بقبعة سانتا كلوس وتفاعل سقوط الجزرة */
html.xmas-on .hero .deco{
  display:grid!important;place-items:center;
  width:128px;height:128px;top:-18px;inset-inline-end:-18px;
  background:var(--hero-deco);border:var(--bw) solid var(--accent-border);
  transform:rotate(14deg);z-index:4;cursor:pointer;overflow:visible;
  box-shadow:4px 4px 0 rgba(0,0,0,.35);
  transition:filter .15s ease,box-shadow .15s ease;
}
html.xmas-on .hero .deco:hover{
  filter:brightness(1.07);
  box-shadow:5px 5px 0 rgba(0,0,0,.48);
}
.xmas-deco-snowman{
  width:96px;height:96px;display:block;pointer-events:none;
  transform:translate(8px, 9px) rotate(-14deg);
  transition:transform .16s ease;
  filter:drop-shadow(2px 2px 0 rgba(0,0,0,.28));
}
html.xmas-on .hero .deco:hover .xmas-deco-snowman{
  transform:translate(8px, 8px) rotate(-11deg) scale(1.05);
}
.xmas-deco-snowman .sm-whole{transform-origin:52px 98px}
.xmas-deco-snowman .sm-arm-pick{transform-origin:68px 74px}
.xmas-deco-snowman .sm-arm-other{transform-origin:35px 74px}
.xmas-deco-snowman .sm-carrot{transform-origin:62px 57px}
.xmas-deco-snowman .sm-eyes{transform-origin:52px 51px}
.xmas-deco-snowman .sm-hat{transform-origin:52px 40px}
.xmas-deco-snowman .sm-mouth-oh{opacity:0}
.xmas-deco-snowman .sm-mouth-happy{opacity:1}

/* أنميشن سقوط الجزرة من الأنف والتقاطها وإعادة تركيبها (2.25 ثانية متزامنة بدقة) */
.hero .deco.nose-drop .sm-whole{animation:xmSmBody 2.25s ease-in-out forwards}
.hero .deco.nose-drop .sm-hat{animation:xmSmHat 2.25s ease-in-out forwards}
.hero .deco.nose-drop .sm-eyes{animation:xmSmEyes 2.25s ease-in-out forwards}
.hero .deco.nose-drop .sm-mouth-happy{animation:xmSmSmile 2.25s linear forwards}
.hero .deco.nose-drop .sm-mouth-oh{animation:xmSmOh 2.25s linear forwards}
.hero .deco.nose-drop .sm-arm-pick{animation:xmSmPickArm 2.25s ease-in-out forwards}
.hero .deco.nose-drop .sm-arm-other{animation:xmSmOtherArm 2.25s ease-in-out forwards}
.hero .deco.nose-drop .sm-carrot{animation:xmSmCarrot 2.25s ease-in-out forwards}

@keyframes xmSmBody{
  0%{transform:scale(1,1) rotate(0deg)}
  6%{transform:scale(1.07,.92) rotate(-3deg)}
  13%{transform:scale(.97,1.04) rotate(2deg)}
  24%{transform:scale(1,1) rotate(2deg)}
  44%{transform:translate(2px,2px) rotate(8deg)}
  56%{transform:translate(2px,3px) rotate(9deg)}
  74%{transform:translate(0,0) rotate(2deg)}
  84%{transform:scale(.96,1.06) rotate(-2deg)}
  92%{transform:scale(1.04,.97) rotate(1deg)}
  100%{transform:scale(1,1) rotate(0deg)}
}
@keyframes xmSmHat{
  0%,100%{transform:rotate(0deg) translateY(0)}
  7%{transform:rotate(-8deg) translateY(-3px)}
  18%{transform:rotate(4deg) translateY(0)}
  86%{transform:rotate(-5deg) translateY(-2px)}
}
@keyframes xmSmEyes{
  0%,10%{transform:translate(0,0) scaleY(1)}
  16%,32%{transform:translate(2px,1.5px) scaleY(1.22)}
  42%,56%{transform:translate(3px,2.5px) scaleY(1.05)}
  72%,82%{transform:translate(1px,0) scaleY(1)}
  88%{transform:translate(0,0) scaleY(.25)}
  95%,100%{transform:translate(0,0) scaleY(1)}
}
@keyframes xmSmSmile{
  0%,8%{opacity:1}
  10%,81%{opacity:0}
  84%,100%{opacity:1}
}
@keyframes xmSmOh{
  0%,8%{opacity:0}
  10%,81%{opacity:1}
  84%,100%{opacity:0}
}
@keyframes xmSmOtherArm{
  0%,100%{transform:rotate(0deg)}
  10%,28%{transform:rotate(-24deg)}
  48%,62%{transform:rotate(-10deg)}
  86%{transform:rotate(-18deg)}
}
@keyframes xmSmPickArm{
  0%,22%{transform:rotate(0deg)}
  34%{transform:rotate(20deg)}
  50%,56%{transform:rotate(76deg)}
  66%{transform:rotate(40deg)}
  76%{transform:rotate(-10deg)}
  83%{transform:rotate(-28deg)}
  90%{transform:rotate(-14deg)}
  100%{transform:rotate(0deg)}
}
@keyframes xmSmCarrot{
  0%{transform:translate(0,0) rotate(0deg)}
  6%{transform:translate(3px,-1px) rotate(12deg)}
  14%{transform:translate(9px,6px) rotate(32deg)}
  26%{transform:translate(18px,33px) rotate(74deg)}
  31%{transform:translate(19px,26px) rotate(56deg)}
  37%,54%{transform:translate(19px,33px) rotate(65deg)}
  66%{transform:translate(22px,21px) rotate(32deg)}
  76%{transform:translate(16px,5px) rotate(-6deg)}
  83%{transform:translate(2px,0px) rotate(0deg)}
  87%{transform:translate(0,0) scale(1.12,.9)}
  93%,100%{transform:translate(0,0) rotate(0deg) scale(1)}
}

.xmas-hero-hills{
  position:absolute;left:0;right:0;bottom:0;height:36px;pointer-events:none;z-index:0;opacity:.55;
}
html.xmas-on[data-theme="dark"] .xmas-hero-hills{opacity:.22}
.xmas-hero-snow{
  position:absolute;top:0;left:0;right:0;height:14px;pointer-events:none;z-index:1;opacity:.85;
}
html.xmas-on[data-theme="dark"] .xmas-hero-snow{opacity:.22}

/* لوحة الشجرة التفاعلية بجانب المربع الأحمر بدون أي تداخل */
.xmas-tree-scene{
  position:absolute;inset-inline-end:126px;bottom:0;width:176px;height:194px;
  z-index:2;cursor:pointer;display:flex;align-items:flex-end;justify-content:center;
  transition:transform .16s ease;
}
.xmas-tree-scene:hover{transform:translateY(-3px) scale(1.03)}
.xmas-tree-scene.shake{animation:xmTreeShake .55s ease-in-out}
@keyframes xmTreeShake{
  0%,100%{transform:rotate(0deg)}
  20%{transform:rotate(-4deg)}
  45%{transform:rotate(4deg)}
  70%{transform:rotate(-2.5deg)}
  85%{transform:rotate(1.5deg)}
}
.xmas-tree-scene svg{width:100%;height:100%;display:block;filter:drop-shadow(4px 4px 0 rgba(0,0,0,.35))}
.xmas-tree-star{transform-box:fill-box;transform-origin:center;animation:xmStarPulse 2.8s ease-in-out infinite}
.xmas-orn{transform-box:fill-box;transform-origin:center;animation:xmBulb 3.2s ease-in-out var(--d,0s) infinite}
@keyframes xmStarPulse{
  0%,100%{transform:scale(1) rotate(0deg)}
  50%{transform:scale(1.16) rotate(10deg)}
}

/* شارة المعايدة + العدّاد التنازلي داخل الهيرو */
.xmas-hero-top{
  display:flex;align-items:center;gap:.55rem;flex-wrap:wrap;position:relative;z-index:2;
}
.xmas-greet-pill{
  display:inline-flex;align-items:center;gap:.45rem;
  padding:.22rem .75rem;border:2.5px solid var(--accent-border);
  background:var(--surface);color:var(--ink);
  box-shadow:3px 3px 0 var(--accent-shadow);border-radius:2px;
  font-size:.85rem;font-weight:900;line-height:1.4;
}
html.xmas-on[data-theme="dark"] .xmas-greet-pill{
  background:var(--surface-2);color:var(--ink);border-color:var(--border);
}
.xmas-countdown{
  display:inline-flex;align-items:center;gap:.4rem;flex-wrap:wrap;
  padding:.38rem .65rem;margin-top:.1rem;align-self:flex-start;
  background:var(--surface);color:var(--ink);
  border:var(--bw) solid var(--accent-border);box-shadow:4px 4px 0 var(--accent-shadow);
  border-radius:2px;position:relative;z-index:2;
}
html.xmas-on[data-theme="dark"] .xmas-countdown{
  background:var(--surface-2);border-color:var(--border);color:var(--ink);
}
.xmas-cd-lbl{font-size:.82rem;font-weight:900;display:inline-flex;align-items:center;gap:.35rem;padding-inline-end:.25rem}
.xmas-cd-units{display:inline-flex;align-items:center;gap:.3rem;direction:rtl}
.xmas-cd-box{
  display:inline-flex;flex-direction:column;align-items:center;justify-content:center;
  min-width:2.5rem;padding:.15rem .35rem;
  background:var(--surface-2);border:2px solid var(--border);border-radius:2px;
  line-height:1.1;
}
.xmas-cd-box b{font-family:'JetBrains Mono',monospace;font-size:.98rem;font-weight:900;color:var(--xm-red-2)}
html.xmas-on[data-theme="dark"] .xmas-cd-box b{color:var(--xm-gold)}
.xmas-cd-box small{font-size:.66rem;font-weight:800;color:var(--muted)}
html.xmas-on .hero h1,html.xmas-on .hero p,html.xmas-on .hero .acts{position:relative;z-index:2}

@media (max-width:1020px){
  html.xmas-on .hero{padding-inline-end:17rem}
  .xmas-tree-scene{inset-inline-end:106px;width:142px;height:156px}
  html.xmas-on .hero .deco{width:112px;height:112px;top:-16px;inset-inline-end:-16px}
  .xmas-deco-snowman{width:84px;height:84px;transform:translate(7px, 8px) rotate(-14deg)}
}
@media (max-width:780px){
  html.xmas-on .hero{padding-inline-end:1.4rem}
  .xmas-tree-scene{display:none}
  html.xmas-on .hero .deco{width:96px;height:96px;top:-14px;inset-inline-end:-14px}
  .xmas-deco-snowman{width:74px;height:74px;transform:translate(6px, 7px) rotate(-14deg)}
  .xmas-hero-top{padding-inline-end:78px}
}
@media (max-width:520px){
  html.xmas-on .hero .deco{width:86px;height:86px;top:-12px;inset-inline-end:-12px}
  .xmas-deco-snowman{width:66px;height:66px;transform:translate(5px, 6px) rotate(-14deg)}
  .xmas-hero-top{padding-inline-end:70px}
}

/* بطاقات الإحصائيات الـ 4 كعلب هدايا بشريط وفيونكة SVG */
html.xmas-on .stat{
  position:relative;overflow:hidden;
  box-shadow:6px 6px 0 var(--shadow),inset 0 2px 0 var(--xm-frost);
}
.xmas-gift-ribbon{
  position:absolute;top:0;bottom:0;inset-inline-end:26px;width:12px;
  background:rgba(255,255,255,.32);border-inline:2px solid rgba(0,0,0,.22);
  pointer-events:none;z-index:0;
}
html.xmas-on[data-theme="dark"] .xmas-gift-ribbon{
  background:rgba(255,255,255,.08);border-inline-color:rgba(255,255,255,.16);
}
.xmas-gift-bow{
  position:absolute;top:8px;inset-inline-end:12px;width:40px;height:28px;
  pointer-events:none;z-index:1;transition:transform .18s ease;
}
html.xmas-on .stat:hover .xmas-gift-bow{transform:scale(1.1) rotate(-6deg)}
html.xmas-on .stat>*:not(.xmas-gift-ribbon):not(.xmas-gift-bow){position:relative;z-index:2}

/* بطاقات المواد: غطاء ثلج + كرة زينة متدلية تهتز عند الـ Hover */
html.xmas-on .subj-card{
  position:relative;
  box-shadow:6px 6px 0 var(--shadow),inset 0 2px 0 var(--xm-frost);
}
html.xmas-on .subj-card.hover:hover{
  box-shadow:3px 3px 0 var(--shadow),0 0 0 2px var(--xm-glow);
}
.xmas-card-snow{
  position:absolute;top:0;left:0;right:0;height:10px;pointer-events:none;z-index:2;opacity:.85;
}
html.xmas-on[data-theme="dark"] .xmas-card-snow{opacity:.22}
.xmas-bauble{
  position:absolute;top:-2px;inset-inline-end:12px;width:24px;height:38px;
  pointer-events:none;z-index:3;transform-origin:top center;
  transition:transform .2s ease;
}
html.xmas-on .subj-card:hover .xmas-bauble{animation:xmBaubleSwing 1.1s ease-in-out}
@keyframes xmBaubleSwing{
  0%,100%{transform:rotate(0deg)}
  25%{transform:rotate(12deg)}
  55%{transform:rotate(-10deg)}
  80%{transform:rotate(6deg)}
}

/* =====================================================================
   د) صفحة المادة (Subject View): إكليل هولي + صندوق هدايا للرفع + ختم إنجاز
   ===================================================================== */
html.xmas-on .subj-head{
  position:relative;overflow:hidden;
  box-shadow:6px 6px 0 var(--shadow),inset 0 3px 0 var(--xm-frost);
}
.xmas-holly{
  position:absolute;top:-2px;inset-inline-end:6px;width:62px;height:38px;
  pointer-events:none;z-index:2;
}
.xmas-icicles{
  position:absolute;top:0;left:0;right:0;height:12px;pointer-events:none;z-index:1;opacity:.7;
}
html.xmas-on[data-theme="dark"] .xmas-icicles{opacity:.22}
.xmas-complete-chip{
  background:var(--xm-gold)!important;color:#000!important;border-color:#000!important;
}
html.xmas-on[data-theme="dark"] .xmas-complete-chip{
  background:var(--yellow)!important;color:#1D1726!important;border-color:#130F1A!important;
}

/* منطقة رفع الملفات: صندوق هدية سانتا */
html.xmas-on .dropzone{
  position:relative;overflow:hidden;
  background-image:repeating-linear-gradient(
    -45deg,
    rgba(200,30,58,.11) 0 12px,
    transparent 12px 24px,
    rgba(18,96,70,.11) 24px 36px,
    transparent 36px 48px
  );
}
html.xmas-on[data-theme="dark"] .dropzone{
  background-image:repeating-linear-gradient(
    -45deg,
    rgba(159,18,57,.19) 0 12px,
    transparent 12px 24px,
    rgba(14,89,71,.22) 24px 36px,
    transparent 36px 48px
  );
}
.xmas-dz-bow{
  position:absolute;top:8px;inset-inline-start:12px;width:44px;height:32px;
  pointer-events:none;opacity:.92;transition:transform .2s ease;
}
html.xmas-on .dropzone:hover .xmas-dz-bow,
html.xmas-on .dropzone.dragover .xmas-dz-bow{
  transform:scale(1.18) rotate(-8deg);
}
html.xmas-on .dropzone.dragover{
  box-shadow:0 0 0 var(--shadow),0 0 0 4px var(--xm-gold);
}

/* بطاقات المحاضرات: ختم شمعي ذهبي للمحاضرة المقروءة + ندفة للباقي */
html.xmas-on .lec{
  box-shadow:6px 6px 0 var(--shadow),inset 0 2px 0 var(--xm-frost);
}
.xmas-lec-seal{
  display:inline-flex;align-items:center;justify-content:center;
  width:22px;height:22px;flex:none;pointer-events:none;
}
.xmas-lec-seal svg{width:22px;height:22px;display:block}
html.xmas-on .lec.is-read .xmas-lec-seal{animation:xmStarPulse 4s ease-in-out infinite}

/* =====================================================================
   هـ) البحث والحالات الفارغة (Search & Empty Views): فانوس شتوي + رجل ثلج
   ===================================================================== */
.xmas-lantern{
  display:inline-flex;align-items:center;justify-content:center;
  width:28px;height:28px;flex:none;
  animation:xmLantern 3.8s ease-in-out infinite;
}
@keyframes xmLantern{
  0%,100%{transform:rotate(-4deg)}
  50%{transform:rotate(4deg)}
}
html.xmas-on .empty .art{display:none}
.xmas-snowman-scene{
  width:150px;height:112px;margin-bottom:.2rem;display:flex;align-items:center;justify-content:center;
}
.xmas-snowman-scene svg{width:100%;height:100%;display:block;filter:drop-shadow(3px 3px 0 rgba(0,0,0,.22))}
.xmas-wave-arm{transform-box:fill-box;transform-origin:right center;animation:xmWave 2.4s ease-in-out infinite}
@keyframes xmWave{
  0%,100%{transform:rotate(0deg)}
  50%{transform:rotate(-16deg)}
}

/* =====================================================================
   و) عارض PDF وورقة الملاحظات والنوافذ المنبثقة (فخامة هادئة بدون تشتيت)
   ===================================================================== */
html.xmas-on .viewer-head{
  box-shadow:inset 0 3px 0 var(--xm-frost);
}
.xmas-viewer-stripe{
  position:absolute;top:0;left:0;right:0;height:4px;pointer-events:none;z-index:2;
  background:repeating-linear-gradient(-45deg,var(--xm-red) 0 10px,var(--xm-gold-2) 10px 20px,var(--xm-pine) 20px 30px);
}
html.xmas-on .modal-head{
  position:relative;overflow:hidden;
  box-shadow:inset 0 3px 0 var(--xm-frost);
}
html.xmas-on .modal-head:not(.viewer-head)::after{
  content:"✦ ❄";
  position:absolute;bottom:2px;inset-inline-start:10px;
  font-size:.78rem;opacity:.22;pointer-events:none;z-index:0;letter-spacing:3px;
}
html.xmas-on .ann-paper-body{
  position:relative;
}
html.xmas-on .ann-paper-body::after{
  content:"❄";
  position:sticky;bottom:4px;float:left;
  font-size:1.5rem;opacity:.12;pointer-events:none;
}

/* شرارات احتفالية عند إتمام المحاضرة أو النقر على الشجرة */
.xmas-spark{
  position:fixed;pointer-events:none;z-index:270;
  font-size:15px;line-height:1;font-weight:900;
  will-change:transform,opacity;
  animation:xmSparkFly .72s cubic-bezier(.16,.84,.44,1) forwards;
}
@keyframes xmSparkFly{
  0%{transform:translate(-50%,-50%) scale(.4);opacity:1}
  100%{transform:translate(calc(-50% + var(--dx)),calc(-50% + var(--dy))) scale(1.15) rotate(var(--rot));opacity:0}
}

/* تحسينات أداء 60fps على الموبايل (إلغاء فلاتر blur و drop-shadow الثقيلة فقط مع إبقاء الزينة كاملة) */
@media (max-width:768px),(pointer:coarse){
  html.xmas-on[data-theme="dark"] #xmas-aurora{filter:none!important;animation:none!important;opacity:.75}
  .xmas-bulb{animation:xmBulbLite var(--dur,4s) ease-in-out var(--del,0s) infinite}
  html.xmas-on .progress>i,html.xmas-on .meter:not(.high)>i{animation:none!important}
  .xmas-hat{filter:none}
}
@keyframes xmBulbLite{
  0%,100%{opacity:.52}
  50%{opacity:1}
}

@media (prefers-reduced-motion:reduce){
  #xmas-snow-canvas,#xmas-aurora{display:none!important}
  .xmas-bulb,.xmas-hat,.xmas-tree-star,.xmas-orn,.xmas-lantern,.xmas-wave-arm,.xmas-spark,
  .progress>i,.meter>i,.lec.is-read .xmas-lec-seal{animation:none!important}
}

/* =====================================================================
   ز) نافذة تهنئة رأس السنة 2027 التفاعلية (تظهر تلقائياً لـ 48 ساعة فقط)
   ===================================================================== */
.ny27-overlay{
  position:fixed;inset:0;z-index:260;display:flex;align-items:center;justify-content:center;
  padding:1rem;background:rgba(6,10,20,.76);backdrop-filter:blur(3px);
  overflow-y:auto;animation:nyFadeIn .26s ease;
}
.ny27-overlay.leaving{opacity:0;transition:opacity .22s ease}
@keyframes nyFadeIn{from{opacity:0}to{opacity:1}}
#ny27-fw-canvas{
  position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:1;
}
.ny27-card{
  position:relative;z-index:2;width:100%;max-width:480px;direction:rtl;
  background:var(--surface);color:var(--ink);
  border:var(--bw) solid var(--border);box-shadow:10px 10px 0 var(--shadow);
  border-radius:2px;overflow:hidden;animation:nyPop .28s cubic-bezier(.22,1.25,.36,1);
}
@keyframes nyPop{
  from{transform:translateY(22px) scale(.94);opacity:0}
  to{transform:none;opacity:1}
}
.ny27-banner{
  position:relative;padding:1.35rem 1.2rem 1.15rem;text-align:center;overflow:hidden;
  background:
    radial-gradient(circle at 18% 24%, rgba(255,255,255,.55) 0 1.5px, transparent 2px),
    radial-gradient(circle at 82% 28%, rgba(255,255,255,.55) 0 1.5px, transparent 2px),
    radial-gradient(circle at 48% 16%, rgba(255,255,255,.45) 0 1.3px, transparent 2px),
    linear-gradient(135deg, #FFDE00 0%, #FFB703 55%, #FFDE00 100%);
  color:#000;border-bottom:var(--bw) solid var(--border);
}
:root[data-theme="dark"] .ny27-banner{
  background:
    radial-gradient(circle at 18% 24%, rgba(253,230,138,.8) 0 1.5px, transparent 2px),
    radial-gradient(circle at 82% 28%, rgba(125,211,252,.75) 0 1.5px, transparent 2px),
    radial-gradient(circle at 48% 16%, rgba(255,255,255,.65) 0 1.3px, transparent 2px),
    linear-gradient(135deg, #111D38 0%, #1B2E59 55%, #3B1B54 100%);
  color:#FEF3C7;
}
.ny27-close{
  position:absolute;top:.65rem;inset-inline-end:.65rem;width:36px;height:36px;
  display:grid;place-items:center;cursor:pointer;font-weight:900;font-size:1.1rem;
  background:var(--surface);color:var(--ink);border:2.5px solid var(--border);
  box-shadow:3px 3px 0 var(--shadow);border-radius:2px;transition:transform .08s,box-shadow .08s;
}
.ny27-close:hover{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--shadow)}
.ny27-year-badge{
  display:inline-flex;align-items:center;gap:.45rem;cursor:pointer;user-select:none;
  padding:.28rem 1rem;margin-bottom:.55rem;
  background:#000;color:#FFDE00;border:3px solid #000;
  box-shadow:4px 4px 0 rgba(0,0,0,.35);border-radius:2px;
  font-family:'JetBrains Mono',monospace;font-size:1.85rem;font-weight:900;letter-spacing:.08em;
  transform:rotate(-2deg);transition:transform .14s ease;
}
:root[data-theme="dark"] .ny27-year-badge{
  background:#6B460B;color:#FEF3C7;border-color:#FBBF24;box-shadow:4px 4px 0 #030508;
}
.ny27-year-badge:hover{transform:rotate(1deg) scale(1.05)}
.ny27-banner h2{font-size:1.45rem;font-weight:900;line-height:1.25;margin-bottom:.2rem}
.ny27-sub{font-size:.9rem;font-weight:800;opacity:.9}
.ny27-body{padding:1.15rem 1.2rem 1.25rem;display:flex;flex-direction:column;gap:.95rem}
.ny27-msg{
  font-size:.98rem;font-weight:700;line-height:1.7;text-align:center;color:var(--ink);
}
.ny27-wish-box{
  position:relative;padding:.85rem .95rem;text-align:center;
  background:var(--surface-2);border:var(--bw) dashed var(--border);border-radius:2px;
  display:flex;flex-direction:column;align-items:center;gap:.6rem;
  transition:background-color .2s,border-style .2s,transform .15s;
}
.ny27-wish-box.opened{
  border-style:solid;background:#FFFBEB;
  box-shadow:4px 4px 0 var(--shadow);
}
:root[data-theme="dark"] .ny27-wish-box.opened{
  background:#182438;border-color:#9C6A19;
}
.ny27-wish-lbl{
  font-size:.82rem;font-weight:900;color:var(--muted);display:inline-flex;align-items:center;gap:.35rem;
}
.ny27-wish-text{
  font-size:1rem;font-weight:900;line-height:1.6;color:var(--ink);
  animation:nyWishIn .24s ease;
}
@keyframes nyWishIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.ny27-acts{display:flex;gap:.6rem;flex-wrap:wrap}
.ny27-acts .btn{flex:1 1 auto}
.ny27-fw-btn{min-width:44px}
@media (max-width:520px){
  .ny27-card{box-shadow:6px 6px 0 var(--shadow)}
  .ny27-banner{padding:1.15rem .9rem 1rem}
  .ny27-year-badge{font-size:1.55rem}
  .ny27-banner h2{font-size:1.25rem}
  .ny27-body{padding:1rem}
}
@media (prefers-reduced-motion:reduce){
  #ny27-fw-canvas{display:none!important}
  .ny27-overlay,.ny27-card,.ny27-wish-text{animation:none!important}
}
`;

  function injectCSS() {
    if (document.getElementById('holiday-xmas-css')) return;
    const st = document.createElement('style');
    st.id = 'holiday-xmas-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* -------------------------------------------------------------------
     2) مكتبة الرسومات المتجهية (Neo-Brutalist SVGs — تعمل 100% أوفلاين)
     ------------------------------------------------------------------- */
  const SVG_SNOW_CAP = `<svg viewBox="0 0 600 14" preserveAspectRatio="none" width="100%" height="14">
    <path d="M0,0 L600,0 L600,5 Q570,13 540,6 Q510,12 480,5 Q450,13 420,6 Q390,11 360,5 Q330,13 300,6 Q270,12 240,5 Q210,13 180,6 Q150,12 120,5 Q90,13 60,6 Q30,12 0,5 Z" fill="#FFFFFF"/>
  </svg>`;

  const SVG_HERO_HILLS = `<svg viewBox="0 0 800 40" preserveAspectRatio="none" width="100%" height="36">
    <path d="M0,40 L0,22 Q130,4 270,22 T540,18 T800,24 L800,40 Z" fill="#FFFFFF" opacity=".65"/>
    <path d="M0,40 L0,30 Q190,14 390,28 T800,20 L800,40 Z" fill="#FFFFFF"/>
  </svg>`;

  const SVG_HERO_TREE = `<svg viewBox="0 0 200 220" fill="none" aria-hidden="true">
    <!-- ظل الأرضية -->
    <ellipse cx="102" cy="208" rx="68" ry="8" fill="rgba(0,0,0,.18)"/>
    <!-- جذع الشجرة -->
    <rect x="88" y="176" width="24" height="30" rx="2" fill="#7C4A21" stroke="#000" stroke-width="3"/>
    <!-- الطبقة السفلية -->
    <path d="M100 92 L166 180 L34 180 Z" fill="#0F6E52" stroke="#000" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M36 179 Q58 170 76 179 Q100 170 124 179 Q144 170 164 179" fill="none" stroke="#FFFDF5" stroke-width="4" stroke-linecap="round"/>
    <!-- الطبقة الوسطى -->
    <path d="M100 58 L152 134 L48 134 Z" fill="#158562" stroke="#000" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M51 133 Q74 124 100 133 Q126 124 149 133" fill="none" stroke="#FFFDF5" stroke-width="3.5" stroke-linecap="round"/>
    <!-- الطبقة العلوية -->
    <path d="M100 28 L136 86 L64 86 Z" fill="#1DA177" stroke="#000" stroke-width="3.2" stroke-linejoin="round"/>
    <!-- حبل ذهبي متموج -->
    <path d="M74 72 Q100 84 126 70" fill="none" stroke="#FBBF24" stroke-width="3" stroke-linecap="round"/>
    <path d="M58 118 Q100 132 142 114" fill="none" stroke="#FBBF24" stroke-width="3" stroke-linecap="round"/>
    <path d="M46 160 Q100 175 154 156" fill="none" stroke="#FBBF24" stroke-width="3" stroke-linecap="round"/>
    <!-- كرات زينة متلألئة -->
    <circle class="xmas-orn" style="color:#E11D48;--d:0s" cx="88" cy="74" r="5.5" fill="#E11D48" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#38BDF8;--d:.6s" cx="114" cy="68" r="5" fill="#38BDF8" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#FBBF24;--d:1.1s" cx="76" cy="114" r="6" fill="#FBBF24" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#E11D48;--d:1.7s" cx="105" cy="108" r="5.5" fill="#E11D48" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#A855F7;--d:.4s" cx="128" cy="118" r="5.5" fill="#C084FC" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#38BDF8;--d:1.4s" cx="64" cy="158" r="6" fill="#38BDF8" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#FBBF24;--d:.9s" cx="98" cy="152" r="6.5" fill="#FBBF24" stroke="#000" stroke-width="2"/>
    <circle class="xmas-orn" style="color:#E11D48;--d:2s" cx="136" cy="158" r="6" fill="#E11D48" stroke="#000" stroke-width="2"/>
    <!-- نجمة القمة -->
    <path class="xmas-tree-star" d="M100 6 L104.8 16.5 L116.5 17.8 L107.8 25.5 L110.2 37 L100 31.2 L89.8 37 L92.2 25.5 L83.5 17.8 L95.2 16.5 Z" fill="#FFDE00" stroke="#000" stroke-width="2.6" stroke-linejoin="round"/>
    <!-- هدية يسار -->
    <rect x="40" y="182" width="32" height="25" rx="2" fill="#E11D48" stroke="#000" stroke-width="2.6"/>
    <rect x="53" y="182" width="6" height="25" fill="#FFDE00"/>
    <rect x="40" y="191" width="32" height="5" fill="#FFDE00"/>
    <path d="M56 182 C51 174 44 176 47 182 M56 182 C61 174 68 176 65 182" stroke="#000" stroke-width="2.2" fill="#FFDE00"/>
    <!-- هدية يمين -->
    <rect x="128" y="185" width="30" height="22" rx="2" fill="#3B82F6" stroke="#000" stroke-width="2.6"/>
    <rect x="140" y="185" width="6" height="22" fill="#FFFDF5"/>
    <rect x="128" y="193" width="30" height="5" fill="#FFFDF5"/>
    <path d="M143 185 C138 178 132 180 135 185 M143 185 C148 178 154 180 151 185" stroke="#000" stroke-width="2.2" fill="#FFFDF5"/>
  </svg>`;

  const SVG_GIFT_BOW = `<svg viewBox="0 0 46 32" fill="none" aria-hidden="true">
    <path d="M23 14 C16 4, 4 6, 7 15 C9 20, 17 18, 23 15 Z" fill="#E11D48" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M23 14 C30 4, 42 6, 39 15 C37 20, 29 18, 23 15 Z" fill="#E11D48" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="23" cy="15" r="4.2" fill="#FFDE00" stroke="#000" stroke-width="2.2"/>
  </svg>`;

  const SVG_BELLS = `<svg viewBox="0 0 36 34" width="28" height="28" fill="none" aria-hidden="true">
    <path d="M13 11 C8 13, 6 20, 5 24 L17 27 C17 22, 18 15, 13 11 Z" fill="#FBBF24" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="10.5" cy="27.5" r="2.2" fill="#000"/>
    <path d="M23 11 C28 13, 30 20, 31 24 L19 27 C19 22, 18 15, 23 11 Z" fill="#FDE047" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="25.5" cy="27.5" r="2.2" fill="#000"/>
    <path d="M18 10 C13 4, 8 7, 11 11 L18 11 L25 11 C28 7, 23 4, 18 10 Z" fill="#E11D48" stroke="#000" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="18" cy="10.5" r="2.6" fill="#E11D48" stroke="#000" stroke-width="2"/>
  </svg>`;

  const SVG_HOLLY = `<svg viewBox="0 0 72 44" fill="none" aria-hidden="true">
    <path d="M36 16 C28 6, 12 8, 6 18 C14 20, 14 26, 10 32 C20 30, 30 26, 36 16 Z" fill="#126046" stroke="#000" stroke-width="2.3" stroke-linejoin="round"/>
    <path d="M36 16 C44 6, 60 8, 66 18 C58 20, 58 26, 62 32 C52 30, 42 26, 36 16 Z" fill="#158562" stroke="#000" stroke-width="2.3" stroke-linejoin="round"/>
    <circle cx="32" cy="16" r="4.5" fill="#E11D48" stroke="#000" stroke-width="2"/>
    <circle cx="40" cy="16" r="4.5" fill="#E11D48" stroke="#000" stroke-width="2"/>
    <circle cx="36" cy="22" r="4.5" fill="#C81E3A" stroke="#000" stroke-width="2"/>
    <circle cx="31" cy="14.6" r="1.2" fill="#FFF"/>
    <circle cx="39" cy="14.6" r="1.2" fill="#FFF"/>
  </svg>`;

  const SVG_ICICLES = `<svg viewBox="0 0 600 14" preserveAspectRatio="none" width="100%" height="12">
    <path d="M0,0 L600,0 L600,3 L580,11 L562,4 L535,12 L515,3 L485,10 L460,4 L428,13 L405,3 L370,11 L345,4 L310,12 L288,3 L252,11 L228,4 L192,13 L168,3 L132,11 L108,4 L72,12 L48,3 L18,10 L0,4 Z" fill="#FFFFFF"/>
  </svg>`;

  const SVG_DECO_SNOWMAN = `<svg class="xmas-deco-snowman" viewBox="0 0 110 110" fill="none" aria-hidden="true">
    <!-- أرضية ثلج صغيرة -->
    <ellipse cx="55" cy="100" rx="34" ry="5" fill="rgba(255,255,255,.32)"/>
    <g class="sm-whole">
      <!-- الذراع اليسرى -->
      <g class="sm-arm-other">
        <path d="M35 74 L17 65 M23 68 L20 59" stroke="#3E220E" stroke-width="3.2" stroke-linecap="round"/>
      </g>
      <!-- الذراع اليمنى (تلتقط الجزرة وتعيد تركيبها) -->
      <g class="sm-arm-pick">
        <path d="M68 74 L86 65 M80 68 L84 59" stroke="#3E220E" stroke-width="3.2" stroke-linecap="round"/>
      </g>
      <!-- جسم رجل الثلج -->
      <circle cx="52" cy="83" r="19" fill="#FFFFFF" stroke="#000" stroke-width="2.8"/>
      <circle cx="52" cy="79" r="2.2" fill="#000"/>
      <circle cx="52" cy="87" r="2.2" fill="#000"/>
      <!-- وشاح شتوي أخضر بشريط ذهبي ليبرز بجمال فوق المربع الأحمر -->
      <rect x="37" y="63" width="30" height="7.5" rx="3.7" fill="#10B981" stroke="#000" stroke-width="2.4"/>
      <path d="M40 69 L36 83 L44 83 L46 70 Z" fill="#059669" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="38.5" y1="77" x2="44.2" y2="77" stroke="#FFDE00" stroke-width="2.2"/>
      <!-- رأس رجل الثلج -->
      <circle cx="52" cy="52" r="15.5" fill="#FFFFFF" stroke="#000" stroke-width="2.8"/>
      <!-- خدود وردية لطيفة -->
      <circle cx="42" cy="56" r="2.3" fill="#FDA4AF" opacity=".75"/>
      <circle cx="62" cy="56" r="2.3" fill="#FDA4AF" opacity=".75"/>
      <!-- العيون -->
      <g class="sm-eyes">
        <circle cx="46.5" cy="50" r="2.2" fill="#000"/>
        <circle cx="57.5" cy="50" r="2.2" fill="#000"/>
        <circle cx="45.8" cy="49.2" r=".7" fill="#FFF"/>
        <circle cx="56.8" cy="49.2" r=".7" fill="#FFF"/>
      </g>
      <!-- الابتسامة العادية + فم الدهشة (o) عند سقوط الجزرة -->
      <path class="sm-mouth-happy" d="M46.5 58.5 Q52 63 57.5 58.5" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round"/>
      <circle class="sm-mouth-oh" cx="52" cy="60" r="2.7" fill="#000"/>
      <!-- قبعة سانتا كلوس فوق الرأس -->
      <g class="sm-hat">
        <path d="M37 41 C40 24, 56 17, 72 25 C65 29, 65 35, 66 41 Z" fill="#DC2626" stroke="#000" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M44 33 C47 26, 55 24, 62 26" fill="none" stroke="#FCA5A5" stroke-width="1.8" stroke-linecap="round" opacity=".75"/>
        <rect x="34" y="38.5" width="35" height="7" rx="3.5" fill="#FFFFFF" stroke="#000" stroke-width="2.5"/>
        <circle cx="72" cy="26.5" r="4.8" fill="#FFFFFF" stroke="#000" stroke-width="2.4"/>
      </g>
    </g>
    <!-- الجزرة (خارج sm-whole حتى تتساقط بحرية على الثلج وتعود للأنف) -->
    <g class="sm-carrot">
      <path d="M55 54 L73 57.2 L55 60.4 Z" fill="#FB923C" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="60" y1="55.3" x2="60" y2="59" stroke="#C2410C" stroke-width="1.4" stroke-linecap="round"/>
      <line x1="65" y1="56.1" x2="65" y2="58.4" stroke="#C2410C" stroke-width="1.3" stroke-linecap="round"/>
    </g>
  </svg>`;

  const SVG_SNOWMAN = `<svg viewBox="0 0 160 120" fill="none" aria-hidden="true">
    <ellipse cx="80" cy="112" rx="54" ry="6" fill="rgba(0,0,0,.14)"/>
    <!-- هدية جانبية -->
    <rect x="18" y="84" width="26" height="24" rx="2" fill="#E11D48" stroke="#000" stroke-width="2.5"/>
    <rect x="28.5" y="84" width="5" height="24" fill="#FFDE00"/>
    <rect x="18" y="93" width="26" height="4.5" fill="#FFDE00"/>
    <!-- ذراع ملوّحة -->
    <g class="xmas-wave-arm">
      <path d="M58 66 L36 52 M43 56 L40 46" stroke="#7C4A21" stroke-width="3.2" stroke-linecap="round"/>
    </g>
    <path d="M102 66 L124 58 M117 61 L122 52" stroke="#7C4A21" stroke-width="3.2" stroke-linecap="round"/>
    <!-- جسم رجل الثلج -->
    <circle cx="80" cy="84" r="25" fill="#FFFFFF" stroke="#000" stroke-width="3"/>
    <circle cx="80" cy="48" r="18" fill="#FFFFFF" stroke="#000" stroke-width="3"/>
    <!-- أزرار -->
    <circle cx="80" cy="78" r="2.6" fill="#000"/>
    <circle cx="80" cy="88" r="2.6" fill="#000"/>
    <!-- وشاح أحمر -->
    <rect x="64" y="60" width="32" height="8" rx="4" fill="#E11D48" stroke="#000" stroke-width="2.4"/>
    <path d="M88 66 L94 82 L85 82 L82 67 Z" fill="#C81E3A" stroke="#000" stroke-width="2.2" stroke-linejoin="round"/>
    <!-- وجه -->
    <circle cx="74" cy="44" r="2.2" fill="#000"/>
    <circle cx="86" cy="44" r="2.2" fill="#000"/>
    <path d="M80 47 L93 50 L80 53 Z" fill="#FB923C" stroke="#000" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M74 54 Q80 58 86 54" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round"/>
    <!-- قبعة سوداء بشريط ذهبي -->
    <rect x="61" y="29" width="38" height="5.5" rx="2.5" fill="#1E293B" stroke="#000" stroke-width="2.4"/>
    <rect x="68" y="10" width="24" height="20" rx="2" fill="#1E293B" stroke="#000" stroke-width="2.4"/>
    <rect x="68" y="23" width="24" height="5" fill="#E11D48"/>
    <!-- شجرة صغيرة يمين -->
    <path d="M134 62 L148 106 L120 106 Z" fill="#126046" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="134" cy="59" r="3.5" fill="#FFDE00" stroke="#000" stroke-width="1.8"/>
  </svg>`;

  const SVG_LANTERN = `<svg viewBox="0 0 28 28" width="26" height="26" fill="none" aria-hidden="true">
    <path d="M11 4 C11 2, 17 2, 17 4" stroke="#000" stroke-width="2" stroke-linecap="round"/>
    <rect x="8" y="5" width="12" height="3.5" rx="1" fill="#C81E3A" stroke="#000" stroke-width="2"/>
    <rect x="7" y="8.5" width="14" height="13" rx="2" fill="#FEF08A" stroke="#000" stroke-width="2.2"/>
    <path d="M14 11.5 L15.5 15 L14 18.5 L12.5 15 Z" fill="#F59E0B"/>
    <rect x="6" y="21.5" width="16" height="3.5" rx="1" fill="#C81E3A" stroke="#000" stroke-width="2"/>
  </svg>`;

  const SVG_SEAL_READ = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#FFDE00" stroke="#000" stroke-width="2.2"/>
    <path d="M12 5 L13.8 9.2 L18.4 9.6 L14.9 12.6 L16 17.1 L12 14.7 L8 17.1 L9.1 12.6 L5.6 9.6 L10.2 9.2 Z" fill="#C81E3A" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/>
  </svg>`;

  const SVG_SEAL_FLAKE = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M12 3 V21 M4.2 7.5 L19.8 16.5 M19.8 7.5 L4.2 16.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".65"/>
    <circle cx="12" cy="12" r="2.2" fill="currentColor" opacity=".65"/>
  </svg>`;

  function buildBaubleSvg(color) {
    return `<svg viewBox="0 0 26 40" fill="none" aria-hidden="true">
      <line x1="13" y1="0" x2="13" y2="12" stroke="#000" stroke-width="2"/>
      <rect x="9.5" y="11" width="7" height="4" rx="1" fill="#FBBF24" stroke="#000" stroke-width="1.8"/>
      <circle cx="13" cy="25" r="10.5" fill="${color}" stroke="#000" stroke-width="2.4"/>
      <path d="M4.5 25 Q13 30 21.5 25" fill="none" stroke="#FFFDF5" stroke-width="2" opacity=".75"/>
      <ellipse cx="9.5" cy="20.5" rx="2.3" ry="3.2" fill="#FFF" opacity=".55" transform="rotate(-25 9.5 20.5)"/>
    </svg>`;
  }

  function buildGarlandSvg() {
    const colors = ['#E11D48', '#FBBF24', '#10B981', '#38BDF8', '#F97316', '#C81E3A', '#14B8A6'];
    const count = 26;
    const step = 1200 / count;
    let wire = 'M 0 2';
    let bulbs = '';
    for (let i = 0; i < count; i++) {
      const x1 = i * step;
      const mx = x1 + step / 2;
      const x2 = x1 + step;
      wire += ` Q ${mx.toFixed(1)} 10 ${x2.toFixed(1)} 2`;
      const col = colors[i % colors.length];
      const dur = (3.2 + (i % 5) * 0.45).toFixed(2);
      const del = ((i % 7) * 0.38).toFixed(2);
      bulbs += `
        <rect x="${(mx - 2.3).toFixed(1)}" y="6" width="4.6" height="3" rx="0.7" fill="#1E293B" stroke="#000" stroke-width=".6"/>
        <ellipse class="xmas-bulb" cx="${mx.toFixed(1)}" cy="13.2" rx="3.7" ry="5" fill="${col}" stroke="#000" stroke-width="1" style="color:${col};--dur:${dur}s;--del:${del}s"/>
        <ellipse cx="${(mx - 1.1).toFixed(1)}" cy="11.5" rx="1" ry="1.8" fill="#FFF" opacity=".6"/>`;
    }
    return `<svg viewBox="0 0 1200 22" preserveAspectRatio="none" aria-hidden="true">
      <path d="${wire}" fill="none" stroke="rgba(15,23,42,.62)" stroke-width="1.8"/>
      ${bulbs}
    </svg>`;
  }

  /* -------------------------------------------------------------------
     3) تزيين العناصر الثابتة (Aurora + Topbar Garland + Sidebar Bells/Hat/Toggle)
     ------------------------------------------------------------------- */
  function mountStaticDecor() {
    if (!document.getElementById('xmas-aurora')) {
      const au = document.createElement('div');
      au.id = 'xmas-aurora';
      au.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(au, document.body.firstChild);
    }

    const topbar = document.querySelector('.topbar');
    if (topbar && !topbar.querySelector('.xmas-garland')) {
      const g = document.createElement('div');
      g.className = 'xmas-garland';
      g.setAttribute('aria-hidden', 'true');
      g.innerHTML = buildGarlandSvg();
      topbar.appendChild(g);
    }

    const attachSantaHat = el => {
      if (!el || el.querySelector('.xmas-hat')) return;
      const hat = document.createElement('span');
      hat.className = 'xmas-hat';
      hat.setAttribute('aria-hidden', 'true');
      hat.innerHTML = `<svg viewBox="0 0 42 36" width="34" height="30" fill="none">
        <path d="M7 25 C10 10, 22 4, 35 11 C29 14, 28 20, 29 25 Z" fill="#C81E3A" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="4.5" y="23" width="26" height="7" rx="3.4" fill="#FFFDF5" stroke="#000" stroke-width="2.4"/>
        <circle cx="35" cy="12" r="4.5" fill="#FFFDF5" stroke="#000" stroke-width="2.3"/>
      </svg>`;
      el.appendChild(hat);
      el.style.cursor = 'pointer';
      el.addEventListener('click', () => {
        const r = el.getBoundingClientRect();
        spawnSparkles(r.left + r.width / 2, r.top + r.height / 2, 10);
      });
    };
    attachSantaHat(document.querySelector('.v5-rail-brand'));
    attachSantaHat(document.querySelector('.side-head .logo'));

    const tbBrand = document.querySelector('.v5-tb-brand');
    if (tbBrand && !tbBrand.querySelector('.xmas-bells')) {
      const bells = document.createElement('span');
      bells.className = 'xmas-bells';
      bells.setAttribute('aria-hidden', 'true');
      bells.innerHTML = SVG_BELLS;
      tbBrand.appendChild(bells);
    }

    const sideHead = document.querySelector('.side-head');
    if (sideHead && !sideHead.querySelector('.xmas-bells')) {
      const bells = document.createElement('span');
      bells.className = 'xmas-bells';
      bells.setAttribute('aria-hidden', 'true');
      bells.innerHTML = SVG_BELLS;
      const closeBtn = sideHead.querySelector('.side-close');
      if (closeBtn) sideHead.insertBefore(bells, closeBtn);
      else sideHead.appendChild(bells);
    }

  }

  /* -------------------------------------------------------------------
     4) العدّاد التنازلي الحيّ لعيد الميلاد ورأس السنة
     ------------------------------------------------------------------- */
  let cdTimer = null;
  function getHolidayTarget() {
    const now = new Date();
    const y = now.getFullYear();
    if (now.getMonth() === 0 && now.getDate() <= 2) {
      return { kind: 'today_ny', target: null, label: `سنة سعيدة ${y}! ✨` };
    }
    const xmas = new Date(y, 11, 25, 0, 0, 0);
    const xmasEnd = new Date(y, 11, 26, 0, 0, 0);
    const newYear = new Date(y + 1, 0, 1, 0, 0, 0);
    if (now < xmas) return { kind: 'xmas', target: xmas, label: 'باقي للكرسمس' };
    if (now < xmasEnd) return { kind: 'today_xmas', target: null, label: 'عيد ميلاد مجيد! 🎄' };
    return { kind: 'ny', target: newYear, label: `باقي لعام ${y + 1}` };
  }

  function updateCountdownDom() {
    const box = document.getElementById('xmasCountdown');
    if (!box) {
      if (cdTimer) { clearInterval(cdTimer); cdTimer = null; }
      return;
    }
    if (document.hidden) return;
    const info = getHolidayTarget();
    const lblEl = box.querySelector('.xmas-cd-lbl');
    const unitsEl = box.querySelector('.xmas-cd-units');
    if (!info.target) {
      if (lblEl) lblEl.textContent = info.label;
      if (unitsEl) unitsEl.hidden = true;
      return;
    }
    const diff = Math.max(0, info.target.getTime() - Date.now());
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const pad = v => String(v).padStart(2, '0');
    if (lblEl) lblEl.innerHTML = `<span aria-hidden="true">🎁</span><span>${info.label}</span>`;
    if (unitsEl) {
      unitsEl.hidden = false;
      unitsEl.innerHTML = `
        <span class="xmas-cd-box"><b>${pad(d)}</b><small>يوم</small></span>
        <span class="xmas-cd-box"><b>${pad(h)}</b><small>ساعة</small></span>
        <span class="xmas-cd-box"><b>${pad(m)}</b><small>دقيقة</small></span>
        <span class="xmas-cd-box"><b>${pad(s)}</b><small>ثانية</small></span>`;
    }
  }

  function ensureCountdownTicker() {
    clearInterval(cdTimer);
    if (document.getElementById('xmasCountdown')) {
      updateCountdownDom();
      cdTimer = setInterval(updateCountdownDom, 1000);
    }
  }

  /* -------------------------------------------------------------------
     5) تزيين كل صفحة وواجهة بتفاصيلها الخاصة (Home / Subject / Search / Empty / Modals)
     ------------------------------------------------------------------- */
  function decorateCurrentView() {
    const view = document.getElementById('view');
    if (!view) return;

    // 1) الصفحة الرئيسية: الهيرو + الشجرة التفاعلية + العدّاد التنازلي
    const hero = view.querySelector('.hero');
    if (hero && !hero.querySelector('.xmas-tree-scene')) {
      const snowCap = document.createElement('div');
      snowCap.className = 'xmas-hero-snow';
      snowCap.setAttribute('aria-hidden', 'true');
      snowCap.innerHTML = SVG_SNOW_CAP;
      hero.insertBefore(snowCap, hero.firstChild);

      // استبدال ورقة المربع الأحمر برجل ثلج صغير بقبعة سانتا كلوس وتفاعل سقوط الجزرة
      const deco = hero.querySelector('.deco');
      if (deco && !deco.querySelector('.xmas-deco-snowman')) {
        deco.removeAttribute('aria-hidden');
        deco.setAttribute('role', 'button');
        deco.setAttribute('tabindex', '0');
        deco.setAttribute('aria-label', 'رجل الثلج الصغير — اضغط لتقع الجزرة ويرجع يركبها');
        deco.title = 'اضغط على رجل الثلج ⛄';
        deco.innerHTML = SVG_DECO_SNOWMAN;
        let busyNose = false;
        const dropNose = () => {
          if (busyNose) return;
          busyNose = true;
          deco.classList.remove('nose-drop');
          void deco.offsetWidth;
          deco.classList.add('nose-drop');
          // شرارة لطيفة لحظة إعادة تركيب الجزرة على أنفه (~1.92 ثانية)
          setTimeout(() => {
            if (!deco.isConnected) return;
            const r = deco.getBoundingClientRect();
            spawnSparkles(r.left + r.width * 0.58, r.top + r.height * 0.56, 8);
          }, 1900);
          setTimeout(() => {
            deco.classList.remove('nose-drop');
            busyNose = false;
          }, 2300);
        };
        deco.addEventListener('click', dropNose);
        deco.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dropNose(); } });
      }

      const hills = document.createElement('div');
      hills.className = 'xmas-hero-hills';
      hills.setAttribute('aria-hidden', 'true');
      hills.innerHTML = SVG_HERO_HILLS;
      hero.appendChild(hills);

      const tree = document.createElement('div');
      tree.className = 'xmas-tree-scene';
      tree.setAttribute('role', 'button');
      tree.setAttribute('tabindex', '0');
      tree.setAttribute('aria-label', 'شجرة الأعياد — اضغط للاحتفال');
      tree.title = 'اضغط على الشجرة 🎄';
      tree.innerHTML = SVG_HERO_TREE;
      const triggerTree = () => {
        tree.classList.remove('shake');
        void tree.offsetWidth;
        tree.classList.add('shake');
        const r = tree.getBoundingClientRect();
        spawnSparkles(r.left + r.width * 0.5, r.top + r.height * 0.3, 14);
        if (window.__PDF_APP__ && window.__PDF_APP__.toast) {
          const msgs = [
            '🎄 كل عام وأنت بخير! نتمنى لك امتحانات سهلة وتفوقاً دائماً.',
            '❄️ موسم أعياد سعيد ودراسة ممتعة ومنظمة!',
            '✨ أعياد مباركة! شد حيلك، النجاح قريب.'
          ];
          window.__PDF_APP__.toast(msgs[Math.floor(Math.random() * msgs.length)], 'info', 3400);
        }
      };
      tree.addEventListener('click', triggerTree);
      tree.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerTree(); } });
      hero.appendChild(tree);

      const sticker = hero.querySelector('.sticker');
      const topRow = document.createElement('div');
      topRow.className = 'xmas-hero-top';
      if (sticker) {
        sticker.parentNode.insertBefore(topRow, sticker);
        topRow.appendChild(sticker);
      } else {
        hero.insertBefore(topRow, hero.querySelector('h1'));
      }
      const pill = document.createElement('span');
      pill.className = 'xmas-greet-pill';
      pill.innerHTML = `<span aria-hidden="true">🎄</span><span>كل عام وأنتم بخير • دراسة موفّقة دائماً</span><span aria-hidden="true">❄️</span>`;
      topRow.appendChild(pill);

      const cd = document.createElement('div');
      cd.className = 'xmas-countdown';
      cd.id = 'xmasCountdown';
      cd.innerHTML = `<span class="xmas-cd-lbl"></span><span class="xmas-cd-units"></span>`;
      const acts = hero.querySelector('.acts');
      if (acts) hero.insertBefore(cd, acts);
      else hero.appendChild(cd);
      ensureCountdownTicker();
    }

    // 1-ب) لوحة اليوم في V5 (Full-Bleed Broadsheet): بانر الكرسمس التفاعلي (شجرة + رجل الثلج بالجزرة + العدّاد التنازلي)
    const v5Grid = view.querySelector('.v5-grid');
    if (v5Grid && !view.querySelector('.v5-xmas-stage')) {
      const stage = document.createElement('section');
      stage.className = 'v5-xmas-stage';
      stage.setAttribute('aria-label', 'أجواء موسم الأعياد');

      const snowCap = document.createElement('div');
      snowCap.className = 'xmas-hero-snow';
      snowCap.setAttribute('aria-hidden', 'true');
      snowCap.innerHTML = SVG_SNOW_CAP;
      stage.appendChild(snowCap);

      const hills = document.createElement('div');
      hills.className = 'xmas-hero-hills';
      hills.setAttribute('aria-hidden', 'true');
      hills.innerHTML = SVG_HERO_HILLS;
      stage.appendChild(hills);

      const copy = document.createElement('div');
      copy.className = 'v5-xmas-copy';
      copy.innerHTML = `
        <span class="xmas-greet-pill"><span aria-hidden="true">🎄</span><span>كل عام وأنتم بخير • دراسة موفّقة دائماً</span><span aria-hidden="true">❄️</span></span>
        <div class="xmas-countdown" id="xmasCountdown"><span class="xmas-cd-lbl"></span><span class="xmas-cd-units"></span></div>`;
      stage.appendChild(copy);

      const art = document.createElement('div');
      art.className = 'v5-xmas-art';

      const tree = document.createElement('div');
      tree.className = 'v5-xmas-tree-slot';
      tree.setAttribute('role', 'button');
      tree.setAttribute('tabindex', '0');
      tree.setAttribute('aria-label', 'شجرة الأعياد — اضغط للاحتفال');
      tree.title = 'اضغط على الشجرة 🎄';
      tree.innerHTML = SVG_HERO_TREE;
      const triggerV5Tree = () => {
        tree.classList.remove('shake');
        void tree.offsetWidth;
        tree.classList.add('shake');
        const r = tree.getBoundingClientRect();
        spawnSparkles(r.left + r.width * 0.5, r.top + r.height * 0.3, 14);
        if (window.__PDF_APP__ && window.__PDF_APP__.toast) {
          const msgs = [
            '🎄 كل عام وأنت بخير! نتمنى لك امتحانات سهلة وتفوقاً دائماً.',
            '❄️ موسم أعياد سعيد ودراسة ممتعة ومنظمة!',
            '✨ أعياد مباركة! شد حيلك، النجاح قريب.'
          ];
          window.__PDF_APP__.toast(msgs[Math.floor(Math.random() * msgs.length)], 'info', 3400);
        }
      };
      tree.addEventListener('click', triggerV5Tree);
      tree.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerV5Tree(); } });

      const smBox = document.createElement('div');
      smBox.className = 'v5-xmas-snowman-box';
      smBox.setAttribute('role', 'button');
      smBox.setAttribute('tabindex', '0');
      smBox.setAttribute('aria-label', 'رجل الثلج الصغير — اضغط لتقع الجزرة ويرجع يركبها');
      smBox.title = 'اضغط على رجل الثلج ⛄';
      smBox.innerHTML = SVG_DECO_SNOWMAN;
      let busyV5Nose = false;
      const dropV5Nose = () => {
        if (busyV5Nose) return;
        busyV5Nose = true;
        smBox.classList.remove('nose-drop');
        void smBox.offsetWidth;
        smBox.classList.add('nose-drop');
        setTimeout(() => {
          if (!smBox.isConnected) return;
          const r = smBox.getBoundingClientRect();
          spawnSparkles(r.left + r.width * 0.58, r.top + r.height * 0.56, 8);
        }, 1900);
        setTimeout(() => {
          smBox.classList.remove('nose-drop');
          busyV5Nose = false;
        }, 2300);
      };
      smBox.addEventListener('click', dropV5Nose);
      smBox.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dropV5Nose(); } });

      art.appendChild(tree);
      art.appendChild(smBox);
      stage.appendChild(art);

      v5Grid.parentNode.insertBefore(stage, v5Grid);
      ensureCountdownTicker();
    }

    // 2) بطاقات الإحصائيات + بطاقات V5 (الجاهزية، هيرو المراجعة، إحصائيات أنا) -> فيونكة هدايا SVG
    view.querySelectorAll('.stat').forEach(stat => {
      if (stat.querySelector('.xmas-gift-bow')) return;
      const rib = document.createElement('span');
      rib.className = 'xmas-gift-ribbon';
      rib.setAttribute('aria-hidden', 'true');
      const bow = document.createElement('span');
      bow.className = 'xmas-gift-bow';
      bow.setAttribute('aria-hidden', 'true');
      bow.innerHTML = SVG_GIFT_BOW;
      stat.appendChild(rib);
      stat.appendChild(bow);
    });
    view.querySelectorAll('.v5-c02, .rev-hero, .me-mini-stat').forEach(el => {
      if (el.querySelector('.xmas-gift-bow')) return;
      const bow = document.createElement('span');
      bow.className = 'xmas-gift-bow';
      bow.setAttribute('aria-hidden', 'true');
      bow.innerHTML = SVG_GIFT_BOW;
      el.appendChild(bow);
    });

    // 3) بطاقات المواد -> غطاء ثلجي + كرة زينة متدلية بألوان متناوبة
    const baublePalette = ['#E11D48', '#38BDF8', '#FBBF24', '#10B981', '#C084FC'];
    view.querySelectorAll('.subj-card').forEach((card, i) => {
      if (card.querySelector('.xmas-bauble')) return;
      const cap = document.createElement('div');
      cap.className = 'xmas-card-snow';
      cap.setAttribute('aria-hidden', 'true');
      cap.innerHTML = SVG_SNOW_CAP;
      const bauble = document.createElement('div');
      bauble.className = 'xmas-bauble';
      bauble.setAttribute('aria-hidden', 'true');
      bauble.innerHTML = buildBaubleSvg(baublePalette[i % baublePalette.length]);
      card.appendChild(cap);
      card.appendChild(bauble);
    });

    // 4) صفحة المادة: ترويسة المادة V4/V5 (إكليل هولي + صقيع + شارة الاكتمال)
    const subjHead = view.querySelector('.subj-head, .subj-head-v3');
    if (subjHead && !subjHead.querySelector('.xmas-holly')) {
      const ic = document.createElement('div');
      ic.className = 'xmas-icicles';
      ic.setAttribute('aria-hidden', 'true');
      ic.innerHTML = SVG_ICICLES;
      const holly = document.createElement('div');
      holly.className = 'xmas-holly';
      holly.setAttribute('aria-hidden', 'true');
      holly.innerHTML = SVG_HOLLY;
      subjHead.appendChild(ic);
      subjHead.appendChild(holly);

      // إذا كانت كل محاضرات المادة مقروءة (مثال: 5/5) أضف شارة إنجاز شتوية
      const chips = subjHead.querySelector('.chips, .sh-meta');
      if (chips) {
        const m = chips.textContent.match(/(\d+)\s*\/\s*(\d+)/);
        if (m && Number(m[2]) > 0 && m[1] === m[2]) {
          const doneChip = document.createElement('span');
          doneChip.className = 'badge xmas-complete-chip';
          doneChip.textContent = '★ مكتملة';
          chips.appendChild(doneChip);
        }
      }
    }

    // 5) منطقة رفع الملفات (Dropzone) -> صندوق هدايا بفيونكة
    const dz = view.querySelector('.dropzone');
    if (dz && !dz.querySelector('.xmas-dz-bow')) {
      const bow = document.createElement('div');
      bow.className = 'xmas-dz-bow';
      bow.setAttribute('aria-hidden', 'true');
      bow.innerHTML = SVG_GIFT_BOW;
      dz.appendChild(bow);
    }

    // 6) بطاقات المحاضرات + صفوف الجدول السويسري V5 -> ختم نجمة ذهبية للمقروءة وندفة ثلج لغير المقروءة
    view.querySelectorAll('.lec').forEach(card => {
      if (card.querySelector('.xmas-lec-seal, .xmas-ledger-seal')) return;
      const isRead = card.classList.contains('is-read');
      const strip = card.querySelector('.strip');
      if (strip) {
        const seal = document.createElement('span');
        seal.className = 'xmas-lec-seal';
        seal.setAttribute('aria-hidden', 'true');
        seal.innerHTML = isRead ? SVG_SEAL_READ : SVG_SEAL_FLAKE;
        strip.appendChild(seal);
        return;
      }
      const thumbBadges = card.querySelector('.lec-thumb-badges');
      if (thumbBadges) {
        const seal = document.createElement('span');
        seal.className = 'xmas-lec-seal';
        seal.setAttribute('aria-hidden', 'true');
        seal.innerHTML = isRead ? SVG_SEAL_READ : SVG_SEAL_FLAKE;
        thumbBadges.appendChild(seal);
        return;
      }
      const ledgerTitle = card.querySelector('.v5-ledger-title');
      if (ledgerTitle) {
        const seal = document.createElement('span');
        seal.className = 'xmas-ledger-seal';
        seal.setAttribute('aria-hidden', 'true');
        seal.innerHTML = isRead ? SVG_SEAL_READ : SVG_SEAL_FLAKE;
        ledgerTitle.insertBefore(seal, ledgerTitle.firstChild);
        ledgerTitle.insertBefore(document.createTextNode(' '), seal.nextSibling);
      }
    });

    // 7) صفحة نتائج البحث -> فانوس شتوي بجانب العنوان
    const secTitle = view.querySelector('.section-title');
    if (secTitle && secTitle.textContent.includes('نتائج البحث') && !secTitle.querySelector('.xmas-lantern')) {
      const lan = document.createElement('span');
      lan.className = 'xmas-lantern';
      lan.setAttribute('aria-hidden', 'true');
      lan.innerHTML = SVG_LANTERN;
      secTitle.insertBefore(lan, secTitle.firstChild);
    }

    // 8) الحالات الفارغة (Empty View) -> مشهد رجل الثلج الملوّح والهدية
    view.querySelectorAll('.empty:not(.is-error)').forEach(emp => {
      if (emp.querySelector('.xmas-snowman-scene')) return;
      const sm = document.createElement('div');
      sm.className = 'xmas-snowman-scene';
      sm.setAttribute('aria-hidden', 'true');
      sm.innerHTML = SVG_SNOWMAN;
      emp.insertBefore(sm, emp.firstChild);
    });
  }

  function decorateModalRoot() {
    const vh = document.querySelector('#modalRoot .viewer-head');
    if (vh && !vh.querySelector('.xmas-viewer-stripe')) {
      const st = document.createElement('div');
      st.className = 'xmas-viewer-stripe';
      st.setAttribute('aria-hidden', 'true');
      vh.insertBefore(st, vh.firstChild);
    }
  }

  /* -------------------------------------------------------------------
     6) محرك الثلج ثلاثي العمق (بلورات سداسية متفرعة + ندف ناعمة)
     ------------------------------------------------------------------- */
  let snowCanvas = null, snowCtx = null, flakes = [], rafId = 0, lastT = 0, lastDraw = 0, scrollPause = false, scrollPauseT = null;

  function initFlakes(w, h) {
    const mobile = w < 768;
    const count = mobile ? 16 : 44;
    flakes = [];
    for (let i = 0; i < count; i++) {
      // 3 طبقات عمق: 0 بعيدة، 1 متوسطة، 2 قريبة
      const depth = i % 3;
      const crystal = depth === 2 && i % 2 === 0;
      const r = crystal
        ? (4.2 + Math.random() * 2.4)
        : (depth === 0 ? 1.2 + Math.random() * 1.1 : depth === 1 ? 2.1 + Math.random() * 1.3 : 3.0 + Math.random() * 1.4);
      flakes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r,
        vy: (depth === 0 ? 12 : depth === 1 ? 20 : 30) + Math.random() * 12,
        vx: (Math.random() - 0.5) * (depth === 2 ? 14 : 8),
        sway: depth === 0 ? 6 : depth === 1 ? 12 : 18,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 0.85,
        alpha: depth === 0 ? 0.34 : depth === 1 ? 0.52 : 0.72,
        crystal
      });
    }
  }

  function resizeSnow() {
    if (!snowCanvas) return;
    const dpr = window.innerWidth < 768 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    snowCanvas.width = Math.max(1, Math.floor(w * dpr));
    snowCanvas.height = Math.max(1, Math.floor(h * dpr));
    snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!flakes.length) initFlakes(w, h);
  }

  function drawDetailedCrystal(ctx, x, y, r, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    const bPos = r * 0.58;
    const bLen = r * 0.32;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r, 0);
      ctx.moveTo(bPos, 0);
      ctx.lineTo(bPos + bLen * 0.7, -bLen * 0.7);
      ctx.moveTo(bPos, 0);
      ctx.lineTo(bPos + bLen * 0.7, bLen * 0.7);
      ctx.stroke();
      ctx.rotate(Math.PI / 3);
    }
    ctx.restore();
  }

  function snowLoop(ts) {
    rafId = 0;
    if (!isSnowOn() || document.hidden || nyActiveModal || document.body.classList.contains('viewer-open')) return;
    if (scrollPause) { rafId = requestAnimationFrame(snowLoop); lastT = ts; return; }
    const isMobSnow = window.innerWidth < 768;
    if (isMobSnow && lastDraw && (ts - lastDraw) < 32) {
      rafId = requestAnimationFrame(snowLoop);
      return;
    }
    lastDraw = ts;
    const dt = lastT ? Math.min(0.06, (ts - lastT) / 1000) : 0.016;
    lastT = ts;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const isDark = root.dataset.theme === 'dark';

    snowCtx.clearRect(0, 0, w, h);
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.phase += dt * 1.1;
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(f.phase) * f.sway) * dt;
      f.rot += f.vrot * dt;

      if (f.y > h + 14) { f.y = -14; f.x = Math.random() * w; }
      if (f.x > w + 16) f.x = -16;
      else if (f.x < -16) f.x = w + 16;

      if (f.crystal) {
        snowCtx.strokeStyle = isDark
          ? `rgba(224, 242, 254, ${(f.alpha * 0.85).toFixed(2)})`
          : `rgba(71, 128, 184, ${(f.alpha * 0.58).toFixed(2)})`;
        drawDetailedCrystal(snowCtx, f.x, f.y, f.r, f.rot);
      } else {
        snowCtx.beginPath();
        snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        snowCtx.fillStyle = isDark
          ? `rgba(241, 245, 249, ${(f.alpha * 0.82).toFixed(2)})`
          : `rgba(116, 158, 204, ${(f.alpha * 0.55).toFixed(2)})`;
        snowCtx.fill();
      }
    }
    rafId = requestAnimationFrame(snowLoop);
  }

  function startSnow() {
    if (!isSnowOn()) return;
    if (!snowCanvas) {
      snowCanvas = document.createElement('canvas');
      snowCanvas.id = 'xmas-snow-canvas';
      snowCanvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(snowCanvas);
      snowCtx = snowCanvas.getContext('2d');
      resizeSnow();
    }
    if (!rafId && !document.hidden && !nyActiveModal && !document.body.classList.contains('viewer-open')) {
      lastT = 0;
      rafId = requestAnimationFrame(snowLoop);
    }
  }

  function stopSnow() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (snowCtx && snowCanvas) snowCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  /* -------------------------------------------------------------------
     7) شرارات احتفالية لطيفة (عند النقر على الشجرة أو إتمام محاضرة)
     ------------------------------------------------------------------- */
  function spawnSparkles(x, y, count = 10) {
    if (prefersReduced()) return;
    const symbols = ['✦', '❄', '★', '✧', '✶'];
    const colors = ['#F59E0B', '#E11D48', '#10B981', '#38BDF8', '#FBBF24'];
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'xmas-spark';
      el.setAttribute('aria-hidden', 'true');
      el.textContent = symbols[i % symbols.length];
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 28 + Math.random() * 34;
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.color = colors[i % colors.length];
      el.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
      el.style.setProperty('--dy', Math.round(Math.sin(ang) * dist - 14) + 'px');
      el.style.setProperty('--rot', Math.round((Math.random() - 0.5) * 160) + 'deg');
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 750);
    }
  }


  /* -------------------------------------------------------------------
     7.5) عدّاد داخلي مخفي لتهنئة رأس السنة 2027 (لمدة 48 ساعة فقط)
          - يبدأ بصمت بعد اكتمال تحميل التطبيق
          - يفعّل تلقائياً الساعة 12:00 منتصف ليل 2027/01/01 ولمدة 48 ساعة
          - يظهر مرة واحدة فقط لكل مستخدم، وبعد انتهاء الـ 48 ساعة يختفي للأبد
     ------------------------------------------------------------------- */
  const NY_START = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
  const NY_END = NY_START + 48 * 60 * 60 * 1000; // 48 ساعة بالضبط -> 2027/01/03 00:00:00
  const NY_SEEN_KEY = 'pdf-ny2027-seen-v1';

  const NY_WISHES = [
    '🌟 عام 2027 هو عام تفوّقك! درجات عالية، فهم عميق، ونجاح يفرحك ويفرح أهلك.',
    '🚀 خطوة ورا خطوة، محاضرة ورا محاضرة — 2027 ستكون السنة التي تحقق فيها أكبر أهدافك.',
    '💡 راحة بال، تركيز صافي، وامتحانات تمرّ عليك بسهولة وثقة تامة طوال 2027.',
    '🎓 سنة جديدة تفتح لك أبواب الفرص والتميّز — استعد لإنجازات تفتخر بها لسنوات!',
    '✨ عسى أن يحمل لك 2027 أياماً جميلة، أصدقاء أوفياء، وتوفيقاً يرافقك في كل طريق.',
    '🏆 كل تعبك وسهرك بالدراسة لن يضيع؛ 2027 هي سنة الحصاد والنجاح المستحق.',
    '📚 بداية جديدة بطاقة متجددة — اجعل 2027 أجمل وأنجح فصل في مسيرتك الجامعية.'
  ];

  let nyInternalTimer = null;
  let nyShownMemory = false;
  let nyActiveModal = null;

  function hasSeenNY2027() {
    if (nyShownMemory) return true;
    try { return localStorage.getItem(NY_SEEN_KEY) === '1'; } catch (e) { return false; }
  }
  function markSeenNY2027() {
    nyShownMemory = true;
    try { localStorage.setItem(NY_SEEN_KEY, '1'); } catch (e) {}
  }

  function openNewYear2027Modal(isPreview = false) {
    if (nyActiveModal) return;
    if (!isPreview) {
      const now = Date.now();
      if (now < NY_START || now >= NY_END || hasSeenNY2027()) return;
      markSeenNY2027();
    }

    // إيقاف الثلج مؤقتاً أثناء الألعاب النارية لصفاء الأداء
    stopSnow();

    const overlay = document.createElement('div');
    overlay.className = 'ny27-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'تهنئة العام الجديد 2027');

    const fwCanvas = document.createElement('canvas');
    fwCanvas.id = 'ny27-fw-canvas';
    fwCanvas.setAttribute('aria-hidden', 'true');

    let wishIdx = Math.floor(Math.random() * NY_WISHES.length);
    let wishOpened = false;

    overlay.innerHTML = `
      <div class="ny27-card">
        <div class="ny27-banner">
          <button type="button" class="ny27-close" id="ny27Close" aria-label="إغلاق التهنئة">✕</button>
          <div class="ny27-year-badge" id="ny27Badge" role="button" tabindex="0" title="اضغط لإطلاق الألعاب النارية 🎆">✨ 2027 ✨</div>
          <h2>كل عام وأنتم بألف خير! 🎉</h2>
          <div class="ny27-sub">أهلاً بعامٍ جديد مليء بالطموح والنجاح</div>
        </div>
        <div class="ny27-body">
          <p class="ny27-msg">
            بمناسبة حلول <b>عام 2027</b>، نتمنى لك سنة استثنائية مليئة بالتوفيق والتفوّق الدراسي، وأياماً هادئة تحقق فيها كل ما تطمح إليه وتفخر بإنجازاتك فيها.
          </p>
          <div class="ny27-wish-box" id="ny27WishBox">
            <span class="ny27-wish-lbl" id="ny27WishLbl">🎁 هدية بداية السنة لك</span>
            <div class="ny27-wish-text" id="ny27WishText" hidden></div>
            <button type="button" class="btn btn-sm btn-yellow" id="ny27WishBtn">✨ افتح أمنيتك لعام 2027</button>
          </div>
          <div class="ny27-acts">
            <button type="button" class="btn btn-lg btn-mint" id="ny27StartBtn">🚀 ابدأ عامك الجديد</button>
            <button type="button" class="btn btn-lg btn-purple ny27-fw-btn" id="ny27FwBtn" title="أطلق الألعاب النارية" aria-label="أطلق الألعاب النارية">🎆</button>
          </div>
        </div>
      </div>`;

    overlay.insertBefore(fwCanvas, overlay.firstChild);
    document.body.appendChild(overlay);
    nyActiveModal = overlay;

    /* ----- محرك الألعاب النارية الخفيف على Canvas ----- */
    const fwCtx = fwCanvas.getContext('2d');
    const particles = [];
    let fwRaf = 0;
    let fwClosed = false;
    const fwColors = ['#FFDE00', '#FF5E5B', '#00F5D4', '#38BDF8', '#C084FC', '#FB923C', '#FFFFFF'];

    function resizeFw() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      fwCanvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      fwCanvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      fwCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resizeFw();

    function launchBurst(x, y, count = 28) {
      if (prefersReduced() || fwClosed) return;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const spd = 2.2 + Math.random() * 4.6;
        particles.push({
          x, y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.2,
          size: 2.5 + Math.random() * 3.2,
          color: fwColors[Math.floor(Math.random() * fwColors.length)],
          alpha: 1,
          decay: 0.014 + Math.random() * 0.012,
          square: i % 2 === 0
        });
      }
      if (!fwRaf) fwRaf = requestAnimationFrame(fwLoop);
    }

    function fwLoop() {
      fwRaf = 0;
      if (fwClosed) return;
      fwCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.982;
        p.vy = p.vy * 0.982 + 0.095;
        p.alpha -= p.decay;
        if (p.alpha <= 0.02) { particles.splice(i, 1); continue; }
        fwCtx.globalAlpha = p.alpha;
        fwCtx.fillStyle = p.color;
        if (p.square) fwCtx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        else {
          fwCtx.beginPath();
          fwCtx.arc(p.x, p.y, p.size * 0.55, 0, Math.PI * 2);
          fwCtx.fill();
        }
      }
      fwCtx.globalAlpha = 1;
      if (particles.length) fwRaf = requestAnimationFrame(fwLoop);
    }

    // إطلاق 3 طلقات احتفالية متتابعة عند الفتح
    const w0 = window.innerWidth, h0 = window.innerHeight;
    launchBurst(w0 * 0.25, h0 * 0.26, 26);
    setTimeout(() => launchBurst(w0 * 0.75, h0 * 0.24, 26), 240);
    setTimeout(() => launchBurst(w0 * 0.5, h0 * 0.18, 34), 520);

    const onFwResize = () => resizeFw();
    window.addEventListener('resize', onFwResize);

    function closeNYModal() {
      if (fwClosed) return;
      fwClosed = true;
      if (fwRaf) cancelAnimationFrame(fwRaf);
      window.removeEventListener('resize', onFwResize);
      document.removeEventListener('keydown', onEscNY);
      overlay.classList.add('leaving');
      setTimeout(() => {
        overlay.remove();
        fwCanvas.remove();
        nyActiveModal = null;
        if (isSnowOn() && !document.body.classList.contains('viewer-open')) startSnow();
      }, 220);
    }

    function onEscNY(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNYModal(); }
    }
    document.addEventListener('keydown', onEscNY);

    overlay.addEventListener('mousedown', e => {
      if (e.target === overlay) closeNYModal();
    });
    overlay.querySelector('#ny27Close').addEventListener('click', closeNYModal);
    overlay.querySelector('#ny27StartBtn').addEventListener('click', closeNYModal);

    const wishBox = overlay.querySelector('#ny27WishBox');
    const wishLbl = overlay.querySelector('#ny27WishLbl');
    const wishText = overlay.querySelector('#ny27WishText');
    const wishBtn = overlay.querySelector('#ny27WishBtn');

    function revealWish() {
      if (wishOpened) wishIdx = (wishIdx + 1) % NY_WISHES.length;
      wishOpened = true;
      wishBox.classList.add('opened');
      wishLbl.textContent = '✨ أمنيتك لعام 2027';
      wishText.hidden = false;
      wishText.style.animation = 'none';
      void wishText.offsetWidth;
      wishText.style.animation = '';
      wishText.textContent = NY_WISHES[wishIdx];
      wishBtn.textContent = '🔄 اسحب أمنية أخرى';
      const r = wishBox.getBoundingClientRect();
      launchBurst(r.left + r.width / 2, r.top + r.height / 2, 24);
      spawnSparkles(r.left + r.width / 2, r.top + 10, 10);
    }
    wishBtn.addEventListener('click', revealWish);

    const fireRandom = () => {
      const rx = window.innerWidth * (0.18 + Math.random() * 0.64);
      const ry = window.innerHeight * (0.14 + Math.random() * 0.36);
      launchBurst(rx, ry, 32);
    };
    overlay.querySelector('#ny27FwBtn').addEventListener('click', () => {
      fireRandom();
      setTimeout(fireRandom, 180);
    });
    const badge = overlay.querySelector('#ny27Badge');
    badge.addEventListener('click', () => {
      const r = badge.getBoundingClientRect();
      launchBurst(r.left + r.width / 2, r.top + r.height / 2, 30);
    });
    badge.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fireRandom(); }
    });
  }

  function isAppBusyWithModal() {
    const mr = document.getElementById('modalRoot');
    return document.body.classList.contains('viewer-open') || (mr && mr.children.length > 0);
  }

  function scheduleHiddenNewYearTimer() {
    clearTimeout(nyInternalTimer);
    nyInternalTimer = null;

    const now = Date.now();
    // بعد انتهاء الـ 48 ساعة تختفي للأبد ولا تطلع لأي شخص
    if (now >= NY_END || hasSeenNY2027()) return;

    if (now >= NY_START && now < NY_END) {
      // داخل نافذة الـ 48 ساعة: إذا كان المستخدم يقرأ محاضرة حالياً ننتظر حتى يغلق العارض
      if (isAppBusyWithModal()) {
        nyInternalTimer = setTimeout(scheduleHiddenNewYearTimer, 2000);
        return;
      }
      openNewYear2027Modal(false);
      return;
    }

    // قبل منتصف ليل 2027/01/01: عداد داخلي صامت مجزّأ حتى لا يتجاوز حد setTimeout
    const remaining = NY_START - now;
    const nextDelay = Math.min(remaining, 3600000); // فحص كل ساعة كحد أقصى ثم اللحظة الدقيقة
    nyInternalTimer = setTimeout(scheduleHiddenNewYearTimer, Math.max(250, nextDelay));
  }

  function startHiddenNYWatcherAfterLoad() {
    if (Date.now() >= NY_END || hasSeenNY2027()) return;

    const onVis = () => {
      if (Date.now() >= NY_END || hasSeenNY2027()) {
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('focus', onFocus);
        return;
      }
      if (!document.hidden) scheduleHiddenNewYearTimer();
    };
    const onFocus = () => {
      if (Date.now() >= NY_END || hasSeenNY2027()) {
        document.removeEventListener('visibilitychange', onVis);
        window.removeEventListener('focus', onFocus);
        return;
      }
      scheduleHiddenNewYearTimer();
    };

    const runWhenReady = () => {
      let tries = 0;
      const waitAppShell = () => {
        const loadingSpinner = document.querySelector('#view .loading');
        if (loadingSpinner && tries < 20) {
          tries++;
          setTimeout(waitAppShell, 150);
          return;
        }
        setTimeout(scheduleHiddenNewYearTimer, 350);
      };
      waitAppShell();
    };

    if (document.readyState === 'complete') runWhenReady();
    else window.addEventListener('load', runWhenReady, { once: true });

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
  }

  /* -------------------------------------------------------------------
     8) الإقلاع والتشغيل الكامل الافتراضي
     ------------------------------------------------------------------- */
  function boot() {
    injectCSS();
    mountStaticDecor();
    root.classList.add('xmas-on');
    decorateCurrentView();
    decorateModalRoot();
    if (isSnowOn()) startSnow();
    startHiddenNYWatcherAfterLoad();

    const viewEl = document.getElementById('view');
    if (viewEl && 'MutationObserver' in window) {
      let pending = false;
      new MutationObserver(() => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; decorateCurrentView(); });
      }).observe(viewEl, { childList: true });
    }

    const modalRoot = document.getElementById('modalRoot');
    if (modalRoot && 'MutationObserver' in window) {
      new MutationObserver(() => decorateModalRoot()).observe(modalRoot, { childList: true });
    }

    if ('MutationObserver' in window) {
      new MutationObserver(() => {
        if (!isSnowOn()) return;
        if (document.body.classList.contains('viewer-open')) stopSnow();
        else startSnow();
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopSnow();
      else if (isSnowOn()) startSnow();
    });

    // إيقاف رسم الثلج لثوانٍ معدودة أثناء التمرير السريع على الموبايل لتمرير 60fps ناعم
    window.addEventListener('scroll', () => {
      if (window.innerWidth >= 768) return;
      scrollPause = true;
      clearTimeout(scrollPauseT);
      scrollPauseT = setTimeout(() => { scrollPause = false; }, 160);
    }, { passive: true });

    let rzT = null;
    window.addEventListener('resize', () => {
      clearTimeout(rzT);
      rzT = setTimeout(() => {
        if (!snowCanvas) return;
        flakes = [];
        resizeSnow();
      }, 180);
    });

    document.addEventListener('click', e => {
      if (!(e.target instanceof Element)) return;
      const btn = e.target.closest('[data-action="toggle-read"]');
      if (btn && btn.getAttribute('aria-pressed') === 'false') {
        const r = btn.getBoundingClientRect();
        spawnSparkles(r.left + r.width / 2, r.top + r.height / 2, 10);
      }
    }, true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
