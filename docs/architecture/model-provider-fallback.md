# Model provider fallback and local runtime

## Scope and current architecture
The feature branch contains a server-side, non-streaming provider runtime integrated into both the orchestrator's structured planner and ordinary chat response path. The runtime loads server-only environment configuration, applies provider eligibility and sensitive-data policy, invokes one provider at a time, and falls back only for explicitly transient failures.

The provider router is a deterministic policy module. It does not read secrets or make network calls. The adapter layer performs bounded HTTP requests and provider-specific request/response parsing. No model output can directly authorize an external side effect.

## Supported provider slots
- Ollama
- Google Gemini
- Groq
- OpenRouter

The default attempt order is Ollama, Gemini, Groq, OpenRouter. A provider is configuration-eligible only when its endpoint/model are configured and credentials are present where required. The runtime currently treats a configured provider as eligible to attempt; it does **not** perform a separate preflight health probe. Actual availability is learned from the request result.

## Fallback rules
Fallback is eligible only for network errors, timeouts, HTTP 408/425/429, and transient upstream HTTP 5xx statuses. Do not silently fall back for invalid credentials (401/403), billing/payment failures (402), malformed requests, unsupported models, policy refusals, or invalid provider responses.

There is no persistent provider quota/cooldown store yet. A 429 may represent a per-minute or daily quota; a future implementation should record Retry-After when present and apply bounded cooldowns without pretending that provider-wide quotas are owner-specific.

Do not retry or rotate a non-idempotent tool action because a model request failed. Model generation and external side effects are separate steps; side-effect tools require their own idempotency and approval gates.

## Data protection
A conservative sensitive-content heuristic is applied before provider selection. Flagged requests remain on local providers by default. Cloud use for flagged content requires the explicit server-side setting ALLOW_CLOUD_FOR_SENSITIVE_DATA=true. The detector is best-effort and is not a guarantee that all confidential content will be recognized. Do not enable the override without a deliberate data-handling decision.

Never place provider keys in browser code, repository files, logs, prompts, or model-visible tool output. Credentials are read only from server-side managed environment secrets.

## Environment configuration
- Gemini: GEMINI_API_KEY, optional GEMINI_MODEL (default gemini-2.5-flash).
- Groq: GROQ_API_KEY, optional GROQ_MODEL (default openai/gpt-oss-120b).
- OpenRouter: OPENROUTER_API_KEY and OPENROUTER_MODEL.
- Ollama: OLLAMA_BASE_URL, OLLAMA_MODEL, optional OLLAMA_API_KEY; remote endpoints additionally require OLLAMA_ALLOWED_HOSTS, HTTPS, and authentication.
- Legacy LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL are recognized only when the endpoint host is one of the supported cloud providers.

The orchestrator status response reports the configured provider names only. It does not expose secret values and does not claim that a provider is reachable.

## Adapter security and limitations
The server-side adapters use provider-specific request/response formats, exact host allowlists, HTTPS for cloud endpoints, bounded request duration and response size, redirect rejection, and sanitized typed errors. They are non-streaming. The existing UI stream receives the completed model response as one delta; token-level streaming remains a follow-up optimization.

Ollama on localhost inside Supabase Edge Functions refers to the Edge runtime itself, not the user's phone or computer. A remote Ollama service requires an authenticated HTTPS private tunnel and exact host allowlisting. No tunnel has been enrolled. Never expose port 11434 directly to the public internet.

## Validation and deployment status
- Provider selection, adapters, fallback runtime, and mocked tests are included in the feature branch.
- The orchestrator planner/chat response path and the background queue worker (including its research-synthesis pass) use the same multi-provider runtime in the feature branch.
- CI validates the Deno modules and orchestrator type safety.
- Background jobs also route sensitive message/skill/research evidence through the local-only-by-default heuristic. No provider credentials are configured or live provider requests verified.
- Persistent quota/cooldown state, provider health probes, Ollama tunnel enrollment, and token-level streaming are not implemented.
- Approval creation in the feature branch uses a server-side service-role client after session verification and stores a canonical SHA-256 digest bound to action payload, owner ID, and run ID; the migration adding the digest column remains unapplied in production.
- No production migration, secret change, Edge Function deployment, or external action has been performed.
- The PR remains a draft and must be reviewed before merge or deployment.

Free-tier quotas, model availability, and provider terms can change. Fallback improves resilience only when valid credentials are configured and the selected models remain available; it does not guarantee free or uninterrupted inference.