# Personal AI Agent activation readiness — 2026-12-02

This document records the verified boundary between the feature branch and production. It is an operational checklist, not authorization to enable outbound side effects.

## Verified production state

- Pull request #15 is open and remains a draft; no review or merge has been performed.
- Production migration `harden_approvals_exact_action_hash_20261202` was applied successfully.
- `public.approvals.action_hash` now exists.
- Production table-level grants for `authenticated` are SELECT only; INSERT and UPDATE table grants are revoked. Column-level UPDATE is limited to `status` and `decision_note`.
- The owner-scoped INSERT policy was removed. Owner-scoped SELECT and UPDATE policies remain.
- The database trigger prevents changes to the reviewed action, payload, owner, run, expiry, or hash after creation; decision timestamps are database-owned. The status constraint now accepts the existing states plus `revoked`.
- Two pre-existing approvals were pending before migration. Both retain NULL `action_hash` and therefore cannot authorize execution under the exact-action policy. No approval rows were deleted or rewritten.
- The authenticated `agent-approval-verifier` and `agent-approval-request` Edge Functions are deployed and ACTIVE at version 1 with JWT verification enabled. Both use the Supabase server auth wrapper. The verifier derives owner identity from verified JWT claims, recomputes the action hash, and performs an owner-scoped server-side lookup. The request function derives owner identity from the verified session, checks run ownership, and creates/reuses a 24-hour pending approval for allowlisted action types.
- The verifier's deployment is confirmed, but live positive/negative request tests with a real user session have not yet been run. No user access token was available for that test.
- The Python LangGraph package now has a FastAPI runtime on the feature branch. Each analysis/approval request requires a bearer Supabase user token and derives the authenticated user ID from Supabase Auth. It exposes company analysis and pending-approval requests only; it has no email, WhatsApp, GitHub-write, publishing, calling, or payment dispatcher.
- A root Dockerfile and Railway health-check configuration are prepared on the feature branch. Railway still has no service, deployment, or public domain.
- LLM provider, Firecrawl, and Telegram credentials remain unconfigured. No live provider or outbound delivery test has been performed.

## Required gates before outbound actions

1. Complete live positive/negative verifier and approval-request tests using a real user session: wrong owner, wrong hash, pending/rejected/revoked/expired approvals, invalid timestamps, valid exact approval, invalid run ownership, and duplicate pending request reuse.
2. Add a server-side approval-request creation path connected to the authenticated Python runtime. The caller must not choose or spoof owner identity; the server must derive it from the verified session.
3. Add a dedicated dispatcher for each outbound connector. Recompute the exact operation envelope and recheck approval immediately before execution.
4. Add provider idempotency/replay protection, bounded retries, response verification, immutable execution records, connector-specific scopes, destination validation, rate limits, and audit logging.
5. Configure LLM, Firecrawl, and Telegram credentials only in the relevant secret managers. Never commit secrets or paste them into chat.
6. Run sandbox tests or controlled test-recipient tests before real customer contact.
7. Deploy the Python API only after Railway cost/plan, required secrets, domain, health checks, and rollback plan are reviewed.

## Current safe operating mode

- Company analysis and draft generation are available in code but the Python API is not yet hosted.
- The deployed verifier checks approvals but does not itself send messages or perform any other external action.
- Email, WhatsApp, GitHub writes, social publishing, calls, and payments remain disabled unless a dedicated dispatcher with all exact-action gates is implemented and tested.
- Do not infer that successful CI or a deployed verifier means the complete autonomous agent is live.
