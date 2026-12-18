# دليل التشغيل والنشر - منصة ورقة وقلم للاختبارات

## 1. التشغيل المحلي (Local Development)

1. تأكد من تثبيت **Node.js 22+**.
2. ثبّت الحزم:
   ```bash
   npm install
   ```
3. أنشئ ملف `.env` انطلاقًا من `.env.example`:
   ```env
   TEACHER_USERNAME=teacher
   TEACHER_PASSWORD=اختر_كلمة_مرور_قوية
   TEACHER_SESSION_SECRET=سلسلة_عشوائية_بطول_32_حرفا_على_الأقل
   ```
   > ملاحظة: في حال عدم تعيين `TEACHER_USERNAME` و`TEACHER_PASSWORD`، ستظهر لك شاشة الإعداد الأولي لإنشاء حساب المعلم مباشرة عند أول فتح للوحة التحكم.
4. شغّل الخادم والواجهة:
   ```bash
   npm run dev
   ```
5. افتح المتصفح على `http://localhost:3000`.

---

## 2. ربط قاعدة بيانات Supabase (اختياري للإنتاج السحابي)

1. أنشئ مشروعًا جديدًا في [Supabase](https://supabase.com).
2. من القائمة الجانبية اختر **SQL Editor** والصق محتوى الملف `supabase_schema.sql` بالكامل ثم اضغط **Run**.
3. تأكد من إنشاء حاويات التخزين الخاصة (`exam-sheets`, `student-answers`, `model-answers`) في قسم **Storage**.
4. استخدم Signed URLs من خادم Node.js أو Supabase Edge Functions للتحقق من `access_codes` قبل منح الطالب رابطًا مؤقتًا لعرض ورقة الأسئلة أو رفع إجابته، مع إبقاء مفتاح `SUPABASE_SERVICE_ROLE_KEY` داخل الخادم فقط وعدم وضعه في كود الواجهة أبدًا.

---

## 3. النشر على الإنتاج (Render / Railway / VPS / Vercel + Netlify)

- لبناء الواجهة الأمامية:
  ```bash
  npm run build
  ```
- لتشغيل الخادم الإنتاجي المتكامل (الواجهة + واجهات API + تخزين الملفات المحمي):
  ```bash
  npm start
  ```
- عند النشر على **Netlify** أو **Vercel**:
  - يمكن نشر الواجهة الأمامية عبر `npm run build` (مجلد `dist`) مع ربطها بخادم Express على Render/Fly.io أو تحويل مسارات `/api/*` إلى Supabase Edge Functions، وضبط متغيرات البيئة في لوحة الاستضافة دون كشف أي مفاتيح سرية في المتصفح.
