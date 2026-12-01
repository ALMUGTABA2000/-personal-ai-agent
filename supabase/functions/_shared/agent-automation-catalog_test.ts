import { AGENT_AUTOMATION_CATALOG, authorizeAutomationRun } from "./agent-automation-catalog.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected));
}
function assertIncludes(values: string[], expected: string) {
  if (!values.includes(expected)) throw new Error("expected list to include " + expected);
}

Deno.test("mirrors the three verified active cron automations", () => {
  assertEquals(AGENT_AUTOMATION_CATALOG.length, 3);
  assertEquals(AGENT_AUTOMATION_CATALOG.find((item) => item.id === "personal-agent-command-worker")?.schedule, "* * * * *");
  assertEquals(AGENT_AUTOMATION_CATALOG.find((item) => item.id === "daily-revenue-opportunity-scan")?.schedule, "0 6 * * *");
  assertEquals(AGENT_AUTOMATION_CATALOG.find((item) => item.id === "personal-agent-weekly-self-improvement")?.schedule, "0 7 * * 0");
});

Deno.test("allows only registered active owner-scoped automations with available tools", () => {
  assertEquals(authorizeAutomationRun("daily-revenue-opportunity-scan").allowed, true);
  assertEquals(authorizeAutomationRun("missing-automation").allowed, false);
});

Deno.test("does not authorize unknown or unregistered automations", () => {
  const decision = authorizeAutomationRun("unknown");
  assertEquals(decision.allowed, false);
  if (!decision.allowed) assertEquals(decision.reason, "automation_not_registered");
});
