# Model provider fallback and local runtime

## Scope
The provider router is a deterministic policy module, not a live model client. It does not read API keys, make requests, infer provider quota state, or claim that a provider is connected. A future server-side adapter must supply an explicit provider snapshot from secret availability, configured model/endpoint, health checks, and observed quota state.

## Supported provider slots
- Gemini API / Google AI Studio
- Groq
- OpenRouter
- Ollama (local or securely tunnelled endpoint)

The router orders eligible providers as Ollama, Gemini, Groq, OpenRouter. A provider is eligible only when enabled, configured, healthy, credential-ready (except local Ollama), and capable of the requested task. The order can be changed by a later owner-configurable policy, but must not be controlled by model output.

## Fallback rules
Fallback is eligible only for network errors, timeouts, HTTP 408/425/429, and transient upstream HTTP 5xx statuses. Do not silently fall back for invalid credentials (401/403), malformed requests, unsupported models, policy refusals, or billing/payment failures. A 429 may represent a per-minute or daily quota; the adapter should record `Retry-After` when present, apply bounded cooldown/backoff, and persist provider health/quota observations in a server-owned table before treating the provider as unavailable for later tasks.

Do not retry or rotate a non-idempotent tool action just because the model request failed. Model generation and external side effects are separate steps; side-effect tools retain their own idempotency and approval gates.

## Data protection
Sensitive owner data is routed to local providers only by default. Cloud use for sensitive data requires an explicit policy permission and applicable owner consent. Never place provider keys in browser code, repository files, logs, prompts, or model-visible tool output. Load credentials only from server-side managed secrets.

## Ollama limitations
Ollama is not automatically reachable from Supabase Edge Functions. A local machine must remain online, run Ollama, and expose a narrowly scoped authenticated endpoint through a secure private tunnel or gateway. Do not expose the Ollama port directly to the public internet. A phone can control a trusted machine remotely, but a phone alone does not turn an Edge Function into a local runtime. Local inference is not literally cost-free: hardware, electricity, bandwidth, storage, and tunnel availability still matter.

## Free-tier reality
Provider free tiers have changing request, token, model, and daily limits; they are not guaranteed capacity or a service-level agreement. Multi-provider fallback improves resilience only when credentials are configured, the target models are compatible, and providers have remaining capacity. OpenRouter model availability and provider routing can vary. No provider is marked connected by this policy module.

## Current status
- Deterministic selection/fallback policy and unit tests: added in this branch.
- Provider HTTP adapters and orchestrator chat/planner integration: implemented in the feature branch; real provider credentials and live provider calls remain unconfigured/unverified. Persistent quota state and cooldown scheduling are not implemented.
- Ollama health probe and secure tunnel enrollment: not implemented.
- No OAuth, API secrets, Supabase production settings, or production deployments changed.

## Adapter implementation status
A server-side, non-streaming adapter layer now exists for Gemini, Groq, OpenRouter, and Ollama. It uses provider-specific request/response formats, requires an explicit host allowlist, requires HTTPS for cloud endpoints, limits request duration and response size, returns sanitized typed errors, and never logs or reads credentials itself. Credentials must be supplied by a server-only caller.
The adapter layer is not yet wired into the orchestrator's streaming response path or the plan-and-execute planner. The existing orchestrator still uses its legacy environment-variable route and fallback behavior. Do not mark multi-provider routing as active until orchestration integration and end-to-end tests are complete.

## Runtime wiring
The orchestrator's structured plan-and-execute planner now loads provider configuration from server-side environment variables and calls the bounded fallback runtime. Supported variables:
- Gemini: `GEMINI_API_KEY`, optional `GEMINI_MODEL` (defaults to `gemini-2.5-flash`).
- Groq: `GROQ_API_KEY`, optional `GROQ_MODEL` (defaults to `openai/gpt-oss-120b`).
- OpenRouter: `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`.
- Ollama: `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, optional `OLLAMA_API_KEY`; non-loopback hosts additionally require `OLLAMA_ALLOWED_HOSTS` and authentication.
- Legacy `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` are recognized only when the endpoint host is one of the supported cloud providers.

The fallback runtime attempts configured providers in the router's order and advances only after network/timeout or explicitly transient HTTP failures. It does not retry 401/403/402, malformed output, or other permanent errors. Sensitive requests are blocked from cloud providers by default. The planner is now wired to this runtime; the ordinary streaming chat response path still uses the legacy single-provider implementation and is not yet multi-provider.
Ollama running on the user's phone or computer is not reachable from Supabase merely by setting a localhost URL. Remote Ollama requires an authenticated HTTPS private tunnel and an exact host allowlist; no tunnel has been enrolled.

Sensitive-content routing also applies a conservative heuristic for common passwords, OTP/API keys, financial identifiers, medical references, email addresses, phone-like numbers, and Arabic equivalents. This is a best-effort detector, not a guarantee that all confidential information is recognized. Cloud processing of flagged content is disabled unless the server operator explicitly sets `ALLOW_CLOUD_FOR_SENSITIVE_DATA=true`; do not enable it without an appropriate data-handling decision.
