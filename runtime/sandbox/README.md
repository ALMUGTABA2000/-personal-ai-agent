# Isolated tool sandbox (development-only)

This package adds an approval-bound execution contract and a Docker runtime adapter. It is not connected to the Supabase Edge Worker and is not enabled in production.

## Security boundary

- Owner approval is bound to the SHA-256 hash of the exact manifest and sorted source files. Any content change invalidates approval.
- Static intake screening runs before the runtime adapter.
- Only isolated-sandbox drafts with code execution explicitly declared can be run.
- Network reads, external writes, and financial effects are rejected.
- Docker containers use no network, a read-only root filesystem, a read-only source mount, a non-root UID, dropped Linux capabilities, no-new-privileges, CPU/memory/PID limits, and bounded writable tmpfs.
- No credentials, service-role keys, database URLs, provider tokens, Docker socket, or production mounts are passed into the container. Only fixed HOME and DENO_DIR values are set inside the container.
- Deno denies network, environment, subprocess, and FFI permissions; writes are limited to /tmp.
- The image must be preloaded on the host and pinned by immutable SHA-256 digest. The runner never pulls images.
- Container cleanup is attempted after each run. Operators must alert on cleanup failures and periodically reconcile orphaned containers.

## Host prerequisites

Run only on a dedicated, disposable Linux VM controlled by the owner, with Docker Engine configured and a pinned Deno image already loaded. The host process needs narrowly scoped access to the Docker daemon; access to a Docker daemon is effectively host-root authority. Do not run this adapter inside a general-purpose application host or expose its API publicly.

The runner reports acceptance only when the runtime confirms a passing exit code; failed, timed-out, unavailable, or empty test runs are rejected. This does not certify the generated code as safe or authorize its activation.\n\nThe adapter is not a substitute for a hardened VM boundary. Use a disposable VM or stronger sandbox runtime for hostile multi-tenant workloads. Do not place personal files or unrelated workloads on the host.

## Current limitations

- No Docker host is enrolled or configured in this project.
- The adapter has not been exercised against a live Docker daemon in CI. It rejects bundles without discoverable Deno test files and refuses to report success unless runtime output confirms at least one executed test.
- Logs are returned to the caller but are not stored in a durable artifact store.
- There is no automatic tool activation, deployment, production database access, or self-approval.
- The sandbox runner is not wired into the Supabase queue worker. The tool registry must keep sandbox execution planned/disabled until host enrollment, independent runtime verification, artifact retention, and an owner-controlled release gate are implemented.

The code establishes a constrained Docker execution path for a properly isolated host, but the product must continue to report sandbox execution as unavailable until those prerequisites are met.
