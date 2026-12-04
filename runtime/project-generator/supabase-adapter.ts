import type { ArtifactRecord, ArtifactRepository, ArtifactStorage, DigestProvider } from "./artifact-manager.ts";

type SupabaseArtifactClient = {
  auth: { getUser(accessToken?: string): Promise<{ data: { user: { id: string } | null }; error: unknown | null }> };
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown | null }>;
  storage: { from(bucket: string): {
    upload(path: string, body: Uint8Array, options: { contentType: string; upsert: false }): Promise<{ error: unknown | null }>;
    remove(paths: string[]): Promise<{ error: unknown | null }>;
  } };
};

function throwIfError(error: unknown, operation: string): void {
  if (error) throw new Error(operation + ": " + String(error));
}
function asRecord(value: ArtifactRecord): Record<string, unknown> {
  return {
    path: value.path,
    object_key: value.objectKey,
    mime_type: value.mimeType,
    size_bytes: value.sizeBytes,
    sha256: value.sha256,
    kind: value.kind,
  };
}

/**
 * Use a Supabase client initialized with the public anon/publishable key and the
 * signed-in user's session. Never pass a service-role client to this adapter.
 */
export function createSupabaseArtifactPorts(
  client: SupabaseArtifactClient,
  bucket = "project-artifacts",
  accessToken?: string,
): { storage: ArtifactStorage; repository: ArtifactRepository; digest: DigestProvider } {
  if (!bucket || bucket !== "project-artifacts") throw new Error("UNSUPPORTED_ARTIFACT_BUCKET");

  async function requireOwner(expectedOwnerId?: string): Promise<string> {
    const { data, error } = await client.auth.getUser(accessToken);
    throwIfError(error, "AUTH_SESSION_CHECK_FAILED");
    const ownerId = data.user?.id;
    if (!ownerId) throw new Error("AUTHENTICATION_REQUIRED");
    if (expectedOwnerId && ownerId !== expectedOwnerId) throw new Error("ARTIFACT_OWNER_MISMATCH");
    return ownerId;
  }

  const storage: ArtifactStorage = {
    async upload(key, bytes, mimeType) {
      const ownerId = await requireOwner();
      if (!key.startsWith(ownerId + "/")) throw new Error("ARTIFACT_OWNER_MISMATCH");
      const { error } = await client.storage.from(bucket).upload(key, bytes, { contentType: mimeType, upsert: false });
      throwIfError(error, "ARTIFACT_UPLOAD_FAILED");
    },
    async remove(key) {
      const ownerId = await requireOwner();
      if (!key.startsWith(ownerId + "/")) throw new Error("ARTIFACT_OWNER_MISMATCH");
      const { error } = await client.storage.from(bucket).remove([key]);
      throwIfError(error, "ARTIFACT_REMOVE_FAILED");
    },
  };

  const repository: ArtifactRepository = {
    async reserveVersion(ownerId, projectId) {
      await requireOwner(ownerId);
      const { data, error } = await client.rpc("reserve_project_artifact_version", { p_project_id: projectId });
      throwIfError(error, "ARTIFACT_VERSION_RESERVATION_FAILED");
      const version = typeof data === "number" ? data : Number(data);
      if (!Number.isSafeInteger(version) || version < 1) throw new Error("INVALID_RESERVED_VERSION");
      return version;
    },
    async saveBatch(records) {
      if (!records.length) throw new Error("EMPTY_ARTIFACT_BATCH");
      const first = records[0];
      await requireOwner(first.ownerId);
      if (records.some((record) =>
        record.ownerId !== first.ownerId || record.projectId !== first.projectId || record.version !== first.version
      )) throw new Error("MIXED_ARTIFACT_VERSION_BATCH");
      const { error } = await client.rpc("finalize_project_artifact_version", {
        p_project_id: first.projectId,
        p_version: first.version,
        p_artifacts: records.map(asRecord),
      });
      throwIfError(error, "ARTIFACT_METADATA_COMMIT_FAILED");
    },
    async failVersion(ownerId, projectId, version) {
      await requireOwner(ownerId);
      const { error } = await client.rpc("fail_project_artifact_version", {
        p_project_id: projectId,
        p_version: version,
      });
      throwIfError(error, "ARTIFACT_VERSION_ABORT_FAILED");
    },
  };

  const digest: DigestProvider = {
    async sha256(bytes) {
      const digestBytes = await crypto.subtle.digest("SHA-256", bytes.slice().buffer as ArrayBuffer);
      return Array.from(new Uint8Array(digestBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
    },
  };

  return { storage, repository, digest };
}
