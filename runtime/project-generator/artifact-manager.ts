/**
 * Owner-scoped artifact persistence contract.
 * The repository reserves versions atomically; ownerId must come from verified auth.
 */
export type ArtifactInput = {
  path: string; content: string;
  mimeType: "text/html" | "text/css" | "text/javascript" | "application/json" | "text/markdown" | "text/plain" | "application/sql";
  kind: "frontend" | "backend" | "database" | "documentation" | "test" | "configuration";
};
export type ArtifactRecord = {
  ownerId: string; projectId: string; version: number; path: string;
  objectKey: string; mimeType: ArtifactInput["mimeType"]; sizeBytes: number;
  sha256: string; kind: ArtifactInput["kind"];
};
export interface ArtifactStorage {
  upload(key: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  remove(key: string): Promise<void>;
}
export interface ArtifactRepository {
  reserveVersion(ownerId: string, projectId: string): Promise<number>;
  saveBatch(records: ArtifactRecord[]): Promise<void>;
  failVersion(ownerId: string, projectId: string, version: number): Promise<void>;
}
export interface DigestProvider { sha256(bytes: Uint8Array): Promise<string>; }
export type PersistResult = { projectId: string; version: number; artifactCount: number; totalBytes: number; records: ArtifactRecord[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;
const MIME_TYPES = new Set(["text/html", "text/css", "text/javascript", "application/json", "text/markdown", "text/plain", "application/sql"]);
const ARTIFACT_KINDS = new Set(["frontend", "backend", "database", "documentation", "test", "configuration"]);
const MAX_FILES = 100, MAX_FILE_BYTES = 1048576, MAX_TOTAL_BYTES = 10485760;

function assertId(value: string, label: string): void {
  if (typeof value !== "string" || !UUID.test(value)) throw new Error("INVALID_" + label.toUpperCase());
}
function validatePath(path: string): void {
  if (typeof path !== "string" || path.length < 1 || path.length > 240 || path.startsWith("/") || path.includes("\\") || path.includes("\0")) throw new Error("INVALID_ARTIFACT_PATH");
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || !SEGMENT.test(part))) throw new Error("INVALID_ARTIFACT_PATH");
  if (parts.some((part) => part.startsWith("."))) throw new Error("HIDDEN_ARTIFACT_PATH_NOT_ALLOWED");
}
function encodePath(path: string): string { return path.split("/").map(encodeURIComponent).join("/"); }

/** Uploads immutable objects then atomically commits all document metadata. */
export async function persistArtifactVersion(
  ownerId: string, projectId: string, artifacts: ArtifactInput[],
  ports: { storage: ArtifactStorage; repository: ArtifactRepository; digest: DigestProvider },
): Promise<PersistResult> {
  assertId(ownerId, "owner_id");
  assertId(projectId, "project_id");
  if (!Array.isArray(artifacts) || artifacts.length < 1 || artifacts.length > MAX_FILES) throw new Error("INVALID_ARTIFACT_COUNT");

  const seen = new Set<string>();
  let totalBytes = 0;
  const prepared: Array<{ input: ArtifactInput; bytes: Uint8Array; size: number; hash: string }> = [];
  for (const input of artifacts) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_ARTIFACT_INPUT");
    validatePath(input.path);
    if (seen.has(input.path)) throw new Error("DUPLICATE_ARTIFACT_PATH");
    seen.add(input.path);
    if (typeof input.content !== "string") throw new Error("INVALID_ARTIFACT_CONTENT");
    if (typeof input.mimeType !== "string" || !MIME_TYPES.has(input.mimeType)) throw new Error("INVALID_ARTIFACT_MIME_TYPE");
    if (typeof input.kind !== "string" || !ARTIFACT_KINDS.has(input.kind)) throw new Error("INVALID_ARTIFACT_KIND");
    const bytes = new TextEncoder().encode(input.content);
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error("ARTIFACT_TOO_LARGE");
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error("PROJECT_ARTIFACTS_TOO_LARGE");
    const hash = await ports.digest.sha256(bytes);
    if (!/^[a-f0-9]{64}$/i.test(hash)) throw new Error("INVALID_DIGEST_RESULT");
    prepared.push({ input, bytes, size: bytes.byteLength, hash });
  }

  const version = await ports.repository.reserveVersion(ownerId, projectId);
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("INVALID_PROJECT_VERSION");
  const records: ArtifactRecord[] = prepared.map(({ input, size, hash }) => ({
    ownerId, projectId, version, path: input.path,
    objectKey: ownerId + "/" + projectId + "/v" + version + "/" + encodePath(input.path),
    mimeType: input.mimeType, sizeBytes: size, sha256: hash, kind: input.kind,
  }));

  const uploaded: string[] = [];
  try {
    for (let i = 0; i < prepared.length; i++) {
      await ports.storage.upload(records[i].objectKey, prepared[i].bytes, records[i].mimeType);
      uploaded.push(records[i].objectKey);
    }
    await ports.repository.saveBatch(records);
  } catch (error) {
    await Promise.allSettled(uploaded.map((key) => ports.storage.remove(key)));
    await Promise.allSettled([ports.repository.failVersion(ownerId, projectId, version)]);
    throw error;
  }
  return { projectId, version, artifactCount: records.length, totalBytes, records };
}
