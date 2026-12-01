export type ConnectorRisk = "low" | "medium" | "high" | "critical";
export type ConnectorEffect = "read" | "internal_write" | "external_write" | "financial";
export type ConnectorOperation = {
  id: string;
  requiredScopes: readonly string[];
  risk: ConnectorRisk;
  effect: ConnectorEffect;
  requiresApproval: boolean;
  idempotent: boolean;
  supportsDryRun: boolean;
};

export type ConnectorExecutionContext = {
  ownerId: string;
  integrationId: string;
  grantedScopes: readonly string[];
  operationId: string;
  requestId: string;
  idempotencyKey?: string;
  approvedActionHash?: string;
  approvalValidated?: boolean;
};

export type ConnectorRequest<TInput> = {
  context: ConnectorExecutionContext;
  input: TInput;
};

export type ConnectorResponse<TOutput> = {
  ownerId: string;
  integrationId: string;
  operationId: string;
  requestId: string;
  idempotencyKey?: string;
  outcome: "succeeded" | "failed" | "unknown";
  verified: boolean;
  output?: TOutput;
  providerRequestId?: string;
};

export interface ConnectorAdapter<TInput = unknown, TOutput = unknown> {
  readonly connectorId: string;
  readonly operations: readonly ConnectorOperation[];
  execute(request: ConnectorRequest<TInput>): Promise<ConnectorResponse<TOutput>>;
}

export type ConnectorPreflight =
  | { allowed: true; operation: ConnectorOperation }
  | { allowed: false; reason: string };

/**
 * Validates connector metadata and owner-scoped context before an adapter can
 * be called. It does not perform OAuth, network I/O, or execute the operation.
 */
export function validateConnectorPreflight(
  adapter: Pick<ConnectorAdapter, "connectorId" | "operations">,
  context: ConnectorExecutionContext,
): ConnectorPreflight {
  if (!adapter.connectorId || !context.ownerId || !context.integrationId || !context.requestId) {
    return { allowed: false, reason: "connector_context_incomplete" };
  }
  const operation = adapter.operations.find((item) => item.id === context.operationId);
  if (!operation) return { allowed: false, reason: "operation_not_registered" };
  if (operation.requiredScopes.some((scope) => !context.grantedScopes.includes(scope))) {
    return { allowed: false, reason: "required_scope_missing" };
  }
  if (operation.effect === "financial" || operation.effect === "external_write" || operation.requiresApproval) {
    if (!context.approvedActionHash || context.approvalValidated !== true) return { allowed: false, reason: "exact_action_approval_required" };
  }
  if (operation.idempotent && !context.idempotencyKey) {
    return { allowed: false, reason: "idempotency_key_required" };
  }
  if (!operation.idempotent && context.idempotencyKey) {
    // A key alone cannot make a non-idempotent provider operation safe to retry.
    return { allowed: false, reason: "idempotency_not_supported_for_operation" };
  }
  return { allowed: true, operation };
}

/**
 * Rejects ambiguous, cross-owner, mismatched, or unverified provider results.
 * A provider timeout must be represented as outcome="unknown", never success.
 */
export function verifyConnectorResponse<T>(
  expected: ConnectorExecutionContext,
  response: ConnectorResponse<T>,
): { verified: true; output: T } | { verified: false; reason: string } {
  if (response.ownerId !== expected.ownerId || response.integrationId !== expected.integrationId) {
    return { verified: false, reason: "response_owner_or_integration_mismatch" };
  }
  if (response.operationId !== expected.operationId || response.requestId !== expected.requestId) {
    return { verified: false, reason: "response_request_mismatch" };
  }
  if (response.idempotencyKey !== expected.idempotencyKey) {
    return { verified: false, reason: "response_idempotency_mismatch" };
  }
  if (response.outcome !== "succeeded" || !response.verified) {
    return { verified: false, reason: "provider_outcome_not_verified" };
  }
  if (response.output === undefined) return { verified: false, reason: "response_output_missing" };
  return { verified: true, output: response.output };
}
