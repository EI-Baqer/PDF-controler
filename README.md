<div align="center">

<img src="./assets/banner.png" alt="مكتبة المحاضرات — PDF-Controler" width="100%" />

<br />

# 📚 مكتبة المحاضرات — PDF-Controler

**تطبيق ويب تقدمي (PWA) بتصميم Neo-Brutalism ودعم كامل للعربية (`RTL`) لتنظيم محاضرات الجامعة (PDF) حسب المواد، قراءتها بدون إنترنت، ومزامنتها تلقائياً بين الموبايل والكمبيوتر عبر Google Drive.**

<p>
  <a href="https://ei-baqer.github.io/PDF-controler/">
    <img src="https://img.shields.io/badge/🚀_افتح_التطبيق_مباشرة-FFDE00?style=for-the-badge&logo=googlechrome&logoColor=000000" alt="Live Demo" />
  </a>
  <a href="https://ei-baqer.github.io/PDF-controler/privacy.html">
    <img src="https://img.shields.io/badge/🛡️_سياسة_الخصوصية-00F5D4?style=for-the-badge&logoColor=000000" alt="Privacy Policy" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/PWA-Offline--First-A855F7?style=flat-square" alt="PWA Offline-First" />
  <img src="https://img.shields.io/badge/Sync-Google%20Drive%20API-3B82F6?style=flat-square&logo=googledrive&logoColor=white" alt="Google Drive Sync" />
  <img src="https://img.shields.io/badge/Viewer-PDF.js-FF5E5B?style=flat-square" alt="PDF.js" />
  <img src="https://img.shields.io/badge/Storage-IndexedDB-000000?style=flat-square" alt="IndexedDB" />
  <img src="https://img.shields.io/badge/Design-Neo--Brutalism%20RTL-FFDE00?style=flat-square" alt="Neo-Brutalism RTL" />
</p>

</div>

---

## ✨ أبرز المميزات

| الميزة | التفاصيل |
| :--- | :--- |
| **🎨 هوية Neo-Brutalism المجددة (البوب العصري × بنفسجي دخاني)** | ألوان متناغمة كلياً بين الوضع الفاتح (`#F2F0EC` + فلامنجو + ليموني + كوبالت) والوضع الغامق (`#262130` بنفسجي دخاني مريح للعين بظلال صلبة واضحة) مع 5 ألوان تمييز قابلة للتخصيص. |
| **🏠 لوحة «اليوم» + المخطّط الذكي للامتحانات** | تعرض «تابع من حيث توقفت» بمصغّر الصفحة الأولى، «خطة اليوم للامتحان» الموزّعة تلقائياً مع إعادة التوزيع بضغطة زر، مؤشر جاهزية الامتحان (`0–100%`)، وخريطة نشاط آخر 7 أيام. |
| **🔍 محرك البحث العميق داخل كل ملفات PDF** | فهرسة نص جميع صفحات الـ PDF محلياً في `IndexedDB` — ابحث عن أي مصطلح عبر المكتبة كلها أو من `Ctrl+K` واقفز مباشرة للصفحة المطابقة مع التظليل. |
| **🧠 استوديو البطاقات المرئية (Image Occlusion + SM-2 + Anki)** | شرائط الإخفاء تتحوّل تلقائياً إلى بطاقات مقصوصة تُراجع بخوارزمية SM-2 (`أعده / صعب / جيد / سهل`) مع بطاقات سؤال/جواب وتصدير مباشر إلى **Anki (`.tsv`)**. |
| **📖 استوديو قراءة PDF المتقدم** | شاشة مقسومة مع دفتر ملاحظات مربوط بـ `[ص X]`، قص لقطات من السلايدات، 4 أوضاع ورق (`أبيض / دافئ Sepia / رمادي / ليلي`)، قص الهوامش تلقائياً للموبايل، معرض مصغّرات الصفحات، وملاحظات صوتية أوفلاين (`🎙️`). |
| **🎧 غرفة التركيز + مولّد ملزمة ليلة الامتحان** | مؤقت تركيز (`25/5`، `50/10`، `90/15`) مع أصوات طبيعية مولّدة أوفلاين بـ Web Audio API (`مطر`، `ضوضاء بنية`، `أجواء مكتبة`) + توليد ملزمة مراجعة جاهزة للطباعة أو الحفظ كـ PDF. |
| **🗂️ فصول دراسية (كورسات) + أقسام داخل المادة** | تصفية المواد حسب الكورس/الفصل الدراسي وتجميع المحاضرات داخل كل مادة في أقسام قابلة للطي (`نظري`، `عملي`، `ملخصات`). |
| **☁️ مزامنة سحابية شاملة عبر Google Drive** | مزامنة تلقائية للمواد، المحاضرات، الملاحظات، الإشارات، الجدول الدراسي، وتقدم المراجعة وساعات الدراسة عبر مجلد خاص بصلاحية `drive.file` الآمنة. |
| **⚡ يعمل بدون إنترنت (Offline-First)** | بعد أول زيارة يعمل التطبيق وتفتح جميع محاضراتك أوفلاين 100% بفضل `Service Worker` و`IndexedDB`. |
| **📖 عارض PDF.js متكامل** | رسم كسول، تكبير بالقرص، وضع ليلي للصفحات، تدوير 90°، فهرس عناوين PDF، تظليل وملاحظات لاصقة، ومؤقت بومودورو مدمج. |
| **🎨 ألوان تمييز مخصصة + وضع ليلي** | نظام تصميم Neo-Brutalism 2.0 مع 5 ألوان رئيسية قابلة للتخصيص والوضع الليلي. |
| **💾 نسخ احتياطي ومشاركة مع الزملاء** | تصدير/استيراد نسخة كاملة أو **تصدير مادة واحدة** كملف `.json`، وتصدير الجدول كصورة PNG أو ملف تقويم `.ics`. |
| **📲 قابل للتثبيت كتطبيق (PWA)** | يدعم التثبيت على Android وiOS والكمبيوتر، واستقبال ملفات PDF عبر المشاركة من تطبيقات النظام. |

---

## 🔒 الخصوصية والأمان

* **ملفاتك ملكك بالكامل:** تُحفظ جميع الملفات محلياً في متصفحك (`IndexedDB`)، وعند تفعيل المزامنة تُرفع فقط إلى مجلد مخصص داخل **Google Drive الخاص بك** بدون أي سيرفر وسيط.
* **صلاحية محدودة (`drive.file`):** التطبيق يرى فقط المجلد والملفات التي ينشئها بنفسه، ولا يمكنه الاطلاع على أي ملفات أخرى في حسابك.
* يمكنك الاطلاع على التفاصيل الكاملة في صفحة [**سياسة الخصوصية**](https://ei-baqer.github.io/PDF-controler/privacy.html).

---

## 🗂️ هيكل المشروع

```text
.
├── index.html              # هيكل الصفحة فقط (HTML) ويحمّل ملفات CSS وJS أدناه
├── css/
│   ├── app.css             # تنسيقات التطبيق الأساسية (Neo-Brutalism RTL + عارض PDF + الجدول)
│   ├── tokens.css          # Design Tokens: الارتفاعات الثلاثة (L0/L1/L2) و5 ألوان تمييز والوضع الليلي
│   └── v3.css              # واجهات V3: لوحة اليوم، شريط الموبايل، المصغّرات، مركز المراجعة، Ctrl+K
├── privacy.html            # صفحة سياسة الخصوصية (عربي + ملخص إنجليزي)
├── manifest.json           # إعدادات الـ PWA (الاسم، الألوان، الأيقونات، RTL)
├── sw.js                   # Service Worker (Cache-First للعمل أوفلاين + استثناء Google APIs)
├── .nojekyll               # يمنع Jekyll من معالجة الملفات على GitHub Pages
├── README.md               # توثيق المشروع
├── js/
│   ├── app.js              # منطق التطبيق، الواجهات، واستوديو قراءة PDF (الشاشة المقسومة، القص، الصوتيات)
│   ├── study-engine.js     # محرك البحث العميق FTS، بطاقات Image Occlusion + SM-2، مخطّط الامتحانات، الأصوات المحيطية
│   ├── drive-config.js     # إعدادات Google OAuth Client ID ومجلد المزامنة
│   ├── drive-sync.js       # محرك تسجيل الدخول والمزامنة ثنائية الاتجاه (دمج على مستوى الحقول)
│   └── holiday-xmas.js     # ثيم الأعياد (يعمل تلقائياً 10 ديسمبر – 3 يناير 2027 ثم رسالة وداع وينتهي نهائياً)
├── assets/
│   ├── banner.png          # بانر المشروع للـ README
│   ├── icon.svg            # الأيقونة الأصلية (Neo-Brutalism)
│   ├── icon-192.png        # أيقونة PWA 192×192
│   ├── icon-512.png        # أيقونة PWA 512×512 (any + maskable)
│   ├── apple-touch-icon.png# أيقونة iOS 180×180
│   └── fonts/              # خطوط Cairo و JetBrains Mono محلياً للعمل أوفلاين
└── lib/
    ├── pdf.min.js          # PDF.js v3.11.174 (Apache-2.0) — يُحمَّل عند فتح أول محاضرة فقط
    ├── pdf.worker.min.js
    └── lucide.min.js       # أيقونات Lucide v0.469.0 (ISC)
```

> **ملاحظة:** جميع المكتبات والخطوط مضمّنة محلياً داخل `lib/` و`assets/fonts/` بمسارات نسبية (`./...`) ليعمل التطبيق أوفلاين 100% وعلى أي مسار فرعي في GitHub Pages.

---

## 📲 تثبيت التطبيق على أجهزتك

<details>
<summary><b>🤖 Android (Chrome / Edge / Samsung Internet)</b></summary>

1. افتح رابط التطبيق: `https://ei-baqer.github.io/PDF-controler/`
2. اضغط زر **«تثبيت التطبيق»** في الشريط العلوي (أو القائمة `⋮` ← **إضافة إلى الشاشة الرئيسية**).
3. أكّد التثبيت ليظهر التطبيق بين تطبيقات جهازك.

</details>

<details>
<summary><b>🍎 iPhone / iPad (Safari فقط)</b></summary>

1. افتح الرابط في متصفح **Safari**.
2. اضغط زر **المشاركة (Share)** ⬆️ أسفل الشاشة.
3. اختر **«إضافة إلى الشاشة الرئيسية» (Add to Home Screen)** ثم **إضافة (Add)**.

</details>

<details>
<summary><b>💻 Windows / macOS / Linux (Chrome أو Edge)</b></summary>

1. افتح الرابط ثم اضغط زر **«تثبيت التطبيق»** في الشريط العلوي أو أيقونة التثبيت `⊕` في شريط العنوان.
2. أكّد التثبيت ليفتح التطبيق في نافذة مستقلة ويظهر في قائمة التطبيقات.

</details>

---

## 💻 التشغيل المحلي والتطوير

لتشغيل المشروع محلياً مع تفعيل `Service Worker` ومزامنة Google Drive:

```bash
# استنساخ المستودع
git clone https://github.com/ei-baqer/PDF-controler.git
cd PDF-controler

# تشغيل سيرفر محلي على المنفذ 8000 (Node.js)
npx serve . -p 8000

# أو باستخدام بايثون
python -m http.server 8000
```

ثم افتح المتصفح على: `http://localhost:8000`

### 🔄 إصدار تحديث جديد
عند تعديل أي ملف في المشروع:
1. ارفع رقم `CACHE_VERSION` داخل ملف `sw.js` (مثلاً من `'v44'` إلى `'v45'`) ورقم `?v=` لملفات `css/app.css` و`js/*.js` في `index.html`.
2. ارفع التغييرات إلى GitHub عبر `git push`.
3. سيصل التحديث تلقائياً لجميع المستخدمين في زيارتهم التالية دون فقدان أي محاضرة.

---

## 🛠️ التقنيات المستخدمة والتراخيص

* **HTML5 / CSS3 / Vanilla JavaScript** — بدون إطارات عمل ثقيلة لضمان أقصى سرعة.
* **[PDF.js](https://github.com/mozilla/pdf.js)** — Apache License 2.0
* **[Lucide Icons](https://lucide.dev)** — ISC License
* **[Google Drive API & GIS](https://developers.google.com/drive)** — لمزامنة الملفات عبر حساب المستخدم.
* **خطا [Cairo](https://fonts.google.com/specimen/Cairo) و[JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono)** — SIL Open Font License 1.1
