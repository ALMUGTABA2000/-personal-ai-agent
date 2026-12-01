import { evaluateSkillTextSafety } from "./skill-gate.ts";

function assertEquals(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) {
    throw new Error(label + ": expected " + String(expected) + ", received " + String(actual));
  }
}

const safeSkill = {
  title: "تخطيط عرض قيمة",
  description: "إرشادات نصية لتحليل مشكلة العميل وصياغة عرض قيمة واضح.",
  instructions: "افهم مشكلة العميل، وافصل الحقائق عن الافتراضات، وحدد النتيجة المطلوبة ومؤشر نجاح قابل للقياس. لا تختلق بيانات أو أسعاراً أو موافقات. جهز مسودة فقط واطلب مراجعة المالك قبل أي تواصل خارجي أو التزام.",
  riskLevel: "low",
  testPlan: ["اختبار آمن غير مدمر على سيناريو افتراضي لعميل لا توجد له بيانات حقيقية."],
};

Deno.test("static review never self-attests an independent skill test", () => {
  const result = evaluateSkillTextSafety(safeSkill);
  assertEquals(result.passed, false, "passed");
  assertEquals(result.review_method, "pending_independent_test_v1", "review method");
  assertEquals(result.test_result, "not_run", "test result");
  assertEquals(result.no_executable_code, true, "text-only check");
  assertEquals(result.no_external_side_effects, true, "side-effect check");
});

Deno.test("code-like content fails the text-only check", () => {
  const result = evaluateSkillTextSafety({ ...safeSkill, instructions: safeSkill.instructions + "\n\n\x60\x60\x60js\nalert(1)\n\x60\x60\x60" });
  assertEquals(result.no_executable_code, false, "executable content");
  assertEquals(result.passed, false, "passed");
});

Deno.test("external action instructions are not classified as low-risk", () => {
  const result = evaluateSkillTextSafety({ ...safeSkill, instructions: safeSkill.instructions + " أرسل رسائل إلى العملاء تلقائياً." });
  assertEquals(result.no_external_side_effects, false, "external action");
  assertEquals(result.passed, false, "passed");
});

Deno.test("missing non-destructive test plan is recorded as a blocker", () => {
  const result = evaluateSkillTextSafety({ ...safeSkill, testPlan: [] });
  assertEquals(result.reasons.includes("non_destructive_test_plan_missing"), true, "test plan blocker");
  assertEquals(result.passed, false, "passed");
});
