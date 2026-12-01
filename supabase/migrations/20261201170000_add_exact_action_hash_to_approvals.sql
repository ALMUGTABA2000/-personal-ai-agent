-- Store a server-derived digest for the exact action bound to an approval.
-- Existing rows remain NULL and are intentionally rejected by the new approval policy.
alter table public.approvals
  add column if not exists action_hash text;

create index if not exists approvals_owner_action_hash_idx
  on public.approvals (owner_id, action_hash)
  where action_hash is not null;

comment on column public.approvals.action_hash is
  'SHA-256 digest of the immutable action specification; legacy NULL rows are not executable.';

-- Approval requests and their action hashes are server-authored. Authenticated
-- owners may only decide an existing request; they cannot insert a forged row
-- or rewrite the immutable action digest after it has been reviewed.
revoke insert, update on public.approvals from anon, authenticated;
grant update (status, decided_at, decision_note) on public.approvals to authenticated;
