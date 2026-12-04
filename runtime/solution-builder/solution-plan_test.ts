import { assertEquals, assert } from "jsr:@std/assert@1";
import { validateDigitalSolutionPlan, type DigitalSolutionPlan } from "./solution-plan.ts";

function fixture(): DigitalSolutionPlan {
  return {
    id: "demo-saas-plan",
    title: "Prototype a booking workflow",
    problemStatement: "Small rental offices need a reliable way to track booking requests.",
    targetUser: "Small vehicle-rental office",
    targetMarket: "Oman; demand and payment compatibility still require validation",
    constraints: ["Low-cost prototype", "No external messages", "No production data"],
    successMetrics: ["All acceptance tests pass", "A user can complete a demo booking"],
    evidence: [{ claim: "The workflow is a hypothesis", sourceName: "Model-generated hypothesis", verified: false }],
    assumptions: ["The office currently tracks requests manually"],
    executionMode: "draft_only",
    productionDeploymentAllowed: false,
    steps: [
      { id: "discover", stage: "discovery", title: "Understand workflow", objective: "Map the current booking process and its pain points.", dependsOn: [], acceptanceCriteria: ["Problem and user are documented"], requiredCapabilities: ["research:read"], risk: "low", effects: ["read"], requiresOwnerApproval: false, artifacts: [{ path: "docs/discovery.md", kind: "documentation" }] },
      { id: "specify", stage: "specification", title: "Write requirements", objective: "Describe the prototype behavior and constraints.", dependsOn: ["discover"], acceptanceCriteria: ["Requirements are testable"], requiredCapabilities: ["planning:write"], risk: "low", effects: ["internal_write"], requiresOwnerApproval: false, artifacts: [{ path: "docs/spec.md", kind: "documentation" }] },
      { id: "test", stage: "testing", title: "Define test plan", objective: "Specify non-destructive checks for the prototype.", dependsOn: ["specify"], acceptanceCriteria: ["Tests cover the main workflow"], requiredCapabilities: ["testing:write"], risk: "low", effects: ["internal_write"], requiresOwnerApproval: false, artifacts: [{ path: "tests/booking.test.ts", kind: "test_suite" }] },
    ],
  };
}

Deno.test("accepts a bounded draft-only plan with testable acceptance criteria", () => {
  const review = validateDigitalSolutionPlan(fixture());
  assert(review.valid);
  assertEquals(review.executionAllowed, false);
  assertEquals(review.productionDeploymentAllowed, false);
  assert(review.warnings.includes("no_verified_opportunity_evidence"));
});

Deno.test("rejects a production change without exact owner approval", () => {
  const plan = fixture();
  plan.steps[1].effects = ["production_change"];
  plan.steps[1].requiresOwnerApproval = false;
  const review = validateDigitalSolutionPlan(plan);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("external_effect_missing_owner_approval:specify"));
});

Deno.test("rejects code execution outside an isolated sandbox", () => {
  const plan = fixture();
  plan.steps[1].effects = ["code_execution"];
  const review = validateDigitalSolutionPlan(plan);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("code_execution_requires_isolated_sandbox:specify"));
});

Deno.test("rejects missing dependencies and cycles", () => {
  const plan = fixture();
  plan.steps[1].dependsOn = ["missing-step"];
  plan.steps[2].dependsOn = ["test"];
  const review = validateDigitalSolutionPlan(plan);
  assertEquals(review.valid, false);
  assert(review.blockers.some((x) => x.startsWith("missing_dependency:")));
  assert(review.blockers.includes("dependency_cycle_detected"));
});

Deno.test("rejects plans that try to enable production deployment", () => {
  const plan = fixture();
  plan.productionDeploymentAllowed = true as false;
  const review = validateDigitalSolutionPlan(plan);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("production_deployment_must_remain_disabled"));
});

Deno.test("fails closed for a null plan instead of throwing", () => {
  const review = validateDigitalSolutionPlan(null as unknown as DigitalSolutionPlan);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("invalid_plan_object"));
});

Deno.test("fails closed for malformed step entries instead of throwing", () => {
  const plan = fixture();
  plan.steps[1] = null as unknown as DigitalSolutionPlan["steps"][number];
  const review = validateDigitalSolutionPlan(plan);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("invalid_step_object"));
});
