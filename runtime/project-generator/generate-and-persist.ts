import { generateProjectScaffold, type ProjectSpec } from "./project-generator.ts";
import { persistArtifactVersion, type ArtifactInput, type ArtifactRepository, type ArtifactStorage, type DigestProvider, type PersistResult } from "./artifact-manager.ts";

export type GenerateAndPersistResult = {
  manifest: ReturnType<typeof generateProjectScaffold>["manifest"];
  persistence: PersistResult;
};

function mimeTypeForPath(path: string): ArtifactInput["mimeType"] {
  const extension = path.split(".").pop()?.toLowerCase() || "";
  switch (extension) {
    case "html": return "text/html";
    case "css": return "text/css";
    case "js":
    case "ts": return "text/javascript";
    case "json": return "application/json";
    case "md": return "text/markdown";
    case "sql": return "application/sql";
    default: return "text/plain";
  }
}

/**
 * Explicit, user-initiated build pipeline: generate reviewed text files, then
 * persist them under the authenticated user's existing project. It never runs
 * generated code, installs dependencies, deploys, or changes project settings.
 */
export async function generateAndPersistProject(
  ownerId: string,
  projectId: string,
  spec: ProjectSpec,
  ports: { storage: ArtifactStorage; repository: ArtifactRepository; digest: DigestProvider },
): Promise<GenerateAndPersistResult> {
  const generated = generateProjectScaffold(spec);
  if (!generated.review.valid) throw new Error("PROJECT_GENERATION_REVIEW_FAILED");
  const inputs: ArtifactInput[] = generated.files.map((file) => ({
    path: file.path,
    content: file.content,
    mimeType: mimeTypeForPath(file.path),
    kind: file.kind,
  }));
  const persistence = await persistArtifactVersion(ownerId, projectId, inputs, ports);
  return { manifest: generated.manifest, persistence };
}
