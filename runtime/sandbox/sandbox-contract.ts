import type { ToolDraftFile, ToolDraftManifest, ToolDraftReview } from "../../supabase/functions/_shared/tool-factory.ts";
import { reviewToolDraft } from "../../supabase/functions/_shared/tool-factory.ts";

export const SANDBOX_LIMITS = Object.freeze({
  maxFiles: 20, maxBundleBytes: 500_000, maxFileBytes: 100_000,
  cpuCount: "0.5", memory: "256m", pidsLimit: 64, timeoutMs: 15_000,
  tempStorage: "32m", maxLogBytes: 20_000,
});
export type SandboxApproval = { ownerId: string; toolId: string; actionHash: string; status: "approved" | "pending" | "rejected" };
export type SandboxDraft = { ownerId: string; manifest: ToolDraftManifest; files: ToolDraftFile[]; approval: SandboxApproval };
export type SandboxValidation =
  | { allowed: true; actionHash: string; review: ToolDraftReview }
  | { allowed: false; reason: string; review?: ToolDraftReview };
export type SandboxExecutionRequest = { actionHash: string; manifest: ToolDraftManifest; files: ToolDraftFile[]; limits: typeof SANDBOX_LIMITS };
export type SandboxExecutionResult = {
  status: "passed" | "failed" | "timed_out" | "unavailable";
  exitCode: number | null; stdout: string; stderr: string; actionHash: string;
  startedAt: string; finishedAt: string; runtime: "docker";
  networkEnabled: false; secretsMounted: false; productionAccess: false; artifactsPersisted: false;
};

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map((key) => JSON.stringify(key) + ":" + stableJson(record[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}
export async function hashSandboxAction(ownerId: string, manifest: ToolDraftManifest, files: ToolDraftFile[]): Promise<string> {
  const canonicalFiles = [...files].map((file) => ({ path: file.path, content: file.content })).sort((a, b) => a.path.localeCompare(b.path));
  const payload = stableJson({ ownerId, manifest, files: canonicalFiles });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function validateSandboxDraft(draft: SandboxDraft): Promise<SandboxValidation> {
  if (!draft.ownerId.trim()) return { allowed: false, reason: "owner_context_missing" };
  if (draft.approval.ownerId !== draft.ownerId || draft.approval.toolId !== draft.manifest.id) return { allowed: false, reason: "approval_owner_or_tool_mismatch" };
  if (draft.approval.status !== "approved") return { allowed: false, reason: "explicit_owner_approval_required" };
  if (draft.manifest.target !== "isolated_sandbox") return { allowed: false, reason: "draft_target_must_be_isolated_sandbox" };
  if (!draft.manifest.effects.includes("code_execution") || !draft.manifest.requiresOwnerApproval) return { allowed: false, reason: "sandbox_execution_must_be_explicitly_approval_gated" };
  if (draft.manifest.effects.some((effect) => effect === "network_read" || effect === "external_write" || effect === "financial")) return { allowed: false, reason: "network_external_and_financial_effects_forbidden_in_sandbox" };
  const review = reviewToolDraft(draft.manifest, draft.files);
  if (review.status !== "eligible_for_isolated_review") return { allowed: false, reason: "static_intake_blocked:" + review.blockers.join(","), review };
  const actionHash = await hashSandboxAction(draft.ownerId, draft.manifest, draft.files);
  if (draft.approval.actionHash !== actionHash) return { allowed: false, reason: "approval_action_hash_mismatch", review };
  return { allowed: true, actionHash, review };
}
