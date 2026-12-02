# Audited tool and automation capability map

## Grounded implementation inventory

The queue worker currently exposes these operations through its server-side RPC path:
- Projects and tasks: create/list/complete.
- Owner-scoped memory: save/list.
- Skills: list active and propose text-only skill drafts.
- CRM: list/create/update prospect records.
- Public research: search and open pages from a configured trusted-host allowlist.

The worker currently validates a model-produced plan against an allowlist and limits it to eight steps. The new deterministic workflow planner adds dependency ordering, tool-catalog validation, timeout bounds, and retry classification. It is a planning/validation module; it does not itself dispatch tools, execute code, or call third-party APIs.

## Connector reverse-engineering results

| Connector | Current app status | What is actually available |
|---|---|---|
| Supabase worker RPC | Available | Owner-scoped projects, tasks, memory, skills, CRM operations |
| Public web research | Available, read-only | Search and trusted-host page opening; returned content is untrusted evidence |
| Google OAuth | Not connected | Identity scopes only: openid, email, profile; no Gmail, Drive, or Calendar scopes |
| Microsoft OAuth | Not connected | Identity scopes only: openid, profile, email, offline_access; no Outlook, OneDrive, or Calendar scopes |
| Email sending | Planned | No active in-app sending adapter |
| WhatsApp messaging | Planned | Requires official Business Platform integration and approved templates |
| Voice calls | Planned | Requires a telephony provider, number, costs, and compliance review |
| Social publishing | Planned | Requires per-platform OAuth write scopes and explicit content approval |
| Payment collection | Disabled | No payment provider is connected |
| Code sandbox execution | Planned | Docker adapter exists in development but has no enrolled host or production dispatch |

ChatGPT-connected plugins (for example GitHub, Outlook, Notion, Apollo, Canva, Figma, and other apps) are tools available in the ChatGPT environment. They are not automatically connected to this Supabase application. A connector must be separately implemented, authorized, and tested before the Personal Agent may claim it can use it.

## Automation design

1. **Discover** — inspect tool catalogue and connector health.
2. **Plan** — validate tool identifiers, dependencies, step count, timeouts, and required capabilities.
3. **Authorize** — deny unavailable tools; require an exact action-hash approval for sensitive operations.
4. **Execute** — dispatch only through registered adapters; no dynamic code or arbitrary URLs.
5. **Verify** — check provider response and persisted state; never infer success from a request being sent.
6. **Record** — persist run, step, source, idempotency key, and result.
7. **Recover** — retry safe reads; retry writes only when explicitly idempotent and protected by an idempotency key; never blindly retry calls, messages, publishing, or payments.

## Safety and rollout

- This catalogue is descriptive and conservative; available means worker implementation exists, not that every external account or user permission is present.
- The planner is pure TypeScript and has no network, filesystem, or database side effects.
- No production migration, Edge Function deployment, OAuth scope expansion, or external communication was performed.
- Next implementation phases: wire planner into the worker, build a server-side approval verifier, add durable artifact/step records, then implement one connector at a time with least-privilege scopes and contract tests.

## Existing scheduled automation inventory

Read-only inspection of the connected database confirmed three active pg_cron jobs:
- `personal-agent-command-worker` — `* * * * *` (every minute), calls the secure queue-worker RPC.
- `daily-revenue-opportunity-scan` — `0 6 * * *`, enqueues a daily public-source research command.
- `personal-agent-weekly-self-improvement` — `0 7 * * 0`, enqueues a weekly review limited to one low-risk text-skill proposal.

The cron commands currently enqueue work for a configured owner context; they are not yet a general multi-tenant scheduler. The job metadata labels Africa/Khartoum and UTC schedule fields, so the database scheduler timezone must be confirmed before promising local wall-clock execution. The new automation catalogue mirrors these verified jobs and refuses unknown or unavailable automations; it does not create or alter schedules.

## Current execution boundary

The worker now passes every non-empty model plan through the deterministic workflow planner before executing the first step. The current worker plan is serial by default and is limited to eight steps. The planner provides dependency ordering, cycle/missing-dependency rejection, timeout bounds, tool availability checks, and conservative retry classification. Writes have no automatic retries unless idempotency is explicitly proven; current write tools are configured with zero automatic retries.
