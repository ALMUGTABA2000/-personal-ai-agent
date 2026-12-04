(() => {
'use strict';
const $=id=>document.getElementById(id), KEY='pia.supabase.config.v1';
let db=null,user=null,tab='dashboard';
const integrationCallbackMessage=(()=>{const u=new URL(location.href),provider=u.searchParams.get('integration'),status=u.searchParams.get('integration_status');if(!status)return '';u.searchParams.delete('integration');u.searchParams.delete('integration_status');history.replaceState({},'',u.toString());tab='integrations';const labels={connected:'تم ربط الحساب بنجاح. لم تُمنح صلاحيات إرسال أو نشر.',denied:'تم إلغاء التفويض من مزود الخدمة.',server_not_configured:'إعداد أسرار OAuth على الخادم غير مكتمل بعد.',expired_or_replayed:'انتهت صلاحية طلب الربط أو سبق استخدامه. ابدأ الربط من جديد.',token_exchange_failed:'رفض مزود الخدمة تبادل رمز التفويض.',profile_lookup_failed:'تعذر التحقق من ملف الحساب لدى المزود.',secure_storage_failed:'تعذر حفظ الرموز في المخزن المشفر.',database_write_failed:'تعذر حفظ سجل التكامل.',finalization_failed:'تمت المصادقة لكن تعذر إكمال تسجيل الاتصال.',callback_failed:'حدث خطأ أثناء إكمال الربط.',invalid_callback:'وصل رد OAuth غير صالح.'};return labels[status]||('حالة ربط '+(provider||'الحساب')+': '+status)})();
const tr={active:'نشط',paused:'متوقف مؤقتاً',completed:'مكتمل',archived:'مؤرشف',inbox:'الوارد',todo:'للتنفيذ',in_progress:'قيد التنفيذ',blocked:'متوقف',done:'منجز',cancelled:'ملغي',low:'منخفضة',medium:'متوسطة',high:'عالية',urgent:'عاجلة',pending:'بانتظار القرار',approved:'موافق عليه',rejected:'مرفوض',expired:'منتهي',critical:'حرج',succeeded:'نجح',failed:'فشل',running:'جارٍ التنفيذ',queued:'في الانتظار'};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=v=>v?new Date(v).toLocaleString('ar',{dateStyle:'medium',timeStyle:'short'}):'—';
function msg(s,bad=false){$('notice').textContent=s||'';$('notice').style.color=bad?'#a23b3b':''}
function visible(id,on){$(id).classList.toggle('hidden',!on)}
function getConfig(){const fallback=window.PIA_CONFIG||null;try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');return {url:(saved&&typeof saved.url==='string'&&saved.url.trim()?saved.url.trim():fallback?.url)||'',key:(saved&&typeof saved.key==='string'&&saved.key.trim()?saved.key.trim():fallback?.key)||''}}catch{return fallback}}
function setView(name){visible('setup',name==='setup');visible('auth',name==='auth');visible('workspace',name==='work');visible('logout',name==='work')}
function createClient(c){if(!window.supabase?.createClient)throw Error('تعذر تحميل مكتبة Supabase. تحقق من الإنترنت.');db=window.supabase.createClient(c.url,c.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}})}
async function isCompromisedPassword(password){
  if(!window.crypto?.subtle)throw Error('تعذر تشغيل فحص أمان كلمة المرور في هذا المتصفح. استخدم متصفحاً حديثاً عبر HTTPS.');
  const digest=await window.crypto.subtle.digest('SHA-1',new TextEncoder().encode(password));
  const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
  const response=await fetch('https://api.pwnedpasswords.com/range/'+hash.slice(0,5),{cache:'no-store'});
  if(!response.ok)throw Error('تعذر الاتصال بخدمة فحص كلمات المرور المسرّبة؛ لم يتم إنشاء الحساب. حاول لاحقاً.');
  const suffix=hash.slice(5);
  const lines=(await response.text()).split(/\r?\n/);
  return lines.some(line=>{const parts=line.trim().split(':');return parts[0]?.toUpperCase()===suffix&&Number(parts[1])>0});
}
async function connect(){const c=getConfig();if(!c){setView('setup');return}createClient(c);const r=await db.auth.getSession();if(r.error)throw r.error;user=r.data.session?.user||null;setView(user?'work':'auth');if(user){loadTab(tab);startBridge();if(integrationCallbackMessage)msg(integrationCallbackMessage,integrationCallbackMessage.includes('لم تُضبط')||integrationCallbackMessage.includes('تعذر')||integrationCallbackMessage.includes('انتهت'))}else stopBridge();db.auth.onAuthStateChange((_e,s)=>{user=s?.user||null;setView(user?'work':'auth');if(user){loadTab(tab);startBridge();if(integrationCallbackMessage)msg(integrationCallbackMessage,true)}else stopBridge()})}
async function rows(table,cols='*',order='created_at'){const r=await db.from(table).select(cols).order(order,{ascending:false}).limit(100);if(r.error)throw r.error;return r.data||[]}
function empty(s){return '<div class="card muted" style="padding:24px;text-align:center">'+esc(s)+'</div>'}
function shell(t,d,b){return '<section class="card"><h2>'+esc(t)+'</h2><p class="muted">'+esc(d)+'</p>'+b+'</section>'}
function stat(t,n,d){return '<article class="card"><div class="muted">'+t+'</div><div class="stat">'+n+'</div><small class="muted">'+d+'</small></article>'}
async function dashboard(){const a=await Promise.all([rows('projects','id,name,status'),rows('tasks','id,title,status'),rows('approvals','id,status','requested_at'),rows('activity_logs','id,actor,action,entity_type,created_at')]);const done=a[1].filter(x=>x.status==='done').length,pending=a[2].filter(x=>x.status==='pending').length;const logs=a[3].slice(0,5).map(x=>'<div class="row"><div><b>'+esc(x.action)+'</b><div class="muted">'+esc(x.entity_type||'نشاط')+' · '+esc(x.actor)+'</div></div><small class="muted">'+fmt(x.created_at)+'</small></div>').join('');$('view').innerHTML='<div class="grid">'+stat('المشاريع',a[0].length,'المساحات المسجلة')+stat('المهام',a[1].length,'كل المهام')+stat('المهام المنجزة',done,'مكتملة')+stat('الموافقات المعلقة',pending,'بانتظار قرارك')+'</div><div class="grid" style="margin-top:16px">'+shell('آخر النشاطات','سجل موجز داخل مساحة العمل',logs||empty('لا توجد نشاطات بعد.'))+shell('حالة الذكاء الاصطناعي','حالة الاتصال الفعلية','<p><b>بوابة الوكيل:</b> منشورة على Supabase، وتتحقق من جلسة المستخدم قبل أي تنفيذ.</p><p><b>المحرك المحلي:</b> ينفذ إنشاء المشاريع والمهام، إكمال المهام، حفظ الذاكرة وعرضها، وعرض المشاريع والمهام دون الاعتماد على مزود ذكاء اصطناعي.</p><p><b>التنفيذ المركب:</b> يدعم حالياً إنشاء مشروع وإضافة 1–8 مهام مرتبطة به، مع منع التكرار والتحقق من قاعدة البيانات قبل إعلان النجاح.</p><p><b>التخطيط اللغوي:</b> يعتمد على أسرار مزود LLM المضبوطة على الخادم؛ إذا لم تكن متاحة أو تعطل المزود فلن ندّعي أن التخطيط العام نُفذ. مسارات النماذج الاحتياطية اختيارية وتتوقف على إعداد مفاتيحها.</p><p class="muted">لا يوجد حتى الآن فريق مستقل من نماذج متعددة أو تحكم شامل بالأجهزة والحسابات. لا تُنفذ المراسلات أو المدفوعات أو النشر أو الحذف الخارجي تلقائياً؛ الموافقات تسجل القرار ولا تنفذ الإجراء وحدها.</p>')+'</div>'}
async function projects(){const data=await rows('projects','id,name,description,status');const list=data.map(x=>'<div class="row"><div><b>'+esc(x.name)+'</b><div class="muted">'+esc(x.description||'بلا وصف')+' · '+esc(tr[x.status]||x.status)+'</div></div><button class="danger" data-del="projects" data-id="'+esc(x.id)+'">حذف</button></div>').join('');$('view').innerHTML=shell('المشاريع','أنشئ مساحات لمتابعة أهدافك وأعمالك','<form id="add-project"><div class="formrow"><label>اسم المشروع<input name="name" required maxlength="120"></label><label>الحالة<select name="status"><option value="active">نشط</option><option value="paused">متوقف مؤقتاً</option><option value="completed">مكتمل</option><option value="archived">مؤرشف</option></select></label></div><label>الوصف<input name="description" maxlength="500"></label><button>إضافة مشروع</button></form><hr>'+(list||empty('لا توجد مشاريع بعد.')));$('add-project').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),r=await db.from('projects').insert({owner_id:user.id,name:f.get('name').trim(),description:f.get('description').trim()||null,status:f.get('status')});if(r.error)throw r.error;msg('تمت إضافة المشروع.');loadTab('projects')}}
async function tasks(){const [data,ps]=await Promise.all([rows('tasks','id,title,description,status,priority,due_at'),rows('projects','id,name')]);const opts=ps.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');const list=data.map(x=>'<div class="row"><div><b>'+esc(x.title)+'</b><div class="muted">'+esc(tr[x.status]||x.status)+' · '+esc(tr[x.priority]||x.priority)+' · '+(x.due_at?fmt(x.due_at):'دون موعد')+'</div><small>'+esc(x.description||'')+'</small></div><button class="danger" data-del="tasks" data-id="'+esc(x.id)+'">حذف</button></div>').join('');$('view').innerHTML=shell('المهام','حوّل خططك إلى خطوات قابلة للمتابعة','<form id="add-task"><label>عنوان المهمة<input name="title" required maxlength="180"></label><label>الوصف<textarea name="description" rows="2" maxlength="1000"></textarea></label><div class="formrow"><label>الحالة<select name="status"><option value="inbox">الوارد</option><option value="todo">للتنفيذ</option><option value="in_progress">قيد التنفيذ</option><option value="blocked">متوقف</option><option value="done">منجز</option><option value="cancelled">ملغي</option></select></label><label>الأولوية<select name="priority"><option value="low">منخفضة</option><option value="medium" selected>متوسطة</option><option value="high">عالية</option><option value="urgent">عاجلة</option></select></label></div><div class="formrow"><label>المشروع<select name="project_id"><option value="">بدون مشروع</option>'+opts+'</select></label><label>تاريخ الاستحقاق<input name="due_at" type="date"></label></div><button>إضافة مهمة</button></form><hr>'+(list||empty('لا توجد مهام بعد.')));$('add-task').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),due=f.get('due_at'),r=await db.from('tasks').insert({owner_id:user.id,title:f.get('title').trim(),description:f.get('description').trim()||null,status:f.get('status'),priority:f.get('priority'),project_id:f.get('project_id')||null,due_at:due?new Date(due+'T23:59:00').toISOString():null});if(r.error)throw r.error;msg('تمت إضافة المهمة.');loadTab('tasks')}}
async function memories(){const data=await rows('memories','id,title,content,summary,category,importance,is_pinned');const list=data.map(x=>'<div class="row"><div><b>'+esc(x.title||x.category)+'</b><div class="muted">'+esc(x.summary||x.content.slice(0,160))+'</div><small>الأهمية '+x.importance+'/5 '+(x.is_pinned?'· مثبتة':'')+'</small></div><button class="danger" data-del="memories" data-id="'+esc(x.id)+'">حذف</button></div>').join('');$('view').innerHTML=shell('الذاكرة','احفظ المعلومات التي تريد الرجوع إليها','<form id="add-memory"><label>العنوان<input name="title" maxlength="150"></label><label>المحتوى<textarea name="content" rows="3" required maxlength="8000"></textarea></label><div class="formrow"><label>التصنيف<input name="category" value="personal" maxlength="60"></label><label>الأهمية<select name="importance"><option value="1">1</option><option value="2">2</option><option value="3" selected>3</option><option value="4">4</option><option value="5">5</option></select></label></div><label><input type="checkbox" name="is_pinned" style="display:inline;width:auto"> تثبيت الذاكرة</label><button>حفظ الذاكرة</button></form><hr>'+(list||empty('لا توجد ذكريات بعد.')));$('add-memory').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),content=f.get('content').trim(),r=await db.from('memories').insert({owner_id:user.id,title:f.get('title').trim()||null,content,summary:content.slice(0,240),category:f.get('category').trim()||'personal',source:'manual',importance:Number(f.get('importance')),is_pinned:f.get('is_pinned')==='on'});if(r.error)throw r.error;msg('تم حفظ الذاكرة.');loadTab('memories')}}
async function approvals(){const data=await rows('approvals','id,action_type,risk_level,description,status,requested_at','requested_at');const list=data.map(x=>'<article class="card" style="margin:12px 0"><div class="row"><b>'+esc(x.action_type)+'</b><span>'+esc(tr[x.status]||x.status)+'</span></div><p>'+esc(x.description)+'</p><small class="muted">الخطر: '+esc(tr[x.risk_level]||x.risk_level)+' · '+fmt(x.requested_at)+'</small>'+(x.status==='pending'?'<div class="actions" style="margin-top:12px"><button data-approval="approved" data-id="'+esc(x.id)+'">موافقة</button><button class="danger" data-approval="rejected" data-id="'+esc(x.id)+'">رفض</button></div>':'')+'</article>').join('');$('view').innerHTML=shell('الموافقات','تسجيل القرار هنا لا ينفذ الإجراء الخارجي.',list||empty('لا توجد طلبات موافقة.'))}

async function prospects(){
 const data=await rows('prospect_opportunities','id,company_name,website_domain,source_name,source_url,evidence_summary,problem_hypothesis,proposed_solution,service_type,qualification_status,pipeline_status,estimated_value,currency,next_action,follow_up_at,notes,created_at,updated_at','updated_at');
 const qlabels={unverified:'غير متحقق',researching:'قيد البحث',validated:'تم التحقق',not_fit:'غير مناسب'};
 const plabels={identified:'تم اكتشافه',qualified:'مؤهل',proposal_ready:'العرض جاهز',proposal_sent:'أُرسل العرض',negotiation:'تفاوض',won:'فوز',lost:'خسارة',on_hold:'معلّق'};
 const options=(map,value)=>Object.entries(map).map(([k,v])=>'<option value="'+k+'" '+(k===value?'selected':'')+'>'+v+'</option>').join('');
 const card=x=>'<article class="card" style="margin:10px 0"><div class="row"><div><b>'+esc(x.company_name)+'</b><div class="muted">'+esc(x.website_domain||'لا يوجد نطاق')+' · '+esc(x.service_type||'خدمة غير محددة')+'</div></div><small class="muted">'+esc(qlabels[x.qualification_status]||x.qualification_status)+'</small></div><p>'+esc(x.problem_hypothesis)+'</p><p class="muted">'+esc(x.evidence_summary||'لا يوجد دليل كافٍ بعد.')+'</p>'+(x.proposed_solution?'<p><b>الحل المقترح:</b> '+esc(x.proposed_solution)+'</p>':'')+(x.source_url?'<p><a href="'+esc(x.source_url)+'" target="_blank" rel="noopener noreferrer">مصدر الشركة</a></p>':'')+'<div class="formrow"><label>التحقق<select data-prospect-field="qualification_status" data-id="'+esc(x.id)+'">'+options(qlabels,x.qualification_status)+'</select></label><label>مرحلة البيع<select data-prospect-field="pipeline_status" data-id="'+esc(x.id)+'">'+options(plabels,x.pipeline_status)+'</select></label></div><label>الخطوة التالية<input data-prospect-field="next_action" data-id="'+esc(x.id)+'" value="'+esc(x.next_action||'')+'" maxlength="500"></label><div class="row"><small class="muted">'+esc(x.source_name)+' · '+fmt(x.created_at)+'</small><button class="secondary" data-prospect-save="'+esc(x.id)+'">حفظ التحديث</button></div></article>';
 const counts=data.reduce((m,x)=>(m[x.qualification_status]=(m[x.qualification_status]||0)+1,m),{});
 $('view').innerHTML='<div class="grid">'+stat('كل الفرص',data.length,'سجل العملاء')+stat('غير متحقق',counts.unverified||0,'لم تؤكد المشكلة')+stat('تم التحقق',counts.validated||0,'تحتاج أدلة موثقة')+stat('صفقات رابحة',data.filter(x=>x.pipeline_status==='won').length,'لا تسجل الفوز إلا بعد التعاقد والتحصيل')+'</div>'+shell('إضافة فرصة جديدة','سجّل الشركات والاحتياجات مع مصدر واضح. لا تضع بيانات شخصية أو أسراراً هنا.','<form id="add-prospect"><label>اسم الشركة<input name="company_name" required maxlength="180"></label><div class="formrow"><label>النطاق<input name="website_domain" maxlength="180" placeholder="example.com"></label><label>مصدر البحث<input name="source_name" value="manual" maxlength="80"></label></div><label>رابط المصدر<input name="source_url" type="url" placeholder="https://..."></label><label>فرضية المشكلة (لا تكتبها كحقيقة)<textarea name="problem_hypothesis" rows="2" required maxlength="1500"></textarea></label><label>الدليل المتاح<textarea name="evidence_summary" rows="2" maxlength="1500"></textarea></label><label>الحل المقترح<textarea name="proposed_solution" rows="2" maxlength="1500"></textarea></label><label>نوع الخدمة<input name="service_type" maxlength="120"></label><button>حفظ كفرصة غير متحقق منها</button></form>')+shell('مسار العملاء','حدّث حالة التحقق والبيع عندما يظهر دليل فعلي.',data.map(card).join('')||empty('لا توجد فرص بعد.'));
 $('add-prospect').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),payload={owner_id:user.id,company_name:f.get('company_name').trim(),website_domain:f.get('website_domain').trim()||null,source_name:f.get('source_name').trim()||'manual',source_url:f.get('source_url').trim()||null,problem_hypothesis:f.get('problem_hypothesis').trim(),evidence_summary:f.get('evidence_summary').trim()||null,proposed_solution:f.get('proposed_solution').trim()||null,service_type:f.get('service_type').trim()||null,qualification_status:'unverified',pipeline_status:'identified'};const r=await db.from('prospect_opportunities').insert(payload);if(r.error)throw r.error;msg('تم حفظ الفرصة كغير متحقق منها.');await loadTab('prospects')};
}
async function saveProspect(id){
 const nodes=[...document.querySelectorAll('[data-prospect-field][data-id="'+CSS.escape(id)+'"]')],payload={};
 for(const n of nodes)payload[n.dataset.prospectField]=n.value.trim();
 payload.updated_at=new Date().toISOString();
 const r=await db.from('prospect_opportunities').update(payload).eq('id',id).eq('owner_id',user.id);
 if(r.error)throw r.error;msg('تم تحديث سجل الفرصة.');await loadTab('prospects');
}


async function sales(){
 const [prospects,offers,invoices]=await Promise.all([
  rows('prospect_opportunities','id,company_name'),
  rows('service_offers','id,prospect_id,title,scope_summary,amount,currency,status,created_at'),
  rows('invoice_records','id,prospect_id,offer_id,invoice_number,description,amount,currency,status,payment_provider,payment_url,created_at')
 ]);
 const prospectOptions='<option value="">غير مرتبط بفرصة</option>'+prospects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.company_name)+'</option>').join('');
 const offerOptions='<option value="">بدون عرض مرتبط</option>'+offers.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.title)+'</option>').join('');
 const offerStatus={draft:'مسودة',ready_for_review:'جاهز للمراجعة',approved:'معتمد',sent:'تم إرساله',accepted:'مقبول',rejected:'مرفوض',expired:'منتهي'};
 const invoiceStatus={draft:'مسودة',issued:'صادر',paid:'مدفوع',overdue:'متأخر',cancelled:'ملغي'};
 const money=(v,c)=>v===null||v===undefined?'غير محدد':Number(v).toLocaleString('en-US',{maximumFractionDigits:3})+' '+(c||'');
 const offerCards=offers.map(o=>'<article class="card" style="margin:8px 0"><b>'+esc(o.title)+'</b><p class="muted">'+esc(prospects.find(p=>p.id===o.prospect_id)?.company_name||'بدون عميل مرتبط')+' · '+esc(offerStatus[o.status]||o.status)+'</p><p>'+esc(o.scope_summary)+'</p><small class="muted">'+esc(money(o.amount,o.currency))+' · '+fmt(o.created_at)+'</small></article>').join('');
 const invoiceCards=invoices.map(i=>'<article class="card" style="margin:8px 0"><div class="row"><b>'+esc(i.invoice_number)+'</b><span>'+esc(invoiceStatus[i.status]||i.status)+'</span></div><p>'+esc(i.description)+'</p><small class="muted">'+esc(prospects.find(p=>p.id===i.prospect_id)?.company_name||'بدون عميل مرتبط')+' · '+esc(money(i.amount,i.currency))+'</small>'+(i.payment_url?'<p><a href="'+esc(i.payment_url)+'" target="_blank" rel="noopener noreferrer">رابط الدفع</a></p>':'<p class="muted">لا يوجد رابط دفع مرتبط حتى الآن.</p>')+'</article>').join('');
 $('view').innerHTML='<div class="grid">'+stat('عروض الأسعار',offers.length,'المحفوظة')+stat('الفواتير',invoices.length,'المحفوظة')+stat('مسودات الفواتير',invoices.filter(i=>i.status==='draft').length,'لم تصدر بعد')+stat('مدفوعات مؤكدة',invoices.filter(i=>i.status==='paid').length,'لا تُسجل إلا عبر تحقق الخادم')+'</div>'+shell('إنشاء عرض سعر','أنشئ مسودة قابلة للمراجعة. لا يتم إرسالها تلقائياً.','<form id="offer-form"><label>العميل المحتمل<select name="prospect_id">'+prospectOptions+'</select></label><label>عنوان العرض<input name="title" required maxlength="180"></label><label>نطاق العمل<textarea name="scope_summary" rows="3" required maxlength="3000"></textarea></label><div class="formrow"><label>القيمة<input name="amount" type="number" min="0.001" step="0.001"></label><label>العملة<input name="currency" maxlength="8" placeholder="SDG / OMR / USD"></label></div><label>صلاحية العرض حتى<input name="validity_until" type="date"></label><button>حفظ مسودة العرض</button></form>')+shell('إنشاء فاتورة','تُحفظ كمسودة فقط. لا توجد بوابة دفع مربوطة حالياً ولا يتم تحصيل المال.','<form id="invoice-form"><label>العميل المحتمل<select name="prospect_id">'+prospectOptions+'</select></label><label>عرض مرتبط<select name="offer_id">'+offerOptions+'</select></label><div class="formrow"><label>رقم الفاتورة<input name="invoice_number" required maxlength="80"></label><label>العملة<input name="currency" required maxlength="8" placeholder="SDG / OMR / USD"></label></div><label>الوصف<input name="description" required maxlength="500"></label><div class="formrow"><label>المبلغ<input name="amount" type="number" min="0.001" step="0.001" required></label><label>تاريخ الاستحقاق<input name="due_at" type="date"></label></div><button>حفظ مسودة الفاتورة</button></form>')+shell('العروض المحفوظة','كل العروض تبقى مسودات حتى تراجعها وتعتمدها.',offerCards||empty('لا توجد عروض بعد.'))+shell('الفواتير المحفوظة','حالة الدفع لا يمكن تغييرها من الواجهة إلى «مدفوع». يلزم إشعار موثّق من مزود الدفع.',invoiceCards||empty('لا توجد فواتير بعد.'));
 $('offer-form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),amount=f.get('amount');const payload={owner_id:user.id,prospect_id:f.get('prospect_id')||null,title:f.get('title').trim(),scope_summary:f.get('scope_summary').trim(),amount:amount?Number(amount):null,currency:f.get('currency').trim().toUpperCase()||null,validity_until:f.get('validity_until')||null,status:'draft'};const r=await db.from('service_offers').insert(payload);if(r.error)throw r.error;msg('حُفظت مسودة العرض. لم تُرسل.');await loadTab('sales')};
 $('invoice-form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.currentTarget),due=f.get('due_at');const payload={owner_id:user.id,prospect_id:f.get('prospect_id')||null,offer_id:f.get('offer_id')||null,invoice_number:f.get('invoice_number').trim(),description:f.get('description').trim(),amount:Number(f.get('amount')),currency:f.get('currency').trim().toUpperCase(),due_at:due?new Date(due+'T23:59:59').toISOString():null,status:'draft'};const r=await db.from('invoice_records').insert(payload);if(r.error)throw r.error;msg('حُفظت مسودة الفاتورة. لم تُصدر ولم يُحصّل أي مبلغ.');await loadTab('sales')};
}

async function skills(){const [data,usage]=await Promise.all([rows('agent_skills','id,slug,title,description,category,instructions,status,risk_level,version,created_at,last_used_at'),rows('agent_skill_usage','skill_id,application_note,self_rating,validation_status,created_at','created_at')]);const active=data.filter(x=>x.status==='active'),drafts=data.filter(x=>x.status==='draft');const usageBySkill={};usage.forEach(u=>{const x=usageBySkill[u.skill_id]||(usageBySkill[u.skill_id]={count:0,last:null});x.count++;if(!x.last||u.created_at>x.last.created_at)x.last=u});const card=x=>{const u=usageBySkill[x.id],last=u?.last;return '<article class="card" style="margin:10px 0"><div class="row"><b>'+esc(x.title)+'</b><span>'+ (x.status==='active'?'نشطة':'مسودة للمراجعة') +'</span></div><p class="muted">'+esc(x.description)+'</p><small class="muted">التصنيف: '+esc(x.category)+' · المستوى: '+esc(x.risk_level)+' · الإصدار: '+esc(x.version)+'</small>'+(x.status==='active'?'<p class="muted" style="margin-top:8px">مرات الاستخدام المسجلة: '+esc(u?.count||0)+' · آخر استخدام: '+(x.last_used_at?fmt(x.last_used_at):'لم تُستخدم بعد')+'</p>':'')+(last?'<small class="muted">آخر تقييم ذاتي للنموذج: '+esc(last.self_rating??'—')+'/5 · '+esc(last.validation_status)+'</small><p>'+esc(last.application_note)+'</p>':'')+'<details style="margin-top:10px"><summary>عرض تعليمات المهارة</summary><p>'+esc(x.instructions)+'</p></details></article>'};const html=shell('المهارات النشطة','مهارات نصية يستخدمها الوكيل في التخطيط. سجل الاستخدام وتقييم النموذج ذاتي ولا يمثل اختباراً مستقلاً.',active.map(card).join('')||empty('لا توجد مهارات نشطة.'))+shell('المهارات المقترحة','المهارات الجديدة متوسطة أو عالية المخاطر تبقى مسودات ولا تستخدم قبل مراجعتها.',drafts.map(card).join('')||empty('لا توجد مسودات.'));$('view').innerHTML='<div class="grid">'+stat('المهارات النشطة',active.length,'تُحمّل تلقائياً مع كل أمر')+stat('المسودات',drafts.length,'لا تُستخدم قبل الاعتماد')+stat('تطبيقات مسجلة',usage.length,'تقييم ذاتي غير مستقل')+'</div>'+html}

let bridgeTimer=null,bridgeBusy=false,bridgeStartedAt=null,bridgeNoticeId=null,bridgeNoticeStatus=null;
function stopBridge(){if(bridgeTimer){clearInterval(bridgeTimer);bridgeTimer=null}bridgeBusy=false;bridgeStartedAt=null;bridgeNoticeId=null;bridgeNoticeStatus=null}
function startBridge(){stopBridge();if(!db||!user)return;bridgeStartedAt=new Date().toISOString();pollAssistantCommands();bridgeTimer=setInterval(pollAssistantCommands,5000)}
async function invokeAgentMessage(message){
  const sessionResult=await db.auth.getSession(),accessToken=sessionResult.data?.session?.access_token;
  if(!accessToken)throw Error('انتهت جلسة الدخول.');
  const cfg=getConfig();if(!cfg?.url||!cfg?.key)throw Error('إعداد اتصال Supabase غير مكتمل.');
  let baseUrl=cfg.url;while(baseUrl.endsWith('/'))baseUrl=baseUrl.slice(0,-1);const endpoint=baseUrl+'/functions/v1/agent-orchestrator';
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','apikey':cfg.key,'Authorization':'Bearer '+accessToken},body:JSON.stringify({message}),signal:AbortSignal.timeout(65000)});
  if(!response.ok){const raw=await response.text().catch(()=> '');let payload={};try{payload=JSON.parse(raw)}catch{}throw Error(payload.detail||payload.error||('HTTP '+response.status+' '+raw.slice(0,300)))}
  if(!response.body)throw Error('المتصفح لا يدعم عرض الرد المتدفق.');
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',answer='',finished=false;
  const consume=record=>{if(!record.trim())return;const event=JSON.parse(record);if(event.type==='delta')answer+=event.text||'';if(event.type==='error')throw Error(event.detail||'تعذر تنفيذ الأمر.');if(event.type==='done')finished=true};
  while(true){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop()||'';for(const line of lines)consume(line)}
  if(buffer.trim())consume(buffer);
  if(!finished||!answer.trim())throw Error('انقطع التنفيذ قبل اكتمال الرد.');
  return answer.trim();
}
async function pollAssistantCommands(){
  if(bridgeBusy||!db||!user||!bridgeStartedAt)return;bridgeBusy=true;
  try{
    // The database worker owns execution. The browser only observes status;
    // it must never claim or execute the same queued command.
    const pending=await db.from('agent_runs').select('id,input,status,output,error_message,metadata,created_at,finished_at')
      .eq('owner_id',user.id).eq('run_type','assistant_command').gt('created_at',bridgeStartedAt)
      .order('created_at',{ascending:false}).limit(1);
    if(pending.error)throw pending.error;
    const command=pending.data?.[0];if(!command)return;
    if(bridgeNoticeId===command.id&&bridgeNoticeStatus===command.status)return;
    bridgeNoticeId=command.id;bridgeNoticeStatus=command.status;
    if(command.status==='queued'||command.status==='running'){
      msg(command.status==='queued'?'وصل توجيه ChatGPT إلى قائمة التنفيذ الخلفية.':'الوكيل الخلفي ينفذ توجيه ChatGPT الآن…');
      return;
    }
    if(command.status==='succeeded'){
      const answer=typeof command.output?.answer==='string'?command.output.answer:'اكتمل تنفيذ التوجيه. افتح سجل الوكيل لمراجعة التفاصيل.';
      if(tab==='agent')await loadTab('agent');
      msg('اكتمل تنفيذ توجيه ChatGPT في الخلفية. '+answer);
      return;
    }
    if(command.status==='failed'){
      const detail=command.error_message||command.output?.answer||'تعذر تنفيذ التوجيه.';
      msg('تعثر تنفيذ توجيه ChatGPT في الخلفية: '+detail,true);
      if(tab==='agent')await loadTab('agent');
      return;
    }
    if(command.status==='waiting_approval')msg('توقف الوكيل بانتظار موافقتك على إجراء حساس.');
  }catch(error){
    console.error('assistant bridge observer error',error);
    if(tab==='agent')msg('تعذر تحديث حالة توجيه ChatGPT: '+(error?.message||'خطأ غير معروف'),true);
  }finally{bridgeBusy=false}
}

async function agentChat(){
  const data=await rows('agent_runs','id,status,input,output,error_message,metadata,created_at');
  const history=data.slice(0,8).map(x=>'<article class="card" style="margin:10px 0"><div class="row"><b>'+esc(x.input?.message||'طلب سابق')+'</b><small class="muted">'+esc(tr[x.status]||x.status)+' · '+fmt(x.created_at)+'</small></div>'+(x.output?.answer?'<p style="white-space:pre-wrap">'+esc(x.output.answer)+'</p>':'')+(x.error_message?'<p style="color:#a23b3b;white-space:pre-wrap">سبب التعثر: '+esc(x.error_message)+'</p>':'')+(x.metadata?.planner_model?'<small class="muted">نموذج التخطيط: '+esc(x.metadata.planner_model)+'</small>':'')+'</article>').join('');
  $('view').innerHTML=shell('الوكيل التنفيذي','أرسل طلباً إلى المدير المنسق. يستقبل أيضاً أوامر ChatGPT عبر قناة آمنة ما دامت هذه الصفحة مفتوحة ومسجّلة الدخول. لا ينفذ إجراءات خارجية أو تغييرات حساسة دون موافقتك.','<p class="muted">أمثلة: أنشئ مشروعاً باسم «مشروع التسويق»، ثم أنشئ المهام: إعداد الخطة، تحديد الجمهور، كتابة المحتوى. · أنشئ مهمة ... · أكمل المهمة ... · احفظ في الذاكرة: ... · اعرض مشاريعي · اعرض مهامي · اعرض ذاكرتي · افحص حالة النظام. يدعم المسار المحلي المركب حتى 8 مهام في الطلب؛ فحص الحالة لا يرسل طلباً إلى مزود النموذج.</p><form id="agent-form"><label>ما الذي تريد من الوكيل إنجازه؟<textarea name="message" rows="4" required maxlength="10000" placeholder="اكتب طلبك هنا..."></textarea></label><button id="agent-send">إرسال إلى الوكيل</button></form><div id="agent-result" style="margin-top:14px"></div><hr><h3>سجل التشغيل</h3>'+(history||empty('لا توجد عمليات سابقة.')));
  $('agent-form').onsubmit=async e=>{
    e.preventDefault();
    const field=e.currentTarget.elements.message,button=$('agent-send'),out=$('agent-result'),message=field.value.trim();
    if(!message)return;
    button.disabled=true;button.textContent='جارٍ الرد...';
    out.innerHTML='<article class="card" style="white-space:pre-wrap;padding:16px"><b>وصل طلبك.</b>\n<span class="muted">أبدأ الرد الآن، وسيظهر تدريجياً هنا…</span><div id="agent-live-answer" style="margin-top:10px"></div></article>';
    const live=$('agent-live-answer');
    try{
      const sessionResult=await db.auth.getSession();
      const accessToken=sessionResult.data?.session?.access_token;
      if(!accessToken)throw new Error('انتهت جلسة الدخول. سجّل الدخول مجدداً.');
      const cfg=getConfig();
      if(!cfg?.url||!cfg?.key)throw new Error('إعداد اتصال Supabase غير مكتمل. افتح إعداد الاتصال وأدخل رابط المشروع ومفتاح النشر العام.');
      const endpoint=cfg.url.replace(/\/+$/,'')+'/functions/v1/agent-orchestrator';
      const response=await fetch(endpoint,{
        method:'POST',
        headers:{'Content-Type':'application/json','apikey':cfg.key,'Authorization':'Bearer '+accessToken},
        body:JSON.stringify({message}),
        signal:AbortSignal.timeout(65000)
      });
      if(!response.ok){
        const raw=await response.text().catch(()=> '');
        let payload={};try{payload=JSON.parse(raw)}catch{}
        const detail=payload.detail||payload.error||raw.slice(0,500)||response.statusText||'لا توجد تفاصيل من الخادم';
        throw new Error('فشل الاتصال بالوكيل (HTTP '+response.status+'). '+detail+' [endpoint: '+response.url+']');
      }
      if(!response.body)throw new Error('المتصفح لا يدعم عرض الرد المتدفق.');
      const reader=response.body.getReader(),decoder=new TextDecoder();
      let buffer='',answer='',finished=false;
      while(true){
        const part=await reader.read();
        if(part.done)break;
        buffer+=decoder.decode(part.value,{stream:true});
        const records=buffer.split('\n');buffer=records.pop()||'';
        for(const record of records){
          if(!record.trim())continue;
          let event;try{event=JSON.parse(record)}catch{continue}
          if(event.type==='delta'){answer+=event.text;live.textContent=answer}
          if(event.type==='error')throw new Error(event.detail||'تعذر توليد الرد.');
          if(event.type==='done')finished=true;
        }
      }
      if(buffer.trim()){
        try{const event=JSON.parse(buffer);if(event.type==='delta'){answer+=event.text;live.textContent=answer}if(event.type==='error')throw new Error(event.detail||'تعذر توليد الرد.');if(event.type==='done')finished=true}catch(err){if(err instanceof Error&&err.message!=='Unexpected end of JSON input')throw err}
      }
      if(!finished&&!answer.trim())throw new Error('انقطع الاتصال قبل وصول الرد.');
      if(!answer.trim())throw new Error('لم يصل نص من النموذج.');
      field.value='';
      try{await agentChat()}catch(refreshError){msg('تم استلام الرد، لكن تعذر تحديث سجل التشغيل. أعد فتح تبويب الوكيل.',true)}
    }catch(err){
      out.innerHTML='<article class="card" style="padding:16px;color:#a23b3b">'+esc(err.message||'حدث خطأ أثناء التشغيل.')+'</article>';
    }finally{button.disabled=false;button.textContent='إرسال إلى الوكيل'}
  };
}

async function callGithubReadOnlyBridge(action,path){
 const {data,error}=await db.functions.invoke('personal-agent-github-bridge',{body:{action,...(path?{path}:{})}});
 if(error)throw new Error(error.message||'تعذر الاتصال بجسر GitHub.');
 if(!data||data.error)throw new Error(data?.error||'لم يرجع الجسر بيانات صالحة.');
 return data;
}
async function runGithubBridgeAction(action){
 const output=$('github-bridge-output'),buttons=[...document.querySelectorAll('[data-github-action]')];
 buttons.forEach(b=>b.disabled=true);
 output.textContent='جارٍ الاتصال بالجسر الآمن…';
 try{
  const path=$('github-file-path')?.value.trim()||'';
  if(action==='read_file'&&!path)throw new Error('اكتب مسار الملف أولاً، مثل README.md أو app.js.');
  const data=await callGithubReadOnlyBridge(action,path);
  let display;
  if(action==='read_file'){
   const text=String(data.content||'');
   display='الملف: '+data.path+'\nالحجم: '+data.size+' بايت\nSHA: '+data.sha+'\n\n'+text.slice(0,16000)+(text.length>16000?'\n\n[تم اختصار العرض داخل الواجهة]':'');
  }else display=JSON.stringify(data,null,2);
  output.textContent=display;
  msg(action==='status'?'تم التحقق من حالة جسر GitHub.':action==='branches'?'تم جلب الفروع للقراءة فقط.':'تمت قراءة الملف دون تعديل المستودع.');
 }catch(error){
  output.textContent='تعذر إكمال الطلب: '+(error?.message||'خطأ غير معروف')+'\n\nتحقق من إعداد KTUS_GITHUB_TOKEN في أسرار Supabase، ومن سماح حسابك في قائمة الجسر.';
  msg('تعذر استخدام جسر GitHub: '+(error?.message||'خطأ غير معروف'),true);
 }finally{buttons.forEach(b=>b.disabled=false)}
}
async function githubBridge(){
 $('view').innerHTML=shell('جسر GitHub الآمن','اتصال قراءة فقط بمستودع الوكيل. هذه الواجهة لا تنشئ فروعاً ولا تعدّل الملفات ولا تنشر أي شيء.','<div class="actions"><button data-github-action="status">فحص الاتصال</button><button class="secondary" data-github-action="branches">عرض الفروع</button></div><label>مسار ملف للقراءة<input id="github-file-path" maxlength="240" placeholder="مثال: README.md أو app.js"></label><button class="secondary" data-github-action="read_file">قراءة الملف</button><pre id="github-bridge-output" class="card" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:520px;overflow:auto;margin-top:14px">يتم فحص الاتصال…</pre><p class="muted">النطاق الحالي: حالة المستودع، الفروع، وقراءة الملفات النصية المسموح بها فقط. أي تعديل أو نشر يحتاج مراجعة منفصلة.</p>');
 await runGithubBridgeAction('status');
}

const integrationCatalog=[
 {provider:'google_workspace',name:'Google account',category:'هوية الحساب',description:'ربط حساب Google عبر OAuth مع صلاحيات تعريف الحساب الأساسية فقط في المرحلة الأولى.',scope:'openid وemail وprofile فقط؛ لا وصول إلى Gmail أو Drive أو إرسال البريد.'},
 {provider:'microsoft_graph',name:'Microsoft account',category:'هوية الحساب',description:'ربط حساب Microsoft عبر OAuth مع صلاحيات تعريف الحساب الأساسية فقط في المرحلة الأولى.',scope:'openid وprofile وemail وoffline_access فقط؛ لا وصول إلى Outlook أو إرسال البريد.'},
 {provider:'whatsapp_cloud',name:'WhatsApp Business',category:'مراسلات العملاء',description:'WhatsApp Business Platform الرسمي من Meta.',scope:'قوالب ورسائل ضمن سياسات Meta وموافقة المستلم.'},
 {provider:'meta_pages',name:'Facebook وInstagram',category:'إدارة المنصات',description:'إدارة صفحات Facebook وحسابات Instagram الاحترافية.',scope:'نشر وجدولة وقراءة الإحصاءات وفق صلاحيات التطبيق.'},
 {provider:'youtube',name:'YouTube',category:'الفيديو والقنوات',description:'إدارة القناة ورفع الفيديوهات وقراءة التحليلات عبر YouTube Data API.',scope:'رفع المحتوى أو إدارة القناة بعد OAuth وموافقة منفصلة.'},
 {provider:'tiktok',name:'TikTok',category:'الفيديو والمنشورات',description:'تكامل رسمي يخضع لمراجعة التطبيق وصلاحيات TikTok المتاحة.',scope:'لا نفترض صلاحية النشر قبل اعتماد التطبيق من المنصة.'},
 {provider:'telegram_bot',name:'Telegram Bot',category:'التنبيهات والرسائل',description:'إرسال واستقبال الرسائل عبر Telegram Bot API.',scope:'يقتصر على المحادثات التي يبدأها المستخدم أو يصرح بها.'},
 {provider:'voice_provider',name:'المكالمات الصوتية',category:'الاتصالات',description:'يتطلب مزود اتصالات يدعم واجهة API وتحققاً من هوية المتصل.',scope:'لا توجد مكالمات أو تسجيلات قبل اختيار المزود والموافقة.'}
];
async function startOAuthConnection(provider){
 const sessionResult=await db.auth.getSession();
 if(sessionResult.error)throw sessionResult.error;
 const token=sessionResult.data.session?.access_token;
 if(!token)throw Error('انتهت جلسة الدخول. سجّل الدخول مجدداً.');
 const cfg=getConfig();
 const response=await fetch(cfg.url+'/functions/v1/integration-oauth',{
  method:'POST',
  headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':cfg.key},
  body:JSON.stringify({action:'start',provider})
 });
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.authorization_url)throw Error(result.message||({OAUTH_PROVIDER_NOT_CONFIGURED:'لم تُضبط أسرار OAuth والتشفير على الخادم بعد.'}[result.error]||'تعذر بدء الربط: '+(result.error||response.status)));
 const target=new URL(result.authorization_url);
 if(target.protocol!=='https:'||!['accounts.google.com','login.microsoftonline.com'].includes(target.hostname))throw Error('رفض عنوان تفويض غير موثوق.');
 location.assign(target.toString());
}
async function integrations(){
 const data=await rows('integrations','id,provider,display_name,status,granted_scopes,updated_at','updated_at');
 const byProvider=new Map(data.map(x=>[x.provider,x]));
 const statusLabel=s=>({connected:'متصل حسب سجل الربط',active:'نشط حسب سجل الربط',pending:'قيد الإعداد',error:'يحتاج إصلاحاً',disconnected:'غير مربوط'}[s]||s||'غير مربوط');
 const cards=integrationCatalog.map(x=>{
  const row=byProvider.get(x.provider)||(x.provider==='google_workspace'?byProvider.get('google'):x.provider==='microsoft_graph'?byProvider.get('microsoft'):null);
  const state=row?statusLabel(row.status):'غير مربوط';
  const scopes=row?.granted_scopes?.length?'<p class="muted"><b>الصلاحيات المسجلة:</b> '+esc(row.granted_scopes.join('، '))+'</p>':'';
  return '<article class="card" style="margin:10px 0"><div class="row"><div><b>'+esc(x.name)+'</b><div class="muted">'+esc(x.category)+'</div></div><span class="muted">'+esc(state)+'</span></div><p>'+esc(x.description)+'</p><small class="muted">'+esc(x.scope)+'</small>'+scopes+(row?.updated_at?'<p class="muted">آخر تحديث: '+fmt(row.updated_at)+'</p>':'')+'<div class="actions" style="margin-top:12px">'+(x.provider==='google_workspace'?'<button data-oauth-provider="google">ربط حساب Google</button>':x.provider==='microsoft_graph'?'<button data-oauth-provider="microsoft">ربط حساب Microsoft</button>':'<button class="secondary" disabled title="سيُضاف بعد إكمال إعداد المزود ومراجعته">غير مفعّل بعد</button>')+'</div></article>';
 }).join('');
 $('view').innerHTML='<div class="grid">'+stat('سجلات الربط',data.length,'حسابات مسجلة في قاعدة البيانات')+stat('مسارات OAuth',2,'Google وMicrosoft؛ التفعيل ينتظر مفاتيح المزودين')+stat('مزودات مقترحة',integrationCatalog.length,'قائمة تجهيز وليست اتصالات فعالة')+'</div>'+shell('مركز التكاملات','يمكن بدء ربط Google أو Microsoft بعد إعداد أسرار المزودين على الخادم. الربط الحالي يمنح هوية الحساب فقط، ولا يتيح إرسال بريد أو نشر محتوى.',cards||empty('لا توجد موصلات.'))+shell('متطلبات تفعيل الربط','حماية الحسابات والبيانات قبل تمكين أي إجراء خارجي.','<ul><li>تسجيل تطبيق OAuth لدى المزود والحصول على Client ID وClient Secret.</li><li>حفظ الأسرار في Supabase Secrets أو Vault فقط، وعدم وضعها في المتصفح أو GitHub.</li><li>تحديد أقل الصلاحيات اللازمة، مع فصل القراءة عن الإرسال والنشر.</li><li>إضافة مسار OAuth مع state وPKCE والتحقق من redirect URI وتدوير الرموز.</li><li>اختبار قراءة فقط أولاً، ثم طلب موافقة منفصلة قبل إرسال أو نشر أو إجراء مكالمة.</li></ul><p class="muted">لم يتم طلب كلمات مرورك أو رموز OTP، ولم يتم إجراء أي اتصال خارجي.</p>');
}

async function renderProjectArtifacts(projectId){
 const container=$('project-artifact-list');
 if(!container)return;
 container.textContent='جارٍ تحميل الملفات المحفوظة…';
 try{
  const result=await db.from('documents').select('id,title,mime_type,size_bytes,metadata,created_at').eq('owner_id',user.id).eq('source_type','project_artifact').eq('metadata->>project_id',projectId).order('created_at',{ascending:false}).limit(100);
  if(result.error)throw result.error;
  const files=result.data||[];
  if(!files.length){container.innerHTML=empty('لا توجد ملفات محفوظة لهذا المشروع بعد.');return}
  const links=await Promise.all(files.map(async file=>{
   const key=file.metadata?.object_key;
   if(!key)return {file,url:null};
   const signed=await db.storage.from('project-artifacts').createSignedUrl(key,60);
   return {file,url:signed.error?null:signed.data?.signedUrl||null};
  }));
  const groups=new Map();
  for(const item of links){const version=String(item.file.metadata?.version||'?');if(!groups.has(version))groups.set(version,[]);groups.get(version).push(item)}
  container.innerHTML=[...groups.entries()].map(([version,items])=>'<article class="card" style="margin:12px 0"><b>الإصدار '+esc(version)+'</b>'+items.map(({file,url})=>'<div class="row"><div><b>'+esc(file.title)+'</b><div class="muted">'+esc(file.mime_type||'ملف نصي')+' · '+esc(file.size_bytes||0)+' بايت</div></div>'+(url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">تحميل / فتح</a>':'<span class="muted">الرابط غير متاح</span>')+'</div>').join('')+'</article>').join('');
 }catch(error){container.innerHTML=empty('تعذر عرض الملفات: '+(error?.message||'تحقق من إعداد الترحيل والتخزين الخاص.'))}
}
async function projectGenerator(){
 const projects=await rows('projects','id,name,status');
 const options=projects.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
 const form='<form id="project-build-form"><label>المشروع الموجود<select id="project-build-project" name="project_id" required '+(projects.length?'':'disabled')+'>'+options+'</select></label><div class="formrow"><label>اسم المشروع البرمجي<input name="display_name" required maxlength="80" placeholder="مثال: إدارة المخزون"></label><label>المعرّف المختصر<input name="slug" required maxlength="40" pattern="[a-z][a-z0-9-]{1,39}" placeholder="inventory-app"></label></div><label>وصف المشروع<input name="description" required minlength="8" maxlength="500"></label><label>نوع البنية<select name="stack"><option value="static-web">موقع ويب تجريبي</option><option value="supabase-fullstack">واجهة + خلفية Supabase + قاعدة بيانات</option></select></label><button '+(projects.length?'':'disabled')+'>توليد الملفات وحفظ إصدار جديد</button></form><pre id="project-build-result" class="card" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:260px;overflow:auto;margin-top:14px">لم يبدأ التوليد بعد.</pre><div id="project-artifact-list"></div>';
 $('view').innerHTML=shell('مولّد المشاريع','ينشئ ملفات الواجهة والخلفية وقاعدة البيانات والتوثيق والاختبارات ويحفظها كإصدار خاص داخل المشروع المحدد. لا يشغّل الشيفرات ولا ينشرها.',form+(projects.length?'':'<p class="muted">أنشئ مشروعاً أولاً من تبويب المشاريع.'))+shell('حواجز الأمان','التوليد لا يثبت اعتماديات ولا ينفذ ملفات ولا يغيّر إعدادات الإنتاج. يجب تجهيز ترحيل تخزين الملفات ونشر الدالة project-generator قبل تفعيل الخدمة.','<p class="muted">إذا لم تكن بيئة التخزين والدالة قد نُشرتا بعد، سيظهر خطأ إعداد ولن تُنشأ ملفات جزئية. روابط الملفات الموقعة صالحة لمدة دقيقة واحدة.</p>');
 const formNode=$('project-build-form');
 if(!formNode)return;
 const projectSelect=$('project-build-project');
 projectSelect.addEventListener('change',()=>renderProjectArtifacts(projectSelect.value));
 if(projectSelect.value)await renderProjectArtifacts(projectSelect.value);
 formNode.onsubmit=async e=>{
  e.preventDefault();
  const button=formNode.querySelector('button'), output=$('project-build-result'), data=new FormData(formNode);
  button.disabled=true;button.textContent='جارٍ توليد الملفات وحفظها…';output.textContent='يتم التحقق من ملكية المشروع ثم إنشاء الملفات وحفظها في إصدار خاص…';
  try{
   const request={project_id:String(data.get('project_id')||''),spec:{slug:String(data.get('slug')||'').trim(),displayName:String(data.get('display_name')||'').trim(),description:String(data.get('description')||'').trim(),stack:String(data.get('stack')||'')}};
   const result=await db.functions.invoke('project-generator',{body:request});
   if(result.error)throw new Error(result.error.message||'تعذر الاتصال بخدمة توليد المشاريع.');
   if(!result.data?.ok)throw new Error(result.data?.error||'لم تكتمل عملية التوليد والحفظ.');
   output.textContent='تم إنشاء الملفات وحفظها بنجاح.\n\nالمشروع: '+result.data.manifest.displayName+'\nالبنية: '+result.data.manifest.stack+'\nعدد الملفات: '+result.data.artifact_count+'\nالإصدار: '+result.data.version+'\nالحجم: '+result.data.total_bytes+' بايت\n\nالملفات محفوظة في التخزين الخاص، ولم يتم تشغيلها أو نشرها.';
   msg('تم توليد ملفات المشروع وحفظ الإصدار '+result.data.version+'.');
   await renderProjectArtifacts(request.project_id);
  }catch(error){
   output.textContent='تعذر إكمال التوليد: '+(error?.message||'خطأ غير معروف')+'\n\nتأكد من نشر دالة project-generator وتطبيق ترحيل تخزين الملفات في بيئة التطوير أولاً.';
   msg('تعذر توليد المشروع: '+(error?.message||'خطأ غير معروف'),true);
  }finally{button.disabled=false;button.textContent='توليد الملفات وحفظ إصدار جديد'}
 };
}

async function loadTab(name){tab=name;document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));if(!db||!user)return;msg('جارٍ تحميل البيانات…');try{if(name==='dashboard')await dashboard();if(name==='projects')await projects();if(name==='tasks')await tasks();if(name==='memories')await memories();if(name==='approvals')await approvals();if(name==='skills')await skills();if(name==='prospects')await prospects();if(name==='sales')await sales();if(name==='agent')await agentChat();if(name==='github')await githubBridge();if(name==='integrations')await integrations();if(name==='project-generator')await projectGenerator();msg('')}catch(e){console.error(e);msg(e.message||'تعذر تحميل البيانات. تحقق من RLS وصلاحيات الجداول.',true);$('view').innerHTML=empty('تعذر تحميل البيانات. أعد المحاولة بعد التحقق من الاتصال والصلاحيات.')}}
document.addEventListener('click',async e=>{const oauth=e.target.closest('[data-oauth-provider]');if(oauth){oauth.disabled=true;try{await startOAuthConnection(oauth.dataset.oauthProvider)}catch(x){msg(x.message||'تعذر بدء ربط الحساب.',true);oauth.disabled=false}return}const gb=e.target.closest('[data-github-action]');if(gb){await runGithubBridgeAction(gb.dataset.githubAction);return}const t=e.target.closest('[data-tab]');if(t){loadTab(t.dataset.tab);return}const ps=e.target.closest('[data-prospect-save]');if(ps){try{await saveProspect(ps.dataset.prospectSave)}catch(x){msg(x.message||'تعذر حفظ الفرصة.',true)}return}const d=e.target.closest('[data-del]');if(d){if(!confirm('حذف هذا السجل نهائياً؟'))return;try{const r=await db.from(d.dataset.del).delete().eq('id',d.dataset.id);if(r.error)throw r.error;msg('تم الحذف.');loadTab(tab)}catch(x){msg(x.message,true)}return}const a=e.target.closest('[data-approval]');if(a){if(!confirm('تأكيد تسجيل القرار؟ لن ينفذ هذا أي إجراء خارجي.'))return;try{const r=await db.from('approvals').update({status:a.dataset.approval,decided_at:new Date().toISOString(),decision_note:'قرار المستخدم من لوحة الوكيل'}).eq('id',a.dataset.id);if(r.error)throw r.error;msg('تم تسجيل القرار.');loadTab('approvals')}catch(x){msg(x.message,true)}}});
$('save-config').onclick=async()=>{const url=$('sb-url').value.trim().replace(/\/+$/,''),key=$('sb-key').value.trim();if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)||!key){msg('أدخل رابطاً صحيحاً ومفتاح anon/public فقط.',true);return}localStorage.setItem(KEY,JSON.stringify({url,key}));try{await connect();msg('تم الاتصال.')}catch(e){msg(e.message,true)}};
$('signin').onclick=async()=>{try{const r=await db.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(r.error)throw r.error;user=r.data.user;setView('work');loadTab(tab);startBridge();msg('تم تسجيل الدخول.')}catch(e){msg(e.message,true)}};
$('signup').onclick=async()=>{const password=$('password').value,button=$('signup');if(password.length<12){msg('استخدم كلمة مرور من 12 حرفاً على الأقل.',true);return}button.disabled=true;try{if(await isCompromisedPassword(password)){msg('كلمة المرور ظهرت في تسريبات سابقة. اختر كلمة مرور مختلفة تماماً.',true);return}const r=await db.auth.signUp({email:$('email').value.trim(),password});if(r.error)throw r.error;if(r.data.session){user=r.data.user;setView('work');loadTab(tab);startBridge()}else msg('تحقق من بريدك الإلكتروني لتأكيد الحساب ثم سجّل الدخول.')}catch(e){msg(e.message,true)}finally{button.disabled=false}};
$('logout').onclick=async()=>{try{const r=await db.auth.signOut();if(r.error)throw r.error;user=null;stopBridge();setView('auth');msg('تم تسجيل الخروج.')}catch(e){msg(e.message,true)}};
const c=getConfig();if(c){$('sb-url').value=c.url;$('sb-key').value=c.key;connect().catch(e=>{msg(e.message,true);setView('setup')})}else setView('setup');
})();