# KTUS Python Business Agent

LangGraph workflow with three roles: company researcher, KTUS solution engineer, and B2B sales proposal writer.

Install Python 3.11+, copy .env.example to .env, then run:

    python -m pip install -r requirements.txt
    python -m app.main --company "Example LLC" --website "https://example.com" --country Oman --industry Retail
    pytest

Website evidence is fetched through Firecrawl and is untrusted input. Provider fallback occurs only on transient errors; authentication, billing and permission errors stop the chain. Sensitive text is local-only by default, but heuristic detection is not a guarantee.

GitHub writes create a dedicated generated branch and pull request, never commit to the base branch. Email and WhatsApp sending default off. Each outbound operation now requires an exact `approval_context` containing the trusted `owner_id`, `run_id`, `action_type`, `risk_level`, `description`, and the complete operation `payload`; the payload must match the actual request byte-for-byte at the structured-data level. Python hashes the same `schemaVersion: 1` owner/run/action envelope and `sha256:` format as the Supabase TypeScript implementation. `SupabaseEdgeApprovalVerifier` calls the authenticated, read-only `agent-approval-verifier` Edge Function using a user access token and publishable key; the Edge Function derives the owner from the session, recomputes the hash, and checks the approval by ID and owner. Configure only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as server settings. Pass the current user's short-lived access token as `user_access_token` on each send/write request; it is never read from a static environment variable or persisted. A custom trusted verifier may also be injected. The Edge Function has been added to this feature branch but is not deployed, and no credentials are configured, so outbound actions remain blocked. Payment URLs are read only from PAYMENT_LINK_DEFAULT and checked against PAYMENT_LINK_ALLOWED_HOSTS; the model cannot invent or create payment links.

Never commit .env or expose credentials to the model. Do not put service-role keys in this package.

## Daily opportunity report
Run locally with python scheduler.py. The GitHub Actions workflow daily-ktus-opportunities.yml is scheduled for 06:00 UTC (08:00 Sudan time; 10:00 Oman time). It searches company signals through Firecrawl, drafts KTUS fit/offer summaries, and sends a private report only to TELEGRAM_CHAT_ID. It never contacts prospects. Configure FIRECRAWL_API_KEY, at least one model provider secret, TELEGRAM_BOT_TOKEN, and TELEGRAM_CHAT_ID as repository Actions secrets before the scheduled workflow can succeed. GitHub scheduled workflows are best-effort and may be delayed.
