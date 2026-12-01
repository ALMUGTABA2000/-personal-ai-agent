import { getAgentTool, type AgentToolDefinition } from "./agent-tool-catalog.ts";

export type WorkflowStepInput = {
  id: string;
  tool: string;
  dependsOn?: string[];
  args?: Record<string, unknown>;
  idempotencyKey?: string;
  timeoutMs?: number;
  approval?: { approved: boolean; actionHash: string };
  actionHash?: string;
};
export type WorkflowPlan = {
  status: "ready" | "requires_approval" | "blocked";
  executionOrder: string[];
  steps: Array<{
    id: string;
    tool: string;
    status: "ready" | "requires_approval" | "blocked";
    retryLimit: number;
    timeoutMs: number;
    requiredCapability: string | null;
    reason?: string;
  }>;
  errors: string[];
  approvalRequired: string[];
};

const MAX_STEPS = 8;
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_TIMEOUT_MS = 30000;
const EXTERNAL_EFFECTS = new Set(["external_write", "financial", "code_execution"]);

function retryLimit(tool: AgentToolDefinition, step: WorkflowStepInput): number {
  if (tool.retryClass === "safe_read") return 2;
  if (tool.retryClass === "idempotent_write" && tool.idempotent && step.idempotencyKey?.trim()) return 1;
  return 0;
}

export function planWorkflow(input: WorkflowStepInput[]): WorkflowPlan {
  const errors: string[] = [];
  const byId = new Map<string, WorkflowStepInput>();
  if (!Array.isArray(input) || input.length === 0) {
    return { status: "blocked", executionOrder: [], steps: [], errors: ["workflow_empty"], approvalRequired: [] };
  }
  if (input.length > MAX_STEPS) errors.push("workflow_step_limit_exceeded");

  for (const step of input) {
    if (!step || !/^[a-z][a-z0-9_-]{0,47}$/.test(step.id || "")) {
      errors.push("invalid_step_id");
      continue;
    }
    if (byId.has(step.id)) errors.push("duplicate_step_id:" + step.id);
    else byId.set(step.id, step);
  }

  for (const step of byId.values()) {
    for (const dependency of step.dependsOn || []) {
      if (!byId.has(dependency)) errors.push("missing_dependency:" + step.id + ":" + dependency);
      if (dependency === step.id) errors.push("self_dependency:" + step.id);
    }
  }

  // Stable Kahn topological sort. Original order breaks ties deterministically.
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of byId.keys()) { indegree.set(id, 0); outgoing.set(id, []); }
  for (const step of byId.values()) {
    for (const dependency of new Set(step.dependsOn || [])) {
      if (!byId.has(dependency)) continue;
      indegree.set(step.id, (indegree.get(step.id) || 0) + 1);
      outgoing.get(dependency)!.push(step.id);
    }
  }
  const queue = [...byId.keys()].filter((id) => indegree.get(id) === 0);
  const executionOrder: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    executionOrder.push(id);
    for (const next of outgoing.get(id) || []) {
      const nextDegree = (indegree.get(next) || 0) - 1;
      indegree.set(next, nextDegree);
      if (nextDegree === 0) queue.push(next);
    }
  }
  if (executionOrder.length !== byId.size) errors.push("workflow_cycle_detected");

  const approvalRequired: string[] = [];
  const steps = [...byId.values()].map((step) => {
    const tool = getAgentTool(step.tool);
    const timeoutMs = step.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!tool) return { id: step.id, tool: step.tool, status: "blocked" as const, retryLimit: 0, timeoutMs: DEFAULT_TIMEOUT_MS, requiredCapability: null, reason: "unknown_tool" };
    if (tool.status !== "available" || tool.implementation === "not_implemented") {
      return { id: step.id, tool: step.tool, status: "blocked" as const, retryLimit: 0, timeoutMs: DEFAULT_TIMEOUT_MS, requiredCapability: tool.requiredCapability, reason: "tool_not_available" };
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > MAX_TIMEOUT_MS) {
      errors.push("invalid_timeout:" + step.id);
    }
    const needsApproval = tool.requiresApproval || EXTERNAL_EFFECTS.has(tool.effect) || tool.risk === "high" || tool.risk === "critical";
    const approvalValid = !!step.approval?.approved && !!step.actionHash && step.approval.actionHash === step.actionHash;
    if (needsApproval && !approvalValid) {
      approvalRequired.push(step.id);
      return { id: step.id, tool: step.tool, status: "requires_approval" as const, retryLimit: 0, timeoutMs: Number.isInteger(timeoutMs) && timeoutMs >= 1000 && timeoutMs <= MAX_TIMEOUT_MS ? timeoutMs : DEFAULT_TIMEOUT_MS, requiredCapability: tool.requiredCapability, reason: "owner_approval_required_for_exact_action" };
    }
    return { id: step.id, tool: step.tool, status: "ready" as const, retryLimit: retryLimit(tool, step), timeoutMs, requiredCapability: tool.requiredCapability };
  });

  const hasBlocked = steps.some((step) => step.status === "blocked");
  const status = errors.length || hasBlocked ? "blocked" : approvalRequired.length ? "requires_approval" : "ready";
  return { status, executionOrder, steps, errors: [...new Set(errors)], approvalRequired };
}
