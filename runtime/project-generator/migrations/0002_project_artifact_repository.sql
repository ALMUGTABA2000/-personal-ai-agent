-- Draft migration: review and apply only to a disposable Supabase project first.
-- Reuses public.projects and public.documents; adds only version metadata.
create table if not exists public.project_artifact_versions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  version integer not null check (version > 0),
  status text not null default 'reserved' check (status in ('reserved', 'complete', 'failed')),
  artifact_count integer,
  total_bytes bigint,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (owner_id, project_id, version),
  foreign key (project_id, owner_id) references public.projects(id, owner_id) on delete cascade
);

alter table public.project_artifact_versions enable row level security;
drop policy if exists project_artifact_versions_select_own on public.project_artifact_versions;
create policy project_artifact_versions_select_own
  on public.project_artifact_versions for select to authenticated
  using (owner_id = (select auth.uid()));

revoke all on table public.project_artifact_versions from anon, authenticated;
grant select on table public.project_artifact_versions to authenticated;

create or replace function public.reserve_project_artifact_version(p_project_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid := auth.uid();
  v_version integer;
begin
  if v_owner is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000'; end if;
  if p_project_id is null then raise exception 'INVALID_PROJECT_ID' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_owner::text || ':' || p_project_id::text, 0));
  if not exists (
    select 1 from public.projects p where p.id = p_project_id and p.owner_id = v_owner
  ) then
    raise exception 'PROJECT_NOT_FOUND_OR_NOT_OWNED' using errcode = '42501';
  end if;

  select coalesce(max(v.version), 0) + 1 into v_version
  from public.project_artifact_versions v
  where v.owner_id = v_owner and v.project_id = p_project_id;

  insert into public.project_artifact_versions(owner_id, project_id, version, status)
  values (v_owner, p_project_id, v_version, 'reserved');
  return v_version;
end;
$$;

create or replace function public.finalize_project_artifact_version(
  p_project_id uuid,
  p_version integer,
  p_artifacts jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid := auth.uid();
  v_count integer;
  v_total bigint;
  v_item jsonb;
  v_path text;
  v_object_key text;
  v_mime text;
  v_kind text;
  v_size bigint;
  v_hash text;
begin
  if v_owner is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000'; end if;
  if p_project_id is null or p_version is null or p_version < 1 then
    raise exception 'INVALID_PROJECT_VERSION' using errcode = '22023';
  end if;
  if p_artifacts is null or jsonb_typeof(p_artifacts) is distinct from 'array' then raise exception 'INVALID_ARTIFACTS' using errcode = '22023'; end if;
  v_count := jsonb_array_length(p_artifacts);
  if v_count < 1 or v_count > 100 then raise exception 'INVALID_ARTIFACT_COUNT' using errcode = '22023'; end if;

  perform 1 from public.project_artifact_versions v
  where v.owner_id = v_owner and v.project_id = p_project_id
    and v.version = p_version and v.status = 'reserved'
  for update;
  if not found then
    raise exception 'VERSION_NOT_RESERVED' using errcode = '55000';
  end if;
  if not exists (
    select 1 from public.projects p where p.id = p_project_id and p.owner_id = v_owner
  ) then
    raise exception 'PROJECT_NOT_FOUND_OR_NOT_OWNED' using errcode = '42501';
  end if;

  v_total := 0;
  for v_item in select value from jsonb_array_elements(p_artifacts)
  loop
    v_path := v_item ->> 'path';
    v_object_key := v_item ->> 'object_key';
    v_mime := v_item ->> 'mime_type';
    v_kind := v_item ->> 'kind';
    v_size := (v_item ->> 'size_bytes')::bigint;
    v_hash := v_item ->> 'sha256';

    if v_path is null or length(v_path) < 1 or length(v_path) > 240
      or v_path !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}(/[A-Za-z0-9][A-Za-z0-9._-]{0,99})*
    then raise exception 'INVALID_ARTIFACT_PATH' using errcode = '22023'; end if;

    if v_object_key is null or v_object_key <> v_owner::text || '/' || p_project_id::text || '/v' || p_version::text || '/' || v_path
    then raise exception 'INVALID_OBJECT_KEY' using errcode = '22023'; end if;
    if v_mime is null or v_mime not in ('text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql')
    then raise exception 'INVALID_ARTIFACT_MIME_TYPE' using errcode = '22023'; end if;
    if v_kind is null or v_kind not in ('frontend','backend','database','documentation','test','configuration')
    then raise exception 'INVALID_ARTIFACT_KIND' using errcode = '22023'; end if;
    if v_size is null or v_size < 0 or v_size > 1048576
    then raise exception 'INVALID_ARTIFACT_SIZE' using errcode = '22023'; end if;
    if v_hash is null or v_hash !~ '^[A-Fa-f0-9]{64}    v_total := v_total + v_size;
    if v_total > 10485760 then raise exception 'PROJECT_ARTIFACTS_TOO_LARGE' using errcode = '22023'; end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_artifacts) a
    group by a.value ->> 'path'
    having count(*) > 1
  ) then raise exception 'DUPLICATE_ARTIFACT_PATH' using errcode = '22023'; end if;

  insert into public.documents(owner_id, title, source_type, source_uri, mime_type, size_bytes, status, metadata)
  select
    v_owner,
    a.value ->> 'path',
    'project_artifact',
    'storage://project-artifacts/' || (a.value ->> 'object_key'),
    a.value ->> 'mime_type',
    (a.value ->> 'size_bytes')::bigint,
    'ready',
    jsonb_build_object(
      'project_id', p_project_id,
      'version', p_version,
      'path', a.value ->> 'path',
      'object_key', a.value ->> 'object_key',
      'sha256', a.value ->> 'sha256',
      'kind', a.value ->> 'kind'
    )
  from jsonb_array_elements(p_artifacts) a;

  update public.project_artifact_versions
  set status = 'complete', artifact_count = v_count, total_bytes = v_total, completed_at = now()
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';

  return jsonb_build_object('project_id', p_project_id, 'version', p_version, 'artifact_count', v_count, 'total_bytes', v_total);
end;
$$;

create or replace function public.fail_project_artifact_version(p_project_id uuid, p_version integer)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_owner uuid := auth.uid(); v_rows integer;
begin
  if v_owner is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000'; end if;
  update public.project_artifact_versions
  set status = 'failed'
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.reserve_project_artifact_version(uuid) from public, anon;
revoke all on function public.finalize_project_artifact_version(uuid, integer, jsonb) from public, anon;
revoke all on function public.fail_project_artifact_version(uuid, integer) from public, anon;
grant execute on function public.reserve_project_artifact_version(uuid) to authenticated;
grant execute on function public.finalize_project_artifact_version(uuid, integer, jsonb) to authenticated;
grant execute on function public.fail_project_artifact_version(uuid, integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-artifacts', 'project-artifacts', false, 1048576,
  array['text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql'])
on conflict (id) do nothing;

drop policy if exists project_artifacts_select_own on storage.objects;
create policy project_artifacts_select_own on storage.objects for select to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_insert_own on storage.objects;
create policy project_artifacts_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_delete_own on storage.objects;
create policy project_artifacts_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

    then raise exception 'INVALID_ARTIFACT_PATH' using errcode = '22023'; end if;

    if v_object_key is null or v_object_key <> v_owner::text || '/' || p_project_id::text || '/v' || p_version::text || '/' || v_path
    then raise exception 'INVALID_OBJECT_KEY' using errcode = '22023'; end if;
    if v_mime is null or v_mime not in ('text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql')
    then raise exception 'INVALID_ARTIFACT_MIME_TYPE' using errcode = '22023'; end if;
    if v_kind is null or v_kind not in ('frontend','backend','database','documentation','test','configuration')
    then raise exception 'INVALID_ARTIFACT_KIND' using errcode = '22023'; end if;
    if v_size is null or v_size < 0 or v_size > 1048576
    then raise exception 'INVALID_ARTIFACT_SIZE' using errcode = '22023'; end if;
    if v_hash is null or v_hash !~ '^[A-Fa-f0-9]{64}$'
    then raise exception 'INVALID_ARTIFACT_DIGEST' using errcode = '22023'; end if;
    v_total := v_total + v_size;
    if v_total > 10485760 then raise exception 'PROJECT_ARTIFACTS_TOO_LARGE' using errcode = '22023'; end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_artifacts) a
    group by a.value ->> 'path'
    having count(*) > 1
  ) then raise exception 'DUPLICATE_ARTIFACT_PATH' using errcode = '22023'; end if;

  insert into public.documents(owner_id, title, source_type, source_uri, mime_type, size_bytes, status, metadata)
  select
    v_owner,
    a.value ->> 'path',
    'project_artifact',
    'storage://project-artifacts/' || (a.value ->> 'object_key'),
    a.value ->> 'mime_type',
    (a.value ->> 'size_bytes')::bigint,
    'ready',
    jsonb_build_object(
      'project_id', p_project_id,
      'version', p_version,
      'path', a.value ->> 'path',
      'object_key', a.value ->> 'object_key',
      'sha256', a.value ->> 'sha256',
      'kind', a.value ->> 'kind'
    )
  from jsonb_array_elements(p_artifacts) a;

  update public.project_artifact_versions
  set status = 'complete', artifact_count = v_count, total_bytes = v_total, completed_at = now()
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';

  return jsonb_build_object('project_id', p_project_id, 'version', p_version, 'artifact_count', v_count, 'total_bytes', v_total);
end;
$$;

create or replace function public.fail_project_artifact_version(p_project_id uuid, p_version integer)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_owner uuid := auth.uid(); v_rows integer;
begin
  if v_owner is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000'; end if;
  update public.project_artifact_versions
  set status = 'failed'
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.reserve_project_artifact_version(uuid) from public, anon;
revoke all on function public.finalize_project_artifact_version(uuid, integer, jsonb) from public, anon;
revoke all on function public.fail_project_artifact_version(uuid, integer) from public, anon;
grant execute on function public.reserve_project_artifact_version(uuid) to authenticated;
grant execute on function public.finalize_project_artifact_version(uuid, integer, jsonb) to authenticated;
grant execute on function public.fail_project_artifact_version(uuid, integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-artifacts', 'project-artifacts', false, 1048576,
  array['text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql'])
on conflict (id) do nothing;

drop policy if exists project_artifacts_select_own on storage.objects;
create policy project_artifacts_select_own on storage.objects for select to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_insert_own on storage.objects;
create policy project_artifacts_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_delete_own on storage.objects;
create policy project_artifacts_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

    then raise exception 'INVALID_ARTIFACT_DIGEST' using errcode = '22023'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'project-artifacts' and o.name = v_object_key)
    then raise exception 'ARTIFACT_OBJECT_NOT_FOUND' using errcode = '22023'; end if;
    v_total := v_total + v_size;
    if v_total > 10485760 then raise exception 'PROJECT_ARTIFACTS_TOO_LARGE' using errcode = '22023'; end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_artifacts) a
    group by a.value ->> 'path'
    having count(*) > 1
  ) then raise exception 'DUPLICATE_ARTIFACT_PATH' using errcode = '22023'; end if;

  insert into public.documents(owner_id, title, source_type, source_uri, mime_type, size_bytes, status, metadata)
  select
    v_owner,
    a.value ->> 'path',
    'project_artifact',
    'storage://project-artifacts/' || (a.value ->> 'object_key'),
    a.value ->> 'mime_type',
    (a.value ->> 'size_bytes')::bigint,
    'ready',
    jsonb_build_object(
      'project_id', p_project_id,
      'version', p_version,
      'path', a.value ->> 'path',
      'object_key', a.value ->> 'object_key',
      'sha256', a.value ->> 'sha256',
      'kind', a.value ->> 'kind'
    )
  from jsonb_array_elements(p_artifacts) a;

  update public.project_artifact_versions
  set status = 'complete', artifact_count = v_count, total_bytes = v_total, completed_at = now()
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';

  return jsonb_build_object('project_id', p_project_id, 'version', p_version, 'artifact_count', v_count, 'total_bytes', v_total);
end;
$$;

create or replace function public.fail_project_artifact_version(p_project_id uuid, p_version integer)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_owner uuid := auth.uid(); v_rows integer;
begin
  if v_owner is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000'; end if;
  update public.project_artifact_versions
  set status = 'failed'
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.reserve_project_artifact_version(uuid) from public, anon;
revoke all on function public.finalize_project_artifact_version(uuid, integer, jsonb) from public, anon;
revoke all on function public.fail_project_artifact_version(uuid, integer) from public, anon;
grant execute on function public.reserve_project_artifact_version(uuid) to authenticated;
grant execute on function public.finalize_project_artifact_version(uuid, integer, jsonb) to authenticated;
grant execute on function public.fail_project_artifact_version(uuid, integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-artifacts', 'project-artifacts', false, 1048576,
  array['text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql'])
on conflict (id) do nothing;

drop policy if exists project_artifacts_select_own on storage.objects;
create policy project_artifacts_select_own on storage.objects for select to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_insert_own on storage.objects;
create policy project_artifacts_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_delete_own on storage.objects;
create policy project_artifacts_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

    then raise exception 'INVALID_ARTIFACT_PATH' using errcode = '22023'; end if;

    if v_object_key is null or v_object_key <> v_owner::text || '/' || p_project_id::text || '/v' || p_version::text || '/' || v_path
    then raise exception 'INVALID_OBJECT_KEY' using errcode = '22023'; end if;
    if v_mime is null or v_mime not in ('text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql')
    then raise exception 'INVALID_ARTIFACT_MIME_TYPE' using errcode = '22023'; end if;
    if v_kind is null or v_kind not in ('frontend','backend','database','documentation','test','configuration')
    then raise exception 'INVALID_ARTIFACT_KIND' using errcode = '22023'; end if;
    if v_size is null or v_size < 0 or v_size > 1048576
    then raise exception 'INVALID_ARTIFACT_SIZE' using errcode = '22023'; end if;
    if v_hash is null or v_hash !~ '^[A-Fa-f0-9]{64}$'
    then raise exception 'INVALID_ARTIFACT_DIGEST' using errcode = '22023'; end if;
    v_total := v_total + v_size;
    if v_total > 10485760 then raise exception 'PROJECT_ARTIFACTS_TOO_LARGE' using errcode = '22023'; end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_artifacts) a
    group by a.value ->> 'path'
    having count(*) > 1
  ) then raise exception 'DUPLICATE_ARTIFACT_PATH' using errcode = '22023'; end if;

  insert into public.documents(owner_id, title, source_type, source_uri, mime_type, size_bytes, status, metadata)
  select
    v_owner,
    a.value ->> 'path',
    'project_artifact',
    'storage://project-artifacts/' || (a.value ->> 'object_key'),
    a.value ->> 'mime_type',
    (a.value ->> 'size_bytes')::bigint,
    'ready',
    jsonb_build_object(
      'project_id', p_project_id,
      'version', p_version,
      'path', a.value ->> 'path',
      'object_key', a.value ->> 'object_key',
      'sha256', a.value ->> 'sha256',
      'kind', a.value ->> 'kind'
    )
  from jsonb_array_elements(p_artifacts) a;

  update public.project_artifact_versions
  set status = 'complete', artifact_count = v_count, total_bytes = v_total, completed_at = now()
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';

  return jsonb_build_object('project_id', p_project_id, 'version', p_version, 'artifact_count', v_count, 'total_bytes', v_total);
end;
$$;

create or replace function public.fail_project_artifact_version(p_project_id uuid, p_version integer)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_owner uuid := auth.uid(); v_rows integer;
begin
  if v_owner is null then raise exception 'AUTHENTICATION_REQUIRED' using errcode = '28000'; end if;
  update public.project_artifact_versions
  set status = 'failed'
  where owner_id = v_owner and project_id = p_project_id and version = p_version and status = 'reserved';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke all on function public.reserve_project_artifact_version(uuid) from public, anon;
revoke all on function public.finalize_project_artifact_version(uuid, integer, jsonb) from public, anon;
revoke all on function public.fail_project_artifact_version(uuid, integer) from public, anon;
grant execute on function public.reserve_project_artifact_version(uuid) to authenticated;
grant execute on function public.finalize_project_artifact_version(uuid, integer, jsonb) to authenticated;
grant execute on function public.fail_project_artifact_version(uuid, integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-artifacts', 'project-artifacts', false, 1048576,
  array['text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql'])
on conflict (id) do nothing;

drop policy if exists project_artifacts_select_own on storage.objects;
create policy project_artifacts_select_own on storage.objects for select to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_insert_own on storage.objects;
create policy project_artifacts_insert_own on storage.objects for insert to authenticated
with check (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists project_artifacts_delete_own on storage.objects;
create policy project_artifacts_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);
