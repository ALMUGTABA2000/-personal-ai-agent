-- Record skill applications without overstating mastery.
-- Model-generated reviews are explicitly marked as self-review only.

create table if not exists public.agent_skill_usage (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 skill_id uuid not null references public.agent_skills(id) on delete cascade,
 run_id uuid not null references public.agent_runs(id) on delete cascade,
 skill_version integer not null check (skill_version > 0),
 application_note text not null default '' check (length(application_note) <= 500),
 self_rating integer check (self_rating between 1 and 5),
 validation_status text not null default 'model_self_review_only'
   check (validation_status in ('model_self_review_only','user_confirmed','independently_tested')),
 created_at timestamptz not null default now(),
 unique(skill_id,run_id)
);
create index if not exists agent_skill_usage_owner_created_idx
 on public.agent_skill_usage(owner_id,created_at desc);
create index if not exists agent_skill_usage_skill_created_idx
 on public.agent_skill_usage(skill_id,created_at desc);
create index if not exists agent_skill_usage_run_idx on public.agent_skill_usage(run_id);
alter table public.agent_skill_usage enable row level security;
drop policy if exists "Owners can read their own skill usage" on public.agent_skill_usage;
create policy "Owners can read their own skill usage"
 on public.agent_skill_usage for select to authenticated
 using ((select auth.uid()) = owner_id);
revoke all on public.agent_skill_usage from public,anon;
grant select on public.agent_skill_usage to authenticated;
revoke insert,update,delete on public.agent_skill_usage from authenticated;

create or replace function public.agent_skill_usage_rpc(
 p_token text,p_run_id uuid,p_usage jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,vault
as $function$
declare
 v_secret text; v_owner uuid; v_slug text; v_skill_id uuid; v_version integer;
 v_note text; v_rating integer; v_rows integer:=0;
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
 if jsonb_typeof(p_usage)<>'object' then raise exception 'usage payload must be an object'; end if;
 v_slug:=trim(coalesce(p_usage->>'slug',''));
 v_note:=left(trim(coalesce(p_usage->>'application_note','')),500);
 v_rating:=case when (p_usage->>'self_rating') ~ '^[1-5]$' then (p_usage->>'self_rating')::integer else null end;
 select id,version into v_skill_id,v_version from public.agent_skills
 where owner_id=v_owner and slug=v_slug and status='active';
 if v_skill_id is null then raise exception 'active skill not found for run owner'; end if;
 insert into public.agent_skill_usage(owner_id,skill_id,run_id,skill_version,application_note,self_rating,validation_status)
 values(v_owner,v_skill_id,p_run_id,v_version,v_note,v_rating,'model_self_review_only')
 on conflict(skill_id,run_id) do nothing;
 get diagnostics v_rows=row_count;
 if v_rows>0 then
  update public.agent_skills set last_used_at=now(),updated_at=now()
  where id=v_skill_id and owner_id=v_owner;
 end if;
 return jsonb_build_object('ok',true,'recorded',v_rows>0,'slug',v_slug,'validation_status','model_self_review_only');
end;
$function$;
revoke all on function public.agent_skill_usage_rpc(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.agent_skill_usage_rpc(text,uuid,jsonb) to service_role;
