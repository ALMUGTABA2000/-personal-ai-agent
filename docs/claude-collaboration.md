# Claude collaboration endpoint

This optional endpoint lets the authenticated owner ask Claude for technical assistance or a second-opinion review. It is an advisory model call only: Claude output is plain text and is never executed as a tool call, never grants approval, and cannot bypass the agent's existing approval gates.

## Server configuration

Set these values as Supabase Edge Function secrets for the `claude-collaboration` function only:

- `ANTHROPIC_API_KEY`: Anthropic API key.
- `ANTHROPIC_MODEL`: an exact model identifier enabled for the Anthropic account.

Never put either value in `config.js`, browser storage, GitHub, SQL rows, request bodies, or client-visible logs. The function returns only provider/model status and the response text; it never returns the key.

## Readiness check

The authenticated UI first sends a status request to the same endpoint. The server reports whether required secrets are present, without returning their values and without making a paid Anthropic API call. This makes setup status visible before the user tries a chat request.

## Request

Send an authenticated `POST` to:

`/functions/v1/claude-collaboration`

JSON body:

```json
{
  "mode": "assist",
  "task": "Help assess this implementation plan",
  "context": "Optional bounded technical context"
}
```

- `mode`: `assist` or `review`; defaults to `assist`. The UI also uses `status` for a no-cost configuration check.
- `task`: required, 1–5000 characters.
- `context`: optional, up to 12000 characters.
- Requests require a valid Supabase user access token.
- The endpoint has a 45-second provider timeout and a 2048-token response cap.
- Only the published GitHub Pages origin is allowed for browser requests.

## Test

Run:

```sh
deno test supabase/functions/claude-collaboration/index_test.ts
deno check supabase/functions/claude-collaboration/index.ts
```

After configuring the secrets, invoke it from an authenticated session with a harmless test prompt. A missing key/model returns `CLAUDE_NOT_CONFIGURED`; no secret value is included in the response.

## Cost and safety

Anthropic API usage is billed according to the account's current plan and model pricing; it is not assumed to be free or unlimited. Start with small prompts and monitor usage in the Anthropic console. Do not send personal sensitive data or production secrets. Claude responses are untrusted suggestions and must be independently checked. Production deployment, external messages, payments, deletion, publishing, and other high-impact actions remain outside this endpoint.
