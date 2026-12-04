-- Minimal Supabase-compatible PostgreSQL fixture for migration verification.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create table public.projects (
  id uuid primary key,
  owner_id uuid not null references auth.users(id),
  name text not null,
  unique (id, owner_id)
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  title text not null,
  source_type text not null default 'manual',
  source_uri text,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  status text not null default 'pending'
    check (status in ('pending','processing','ready','failed','archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.projects enable row level security;
alter table public.documents enable row level security;
create policy projects_select_own on public.projects
  for select to authenticated using (owner_id = (select auth.uid()));
create policy documents_select_own on public.documents
  for select to authenticated using (owner_id = (select auth.uid()));

grant usage on schema public, auth, storage to authenticated, anon;
grant select on public.projects, public.documents to authenticated;
grant insert, select, delete on public.documents to authenticated;

create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id bigserial primary key,
  bucket_id text not null,
  name text not null
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[]
language sql immutable as $$
  select (regexp_split_to_array(name, '/'))[1:array_length(regexp_split_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to authenticated;
grant insert, select, delete on storage.objects to authenticated;
grant usage, select on sequence storage.objects_id_seq to authenticated;
