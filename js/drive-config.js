/* =====================================================================
   إعدادات المزامنة مع Google Drive
   - المفتاح هنا (Client ID) عام ومخصّص للواجهة الأمامية وآمن لرفعه على GitHub
   ===================================================================== */
window.DRIVE_CONFIG = {
  CLIENT_ID: '1082720470925-7bcarq79aakoqot6ltumh3ellu533vl4.apps.googleusercontent.com',
  FOLDER_NAME: 'مكتبة المحاضرات (PDF Sync)',
  META_FILENAME: 'library-meta.json',
  // drive.file: صلاحية غير حساسة، تتيح للتطبيق الوصول فقط للملفات التي ينشئها بنفسه
  SCOPES: 'https://www.googleapis.com/auth/drive.file openid email profile'
};
