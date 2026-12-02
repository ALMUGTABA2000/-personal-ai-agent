# Exact-action approval contract

## Purpose
An approval is valid only for one owner, one run, and one immutable action specification. A generic 'approved' status or a mutable JSON payload is not sufficient authorization.

## Creation
- The orchestrator first authenticates the caller with Supabase Auth and derives owner_id from the verified user session.
- Approval writes use a server-side service-role client only; the browser/user-scoped client is not used for approval inserts.
- The server normalizes action_type, risk_level, description, and payload, then computes SHA-256 over canonical JSON.
- The digest includes schema version, owner ID, run ID, action type, risk level, description, and the complete payload.
- Canonicalization sorts object keys, preserves array order, rejects unsupported values/non-finite numbers, and enforces depth, node-count, and byte limits.
- The approval row stores the digest in the dedicated action_hash column. A payload field named action_hash is never trusted.

## Validation
The server-side lookup must query by both approval ID and owner ID, then compare the stored dedicated action_hash with a freshly computed digest for the exact action and run. It must also require status=approved, a valid approval timestamp, a future expiry, and no revocation. Database errors, missing rows, mismatched owners, changed payloads, and legacy rows without action_hash all fail closed.

## Database permissions
The migration revokes approval insert and broad update privileges from anon/authenticated. Authenticated users may update only decision fields under RLS. Server-side approval creation must therefore use a trusted service-role path after authenticating the user and deriving owner_id server-side. Never expose the service-role key to the browser or repository.

## Current limitations
- The feature branch creates exact-hash approval requests and includes a fail-closed lookup helper.
- No external connector dispatcher currently invokes the lookup helper; this is not yet an end-to-end external action authorization system.
- Do not enable email, messaging, publishing, payments, account changes, or other external side effects until a dispatcher validates the exact action approval immediately before execution, enforces idempotency, checks connector scopes, and verifies provider responses.
- The migration is not applied to production. The PR remains a draft and must be reviewed before merge/deployment.

## Required tests
- Same JSON object with different key order yields the same digest.
- Any action, recipient, content, owner, or run change yields a different digest.
- Oversized, deeply nested, non-finite, or unsupported payload values are rejected.
- Approval insert persists the server-derived digest and is owner/run-bound.
- Lookup is owner-scoped and rejects missing, expired, unapproved, revoked, or hash-mismatched records.