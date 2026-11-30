create table if not exists public.integration_oauth_states (
  state_hash text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google','microsoft')),
  code_verifier text not null,
  redirect_uri text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create index if not exists integration_oauth_states_expiry_idx on public.integration_oauth_states (expires_at);
alter table public.integration_oauth_states enable row level security;
revoke all on table public.integration_oauth_states from public, anon, authenticated;
grant all on table public.integration_oauth_states to service_role;

create table if not exists public.integration_credentials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  integration_id uuid not null unique references public.integrations(id) on delete cascade,
  ciphertext text not null,
  iv text not null,
  key_version integer not null default 1,
  expires_at timestamptz,
  refresh_token_present boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists integration_credentials_owner_idx on public.integration_credentials (owner_id);
alter table public.integration_credentials enable row level security;
revoke all on table public.integration_credentials from public, anon, authenticated;
grant all on table public.integration_credentials to service_role;
