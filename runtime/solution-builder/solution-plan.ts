/**
 * General-purpose digital solution planning contract.
 *
 * This module validates a build plan only. It does not generate or execute
 * source code, provision infrastructure, access production data, deploy,
 * publish, message customers, or spend money.
 */
export type SolutionStage =
  | "discovery" | "validation" | "specification" | "architecture"
  | "implementation" | "testing" | "security_review" | "packaging" | "handoff";
export type SolutionRisk = "low" | "medium" | "high" | "critical";
export type SolutionEffect =
  | "read" | "internal_write" | "network_read" | "code_execution"
  | "production_change" | "external_write" | "financial";
export type SolutionArtifactKind =
  | "source_code" | "database_schema" | "ui" | "api" | "test_suite"
  | "documentation" | "demo" | "commercial_brief";
export type SolutionPlanStep = {
  id: string;
  stage: SolutionStage;
  title: string;
  objective: string;
  dependsOn: string[];
  acceptanceCriteria: string[];
  requiredCapabilities: string[];
  risk: SolutionRisk;
  effects: SolutionEffect[];
  requiresOwnerApproval: boolean;
  artifacts: Array<{ path: string; kind: SolutionArtifactKind }>;
};
export type SolutionEvidence = {
  claim: string;
  sourceUrl?: string;
  sourceName: string;
  verified: boolean;
  checkedAt?: string;
};
export type DigitalSolutionPlan = {
  id: string;
  title: string;
  problemStatement: string;
  targetUser: string;
  targetMarket: string;
  constraints: string[];
  successMetrics: string[];
  evidence: SolutionEvidence[];
  assumptions: string[];
  steps: SolutionPlanStep[];
  executionMode: "draft_only" | "isolated_sandbox";
  productionDeploymentAllowed: false;
};
export type SolutionPlanReview = {
  valid: boolean;
  blockers: string[];
  warnings: string[];
  executionAllowed: false;
  productionDeploymentAllowed: false;
};

const STAGE_ORDER: SolutionStage[] = [
  "discovery", "validation", "specification", "architecture",
  "implementation", "testing", "security_review", "packaging", "handoff",
];
const ID = /^[a-z][a-z0-9_-]{1,47}$/;
const CAPABILITY = /^[a-z][a-z0-9:_-]{1,63}$/;
const EXTERNAL_EFFECTS = new Set<SolutionEffect>([
  "production_change", "external_write", "financial",
]);

export function validateDigitalSolutionPlan(plan: DigitalSolutionPlan): SolutionPlanReview {
  const blockers: string[] = [];
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
    return { valid: false, blockers: ["invalid_plan_object"], warnings: [], executionAllowed: false, productionDeploymentAllowed: false };
  }
  const warnings: string[] = [];
  if (!ID.test(plan.id || "")) blockers.push("invalid_plan_id");
  if ((plan.title || "").trim().length < 4) blockers.push("title_too_short");
  if ((plan.problemStatement || "").trim().length < 20) blockers.push("problem_statement_too_short");
  if (!(plan.targetUser || "").trim()) blockers.push("target_user_required");
  if (!(plan.targetMarket || "").trim()) blockers.push("target_market_required");
  if (!Array.isArray(plan.constraints) || plan.constraints.length === 0) blockers.push("constraints_required");
  if (!Array.isArray(plan.successMetrics) || plan.successMetrics.length === 0) blockers.push("success_metrics_required");
  if (!Array.isArray(plan.steps) || plan.steps.length < 3 || plan.steps.length > 30) blockers.push("invalid_step_count");
  if (plan.executionMode !== "draft_only" && plan.executionMode !== "isolated_sandbox") blockers.push("unsupported_execution_mode");
  if (plan.productionDeploymentAllowed !== false) blockers.push("production_deployment_must_remain_disabled");

  const ids = new Set<string>();
  for (const step of Array.isArray(plan.steps) ? plan.steps : []) {
    if (!step || typeof step !== "object" || Array.isArray(step)) { blockers.push("invalid_step_object"); continue; }
    if (!ID.test(step.id || "")) blockers.push("invalid_step_id");
    if (ids.has(step.id)) blockers.push("duplicate_step_id:" + step.id);
    ids.add(step.id);
    if (!STAGE_ORDER.includes(step.stage)) blockers.push("unknown_stage:" + step.id);
    if ((step.title || "").trim().length < 3 || (step.objective || "").trim().length < 12) blockers.push("step_description_incomplete:" + step.id);
    if (!Array.isArray(step.acceptanceCriteria) || step.acceptanceCriteria.length === 0) blockers.push("acceptance_criteria_required:" + step.id);
    if (!Array.isArray(step.requiredCapabilities) || !step.requiredCapabilities.every((x) => CAPABILITY.test(x))) blockers.push("invalid_capabilities:" + step.id);
    if (!Array.isArray(step.effects)) blockers.push("invalid_effects:" + step.id);
    const effects = Array.isArray(step.effects) ? step.effects : [];
    if (effects.some((effect) => EXTERNAL_EFFECTS.has(effect)) && !step.requiresOwnerApproval) blockers.push("external_effect_missing_owner_approval:" + step.id);
    if (effects.includes("code_execution") && plan.executionMode !== "isolated_sandbox") blockers.push("code_execution_requires_isolated_sandbox:" + step.id);
    for (const dependency of step.dependsOn || []) {
      if (dependency === step.id) blockers.push("self_dependency:" + step.id);
    }
  }
  for (const step of Array.isArray(plan.steps) ? plan.steps : []) {
    if (!step || typeof step !== "object" || Array.isArray(step)) continue;
    for (const dependency of Array.isArray(step.dependsOn) ? step.dependsOn : []) {
      if (!ids.has(dependency)) blockers.push("missing_dependency:" + step.id + ":" + dependency);
    }
  }

  // Stable topological sort is used only to detect cycles and missing links.
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of ids) { indegree.set(id, 0); outgoing.set(id, []); }
  for (const step of Array.isArray(plan.steps) ? plan.steps : []) {
    if (!step || typeof step !== "object" || Array.isArray(step)) continue;
    for (const dependency of new Set(Array.isArray(step.dependsOn) ? step.dependsOn : [])) {
      if (!ids.has(dependency)) continue;
      indegree.set(step.id, (indegree.get(step.id) || 0) + 1);
      outgoing.get(dependency)!.push(step.id);
    }
  }
  const queue = [...ids].filter((id) => indegree.get(id) === 0);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift()!;
    visited++;
    for (const next of outgoing.get(id) || []) {
      const degree = (indegree.get(next) || 0) - 1;
      indegree.set(next, degree);
      if (degree === 0) queue.push(next);
    }
  }
  if (visited !== ids.size) blockers.push("dependency_cycle_detected");

  const evidence = Array.isArray(plan.evidence) ? plan.evidence : [];
  if (!evidence.some((item) => item.verified)) warnings.push("no_verified_opportunity_evidence");
  if (evidence.some((item) => !item.verified)) warnings.push("unverified_claims_must_remain_assumptions");
  if (!Array.isArray(plan.assumptions) || plan.assumptions.length === 0) warnings.push("assumptions_not_documented");
  if (plan.executionMode === "draft_only") warnings.push("source_build_and_execution_not_enabled_by_this_plan_contract");
  return {
    valid: blockers.length === 0,
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    executionAllowed: false,
    productionDeploymentAllowed: false,
  };
}
