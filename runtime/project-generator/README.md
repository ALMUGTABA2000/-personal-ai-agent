# Multi-stack project scaffold generator

This package creates deterministic project files in memory. It is a generator, not an executor or deployment system.

## Supported starter stacks

- static-web: semantic HTML, CSS, browser JavaScript modules, Deno unit tests, acceptance documentation.
- supabase-fullstack: the static web starter plus a Supabase Edge Function (Deno/TypeScript), a Postgres migration with owner-scoped RLS, JWT verification configuration, and security/deployment documentation.

## Contract

generateProjectScaffold(spec) returns a manifest, path/content artifacts, and a safety review. Invalid metadata is rejected. Paths are selected by the generator; caller-provided paths are never accepted.

## Security boundaries

- No filesystem writes, network requests, dependency installation, code execution, Docker invocation, Supabase mutation, or deployment.
- No API keys, service-role keys, passwords, OTPs, or other secrets are generated or embedded.
- Generated SQL enables RLS and binds CRUD policies to auth.uid() = owner_id; UPDATE includes USING and WITH CHECK.
- The Edge Function is configured with verify_jwt = true and validates the authenticated user.
- Browser code uses textContent for user-provided content, not innerHTML.
- Generated files are untrusted drafts. Review and test them before persistence or execution.

## Test

~~~sh
deno test runtime/project-generator/project-generator_test.ts
deno check runtime/project-generator/project-generator.ts runtime/project-generator/project-generator_test.ts
~~~

## User-initiated generation

The workspace includes a **مولّد المشاريع** tab. It requires an existing project owned by the signed-in user and calls the JWT-protected `project-generator` Edge Function. The function saves a new immutable artifact version and returns its manifest and storage summary. It does not run or deploy generated code.

The endpoint is committed but not deployed. The private Storage bucket and repository migration are draft-only until tested in a disposable Supabase project and separately approved for deployment.

## Not yet implemented

An owner-scoped persistence adapter and transactional version repository are implemented in the adjacent artifact-manager module. They remain behind a draft migration and are not connected to the background worker. A verified disposable sandbox host, test-result artifact retention, and a separate release approval gate are still required before automated execution or background-worker integration.
