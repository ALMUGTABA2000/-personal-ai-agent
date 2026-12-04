import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { persistArtifactVersion, type ArtifactInput, type ArtifactRecord } from "./artifact-manager.ts";
const owner = "11111111-1111-4111-8111-111111111111";
const project = "22222222-2222-4222-8222-222222222222";
const file = (path = "src/index.js", content = "export const ok = true;"): ArtifactInput => ({ path, content, mimeType: "text/javascript", kind: "frontend" });

function harness(failSave = false) {
  const uploaded: string[] = [], removed: string[] = [], failedVersions: number[] = [];
  let saved: ArtifactRecord[] = [];
  const ports = {
    storage: {
      async upload(key: string) { uploaded.push(key); },
      async remove(key: string) { removed.push(key); },
    },
    repository: {
      async reserveVersion() { return 3; },
      async saveBatch(records: ArtifactRecord[]) { if (failSave) throw new Error("metadata write failed"); saved = records; },
      async failVersion(_ownerId: string, _projectId: string, version: number) { failedVersions.push(version); },
    },
    digest: { async sha256() { return "a".repeat(64); } },
  };
  return { ports, uploaded, removed, failedVersions, get saved() { return saved; } };
}

Deno.test("reserves a unique version and persists an owner-scoped immutable version", async () => {
  const h = harness(), result = await persistArtifactVersion(owner, project, [file()], h.ports);
  assertEquals(result.version, 3);
  assertEquals(result.artifactCount, 1);
  assertEquals(result.records[0].objectKey, owner + "/" + project + "/v3/src/index.js");
  assertEquals(h.saved.length, 1);
  assertEquals(h.removed.length, 0);
  assertEquals(h.failedVersions.length, 0);
});
Deno.test("rejects traversal and absolute paths before reserving or uploading", async () => {
  const h = harness();
  await assertRejects(() => persistArtifactVersion(owner, project, [file("../escape")], h.ports), Error, "INVALID_ARTIFACT_PATH");
  await assertRejects(() => persistArtifactVersion(owner, project, [file("/rooted")], h.ports), Error, "INVALID_ARTIFACT_PATH");
  assertEquals(h.uploaded.length, 0);
});
Deno.test("rejects duplicate paths", async () => {
  const h = harness();
  await assertRejects(() => persistArtifactVersion(owner, project, [file(), file()], h.ports), Error, "DUPLICATE_ARTIFACT_PATH");
  assertEquals(h.uploaded.length, 0);
});
Deno.test("enforces file size limits", async () => {
  const h = harness();
  await assertRejects(() => persistArtifactVersion(owner, project, [file("large.txt", "x".repeat(1048577))], h.ports), Error, "ARTIFACT_TOO_LARGE");
  assertEquals(h.uploaded.length, 0);
});
Deno.test("requires valid owner and project UUIDs", async () => {
  const h = harness();
  await assertRejects(() => persistArtifactVersion("not-owner", project, [file()], h.ports), Error, "INVALID_OWNER_ID");
  await assertRejects(() => persistArtifactVersion(owner, "not-project", [file()], h.ports), Error, "INVALID_PROJECT_ID");
});
Deno.test("rejects malformed runtime artifact values and unsupported metadata", async () => {
  const h = harness();
  await assertRejects(() => persistArtifactVersion(owner, project, [null as unknown as ArtifactInput], h.ports), Error, "INVALID_ARTIFACT_INPUT");
  await assertRejects(() => persistArtifactVersion(owner, project, [{ ...file(), mimeType: "image/svg+xml" as ArtifactInput["mimeType"] }], h.ports), Error, "INVALID_ARTIFACT_MIME_TYPE");
  await assertRejects(() => persistArtifactVersion(owner, project, [{ ...file(), kind: "executable" as ArtifactInput["kind"] }], h.ports), Error, "INVALID_ARTIFACT_KIND");
  assertEquals(h.uploaded.length, 0);
});
Deno.test("rolls back only newly uploaded objects and fails reservation on metadata failure", async () => {
  const h = harness(true);
  await assertRejects(() => persistArtifactVersion(owner, project, [file(), file("README.md", "hello")], h.ports), Error, "metadata write failed");
  assertEquals(h.uploaded.length, 2);
  assertEquals(h.removed.sort(), h.uploaded.sort());
  assertEquals(h.failedVersions, [3]);
});
Deno.test("marks reservation failed when storage upload fails", async () => {
  const h = harness();
  h.ports.storage.upload = async () => { throw new Error("storage failed"); };
  await assertRejects(() => persistArtifactVersion(owner, project, [file()], h.ports), Error, "storage failed");
  assertEquals(h.failedVersions, [3]);
});
