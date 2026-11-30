# Personal AI Agent

تطبيق ويب عربي مستقل (RTL/PWA) لإدارة المشاريع والمهام والذاكرة والموافقات، مع واجهة وكيل تنفيذي متصلة بخادم Supabase Edge Function.

## المكونات المنشورة
- الواجهة الثابتة: GitHub Pages.
- المصادقة وقاعدة البيانات: Supabase Auth وPostgres مع Row Level Security (RLS).
- تنفيذ طلبات الوكيل: Edge Function باسم `agent-orchestrator` مع التحقق من JWT وتدفق الردود (NDJSON).
- مزود النموذج: يحدد عبر أسرار الخادم `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`. لا تحفظ هذه الأسرار في ملفات الواجهة أو GitHub.
- ملفات الواجهة: `index.html`, `app.js`, `config.js`, `styles.css`.

## تشغيل الواجهة
1. افتح [الموقع المنشور](https://almugtaba2000.github.io/-personal-ai-agent/).
2. يحمل `config.js` إعداد الاتصال العام الافتراضي. يحتوي على Project URL ومفتاح Supabase publishable المخصص للمتصفح فقط.
3. يحتفظ التطبيق بالإعدادات المعدلة محلياً في المتصفح، ويستخدم الإعداد الافتراضي عند غياب عنوان أو مفتاح محفوظ.
4. سجّل الدخول بحساب Supabase Auth. عند تفعيل تأكيد البريد، أكّد البريد أولاً.

## البنية الحالية لقاعدة البيانات
تستخدم جداول المشروع `owner_id` لربط السجلات بمالكها. تشمل الجداول: `projects`, `tasks`, `memories`, `approvals`, `activity_logs`, `agent_runs`, `agent_steps`, `agent_model_routes`, `integrations`, `automations`, `documents`, و`document_chunks`.

## الوكيل التنفيذي
- يستقبل الخادم طلب POST ويتحقق من جلسة المستخدم قبل إنشاء سجل تشغيل وخطوة تنسيق.
- يرسل طلب Gemini عبر Interactions API الرسمي مع `thinking_level: low` وبث SSE إلى المتصفح؛ كما يرد محلياً فوراً على اختبار الاتصال والتحيات الشائعة دون انتظار النموذج.
- يسجل نجاح التشغيل أو فشله في `agent_runs` و`agent_steps`.
- قناة الأوامر الخلفية: تُحفظ الأوامر الموثوقة في `agent_runs` بنوع `assistant_command` وحالة `queued`. يلتقطها `pg_cron` كل دقيقة عبر `pg_net` ثم يستدعي Edge Function باسم `agent-queue-worker`؛ لذلك يستمر التنفيذ بعد إغلاق المتصفح. الواجهة لا تنفذ الأوامر ولا تحجزها؛ تراقب الحالة والنتيجة فقط عند فتحها وتسجيل الدخول. إدخال الأمر إلى الطابور يتطلب تكاملاً موثوقاً يكتب سجلاً مملوكاً للمستخدم، ولا يعني هذا أن ChatGPT لديه اتصال دائم تلقائي خارج أدواته المتصلة.
- يتضمن محرك أدوات داخلياً يعمل دون مزود نموذج لغوي: إنشاء المشاريع والمهام، إكمال مهمة بالعنوان الدقيق، حفظ الذاكرة وعرضها، وعرض المشاريع والمهام. تعمل الأدوات بهوية المستخدم وتخضع لسياسات RLS وتسجل النشاط.
- يدعم مساراً محلياً للطلبات المركبة ينشئ مشروعاً ويضيف من مهمة واحدة إلى ثماني مهام مرتبطة به، مع إعادة استخدام السجلات المطابقة ومنع الالتباس والتحقق من روابط `project_id` قبل إعلان النجاح.
- الأمر `افحص حالة النظام` يعرض تشخيصاً للقراءة فقط ضمن بيانات المستخدم: جاهزية إعداد مزود النموذج دون كشف الأسرار، عدد مسارات النماذج المفعلة، أعداد المهارات النشطة والمسودات، حالة التكاملات دون عرض الرموز أو مراجع الأسرار، الموافقات المعلقة، العمليات الفاشلة خلال آخر 24 ساعة، وآخر ثماني عمليات. لا يرسل طلباً إلى نموذج ولا يستهلك رصيداً، ولا يدّعي فحص cron أو اختبار استجابة المزود.
- مخطط LLM الاختياري يستطيع اختيار أدوات محددة من قائمة سماح، بحد أقصى 8 خطوات؛ في Google Gemini يحاول النموذج الأساسي ثم النموذج الاحتياطي `LLM_FALLBACK_MODEL` (الافتراضي `gemini-3.5-flash-lite`) بمهلة تصل إلى 22 ثانية لكل محاولة. لا يعمل هذا المسار ما لم تضبط أسرار مزود النموذج على الخادم، ولا يُعد بديلاً عن اختبار مزود النموذج الفعلي.
- العامل الخلفي يستخدم مخطط Gemini الأساسي ثم النموذج الاحتياطي `gemini-3.5-flash-lite`، ويستطيع تنفيذ حتى 8 أدوات آمنة: إنشاء/عرض المشاريع والمهام، إكمال مهمة، وحفظ/عرض الذاكرة. كل عملية تُنفذ بعد استرجاع مالك التشغيل من قاعدة البيانات، وتُسجل خطواتها ونتيجتها.
- مصادقة العامل الخلفي منفصلة: رمز داخلي محفوظ في Supabase Vault، وEdge Function تقرأ اعتماد الخادم من متغير البيئة `SUPABASE_SERVICE_ROLE_KEY` فقط. دالة `agent_worker_rpc` تسمح بالتنفيذ لدور `service_role` فقط؛ ولا يُحفظ أي مفتاح خادمي في GitHub أو المتصفح. `agent-orchestrator` ما زالت تتطلب JWT (`verify_jwt=true`).
- `pg_cron` يعمل كل دقيقة؛ يعيد تشغيل المطالبات العالقة بعد 15 دقيقة حتى ثلاث محاولات ثم يفشلها بوضوح. حدود Supabase المجانية والحصص الزمنية/الاستدعاءات ما زالت تنطبق.
- لا ينفذ حالياً حذفاً أو مراسلات أو نشراً أو مشتريات أو تحكماً عاماً بالمتصفح والهاتف. العمليات الخارجية الحساسة تحتاج موافقة صريحة وتكاملاً مستقلاً.
- الموافقات المسجلة في الواجهة لا تنفذ وحدها أي إجراء خارجي.
- لا يوجد حتى الآن فريق مستقل من نماذج متعددة (باحث/محلل/مبرمج/مراجع)، ولا تحكم شامل بالمتصفح أو الهاتف. الأدوار المتعددة ما زالت مرحلة توسع وليست قدرة منشورة.

## حدود التنفيذ الحالية
- التنفيذ المحلي المركب يدعم صيغة مشروع + قائمة مهام من 1 إلى 8 عناصر، ولا يعني ذلك أن كل طلب طبيعي مفتوح يمكن تنفيذه دون نموذج.
- التخطيط العام باللغة الطبيعية يعتمد على مزود LLM خارجي اختياري، وقد يفشل بسبب حدود الحصة أو المهلة أو عدم ضبط الأسرار.
- الموافقة داخل التطبيق تسجل قرار المستخدم فقط؛ لا يتم تنفيذ العملية الخارجية بمجرد الضغط على موافقة.

## الأمان
- لا تضع أبداً `service_role` أو أي مفتاح سري في `config.js` أو ملفات المتصفح.
- مفتاح `publishable` عام ومخصص للمتصفح؛ حماية البيانات تعتمد على سياسات RLS والتحقق من هوية المستخدم.
- أسرار مزود الذكاء الاصطناعي تحفظ في Supabase Edge Function Secrets فقط.
- لا تعطل `verify_jwt` بغرض تجاوز أخطاء الاتصال.
- عند إنشاء حساب جديد من واجهة التطبيق، يُفحص المرشح لكلمات المرور المسرّبة عبر واجهة Pwned Passwords المجانية بنظام k-anonymity؛ يُرسل بادئ SHA-1 من 5 خانات فقط، وتتم مقارنة بقية البصمة محلياً. هذا تخفيف مجاني على الواجهة وليس بديلاً مكافئاً للحماية المدمجة في Supabase؛ يمكن تجاوز فحص المتصفح باستدعاء Auth API مباشرة، لذلك يبقى تحذير الخطة المجانية ظاهراً.

## التطوير الذاتي والمهارات
- سجل المهارات في `public.agent_skills` خاص بكل مالك، مع RLS. الواجهة تعرض المهارات النشطة والمسودات.
- العامل يحمّل المهارات النشطة كإرشادات نصية في سياق التخطيط؛ المهارات لا تضيف صلاحيات أو أدوات تنفيذية.
- يمكن للوكيل اقتراح مهارات جديدة مع خطة اختبار ومراجعة. المهارات النصية منخفضة المخاطر فقط قد تنشط بعد بوابة تحقق محدودة؛ المتوسطة والعالية تبقى مسودات.
- يسجل `public.agent_skill_usage` المهارات التي يصرّح العامل بأنه طبقها فعلياً، مع ملاحظة وتقييم ذاتي للنموذج. هذا سجل تتبع وتقييم ذاتي فقط، وليس دليلاً مستقلاً على إتقان المهارة؛ يمكن لاحقاً إضافة تأكيد المستخدم أو اختبارات مستقلة.
- لا يخزن سجل المهارات شيفرات قابلة للتنفيذ، ولا يسمح للعامل بكتابة أو تشغيل إضافات ذاتية. لا توجد ضمانة مطلقة ضد كل محتوى ضار؛ لذلك تظل حدود الأدوات والموافقات وRLS هي طبقات الحماية الأساسية.
- التشغيل اليومي يراجع فجوات المهارات ويقترح تحسينات ضمن حدود مجانية وأدوات متاحة، وليس عملاً مستمراً 24/7.

## النشر المجاني والقيود
- النشر عبر GitHub Actions إلى GitHub Pages؛ لا يعتمد المشروع على Railway Agent المدفوع أو Vercel.
- Supabase وموفر النموذج لديهما حصص وحدود استخدام في الخطط المجانية؛ لا يمكن ضمان استخدام غير محدود أو استجابة فورية دائماً.
- لا ترفع بيانات شخصية حساسة أو مفاتيح سرية إلى المستودع العام.

## استكشاف الأخطاء
- إذا ظهر عنوان ينتهي بـ `/undefined/functions/v1/agent-orchestrator`، فتحقق من تحميل `config.js` واستعادة `PIA_CONFIG`؛ كود الواجهة الحالي يستخدم الإعداد الافتراضي إذا لم يوجد إعداد محلي مكتمل.
- أخطاء HTTP من بوابة Supabase تختلف عن أخطاء مزود النموذج التي تظهر داخل تدفق الرد.
- راجع GitHub Actions للتأكد من نجاح نشر آخر commit قبل اختبار الموقع.


## جسر GitHub للقراءة فقط

تظهر في مساحة العمل علامة تبويب **جسر GitHub** عند دمج واجهة الجسر. تستدعي الواجهة Edge Function باسم `personal-agent-github-bridge` باستخدام جلسة Supabase الحالية، ولا تتعامل مع رمز GitHub مباشرة.

### الصلاحيات

- قراءة حالة المستودع والفرع الافتراضي.
- عرض أسماء الفروع وحالات حمايتها.
- قراءة الملفات النصية المسموح بها حتى حد الحجم الذي تفرضه الدالة.
- لا توجد صلاحية لإنشاء ملفات أو فروع أو Pull Requests أو الدمج أو النشر.

### إعداد الخادم

1. أضف `KTUS_GITHUB_TOKEN` إلى أسرار Edge Functions في Supabase، ولا تضعه في `config.js` أو المتصفح أو السجلات.
2. استخدم GitHub fine-grained token للمستودع المحدد وبأقل صلاحية لازمة: **Contents: read-only** و**Metadata: read-only**.
3. تحقق من وجود مالك التطبيق في `public.agent_ktus_bridge_allowlist`.
4. احتفظ بتفعيل JWT verification للدالة. لا تجعلها عامة لتجاوز أخطاء المصادقة.

### اختبار التشغيل

- سجّل الدخول إلى تطبيق GitHub Pages.
- افتح تبويب **جسر GitHub**.
- نفّذ فحص الحالة، ثم عرض الفروع، ثم قراءة `README.md`.
- إذا ظهر `BRIDGE_SECRET_NOT_CONFIGURED` فتحقق من أسرار Edge Function.
- إذا ظهر `OWNER_NOT_ALLOWED` فتحقق من قائمة السماح.
- إذا ظهر `UNAUTHENTICATED` أعد تسجيل الدخول وتحقق من صلاحية الجلسة.

نجاح فحوصات CI لا يثبت وحده نجاح اتصال GitHub الفعلي؛ يجب إتمام الاختبار من جلسة مستخدم مصادق عليها.


## مركز التكاملات (مرحلة الجاهزية)
- يعرض قائمة موصلات مقترحة للبريد وMicrosoft 365 وWhatsApp Business وMeta وYouTube وTikTok وTelegram والمكالمات.
- القائمة لا تعني أن الحسابات متصلة؛ تعرض فقط سجلات جدول `integrations`، ولا تكشف `secret_reference` أو رموز الوصول.
- أزرار الربط معطلة إلى أن يُسجل تطبيق OAuth لدى المزود وتُضبط أسراره على الخادم ويُنفذ مسار OAuth آمن باستخدام `state` وPKCE.
- لا تُرسل رسائل ولا تنشر محتوى ولا تجري مكالمات من هذه الصفحة. تسجيل الموافقة وحده لا ينفذ إجراءً خارجياً.

 

## Source of deployed Supabase functions
The following Edge Function sources are synchronized with the active project as of 2026-11-30:
- `agent-orchestrator` (deployed version 43)
- `agent-queue-worker` (deployed version 18)
- `ktus-github-bridge` (deployed version 2; read-only)
- Web research RPC and private KTUS bridge allowlist migrations are included for reproducible schema history. They are already applied to the connected project; do not reapply manually outside the Supabase migration workflow.

The KTUS bridge uses a server-side owner allowlist and a repository-scoped read-only GitHub token. No token is stored in this repository.


## Authenticated table privilege hardening
- Migration `20261130090300_harden_authenticated_table_privileges_20261130.sql` revokes `TRUNCATE`, `REFERENCES`, and `TRIGGER` from the browser-facing `authenticated` role on the affected tables. `TRUNCATE` bypasses row-level security; ordinary application CRUD privileges and owner-scoped RLS policies remain intact.
- This migration has already been applied to the connected Supabase project. It is committed here to keep repository history reproducible; do not apply it a second time outside the migration workflow.

## Server-side OAuth foundation (Google and Microsoft)
- The `integration-oauth` Edge Function implements the Authorization Code flow with PKCE and one-time, expiring, hashed `state` values. The callback consumes state atomically before exchanging the code.
- The first connection scope is identity-only: Google requests `openid email profile`; Microsoft requests `openid profile email offline_access`. This does not grant Gmail, Drive, Outlook, calendar, sending, or publishing access.
- Provider access/refresh tokens are encrypted with AES-256-GCM before storage in `integration_credentials`. The encryption key is an Edge Function secret and is never stored in GitHub or returned to the browser. OAuth state and credential tables have RLS enabled and no grants for `anon` or `authenticated`; only `service_role` can access them.
- The function uses `verify_jwt=false` because the provider callback cannot carry a Supabase user JWT. The POST start action independently validates the caller with `auth.getUser(jwt)`; the GET callback accepts only a valid, unexpired, unused, random state created for an authenticated owner.
- The connection is intentionally not enabled until all server secrets are configured. Required Edge Function secrets:
  - `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`
  - `MICROSOFT_OAUTH_CLIENT_ID` and `MICROSOFT_OAUTH_CLIENT_SECRET`
  - `INTEGRATION_TOKEN_ENCRYPTION_KEY`: a base64-encoded 32-byte random key (generate locally with `openssl rand -base64 32`; do not paste it into chat, source code, or GitHub).
  - Optional `INTEGRATION_OAUTH_REDIRECT_URI`: defaults to `https://vfckecrncvcxoloflaqm.supabase.co/functions/v1/integration-oauth`.
  - Optional `INTEGRATION_OAUTH_APP_URL`: defaults to the published GitHub Pages app URL.
- Register the exact callback URL above in each provider's OAuth application. Use a Google OAuth Web application and a Microsoft Web/confidential-client registration. Store the client ID and client secret only in Supabase Edge Function Secrets.
- The function stores no provider secrets in `public.integrations.metadata`; the browser can read only the previously granted safe status columns.
- Token refresh, provider API access, email reading/sending, calendar access, publishing, and external actions are not enabled in this first stage. Each additional scope and action requires a separate implementation and explicit user approval.
- Migration `20261130110000_add_server_only_oauth_state_and_encrypted_credentials.sql` has been applied to the connected Supabase project and is committed here for reproducibility.