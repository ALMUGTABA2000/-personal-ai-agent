import { countDiscoveredDenoTests, hasDenoTestFiles, hasSuccessfulDenoTestRun } from "./docker-runtime.ts";
function assertEquals(actual: unknown, expected: unknown) { if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected)); }
Deno.test("requires a discoverable test file containing Deno.test", () => {
  assertEquals(hasDenoTestFiles([{ path: "src/index.ts", content: "export const x = 1;" }]), false);
  assertEquals(hasDenoTestFiles([{ path: "tests/core_test.ts", content: 'Deno.test("case", () => {});' }]), true);
  assertEquals(hasDenoTestFiles([{ path: "tests/core.ts", content: 'Deno.test("case", () => {});' }]), false);
});
Deno.test("counts executed tests and rejects empty or unknown test output", () => {
  assertEquals(countDiscoveredDenoTests("running 2 tests from ./tests/core_test.ts"), 2);
  assertEquals(countDiscoveredDenoTests("running 0 tests from ./tests/core_test.ts"), 0);
  assertEquals(countDiscoveredDenoTests("No test modules found"), null);
  assertEquals(countDiscoveredDenoTests([
    "running 1 test from ./a_test.ts",
    "running 3 tests from ./b_test.ts",
  ].join("\n")), 4);
});
Deno.test("only accepts a zero exit code with proven non-empty Deno test execution", () => {
  assertEquals(hasSuccessfulDenoTestRun(0, "running 2 tests from ./tests/core_test.ts"), true);
  assertEquals(hasSuccessfulDenoTestRun(0, "running 0 tests from ./tests/core_test.ts"), false);
  assertEquals(hasSuccessfulDenoTestRun(0, "No test modules found"), false);
  assertEquals(hasSuccessfulDenoTestRun(1, "running 2 tests from ./tests/core_test.ts"), false);
});
