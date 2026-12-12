/* =====================================================================
   إعدادات المزامنة مع Google Drive + Cloudflare Worker
   - CLIENT_ID و WORKER_URL قيمتان عامتان وآمنتان للرفع على GitHub
   - لا تضع GOOGLE_CLIENT_SECRET هنا أبداً (يبقى داخل Cloudflare Secrets فقط)
   ===================================================================== */
window.DRIVE_CONFIG = {
  CLIENT_ID: '1082720470925-7bcarq79aakoqot6ltumh3ellu533vl4.apps.googleusercontent.com',
  // الصق رابط الـ Worker الخاص بك هنا بعد نشره (بدون / بالنهاية)، مثال:
  // WORKER_URL: 'https://pdf-auth.yourname.workers.dev',
  WORKER_URL: 'https://pdf-auth.mohameedalbaqer2004.workers.dev',
  FOLDER_NAME: 'مكتبة المحاضرات (PDF Sync)',
  META_FILENAME: 'library-meta.json',
  // drive.file: صلاحية غير حساسة، تتيح للتطبيق الوصول فقط للملفات التي ينشئها بنفسه
  SCOPES: 'https://www.googleapis.com/auth/drive.file openid email profile'
};
