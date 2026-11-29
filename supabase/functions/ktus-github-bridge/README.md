# KTUS GitHub bridge (read-only first phase)

This Edge Function is a separate, JWT-protected adapter for the Personal AI Agent.
It deliberately starts with read-only access to the private repository
`KTUS-Business-Management-Technology/KTUS`.

## Required server secrets

- `KTUS_GITHUB_TOKEN`: fine-grained PAT scoped to the KTUS repository only.
- Existing Supabase Edge Function environment variables are used for Auth.

Never place the GitHub token in browser code, GitHub source, logs, or API responses.

## Authentication and authorization

- Supabase Edge Function gateway JWT verification must remain enabled.
- The function independently verifies the caller with Supabase Auth.
- It additionally requires a pre-existing `agent_runs` row owned by that user before
  `2026-11-29T16:00:00Z`. This limits access to the already-established owner account
  without embedding a personal UUID in the public repository.
- Browser origin is restricted to the deployed GitHub Pages origin.

## Allowed actions

- `status`: repository metadata and main branch SHA.
- `branches`: branch names and head SHAs.
- `read_file`: read a text file from `main`, up to 32 KiB, excluding common secret paths.

No write operations are implemented in this phase. Branch creation, commits, PR creation,
merge, delete, Actions dispatch, and production deployment remain unavailable.

## Deployment

Deploy as a new function named `ktus-github-bridge` with `verify_jwt=true`.
Do not replace `agent-orchestrator` or `agent-queue-worker` for this phase.

## Local tests

Run:

```sh
deno test --allow-read supabase/functions/ktus-github-bridge/index_test.ts
```

The tests cover path validation only. A successful deployment still requires an authenticated
end-to-end call to `status` and `branches` before claiming the private repository connection works.


## Automated validation

The pull-request workflow `.github/workflows/ktus-github-bridge-test.yml` runs `deno check` on the Edge Function and the path-safety unit tests. A green CI result is required before deployment. If no run appears, repository Actions may be disabled or restricted and must be enabled by a repository administrator.
