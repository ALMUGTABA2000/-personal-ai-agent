import { SANDBOX_LIMITS, validateSandboxDraft, type SandboxApprovalProof, type SandboxApprovalReference, type SandboxApprovalVerifier, type SandboxDraft, type SandboxExecutionRequest, type SandboxExecutionResult } from "./sandbox-contract.ts";
export interface SandboxRuntime { execute(request: SandboxExecutionRequest): Promise<SandboxExecutionResult>; }
export type SandboxRunOutcome =
  | { accepted: true; validation: "eligible_for_isolated_review"; result: SandboxExecutionResult }
  | { accepted: false; reason: string };
export async function executeToolDraft(draft: SandboxDraft, runtime: SandboxRuntime, approvalVerifier: SandboxApprovalVerifier): Promise<SandboxRunOutcome> {
  const validation = await validateSandboxDraft(draft);
  if (!validation.allowed) return { accepted: false, reason: validation.reason };
  const proof: SandboxApprovalProof = { ownerId: draft.ownerId, toolId: draft.manifest.id, actionHash: validation.actionHash };
  let approved = false;
  try { approved = await approvalVerifier.verify(draft.approval, proof); } catch { return { accepted: false, reason: "approval_verification_unavailable" }; }
  if (!approved) return { accepted: false, reason: "explicit_owner_approval_required_or_scope_mismatch" };
  const request: SandboxExecutionRequest = {
    actionHash: validation.actionHash, manifest: draft.manifest,
    files: draft.files.map((file) => ({ path: file.path, content: file.content })),
    limits: SANDBOX_LIMITS,
  };
  try {
    const result = await runtime.execute(request);
    if (result.actionHash !== validation.actionHash || result.networkEnabled !== false || result.secretsMounted !== false || result.productionAccess !== false) {
      return { accepted: false, reason: "sandbox_runtime_invariant_violation" };
    }
    if (result.status !== "passed" || result.exitCode !== 0) {
      return { accepted: false, reason: "sandbox_execution_not_passed:" + result.status };
    }
    return { accepted: true, validation: "eligible_for_isolated_review", result };
  } catch { return { accepted: false, reason: "sandbox_runtime_failed_closed" }; }
}
