import { chooseRuntime } from "./runtime-policy.ts";

const baseTask = {
  requiredCapabilities: ["reasoning"],
  risk: "low" as const,
  containsSensitiveData: false,
  hasExternalSideEffect: false,
  estimatedCloudCostUsd: 0.02,
};
const baseSnapshot = {
  localAvailable: false,
  trustedLocalRuntime: false,
  localCapabilities: [],
  cloudAvailable: true,
  cloudBudgetRemainingUsd: 1,
  maxTaskCloudCostUsd: 0.1,
  ownerApprovalGranted: false,
};

Deno.test("prefers local runtime when required capability exists", () => {
  const result = chooseRuntime(baseTask, {
    ...baseSnapshot, localAvailable: true, localCapabilities: ["reasoning"],
  });
  if (result.runtime !== "local") throw new Error(JSON.stringify(result));
});

Deno.test("sensitive data never falls back to an untrusted cloud runtime", () => {
  const result = chooseRuntime({ ...baseTask, containsSensitiveData: true }, baseSnapshot);
  if (result.runtime !== "wait_for_approval") throw new Error(JSON.stringify(result));
});

Deno.test("high-risk and external actions require approval before routing", () => {
  const result = chooseRuntime({ ...baseTask, risk: "high", hasExternalSideEffect: true }, baseSnapshot);
  if (result.runtime !== "wait_for_approval" || !result.approvalStillRequired) throw new Error(JSON.stringify(result));
});

Deno.test("cloud is selected only inside explicit budget limits", () => {
  const allowed = chooseRuntime(baseTask, baseSnapshot);
  if (allowed.runtime !== "cloud" || allowed.estimatedCloudCostUsd !== 0.02) throw new Error(JSON.stringify(allowed));
  const denied = chooseRuntime(baseTask, { ...baseSnapshot, cloudBudgetRemainingUsd: 0.01 });
  if (denied.runtime !== "wait_for_approval") throw new Error(JSON.stringify(denied));
});

Deno.test("no runtime is reported unavailable instead of silently overspending", () => {
  const result = chooseRuntime(baseTask, { ...baseSnapshot, cloudAvailable: false });
  if (result.runtime !== "unavailable") throw new Error(JSON.stringify(result));
});
