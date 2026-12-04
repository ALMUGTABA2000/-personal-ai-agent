import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createSupabaseArtifactPorts } from "./supabase-adapter.ts";
import type { ArtifactRecord } from "./artifact-manager.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const project = "22222222-2222-4222-8222-222222222222";

function fakeClient(sessionOwner = owner) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const uploads: string[] = [], removals: string[] = [], authTokens: string[] = [];
  const client = {
    auth: { async getUser(accessToken?: string) { authTokens.push(accessToken || ""); return { data: { user: { id: sessionOwner } }, error: null }; } },
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push({ name, args });
      if (name === "reserve_project_artifact_version") return { data: 7, error: null };
      return { data: true, error: null };
    },
    storage: { from(bucket: string) {
      assertEquals(bucket, "project-artifacts");
      return {
        async upload(path: string) { uploads.push(path); return { error: null }; },
        async remove(paths: string[]) { removals.push(...paths); return { error: null }; },
      };
    } },
  };
  return { client, calls, uploads, removals, authTokens };
}

Deno.test("adapter uses authenticated session and transactional RPCs", async () => {
  const fake = fakeClient();
  const ports = createSupabaseArtifactPorts(fake.client, "project-artifacts", "verified-test-token");
  assertEquals(await ports.repository.reserveVersion(owner, project), 7);
  const record: ArtifactRecord = {
    ownerId: owner, projectId: project, version: 7, path: "README.md",
    objectKey: owner + "/" + project + "/v7/README.md",
    mimeType: "text/markdown", sizeBytes: 5, sha256: "a".repeat(64), kind: "documentation",
  };
  await ports.storage.upload(record.objectKey, new TextEncoder().encode("hello"), record.mimeType);
  await ports.repository.saveBatch([record]);
  assertEquals(fake.calls.map((call) => call.name), ["reserve_project_artifact_version", "finalize_project_artifact_version"]);
  assertEquals(fake.uploads, [record.objectKey]);
  assertEquals(fake.authTokens.every((token) => token === "verified-test-token"), true);
  assertEquals((fake.calls[1].args.p_artifacts as Array<Record<string, unknown>>)[0].object_key, record.objectKey);
});

Deno.test("adapter rejects a caller that does not own the requested project", async () => {
  const fake = fakeClient("33333333-3333-4333-8333-333333333333");
  const ports = createSupabaseArtifactPorts(fake.client);
  await assertRejects(() => ports.repository.reserveVersion(owner, project), Error, "ARTIFACT_OWNER_MISMATCH");
});

Deno.test("adapter rejects cross-owner object paths before Storage writes", async () => {
  const fake = fakeClient();
  const ports = createSupabaseArtifactPorts(fake.client);
  await assertRejects(
    () => ports.storage.upload("33333333-3333-4333-8333-333333333333/" + project + "/v1/x.txt", new Uint8Array([1]), "text/plain"),
    Error,
    "ARTIFACT_OWNER_MISMATCH",
  );
  assertEquals(fake.uploads.length, 0);
});

Deno.test("adapter computes SHA-256 using Web Crypto", async () => {
  const fake = fakeClient();
  const ports = createSupabaseArtifactPorts(fake.client);
  assertEquals(await ports.digest.sha256(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});
