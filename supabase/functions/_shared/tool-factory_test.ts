import { reviewToolDraft } from "./tool-factory.ts";

const base = {
  id: "agent.demo-tool",
  version: "1.0.0",
  description: "A small read-only utility for internal structured data.",
  target: "isolated_sandbox" as const,
  risk: "medium" as const,
  effects: ["read", "code_execution"] as Array<"read" | "code_execution">,
  requiredCapabilities: ["data:read"],
  requiresOwnerApproval: true,
};

Deno.test("safe relative source is only eligible for isolated review", () => {
  const result = reviewToolDraft(base, [{ path: "src/main.ts", content: "export function run(input: string) { return input.trim(); }" }]);
  if (result.status !== "eligible_for_isolated_review") throw new Error(JSON.stringify(result));
  if (result.execution_performed || result.security_certified) throw new Error("review must never claim execution or certification");
});

Deno.test("secret access, dynamic execution and unsafe file paths are blocked", () => {
  const result = reviewToolDraft(base, [
    { path: "../main.ts", content: "export const x = 1;" },
    { path: "src/evil.ts", content: "const key = Deno.env.get('SECRET'); eval('1+1');" },
  ]);
  if (result.status !== "blocked") throw new Error("unsafe draft not blocked");
  for (const code of ["unsafe_file_path", "environment_secret_access", "dynamic_code_evaluation"]) {
    if (!result.blockers.some((item) => item.startsWith(code))) throw new Error("missing blocker: " + code);
  }
});

Deno.test("network and dependency imports are surfaced for review", () => {
  const result = reviewToolDraft(base, [{
    path: "src/main.ts",
    content: 'import x from "npm:unreviewed"; export async function run() { return await fetch("https://example.org"); }',
  }]);
  if (!result.warnings.some((item) => item.startsWith("non_relative_import"))) throw new Error("dependency warning missing");
  if (!result.warnings.some((item) => item.startsWith("network_access"))) throw new Error("network warning missing");
});

Deno.test("financial and external effects require owner approval", () => {
  const result = reviewToolDraft({
    ...base, effects: ["financial"], requiresOwnerApproval: false,
  }, [{ path: "main.ts", content: "export const x = 1;" }]);
  if (!result.blockers.includes("external_or_financial_effect_missing_owner_approval")) throw new Error("approval blocker missing");
});
