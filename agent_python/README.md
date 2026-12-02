# KTUS Python Business Agent

LangGraph workflow with three roles: company researcher, KTUS solution engineer, and B2B sales proposal writer.

## Run locally

Install Python 3.11+, copy .env.example to .env, then run:

    python -m pip install -r requirements.txt
    python -m app.main --company "Example LLC" --website "https://example.com" --country Oman --industry Retail
    pytest

## Authenticated API runtime

Run the HTTP API with:

    uvicorn app.api:app --host 0.0.0.0 --port 8000

- `GET /health` is a minimal liveness endpoint.
- `GET /ready` reports readiness only when Supabase Auth configuration and at least one cloud model provider are configured.
- `POST /v1/companies/analyze` requires the current user's Supabase access token in `Authorization: Bearer <token>`. The API validates the token against Supabase Auth on every request and derives the owner ID from the verified user response. The access token is never stored.
- `POST /v1/approvals/request` accepts an exact action specification for `send_email`, `send_whatsapp`, or `github_write`. The Python API forwards the current request's user token to the authenticated Edge Function, which derives the owner from the verified session, checks the run belongs to that owner, hashes the exact action, and creates a 24-hour pending approval. Repeated identical unexpired requests reuse the existing pending approval. This endpoint only requests approval; it does not execute the action.
- API docs and OpenAPI are disabled in the deployed service. CORS is restricted to `CORS_ALLOWED_ORIGINS` (default: the existing KTUS GitHub Pages origin).
- The API only performs company analysis and drafts a KTUS offer. It does not send email/WhatsApp, write GitHub content, publish social posts, or collect payments.

## Research and model providers

Website evidence is fetched through Firecrawl and is untrusted input. Only HTTPS URLs are accepted; local/private literal IPs and non-standard ports are blocked. Provider fallback occurs only on transient errors; authentication, billing and permission errors stop the chain. Sensitive text is local-only by default, but heuristic detection is not a guarantee.

Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and at least one of `GROQ_API_KEY`, `GEMINI_API_KEY`, or `OPENROUTER_API_KEY`. Configure `FIRECRAWL_API_KEY` only when website research is required. Keep all values in the hosting provider's secret manager; never commit `.env` or expose credentials to the model. Do not put service-role keys in this Python package.

## Exact-action approvals

Each outbound operation requires an exact `approval_context` containing the trusted `owner_id`, `run_id`, `action_type`, `risk_level`, `description`, and the complete operation `payload`. Python hashes the same `schemaVersion: 1` owner/run/action envelope and `sha256:` format as the Supabase TypeScript implementation. `SupabaseEdgeApprovalVerifier` calls the authenticated, read-only `agent-approval-verifier` Edge Function using a user access token and publishable key; the Edge Function derives the owner from the session, recomputes the hash, and checks the approval by ID and owner. Pass the current user's short-lived access token per request; it is never read from a static environment variable or persisted. A custom trusted verifier may also be injected. The Edge Function is deployed separately. Outbound actions remain disabled by default and are not exposed through this API.

## Daily opportunity report

Run locally with `python scheduler.py`. The GitHub Actions workflow `daily-ktus-opportunities.yml` is scheduled for 06:00 UTC (08:00 Sudan time; 10:00 Oman time). It searches company signals through Firecrawl, drafts KTUS fit/offer summaries, and sends a private report only to `TELEGRAM_CHAT_ID`. It never contacts prospects. Configure `FIRECRAWL_API_KEY`, at least one model provider secret, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID` as repository Actions secrets before the scheduled workflow can succeed. GitHub scheduled workflows are best-effort and may be delayed.

## Deployment

The repository root `Dockerfile` and `railway.json` are prepared for Railway. The service needs the runtime variables listed above in Railway's Variables UI. Do not set or commit secrets in source control.
