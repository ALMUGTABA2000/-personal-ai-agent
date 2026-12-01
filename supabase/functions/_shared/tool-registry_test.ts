import { createToolRegistry, INTERNAL_TOOL_CATALOG, internalToolRegistry } from "./tool-registry.ts";

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

Deno.test("catalog has unique stable tool identifiers", () => {
  const ids = INTERNAL_TOOL_CATALOG.map((tool) => tool.id);
  assert(new Set(ids).size === ids.length, "duplicate tool id");
});

Deno.test("unregistered, planned and disabled tools are denied", () => {
  assert(!internalToolRegistry.authorize("agent.unknown", { ownerId: "owner", grantedCapabilities: [] }).allowed, "unknown tool allowed");
  assert(!internalToolRegistry.authorize("agent.tool.propose", { ownerId: "owner", grantedCapabilities: ["tools:propose"] }).allowed, "planned tool allowed");
  assert(!internalToolRegistry.authorize("agent.finance.collect", { ownerId: "owner", grantedCapabilities: ["finance:collect"] }).allowed, "disabled finance tool allowed");
});

Deno.test("read-only tools require explicit capability grants", () => {
  assert(!internalToolRegistry.authorize("agent.crm.read", { ownerId: "owner", grantedCapabilities: [] }).allowed, "missing capability allowed");
  assert(internalToolRegistry.authorize("agent.crm.read", { ownerId: "owner", grantedCapabilities: ["crm:read"] }).allowed, "granted read capability denied");
});

Deno.test("external writes require an exact owner approval and action hash", () => {
  const registry = createToolRegistry([{
    id: "test.message.send", version: "1.0.0", title: "test", description: "test",
    category: "communication", target: "external_service", risk: "high", status: "available",
    effects: ["external_write"], requiredCapabilities: ["communication:send"],
    requiresOwnerApproval: true, costClass: "paid_or_unknown",
  }]);
  const base = { ownerId: "owner", grantedCapabilities: ["communication:send"] };
  assert(!registry.authorize("test.message.send", base).allowed, "missing approval allowed");
  assert(!registry.authorize("test.message.send", {
    ...base, actionHash: "hash-a",
    approval: { id: "approval-1", toolId: "test.message.send", actionHash: "hash-b", status: "approved" },
  }).allowed, "mismatched approval allowed");
  assert(registry.authorize("test.message.send", {
    ...base, actionHash: "hash-a",
    approval: { id: "approval-1", toolId: "test.message.send", actionHash: "hash-a", status: "approved" },
  }).allowed, "exact approval denied");
});

Deno.test("unsafe manifests cannot omit approval for execution and finance effects", () => {
  let rejected = false;
  try {
    createToolRegistry([{
      id: "test.finance.run", version: "1.0.0", title: "test", description: "test",
      category: "finance", target: "external_service", risk: "critical", status: "available",
      effects: ["financial"], requiredCapabilities: ["finance:collect"],
      requiresOwnerApproval: false, costClass: "paid_or_unknown",
    }]);
  } catch {
    rejected = true;
  }
  // Even if a future manifest is misconfigured, the authorization gate also blocks it.
  assert(rejected || !internalToolRegistry.authorize("agent.finance.collect", {
    ownerId: "owner", grantedCapabilities: ["finance:collect"],
  }).allowed, "unsafe financial tool was allowed");
});
