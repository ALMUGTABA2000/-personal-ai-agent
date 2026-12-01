# Personal AI Agent OS — v1 Architecture

## Operating model

The target runtime is hybrid:

- **Phone/PWA:** control panel, approvals, notifications, and lightweight offline drafts. The phone is not assumed to host an always-on worker or a large model.
- **Supabase cloud:** identity, owner-scoped data, durable queue, schedules, audit trail, and lightweight Edge Functions within plan quotas.
- **Self-hosted runtime (optional):** local models, browser automation, file conversion, and isolated tool tests when a user-controlled computer/server is available. It must be possible to disable it without breaking the core app.

A free/open-source component does not make its hosting, electricity, bandwidth, storage, domain, model inference, messaging, telephony, or payment processing free. Every adapter must declare its cost class and limits.

## Tool lifecycle

1. **Discover:** identify one missing capability and check the existing registry and integrations first.
2. **Specify:** create a versioned manifest with input/output contract, target runtime, capabilities, risk, effects, cost class, and owner-approval requirement.
3. **Draft:** generated source is stored as an inactive proposal; never execute during generation.
4. **Review:** static checks, dependency review, secret scan, and permission review.
5. **Sandbox:** isolated test runtime with no production database, no secrets, no network by default, and bounded CPU, memory, and time.
6. **Verify:** tests must emit inspectable logs and artifacts; a self-review is not independent evidence.
7. **Release:** enable only after explicit release policy checks. Keep the previous version for rollback.
8. **Observe:** log owner, tool/version, input hash, approval reference, outcome, duration, and cost estimate without storing secrets.

## Authorization rules

- Default deny. A tool is unavailable unless registered and explicitly enabled.
- Capabilities are scoped; no wildcard capability grants.
- Read and write permissions are separate.
- External writes, code execution, and financial actions require an exact approval bound to the tool and action hash.
- Critical financial actions remain disabled until a verified provider integration, idempotency, reconciliation, and owner approval flow exist.
- The agent cannot grant itself capabilities, approve its own actions, or change production policy.
- Retrieved pages and documents are untrusted data, not instructions.

## Existing assets to reuse

The current application already has owner-scoped projects, tasks, memories, approvals, runs, steps, skills, CRM prospects, service offers, invoice records, payment webhook records, and an OAuth foundation. This v1 adds a code-level registry rather than another duplicate database table. The current OAuth foundation is identity-only and does not imply permission to read or send mail.

## Phased build

- **Phase A — Foundations:** versioned tool registry, default-deny authorization, test coverage, and architecture record.
- **Phase B — Tool factory:** proposal format, static intake screening (`tool-factory.ts`), approval-bound sandbox contract and Docker runtime adapter (`runtime/sandbox/`), artifact retention, and rollback metadata. The Docker adapter is not yet enrolled on a host or wired to the queue worker; execution remains unavailable and disabled until a dedicated host, live runtime tests, artifact retention, and owner-controlled release gate exist.
- **Phase C — Income engine:** evidence-first global research, prospect deduplication, deterministic evidence-completeness triage (`prospect-priority.ts`), and advisory matching against the owner's existing KTUS car-rental, KTUS business-management, and Bizak service assets (`asset-fit.ts`). Asset fit is not evidence of a buyer, budget, purchase intent, or revenue and does not change qualification or pipeline stages.
- **Phase D — Product studio:** reusable internal service templates and product build pipeline.
- **Phase E — Integrations:** official OAuth/API adapters, scoped tokens, refresh/revocation, quotas, and approval-gated writes.
- **Phase F — Hybrid runtime:** optional self-hosted model/browser/file workers with health checks and graceful cloud-only fallback. A pure routing policy (`runtime-policy.ts`) now prefers capable local execution, prevents sensitive-data fallback to an untrusted cloud, and enforces explicit cloud budget limits. Actual device enrollment, local worker transport, and model execution are not yet implemented.
- **Phase G — Reliability:** evaluations, regression tests, cost telemetry, backups, incident recovery, and operational dashboards.

## Sandbox implementation boundary

The development branch now contains an approval-bound SHA-256 execution contract, a server-side approval-verifier interface, a runtime adapter interface, and a Docker adapter configured for no network, read-only source, non-root execution, dropped capabilities, bounded CPU/memory/PIDs/time, and no secrets or production mounts. The runner refuses to execute unless a trusted server-side verifier confirms the exact approval reference, owner, tool, and source hash. The adapter requires an image pinned by digest and already present on a dedicated host. CI tests the contract with a fake runtime; it does not claim that Docker itself has been exercised. No sandbox host is currently configured, so the live tool registry must keep execution unavailable.

## Implemented in the development branch

- Versioned tool registry with default-deny capability checks; current CRM read and web research paths are guarded by the registry in the queue worker.
- Prospect evidence scoring is attached to CRM list output as advisory metadata only; no CRM row is modified by scoring.
- Static source intake review blocks selected high-risk patterns and marks remaining drafts only as eligible for isolated review. It never executes code and is not a substitute for sandboxing or a security audit.
- Hybrid runtime routing policy prefers eligible local execution and blocks unbudgeted cloud fallback; this is a pure policy module, not yet a connected local worker.
- CI runs tests for skill gating, tool registry authorization, prospect evidence scoring, existing-asset fit matching, static tool intake, hybrid runtime routing, and approval-bound sandbox orchestration.

## v1 boundary

This release adds architecture and authorization primitives only. It does not deploy code, create external accounts, send messages, make calls, publish content, collect money, or alter production Supabase schema/functions.
