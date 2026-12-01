import { getAgentTool, getConnector, AGENT_TOOL_CATALOG } from "./agent-tool-catalog.ts";
import { planWorkflow } from "./workflow-planner.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected));
}
function assertIncludes(values: string[], expected: string) {
  if (!values.includes(expected)) throw new Error("expected list to include " + expected);
}

Deno.test("catalog lists only worker-backed operations as available", () => {
  assertEquals(getAgentTool("web_research")?.status, "available");
  assertEquals(getAgentTool("payment.collect")?.status, "disabled");
  assertEquals(getAgentTool("communication.send")?.implementation, "not_implemented");
  assertEquals(getConnector("google.identity")?.status, "not_connected");
  assertEquals(getConnector("google.identity")?.scopes.includes("https://mail.google.com/"), false);
  assertEquals(AGENT_TOOL_CATALOG.some((tool) => tool.id === "payment.collect" && tool.status === "available"), false);
});

Deno.test("plans valid sequential workflow in stable dependency order", () => {
  const plan = planWorkflow([
    { id: "first", tool: "list_projects" },
    { id: "second", tool: "create_task", dependsOn: ["first"], idempotencyKey: "task-001" },
  ]);
  assertEquals(plan.status, "ready");
  assertEquals(plan.executionOrder.join(","), "first,second");
  assertEquals(plan.steps[1].retryLimit, 1);
});

Deno.test("retries safe reads but never blindly retries non-idempotent writes", () => {
  const plan = planWorkflow([
    { id: "read", tool: "list_tasks" },
    { id: "update", tool: "update_prospect", dependsOn: ["read"] },
  ]);
  assertEquals(plan.status, "ready");
  assertEquals(plan.steps[0].retryLimit, 2);
  assertEquals(plan.steps[1].retryLimit, 0);
});

Deno.test("blocks unknown, planned, and disabled tools", () => {
  const plan = planWorkflow([
    { id: "bad", tool: "unknown.tool" },
    { id: "payment", tool: "payment.collect" },
  ]);
  assertEquals(plan.status, "blocked");
  assertIncludes(plan.steps.map((step) => step.reason || ""), "unknown_tool");
  assertIncludes(plan.steps.map((step) => step.reason || ""), "tool_not_available");
});

Deno.test("detects missing dependencies and cycles", () => {
  const missing = planWorkflow([{ id: "a", tool: "list_tasks", dependsOn: ["absent"] }]);
  assertEquals(missing.status, "blocked");
  assertIncludes(missing.errors, "missing_dependency:a:absent");
  const cycle = planWorkflow([
    { id: "a", tool: "list_tasks", dependsOn: ["b"] },
    { id: "b", tool: "list_projects", dependsOn: ["a"] },
  ]);
  assertEquals(cycle.status, "blocked");
  assertIncludes(cycle.errors, "workflow_cycle_detected");
});

Deno.test("enforces workflow size and timeout bounds", () => {
  const tooMany = planWorkflow(Array.from({ length: 9 }, (_, i) => ({ id: "s" + i, tool: "list_tasks" })));
  assertEquals(tooMany.status, "blocked");
  assertIncludes(tooMany.errors, "workflow_step_limit_exceeded");
  const badTimeout = planWorkflow([{ id: "slow", tool: "list_tasks", timeoutMs: 90000 }]);
  assertEquals(badTimeout.status, "blocked");
  assertIncludes(badTimeout.errors, "invalid_timeout:slow");
});

Deno.test("unavailable sensitive tools remain blocked even with an approval-shaped payload", () => {
  const plan = planWorkflow([{
    id: "future", tool: "sandbox.execute", actionHash: "hash-a",
    approval: { approved: true, actionHash: "hash-a" },
  }]);
  assertEquals(plan.status, "blocked");
  assertEquals(plan.steps[0].reason, "tool_not_available");
});
