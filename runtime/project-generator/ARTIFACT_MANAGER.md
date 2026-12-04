# Project artifact manager

This is an injected persistence adapter. It is deliberately separate from the generator and worker.

## Existing project schema

The inspected Supabase project already has owner-scoped public.projects and public.documents tables with RLS. Do not create a duplicate projects table. No project-artifacts Storage bucket existed during inspection.

## Contract and limits

- ownerId must come from a verified authenticated session, never request JSON.
- UUID validation for owner and project.
- Relative path validation; traversal, absolute paths, hidden segments, backslashes, and duplicates rejected.
- Up to 100 files, 1 MiB each, 10 MiB per version.
- Immutable versioned keys: ownerId/projectId/vN/path.
- SHA-256 metadata through an injected digest provider.
- On metadata failure, roll back only objects uploaded in this invocation.
- Production repository must allocate versions transactionally to avoid concurrent races.

## Draft migration

The adjacent SQL proposes a private Storage bucket and owner-folder policies. It is not applied to production. Existing database tables are not modified.

## Tests

~~~sh
deno test runtime/project-generator/artifact-manager_test.ts
deno check runtime/project-generator/artifact-manager.ts runtime/project-generator/artifact-manager_test.ts
~~~

## Production gates

Implement concrete Supabase Storage and metadata adapters, transactional version allocation, integration tests against a disposable project, and review/approve the draft migration before worker integration. Do not run this adapter in production until those steps are complete.
