-- Store a server-derived digest for the exact action bound to an approval.
-- Existing rows remain NULL and are intentionally rejected by the new approval policy.
alter table public.approvals
  add column if not exists action_hash text;

create index if not exists approvals_owner_action_hash_idx
  on public.approvals (owner_id, action_hash)
  where action_hash is not null;

comment on column public.approvals.action_hash is
  'SHA-256 digest of the immutable action specification; legacy NULL rows are not executable.';

-- The production schema historically allowed pending/approved/rejected/expired/cancelled.
-- Add revoked as a supported terminal state for the exact-action approval contract.
alter table public.approvals
  drop constraint if exists approvals_status_check;
alter table public.approvals
  add constraint approvals_status_check
  check (status = any (array['pending','approved','rejected','revoked','expired','cancelled']::text[]));

-- Approval requests and their action hashes are server-authored. Authenticated
-- owners may only decide an existing request; they cannot insert a forged row
-- or rewrite the immutable action digest after it has been reviewed.
-- Revoke both table-level AND any legacy column-level grants.
revoke insert, update on public.approvals from anon, authenticated;
revoke insert (
  id, owner_id, run_id, action_type, risk_level, description, payload,
  status, requested_at, expires_at, decided_at, decision_note, action_hash
) on public.approvals from anon, authenticated;
revoke update (
  id, owner_id, run_id, action_type, risk_level, description, payload,
  requested_at, expires_at, decided_at, action_hash, status, decision_note
) on public.approvals from anon, authenticated;

-- Approval creation is server-only; authenticated owners may only decide
-- existing requests. The trigger owns decided_at and stamps database time.
drop policy if exists approvals_insert_own on public.approvals;
grant update (status, decision_note) on public.approvals to authenticated;

-- Enforce one-way approval decisions and keep the reviewed action immutable.
-- Preserve the table's existing terminal statuses and add explicit revocation.
create or replace function public.enforce_approval_decision_transition()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if new.id is distinct from old.id
     or new.owner_id is distinct from old.owner_id
     or new.run_id is distinct from old.run_id
     or new.action_type is distinct from old.action_type
     or new.risk_level is distinct from old.risk_level
     or new.description is distinct from old.description
     or new.payload is distinct from old.payload
     or new.requested_at is distinct from old.requested_at
     or new.expires_at is distinct from old.expires_at
     or new.action_hash is distinct from old.action_hash then
    raise exception 'approval_action_is_immutable' using errcode = '42501';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'pending' and new.status in ('approved', 'rejected', 'revoked', 'expired', 'cancelled'))
      or (old.status = 'approved' and new.status in ('revoked', 'cancelled'))
    ) then
      raise exception 'invalid_approval_status_transition' using errcode = '42501';
    end if;

    -- Never trust a browser-supplied decision timestamp; use database time.
    new.decided_at := statement_timestamp();

    if new.status = 'approved'
       and (old.action_hash is null or old.action_hash = ''
            or old.expires_at is null or old.expires_at <= statement_timestamp()) then
      raise exception 'approval_action_missing_or_expired' using errcode = '42501';
    end if;
  elsif old.status <> 'pending' then
    if new.decided_at is distinct from old.decided_at
       or new.decision_note is distinct from old.decision_note then
      raise exception 'final_approval_decision_is_immutable' using errcode = '42501';
    end if;
  elsif new.decided_at is not null then
    raise exception 'pending_approval_cannot_have_decision_timestamp' using errcode = '22007';
  end if;

  return new;
end;
$$;

drop trigger if exists approvals_enforce_decision_transition on public.approvals;
create trigger approvals_enforce_decision_transition
before update on public.approvals
for each row execute function public.enforce_approval_decision_transition();
