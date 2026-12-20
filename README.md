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
| **☁️ مزامنة سحابية عبر Google Drive** | سجّل الدخول بحساب Google لتتزامن موادك ومحاضراتك وآخر صفحة وصلت إليها تلقائياً بين الموبايل واللابتوب (مساحة **15 GB** مجانية بحسابك الخاص وبصلاحية `drive.file` الآمنة). |
| **⚡ يعمل بدون إنترنت (Offline-First)** | بعد أول زيارة يعمل التطبيق وتفتح جميع محاضراتك أوفلاين 100% بفضل `Service Worker` و`IndexedDB`. |
| **📖 عارض PDF.js مدمج وسلس** | يعمل بكفاءة على Android وiOS والكمبيوتر مع رسم كسول للصفحات لتوفير الذاكرة، وتكبير/تصغير، وملاءمة العرض، وقرص الأصابع (**Pinch Zoom**). |
| **🔖 استئناف القراءة تلقائياً** | يحفظ آخر صفحة وصلت إليها في كل محاضرة ويفتحها لك مباشرة عند العودة. |
| **🗂️ تنظيم ذكي للمواد الدراسية** | ألوان وأيقونات مخصصة لكل مادة، عدّاد للمحاضرات، تتبّع نسبة الإنجاز (تمت القراءة / غير مقروءة)، ووسوم مخصصة. |
| **🔍 بحث فوري متعدد النطاق** | ابحث بالاسم أو الوسم داخل المادة الحالية أو عبر جميع المواد معاً. |
| **💾 نسخ احتياطي ومشاركة مع الزملاء** | تصدير/استيراد نسخة كاملة أو **تصدير مادة واحدة** كملف `.json` لمشاركتها مع زملائك بسهولة. |
| **📲 قابل للتثبيت كتطبيق (PWA)** | زر تثبيت مباشر على Android وWindows/macOS، بالإضافة إلى شريط إرشادي ذكي لأجهزة iPhone وiPad. |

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
│   └── app.css             # كل تنسيقات التطبيق (Neo-Brutalism RTL + الوضع الليلي)
├── privacy.html            # صفحة سياسة الخصوصية (عربي + ملخص إنجليزي)
├── manifest.json           # إعدادات الـ PWA (الاسم، الألوان، الأيقونات، RTL)
├── sw.js                   # Service Worker (Cache-First للعمل أوفلاين + استثناء Google APIs)
├── .nojekyll               # يمنع Jekyll من معالجة الملفات على GitHub Pages
├── README.md               # توثيق المشروع
├── js/
│   ├── app.js              # منطق التطبيق: IndexedDB، الواجهات، عارض PDF.js، الجدول، النسخ الاحتياطي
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
