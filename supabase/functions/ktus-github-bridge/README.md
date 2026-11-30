# KTUS GitHub bridge — read-only phase

This Supabase Edge Function provides authenticated, read-only access to the private KTUS repository.

## Authentication and authorization
- Keep Edge Function JWT verification enabled.
- The function independently validates the Supabase Auth session.
- The authenticated owner must be present in `public.agent_ktus_bridge_allowlist`; the allowlist is checked server-side with the service role.
- The GitHub token remains in Supabase Edge Function secrets as `KTUS_GITHUB_TOKEN`. Never place it in browser code, GitHub source, logs, or API responses.
- The GitHub token should be a fine-grained token scoped only to the KTUS repository with Contents: read-only and Metadata: read-only.

## Allowed actions
- `status`: repository metadata and main branch SHA.
- `branches`: branch names and head SHAs.
- `read_file`: read allowed text files from main, up to 32 KiB, excluding common secret-bearing paths.

No write operations are implemented. Branch creation, commits, pull requests, merge, deletion, Actions dispatch, and deployment are unavailable.

## Tests
Run `deno test --allow-read supabase/functions/ktus-github-bridge/index_test.ts`.
The tests validate path traversal and common secret path rejection. They do not replace an authenticated end-to-end test.
