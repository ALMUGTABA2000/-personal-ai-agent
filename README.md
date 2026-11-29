# Personal AI Agent — Free Starter

نسخة ويب ثابتة عربية RTL تعمل دون Railway Agent ودون Vercel. يمكن استضافتها مجاناً على Cloudflare Pages أو GitHub Pages.

## الإعداد
1. أنشئ مستخدماً في Supabase Auth.
2. افتح التطبيق، وأدخل Project URL و anon/public key فقط.
3. فعّل Email provider في Supabase Auth واضبط Site URL بعد النشر.
4. لا تضع service_role أو مفاتيح مزودي الذكاء الاصطناعي في `config.js` أو المتصفح.

## النشر المجاني
- ارفع محتويات المجلد إلى مستودع GitHub.
- في Cloudflare: Workers & Pages → Create → Pages → Connect to Git.
- اختر المستودع، Framework preset: None، Build command: اتركه فارغاً، Output directory: `/`.
- انشر. خطة Pages المجانية تكفي لموقع ثابت ضمن حدودها الحالية.

## ملاحظات مهمة
- هذه نسخة بداية عملية: تسجيل الدخول، لوحة مختصرة، قراءة وإضافة مشاريع ومهام وذكريات.
- تعتمد على أسماء الأعمدة الشائعة `user_id`, `title`, `content`, `created_at`. إذا اختلف مخططك، نعدّل طبقة البيانات.
- شاشة الموافقات للقراءة فقط. لا تنفذ أي إرسال أو شراء أو حذف خارجي.
- محرك الذكاء الاصطناعي متعدد النماذج غير موصول بعد؛ تشغيله يتطلب وسيطاً خادمياً ومفاتيح سرية، ويمكن البدء بخدمات مجانية محدودة بعد اختيارها.
- حماية البيانات تعتمد على RLS في Supabase. لا تعطّل RLS.
