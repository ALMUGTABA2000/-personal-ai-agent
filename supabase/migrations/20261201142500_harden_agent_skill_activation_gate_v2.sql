-- Harden skill activation: model-authored booleans are not an independent review.
-- New skills remain drafts until a separate verifier records a non-destructive test result.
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
     when v_risk='low'
       and coalesce((v_review->>'passed')::boolean,false)
       and coalesce((v_review->>'no_executable_code')::boolean,false)
       and coalesce((v_review->>'no_external_side_effects')::boolean,false)
       and v_review->>'review_method'='independent_non_destructive_test_v1'
       and v_review->>'test_result'='passed'
       and length(trim(coalesce(v_review->>'test_evidence',''))) >= 20
     then 'active' else 'draft' end;

   insert into public.agent_skills(owner_id,slug,title,description,category,instructions,sources,test_plan,self_review,status,risk_level,source_basis,activated_at)
   values(v_owner,v_slug,v_title,v_description,v_category,v_instructions,v_sources,v_tests,v_review,v_status,v_risk,v_source_basis,
     case when v_status='active' then now() else null end);

   return jsonb_build_object('ok',true,'status',v_status,'slug',v_slug,
     'message',case when v_status='active' then 'Skill passed the independent non-destructive test gate and is active.' else 'Skill saved as draft; an independent test result is required before activation.' end);
 else
   raise exception 'unknown skill action';
 end if;
end;
$function$;

revoke all on function public.agent_skill_rpc(text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.agent_skill_rpc(text,text,uuid,jsonb) to service_role;
