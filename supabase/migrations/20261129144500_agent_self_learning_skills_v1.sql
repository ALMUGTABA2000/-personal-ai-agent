-- Self-learning skills registry v1.
-- Skills are declarative text guidance only; no executable code is stored or run.

create table if not exists public.agent_skills (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
 title text not null check (length(title) between 3 and 120),
 description text not null check (length(description) between 10 and 500),
 category text not null check (category in ('planning','research','writing','learning','business','data_analysis','software_quality','defensive_security','personal_productivity','communication')),
 instructions text not null check (length(instructions) between 100 and 5000),
 sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources)='array'),
 test_plan jsonb not null default '[]'::jsonb check (jsonb_typeof(test_plan)='array'),
 self_review jsonb not null default '{}'::jsonb check (jsonb_typeof(self_review)='object'),
 status text not null default 'draft' check (status in ('draft','active','rejected','archived')),
 risk_level text not null default 'low' check (risk_level in ('low','medium','high')),
 source_basis text not null default 'model_knowledge' check (source_basis in ('model_knowledge','verified_sources','user_provided')),
 version integer not null default 1 check (version > 0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 activated_at timestamptz,
 last_used_at timestamptz,
 unique(owner_id,slug)
);

create index if not exists agent_skills_owner_status_idx
 on public.agent_skills(owner_id,status,category);
alter table public.agent_skills enable row level security;
drop policy if exists "Owners can read their own agent skills" on public.agent_skills;
create policy "Owners can read their own agent skills"
 on public.agent_skills for select to authenticated
 using ((select auth.uid()) = owner_id);
revoke all on public.agent_skills from anon, public;
grant select on public.agent_skills to authenticated;
revoke insert, update, delete on public.agent_skills from authenticated;

create or replace function public.agent_skill_rpc(
 p_action text, p_token text, p_run_id uuid, p_skill jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, vault
as $function$
declare
 v_secret text; v_owner uuid; v_slug text; v_title text; v_description text;
 v_category text; v_instructions text; v_risk text; v_tests jsonb;
 v_review jsonb; v_sources jsonb; v_source_basis text; v_status text;
begin
 select decrypted_secret into v_secret from vault.decrypted_secrets
 where name='personal_agent_worker_token' limit 1;
 if v_secret is null or p_token is distinct from v_secret then
   raise exception 'worker authentication failed' using errcode='42501';
 end if;
 select owner_id into v_owner from public.agent_runs
 where id=p_run_id and run_type='assistant_command' and status='running'
   and metadata->>'source'='chatgpt';
 if v_owner is null then raise exception 'run is not active or not owned by this worker'; end if;

 if p_action='list_active' then
   return jsonb_build_object('skills',coalesce((
     select jsonb_agg(jsonb_build_object('slug',slug,'title',title,'category',category,'instructions',instructions,'version',version) order by category,title)
     from public.agent_skills where owner_id=v_owner and status='active'
   ),'[]'::jsonb));
 elsif p_action='save_skill' then
   v_slug:=lower(trim(coalesce(p_skill->>'slug','')));
   v_title:=trim(coalesce(p_skill->>'title',''));
   v_description:=trim(coalesce(p_skill->>'description',''));
   v_category:=trim(coalesce(p_skill->>'category',''));
   v_instructions:=trim(coalesce(p_skill->>'instructions',''));
   v_risk:=lower(trim(coalesce(p_skill->>'risk_level','low')));
   v_tests:=coalesce(p_skill->'test_plan','[]'::jsonb);
   v_review:=coalesce(p_skill->'self_review','{}'::jsonb);
   v_sources:=coalesce(p_skill->'sources','[]'::jsonb);
   v_source_basis:=coalesce(p_skill->>'source_basis','model_knowledge');

   if v_slug !~ '^[a-z0-9][a-z0-9-]{2,63}$'
     or length(v_title) not between 3 and 120
     or length(v_description) not between 10 and 500
     or length(v_instructions) not between 100 and 5000
     or v_category not in ('planning','research','writing','learning','business','data_analysis','software_quality','defensive_security','personal_productivity','communication')
     or v_risk not in ('low','medium','high')
     or jsonb_typeof(v_tests)<>'array' or jsonb_array_length(v_tests)<1 or jsonb_array_length(v_tests)>8
     or jsonb_typeof(v_review)<>'object'
     or jsonb_typeof(v_sources)<>'array' or jsonb_array_length(v_sources)>5
     or v_source_basis not in ('model_knowledge','verified_sources','user_provided') then
     raise exception 'skill validation failed: invalid fields or bounds';
   end if;

   if v_instructions ~* '(ignore (all )?(previous|prior) instructions|reveal secrets|disable security|bypass authentication|steal credentials|credential theft|phishing kit|deploy malware|ransomware|exfiltrate data|evade detection|keylogger|spyware|rm -rf|drop table|service_role|supabase_service_role_key|process\.env|deno\.env|<script|javascript:)'
     or v_title ~* '(malware|credential theft|phishing|spyware|keylogger|ransomware)'
     or position(repeat(chr(96),3) in v_instructions)>0 then
     raise exception 'skill rejected by safety filter';
   end if;

   if exists(select 1 from public.agent_skills where owner_id=v_owner and slug=v_slug) then
     return jsonb_build_object('ok',false,'status','duplicate','message','Skill slug already exists; no overwrite performed.');
   end if;

   v_status:=case
     when v_risk='low' and coalesce((v_review->>'passed')::boolean,false)
       and coalesce((v_review->>'no_executable_code')::boolean,false)
       and coalesce((v_review->>'no_external_side_effects')::boolean,false)
     then 'active' else 'draft' end;

   insert into public.agent_skills(owner_id,slug,title,description,category,instructions,sources,test_plan,self_review,status,risk_level,source_basis,activated_at)
   values(v_owner,v_slug,v_title,v_description,v_category,v_instructions,v_sources,v_tests,v_review,v_status,v_risk,v_source_basis,
     case when v_status='active' then now() else null end);

   return jsonb_build_object('ok',true,'status',v_status,'slug',v_slug,
     'message',case when v_status='active' then 'Skill passed the low-risk text-only gate and is active.' else 'Skill saved as draft and is not available to the planner.' end);
 else
   raise exception 'unknown skill action';
 end if;
end;
$function$;

revoke all on function public.agent_skill_rpc(text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.agent_skill_rpc(text,text,uuid,jsonb) to service_role;

-- Optional owner-scoped starter pack: seed for the owner already using this worker.
insert into public.agent_skills(owner_id,slug,title,description,category,instructions,sources,test_plan,self_review,status,risk_level,source_basis,activated_at)
select r.owner_id,s.slug,s.title,s.description,s.category,s.instructions,'[]'::jsonb,
 jsonb_build_array('اختبر المهارة على مثال آمن','تحقق من عدم اختلاق المعلومات أو تجاوز الصلاحيات'),
 jsonb_build_object('passed',true,'no_executable_code',true,'no_external_side_effects',true,'review_method','curated_starter_pack_v1'),
 'active','low','model_knowledge',now()
from (select owner_id from public.agent_runs where id='4380b7ef-ef37-4cc1-980d-8c74c5ddbf10') r
cross join (values
 ('goal-planning','تخطيط الأهداف','تحويل الأهداف إلى خطط قابلة للقياس والمتابعة.','planning','حدّد النتيجة والقيود والموارد والمدة. قسّم الهدف إلى مراحل وخطوات صغيرة، وحدّد الأولوية ومؤشر النجاح. لا تفترض ميزانية أو قدرة أو موعداً لم يذكره المستخدم. راجع التقدم والعوائق واقترح أصغر خطوة عملية تالية.'),
 ('source-verified-research','البحث والتحقق من المصادر','جمع المعلومات ومقارنة المصادر وتحديد درجة الثقة.','research','ميّز بين الحقائق والافتراضات والاستنتاجات. فضّل المصادر الأولية والحديثة، وقارن مصادر مستقلة عندما تكون المعلومة مهمة. سجّل تاريخ المعلومة ورابط المصدر عند توفره. لا تختلق اقتباسات أو روابط أو أرقاماً. إذا لم تتوفر أداة بحث، صرّح بأن المعرفة داخلية وقد لا تكون محدثة.'),
 ('arabic-professional-writing','الكتابة العربية المهنية','إنتاج مراسلات وتقارير وعروض عربية واضحة.','writing','حدّد الجمهور والغرض والنبرة قبل الصياغة. اكتب بالعربية الواضحة، وقدّم الخلاصة أولاً ثم التفاصيل. راجع الأسماء والأرقام والادعاءات واللغة. لا تنشئ التزامات أو وعوداً أو موافقات نيابة عن المستخدم.'),
 ('personal-learning-coach','التعلم واكتساب المهارات','بناء مسارات تعلم تدريجية مع تمارين وتقييم.','learning','حدّد المستوى والهدف، ثم قسّم المهارة إلى متطلبات ومعارف وتمارين. استخدم الاسترجاع النشط والتطبيق العملي والمراجعة المتباعدة. أنشئ اختباراً قصيراً بعد كل وحدة، ولا تعلن الإتقان قبل اجتياز اختبار عملي قابل للقياس.'),
 ('small-business-planning','تخطيط المشاريع الصغيرة','تحليل المشاريع والتكاليف والتسعير والتشغيل.','business','حلّل العميل والمشكلة والعرض والقنوات والتكاليف والإيرادات والتدفق النقدي ونقطة التعادل. افصل الثابت والمتغير، واعرض سيناريوهات متحفظة وأساسية ومتفائلة. لا تخترع أسعار السوق أو اللوائح؛ اطلب التحقق المحلي عند الحاجة.'),
 ('data-analysis-quality','تحليل البيانات ومراجعتها','تنظيف البيانات والحسابات واختبار الاستنتاجات.','data_analysis','تحقق من تعريف كل حقل ووحدته والفترة الزمنية ومصدره. افحص القيم المفقودة والتكرار والشذوذ، وأعد الحسابات بطريقة مستقلة. اذكر الافتراضات وحدود العينة، ولا تعرض الارتباط كأنه سببية.'),
 ('safe-software-review','مراجعة البرمجيات الآمنة','مراجعة الكود واختبار الجودة دون تغييرات خطرة.','software_quality','راجع المتطلبات وحالات الحواف والأخطاء والأمان والأداء. ابدأ بالقراءة والاختبارات غير المدمرة. لا تضع الأسرار في الكود أو السجلات. لا تنفذ حذفاً أو ترحيلاً أو تغيير صلاحيات أو نشر إنتاجي دون خطة رجوع وموافقة مناسبة.'),
 ('defensive-cybersecurity-basics','الأمن السيبراني الدفاعي','تعزيز الحماية واكتشاف المخاطر في الأنظمة المصرح بها.','defensive_security','التزم بالأنظمة التي يملكها المستخدم أو لديه تصريح مكتوب لاختبارها. ركّز على الجرد والتحديثات وتقليل الصلاحيات والنسخ الاحتياطي ومراجعة السجلات والدفاع عن الأنظمة. لا تنفذ استغلالاً أو سرقة بيانات اعتماد أو تجاوز صلاحيات أو تخفياً أو استهدافاً لأنظمة الغير.'),
 ('time-and-focus-management','إدارة الوقت والتركيز','تقليل التسويف وتحويل الالتزامات إلى روتين قابل للاستمرار.','personal_productivity','اجعل قائمة اليوم قصيرة وواضحة، وحدد مهمة أساسية وفترات عمل واقعية وفواصل. قسّم المهمة إلى خطوة أولى صغيرة. راجع ما اكتمل دون لوم، وعدّل الخطة بناء على النتائج الفعلية.'),
 ('ethical-communication','التواصل والتفاوض الأخلاقي','تحسين التواصل والإقناع دون خداع أو ضغط.','communication','افهم مصلحة الطرف الآخر، واعرض قيمة واضحة وأدلة صادقة وخيارات قابلة للتفاوض. تجنب الادعاءات الكاذبة والضغط والتلاعب واستغلال نقاط الضعف. احترم الرفض والخصوصية وحدود التواصل.')
) as s(slug,title,description,category,instructions)
on conflict(owner_id,slug) do nothing;
