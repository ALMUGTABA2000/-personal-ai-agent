# Project artifact manager

This package persists reviewed generated files as immutable owner-scoped versions.

## Existing schema and ownership

- Reuses the existing `public.projects` table and its composite unique key `(id, owner_id)`.
- Reuses `public.documents` for per-file metadata and its existing owner-scoped RLS policies.
- Adds `public.project_artifact_versions` only to serialize version allocation and track reserved/complete/failed states.
- Uses a private Storage bucket named `project-artifacts`; the migration is draft-only and was not applied to the connected project.

## Persistence lifecycle

1. Validate every artifact path, content, MIME type, kind, and size before allocating a version.
2. The authenticated repository calls `reserve_project_artifact_version`. A transaction-scoped advisory lock serializes reservations for the same owner/project pair, so concurrent builds cannot receive the same version.
3. Storage uploads use the caller's signed-in Supabase session, owner-prefixed keys, and `upsert: false`.
4. `finalize_project_artifact_version` validates the entire metadata batch and writes all document rows plus the completed version in one database transaction.
5. If upload or metadata finalization fails, only objects uploaded by that invocation are removed and the reservation is marked failed.

## Adapter contract

`createSupabaseArtifactPorts(client)` accepts a Supabase client created with a public anon/publishable key and the signed-in user's session. The adapter checks `auth.getUser()` before reservation, upload, metadata commit, removal, and abort. Do not pass a service-role client.

The migration RPCs derive the owner from `auth.uid()`; no owner ID is accepted from request JSON. Storage RLS checks the first folder against `auth.uid()`. The bucket is private and object writes are non-upserting.

## Limits

- Up to 100 files per version.
- 1 MiB per file and 10 MiB total per version.
- MIME allowlist: HTML, CSS, JavaScript, JSON, Markdown, plain text, and SQL.
- Kinds: frontend, backend, database, documentation, test, configuration.
- Safe relative paths only; traversal, absolute paths, hidden segments, backslashes, and duplicates are rejected.
- SHA-256 metadata is calculated using Web Crypto.

## Tests

```sh
deno test runtime/project-generator/artifact-manager_test.ts runtime/project-generator/supabase-adapter_test.ts
deno check runtime/project-generator/artifact-manager.ts runtime/project-generator/artifact-manager_test.ts runtime/project-generator/supabase-adapter.ts runtime/project-generator/supabase-adapter_test.ts
```

A separate CI workflow creates a disposable PostgreSQL fixture, applies the draft migration there, and tests version allocation, owner isolation, metadata finalization, MIME rejection, and Storage folder ownership.

## User-authenticated Edge Function

`supabase/functions/project-generator/index.ts` exposes a POST endpoint intended for an explicit user action. It requires a verified bearer JWT, confirms that the selected project belongs to the authenticated user, and uses the caller's public-key Supabase client to generate and persist a scaffold. It returns only the manifest and persistence summary; generated source is stored privately. The function does not run code, install packages, deploy, or create a project record.

Deployment must keep `verify_jwt: true`. The function is committed but not deployed. The SQL migration and private Storage bucket must be applied to a disposable Supabase project before a real endpoint integration test.

## Workspace UI

The Personal Agent workspace includes a dedicated project-generator tab. A signed-in user explicitly selects an existing project, chooses one of the supported stacks, and submits a build request. The browser calls the Edge Function with its current Supabase session; the owner ID is never accepted from the browser. The UI reports the stored version and file count only after the server confirms success. It then lists saved versions and creates one-minute signed download links for each file through the authenticated private Storage client.

## Remaining gates

- Apply the migration only to a disposable Supabase project after reviewing the CI result.
- Run a real integration test with a signed-in test user and private Storage bucket.
- Connect the generator to an explicit user-initiated build flow; do not connect background workers or enable code execution until sandbox isolation and approval gates exist.
- Production migration and deployment require a separate review and rollback plan.
