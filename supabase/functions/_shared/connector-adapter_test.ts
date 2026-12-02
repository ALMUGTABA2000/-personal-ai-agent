import { validateConnectorPreflight, verifyConnectorResponse, type ConnectorAdapter } from "./connector-adapter.ts";
import { approvalRecordFromDatabaseRow, validateActionApproval, type ApprovalRecord } from "./approval-policy.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected));
}

const adapter: Pick<ConnectorAdapter, "connectorId" | "operations"> = {
  connectorId: "test.mail",
  operations: [
    { id: "message.read", requiredScopes: ["mail.read"], risk: "low", effect: "read", requiresApproval: false, idempotent: true, supportsDryRun: true },
    { id: "message.send", requiredScopes: ["mail.send"], risk: "high", effect: "external_write", requiresApproval: true, idempotent: false, supportsDryRun: true },
  ],
};
const baseContext = {
  ownerId: "owner-1", integrationId: "integration-1", grantedScopes: ["mail.read"],
  operationId: "message.read", requestId: "request-1", idempotencyKey: "key-1",
};

Deno.test("connector preflight accepts a correctly scoped owner-bound read", () => {
  assertEquals(validateConnectorPreflight(adapter, baseContext).allowed, true);
});
Deno.test("connector preflight rejects missing scopes and unknown operations", () => {
  assertEquals(validateConnectorPreflight(adapter, { ...baseContext, grantedScopes: [] }).allowed, false);
  assertEquals(validateConnectorPreflight(adapter, { ...baseContext, operationId: "mail.delete" }).allowed, false);
});
Deno.test("external writes require exact action approval and never infer idempotency", () => {
  const missing = validateConnectorPreflight(adapter, { ...baseContext, operationId: "message.send", grantedScopes: ["mail.send"], idempotencyKey: undefined });
  assertEquals(missing.allowed, false);
  if (!missing.allowed) assertEquals(missing.reason, "exact_action_approval_required");
  const keyOnNonIdempotent = validateConnectorPreflight(adapter, { ...baseContext, operationId: "message.send", grantedScopes: ["mail.send"], approvedActionHash: "sha256:abc" });
  assertEquals(keyOnNonIdempotent.allowed, false);
  const approved = validateConnectorPreflight(adapter, { ...baseContext, operationId: "message.send", grantedScopes: ["mail.send"], idempotencyKey: undefined, approvedActionHash: "sha256:abc", approvalValidated: true });
  assertEquals(approved.allowed, true);
});
Deno.test("response verification rejects owner mismatch and unknown provider outcomes", () => {
  const response = { ownerId: "owner-1", integrationId: "integration-1", operationId: "message.read", requestId: "request-1", idempotencyKey: "key-1", outcome: "succeeded" as const, verified: true, output: { count: 1 } };
  assertEquals(verifyConnectorResponse(baseContext, { ...response, ownerId: "owner-2" }).verified, false);
  assertEquals(verifyConnectorResponse(baseContext, { ...response, outcome: "unknown" }).verified, false);
  assertEquals(verifyConnectorResponse(baseContext, response).verified, true);
});

const approved: ApprovalRecord = {
  id: "approval-1", ownerId: "owner-1", status: "approved", actionHash: "sha256:exact",
  approvedAt: "2026-12-01T10:00:00.000Z", expiresAt: "2026-12-02T10:00:00.000Z",
};
Deno.test("approval policy accepts only matching, approved, unexpired owner-bound actions", () => {
  const valid = validateActionApproval({ approval: approved, expectedOwnerId: "owner-1", expectedActionHash: "sha256:exact", now: Date.parse("2026-12-01T12:00:00.000Z") });
  assertEquals(valid.allowed, true);
  assertEquals(validateActionApproval({ approval: approved, expectedOwnerId: "owner-2", expectedActionHash: "sha256:exact" }).reason, "owner_mismatch");
  assertEquals(validateActionApproval({ approval: approved, expectedOwnerId: "owner-1", expectedActionHash: "sha256:other" }).reason, "action_hash_mismatch");
  assertEquals(validateActionApproval({ approval: { ...approved, status: "pending" }, expectedOwnerId: "owner-1", expectedActionHash: "sha256:exact" }).reason, "approval_not_approved");
  assertEquals(validateActionApproval({ approval: { ...approved, revokedAt: "2026-12-01T11:00:00.000Z" }, expectedOwnerId: "owner-1", expectedActionHash: "sha256:exact" }).reason, "approval_revoked");
  assertEquals(validateActionApproval({ approval: approved, expectedOwnerId: "owner-1", expectedActionHash: "sha256:exact", now: Date.parse("2026-12-03T00:00:00.000Z") }).reason, "approval_expired");
});

Deno.test("database approval row mapping uses decided_at and fails closed for legacy rows", () => {
  const mapped = approvalRecordFromDatabaseRow({
    id: "approval-db-1", owner_id: "owner-1", status: "approved",
    action_hash: "sha256:exact", expires_at: "2026-12-02T10:00:00.000Z",
    decided_at: "2026-12-01T10:00:00.000Z", payload: {},
  });
  assertEquals(mapped.ownerId, "owner-1");
  assertEquals(mapped.actionHash, "sha256:exact");
  assertEquals(mapped.approvedAt, "2026-12-01T10:00:00.000Z");
  const legacy = approvalRecordFromDatabaseRow({
    id: "legacy", owner_id: "owner-1", status: "approved",
    expires_at: null, decided_at: null, payload: {},
  });
  assertEquals(legacy.actionHash, "");
  assertEquals(validateActionApproval({ approval: legacy, expectedOwnerId: "owner-1", expectedActionHash: "sha256:exact" }).allowed, false);
});
