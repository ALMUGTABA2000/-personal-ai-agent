-- Store a server-derived digest for the exact action bound to an approval.
-- Existing rows remain NULL and are intentionally rejected by the new approval policy.
alter table public.approvals
  add column if not exists action_hash text;

create index if not exists approvals_owner_action_hash_idx
  on public.approvals (owner_id, action_hash)
  where action_hash is not null;

comment on column public.approvals.action_hash is
  'SHA-256 digest of the immutable action specification; legacy NULL rows are not executable.';
