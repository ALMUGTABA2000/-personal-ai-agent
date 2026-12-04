import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { generateAndPersistProject } from "./generate-and-persist.ts";
import type { ArtifactInput, ArtifactRecord } from "./artifact-manager.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const project = "22222222-2222-4222-8222-222222222222";

function harness() {
  let saved: ArtifactRecord[] = [];
  let reserved = 0;
  const ports = {
    storage: {
      async upload() {},
      async remove() {},
    },
    repository: {
      async reserveVersion() { reserved++; return 1; },
      async saveBatch(records: ArtifactRecord[]) { saved = records; },
      async failVersion() {},
    },
    digest: { async sha256(_bytes: Uint8Array) { return "b".repeat(64); } },
  };
  return { ports, get saved() { return saved; }, get reserved() { return reserved; } };
}

Deno.test("generates and persists a static web scaffold as one immutable version", async () => {
  const h = harness();
  const result = await generateAndPersistProject(owner, project, {
    slug: "sample-web", displayName: "Sample Web", description: "A safe demo project", stack: "static-web",
  }, h.ports);
  assertEquals(result.manifest.artifactCount, 8);
  assertEquals(result.persistence.artifactCount, 8);
  assertEquals(h.saved.length, 8);
  assertEquals(h.reserved, 1);
  assertEquals(h.saved.find((x) => x.path === "index.html")?.mimeType, "text/html");
  assertEquals(h.saved.find((x) => x.path === "README.md")?.mimeType, "text/markdown");
});

Deno.test("includes backend, SQL, security and deployment artifacts for Supabase stack", async () => {
  const h = harness();
  const result = await generateAndPersistProject(owner, project, {
    slug: "sample-supabase", displayName: "Sample Supabase", description: "A safe backend demo", stack: "supabase-fullstack",
  }, h.ports);
  assertEquals(result.manifest.artifactCount, 13);
  assertEquals(h.saved.find((x) => x.path === "supabase/functions/api/index.ts")?.mimeType, "text/javascript");
  assertEquals(h.saved.find((x) => x.path === "supabase/migrations/0001_owner_items.sql")?.mimeType, "application/sql");
  assertEquals(h.saved.some((x) => x.path === "docs/SECURITY.md"), true);
});

Deno.test("rejects invalid specs before allocating a version", async () => {
  const h = harness();
  await assertRejects(() => generateAndPersistProject(owner, project, {
    slug: "../bad", displayName: "x", description: "bad", stack: "static-web",
  }, h.ports), Error, "PROJECT_SPEC_REJECTED");
  assertEquals(h.reserved, 0);
  assertEquals(h.saved.length, 0);
});
