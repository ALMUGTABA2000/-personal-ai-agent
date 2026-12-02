# Personal AI Agent activation readiness — 2026-12-02

This document records the verified boundary between the feature branch and the deployed Railway runtime. It is an operational checklist, not authorization to enable outbound side effects.

## Verified production state

- Pull request #15 is open and remains a draft; it has not been merged.
- Railway project `Personal-AI-Agent`, production environment, contains the live service `personal-ai-agent-api`.
- The service is connected to `ALMUGTABA2000/-personal-ai-agent` branch `feat/connector-approval-contracts-20261201`, with one replica in `iad`; Railway reports the latest deployment as SUCCESS and the service as Online with zero active warnings, critical notifications, or recent failures.
- The verified deployment commit is `5b13618d06eb09fd26abd6253a894f91e13b0aaf` ("Bundle the existing Arabic dashboard into the Railway image").
- Public Railway domain: `https://personal-ai-agent-api-production.up.railway.app`.
- Live HTTP checks on 2026-12-02: `GET /` serves the Arabic sign-in / workspace dashboard shell; `GET /health` returns `{"status":"ok","service":"ktus-python-agent"}`; `GET /ready` returns HTTP 503 with `Runtime configuration is incomplete`.
- Railway service variables include `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Secret values were not exposed or copied into documentation.
- Runtime readiness code requires both Supabase public configuration and at least one cloud model provider: Groq, Gemini, or OpenRouter (OpenRouter also requires its model setting). The provider credentials/model configuration are not present in the service's variable-name inventory, so readiness remains blocked.
- The Arabic dashboard is being served from the Railway origin; the root page shows the login/setup view and workspace shell. An authenticated browser session and post-login workflow have not yet been tested.
- Production migration `harden_approvals_exact_action_hash_20261202` was applied successfully.
- `public.approvals.action_hash` exists. Production table-level grants for `authenticated` are SELECT only; INSERT and UPDATE table grants are revoked. Column-level UPDATE is limited to `status` and `decision_note`.
- The owner-scoped INSERT policy was removed. Owner-scoped SELECT and UPDATE policies remain.
- The database trigger prevents changes to the reviewed action, payload, owner, run, expiry, or hash after creation; decision timestamps are database-owned. The status constraint accepts existing states plus `revoked`.
- Two pre-existing approvals were pending before migration. Both retain NULL `action_hash` and therefore cannot authorize execution under the exact-action policy. No approval rows were deleted or rewritten.
- The authenticated `agent-approval-verifier` and `agent-approval-request` Edge Functions are deployed and ACTIVE at version 1 with JWT verification enabled. Both use the Supabase server auth wrapper. The verifier derives owner identity from verified JWT claims, recomputes the action hash, and performs an owner-scoped server-side lookup. The request function derives owner identity from the verified session, checks run ownership, and creates/reuses a 24-hour pending approval for allowlisted action types.
- Live positive/negative verifier and approval-request tests with a real user session have not yet been run. No user access token was available for that test.
- The Python FastAPI runtime is deployed on Railway. Each analysis/approval request requires a bearer Supabase user token and derives the authenticated user ID from Supabase Auth. It exposes company analysis and pending-approval requests only; it has no email, WhatsApp, GitHub-write, publishing, calling, or payment dispatcher.
- GitHub Actions validation previously passed for Python, Supabase Edge Functions, and UI at the commits recorded in PR #15. The latest deployment itself is a separate Railway deployment success; no claim is made here that a live authenticated end-to-end test passed.
- Firecrawl and Telegram credentials are not configured. No live provider or outbound delivery test has been performed.

## Required gates before outbound actions

1. Configure at least one LLM provider and its model selection in Railway Variables. Configure Firecrawl and Telegram only if website research and scheduled reporting are required. Never commit secrets or paste them into chat.
2. Run `/ready` again and confirm HTTP 200 after provider configuration.
3. Complete live positive/negative verifier and approval-request tests using a real user session: wrong owner, wrong hash, pending/rejected/revoked/expired approvals, invalid timestamps, valid exact approval, invalid run ownership, and duplicate pending request reuse.
4. Test the authenticated login and company-analysis flow from the dashboard using a real user account.
5. Add a dedicated dispatcher for each outbound connector. Recompute the exact operation envelope and recheck approval immediately before execution.
6. Add provider idempotency/replay protection, bounded retries, response verification, immutable execution records, connector-specific scopes, destination validation, rate limits, and audit logging.
7. Run sandbox tests or controlled test-recipient tests before real customer contact.

## Current safe operating mode

- The Railway API and Arabic dashboard shell are deployed; the API health endpoint is live.
- Runtime readiness is blocked until a cloud model provider is configured.
- The deployed verifier checks approvals but does not itself send messages or perform any other external action.
- Email, WhatsApp, GitHub writes, social publishing, calls, and payments remain disabled unless a dedicated dispatcher with all exact-action gates is implemented and tested.
- Do not infer that successful CI, an Online Railway service, or a deployed verifier means the complete autonomous agent is live.
