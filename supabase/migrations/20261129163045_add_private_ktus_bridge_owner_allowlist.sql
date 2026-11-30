-- Private allowlist for the KTUS GitHub bridge.
-- The bridge checks this table with the Supabase service role after validating
-- the caller's Supabase Auth JWT. No browser role can read or modify this table.

create table if not exists public.agent_ktus_bridge_allowlist (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.agent_ktus_bridge_allowlist enable row level security;

revoke all on table public.agent_ktus_bridge_allowlist from public;
revoke all on table public.agent_ktus_bridge_allowlist from anon;
revoke all on table public.agent_ktus_bridge_allowlist from authenticated;
grant select on table public.agent_ktus_bridge_allowlist to service_role;

-- Seed only the earliest established agent owner. Do not automatically grant
-- access to future accounts that might create an agent run.
insert into public.agent_ktus_bridge_allowlist (owner_id)
select owner_id
from public.agent_runs
group by owner_id
order by min(created_at) asc
limit 1
on conflict (owner_id) do nothing;
