/**
 * Hybrid runtime selection policy.
 *
 * This module chooses where a task may run; it does not execute tasks, connect
 * to a device, or authorize side effects. Actual adapters must enforce the
 * returned policy again at the execution boundary.
 */
export type RuntimeKind = "local" | "cloud" | "wait_for_approval" | "unavailable";
export type RuntimeRisk = "low" | "medium" | "high" | "critical";

export type RuntimeTask = {
  requiredCapabilities: string[];
  risk: RuntimeRisk;
  containsSensitiveData: boolean;
  hasExternalSideEffect: boolean;
  estimatedCloudCostUsd: number;
};

export type RuntimeSnapshot = {
  localAvailable: boolean;
  trustedLocalRuntime: boolean;
  localCapabilities: string[];
  cloudAvailable: boolean;
  cloudBudgetRemainingUsd: number;
  maxTaskCloudCostUsd: number;
  ownerApprovalGranted: boolean;
};

export type RuntimeDecision = {
  runtime: RuntimeKind;
  reason: string;
  estimatedCloudCostUsd: number;
  approvalStillRequired: boolean;
};

function hasCapabilities(available: string[], required: string[]): boolean {
  const set = new Set(available);
  return required.every((item) => set.has(item));
}

export function chooseRuntime(task: RuntimeTask, snapshot: RuntimeSnapshot): RuntimeDecision {
  const estimated = Number.isFinite(task.estimatedCloudCostUsd)
    ? Math.max(0, task.estimatedCloudCostUsd)
    : Number.POSITIVE_INFINITY;

  if ((task.risk === "high" || task.risk === "critical" || task.hasExternalSideEffect) &&
      !snapshot.ownerApprovalGranted) {
    return {
      runtime: "wait_for_approval",
      reason: "owner_approval_required_before_high_risk_or_external_action",
      estimatedCloudCostUsd: 0,
      approvalStillRequired: true,
    };
  }

  if (task.containsSensitiveData) {
    if (snapshot.localAvailable && snapshot.trustedLocalRuntime &&
        hasCapabilities(snapshot.localCapabilities, task.requiredCapabilities)) {
      return {
        runtime: "local",
        reason: "sensitive_data_prefers_trusted_local_runtime",
        estimatedCloudCostUsd: 0,
        approvalStillRequired: task.risk === "high" || task.risk === "critical" || task.hasExternalSideEffect,
      };
    }
    return {
      runtime: "wait_for_approval",
      reason: "sensitive_data_has_no_trusted_local_runtime",
      estimatedCloudCostUsd: 0,
      approvalStillRequired: true,
    };
  }

  if (snapshot.localAvailable && hasCapabilities(snapshot.localCapabilities, task.requiredCapabilities)) {
    return {
      runtime: "local",
      reason: "local_runtime_matches_required_capabilities_and_is_preferred",
      estimatedCloudCostUsd: 0,
      approvalStillRequired: task.risk === "high" || task.risk === "critical" || task.hasExternalSideEffect,
    };
  }

  if (!snapshot.cloudAvailable) {
    return {
      runtime: "unavailable",
      reason: "no_eligible_runtime_available",
      estimatedCloudCostUsd: 0,
      approvalStillRequired: false,
    };
  }

  if (!Number.isFinite(estimated) || estimated > snapshot.maxTaskCloudCostUsd ||
      estimated > snapshot.cloudBudgetRemainingUsd) {
    return {
      runtime: "wait_for_approval",
      reason: "cloud_cost_exceeds_configured_limit_or_remaining_budget",
      estimatedCloudCostUsd: Number.isFinite(estimated) ? estimated : 0,
      approvalStillRequired: true,
    };
  }

  return {
    runtime: "cloud",
    reason: "local_runtime_unavailable_and_cloud_cost_is_within_explicit_budget",
    estimatedCloudCostUsd: estimated,
    approvalStillRequired: task.risk === "high" || task.risk === "critical" || task.hasExternalSideEffect,
  };
}
