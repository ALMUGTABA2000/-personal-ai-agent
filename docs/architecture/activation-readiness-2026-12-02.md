# Personal AI Agent activation readiness — 2026-12-02

This document records the verified boundary between the feature branch and production. It is an operational checklist, not authorization to deploy or enable external side effects.

## Verified state

- Pull request #15 is open and remains a draft.
- The feature branch head at the time of this check was `53a3103837932f863aae101489fbba7b218f9811`.
- Python agent, Supabase Edge Function, and UI CI runs for that commit all completed successfully.
- No pull request reviews or inline review threads were present at the time of inspection.
- Supabase production does not yet contain `approvals.action_hash`.
- Supabase production still grants the `authenticated` role table-level INSERT, SELECT, and UPDATE on `public.approvals`, plus legacy column-level INSERT/UPDATE privileges. The production policies include owner-scoped INSERT, SELECT, and UPDATE policies.
- The hardening migration in this branch has not been applied to production.
- The Python LangGraph package is a separate CLI workflow. Its graph does not yet establish a request-scoped authenticated user session or invoke the outbound tools as part of an authenticated application runtime.
- The approval verifier Edge Function is present on the feature branch but is not deployed.
- No production outbound connector dispatcher is wired to perform the approval check immediately before sending.
- The Railway project has no services or deployments; there is no public application URL there.
- Provider, Firecrawl, and Telegram credentials are not configured in the repository workflow secrets. No live provider or delivery test has been performed.

## Required gates before any external action

1. Review and apply the approval migration only through an explicitly approved production change window.
2. Verify the resulting table and column privileges, RLS policies, trigger behavior, and legacy-row fail-closed behavior against production.
3. Deploy the authenticated approval-verifier Edge Function with its required server-side Supabase configuration, then test owner mismatch, wrong hash, pending/rejected/revoked/expired approvals, invalid timestamps, and valid approval.
4. Implement a request-scoped Python runtime that authenticates the user, derives owner/run context server-side, and never accepts owner identity or approval context as trusted client claims.
5. Connect each outbound action to a server-side dispatcher that recomputes the exact operation envelope and rechecks approval immediately before execution.
6. Add idempotency keys and replay protection for every provider operation. Verify provider responses and record an immutable execution result before reporting success.
7. Add connector-specific scope checks, destination validation, rate limits, audit logging, and bounded retries. Retries must not duplicate sends.
8. Configure provider credentials only in the relevant secret manager; never commit them or pass them through chat.
9. Test against provider sandboxes or controlled test recipients before any real customer contact.
10. Deploy a runtime service only after its hosting configuration, cost, secrets, health checks, and rollback plan are explicitly reviewed.

## Current safe operating mode

- Research and draft generation may be used without outbound delivery.
- GitHub writes, email, WhatsApp, publishing, calls, and payments must remain disabled unless their exact action is approved and the server-side gates above are active.
- Do not merge this PR, apply migrations, deploy Edge Functions, create billable hosting resources, or enable scheduled delivery solely because CI is green.
