import { hashSandboxAction, type SandboxApprovalProof, type SandboxApprovalReference, type SandboxApprovalVerifier, type SandboxDraft, type SandboxExecutionRequest, type SandboxExecutionResult } from "./sandbox-contract.ts";
import { executeToolDraft, type SandboxRuntime } from "./sandbox-runner.ts";
function assertEquals(actual: unknown, expected: unknown) { if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected)); }
const manifest = {
  id: "demo.safe-tool", version: "1.0.0",
  description: "A harmless example tool used to validate sandbox controls.",
  target: "isolated_sandbox" as const, risk: "high" as const,
  effects: ["read", "code_execution"] as Array<"read" | "code_execution">,
  requiredCapabilities: ["tools:test"], requiresOwnerApproval: true,
};
async function makeDraft(): Promise<SandboxDraft> {
  const draft: SandboxDraft = {
    ownerId: "owner-test", manifest: structuredClone(manifest),
    files: [{ path: "demo_test.ts", content: 'Deno.test("safe test", () => {});\n' }],
    approval: { id: "approval-1" },
  };
  return draft;
}
class FakeApprovalVerifier implements SandboxApprovalVerifier {
  constructor(private readonly expected: SandboxApprovalProof) {}
  async verify(reference: SandboxApprovalReference, proof: SandboxApprovalProof): Promise<boolean> {
    return reference.id === "approval-1" && proof.ownerId === this.expected.ownerId && proof.toolId === this.expected.toolId && proof.actionHash === this.expected.actionHash;
  }
}
class FakeRuntime implements SandboxRuntime {
  calls = 0;
  async execute(request: SandboxExecutionRequest): Promise<SandboxExecutionResult> {
    this.calls++;
    return { status: "passed", exitCode: 0, stdout: "ok", stderr: "", actionHash: request.actionHash,
      startedAt: new Date(0).toISOString(), finishedAt: new Date(1).toISOString(), runtime: "docker",
      networkEnabled: false, secretsMounted: false, productionAccess: false, artifactsPersisted: false };
  }
}
Deno.test("requires exact owner approval bound to immutable draft content", async () => {
  const draft = await makeDraft(), runtime = new FakeRuntime();
  const verifier = new FakeApprovalVerifier({ ownerId: draft.ownerId, toolId: draft.manifest.id, actionHash: await hashSandboxAction(draft.ownerId, draft.manifest, draft.files) });
  const result = await executeToolDraft(draft, runtime, verifier);
  assertEquals(result.accepted, true); assertEquals(runtime.calls, 1);
  draft.files[0].content += "// changed after approval";
  const rejected = await executeToolDraft(draft, runtime, verifier);
  assertEquals(rejected.accepted, false); assertEquals(runtime.calls, 1);
});
Deno.test("rejects network and external side effects before runtime", async () => {
  const draft = await makeDraft();
  draft.manifest.effects.push("network_read");
  const runtime = new FakeRuntime(), verifier = new FakeApprovalVerifier({ ownerId: draft.ownerId, toolId: draft.manifest.id, actionHash: await hashSandboxAction(draft.ownerId, draft.manifest, draft.files) });
  const result = await executeToolDraft(draft, runtime, verifier);
  assertEquals(result.accepted, false); assertEquals(runtime.calls, 0);
});
Deno.test("rejects an approval belonging to another owner", async () => {
  const draft = await makeDraft();
  const runtime = new FakeRuntime(), verifier = new FakeApprovalVerifier({ ownerId: "another-owner", toolId: draft.manifest.id, actionHash: await hashSandboxAction(draft.ownerId, draft.manifest, draft.files) });
  const result = await executeToolDraft(draft, runtime, verifier);
  assertEquals(result.accepted, false); assertEquals(runtime.calls, 0);
});
Deno.test("fails closed if runtime claims network or production access", async () => {
  const draft = await makeDraft();
  const runtime: SandboxRuntime = { execute: async (request) => ({
    status: "passed", exitCode: 0, stdout: "", stderr: "", actionHash: request.actionHash,
    startedAt: new Date(0).toISOString(), finishedAt: new Date(1).toISOString(), runtime: "docker",
    networkEnabled: true, secretsMounted: false, productionAccess: false, artifactsPersisted: false,
  }) };
  const verifier = new FakeApprovalVerifier({ ownerId: draft.ownerId, toolId: draft.manifest.id, actionHash: await hashSandboxAction(draft.ownerId, draft.manifest, draft.files) });
  const result = await executeToolDraft(draft, runtime, verifier);
  assertEquals(result.accepted, false);
});

Deno.test("does not accept failed, timed-out, or unavailable sandbox runs", async () => {
  const draft = await makeDraft();
  const hash = await hashSandboxAction(draft.ownerId, draft.manifest, draft.files);
  const verifier = new FakeApprovalVerifier({ ownerId: draft.ownerId, toolId: draft.manifest.id, actionHash: hash });
  for (const status of ["failed", "timed_out", "unavailable"] as const) {
    const runtime: SandboxRuntime = { execute: async () => ({
      status, exitCode: status === "failed" ? 1 : null, stdout: "", stderr: "",
      actionHash: hash, startedAt: new Date(0).toISOString(), finishedAt: new Date(1).toISOString(),
      runtime: "docker", networkEnabled: false, secretsMounted: false, productionAccess: false,
      artifactsPersisted: false,
    }) };
    const result = await executeToolDraft(draft, runtime, verifier);
    assertEquals(result.accepted, false);
  }
});
