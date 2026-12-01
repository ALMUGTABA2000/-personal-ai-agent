import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { evaluateSkillTextSafety } from "./skill-gate.ts";

const safeSkill = {
  title: "تخطيط عرض قيمة",
  description: "إرشادات نصية لتحليل مشكلة العميل وصياغة عرض قيمة واضح.",
  instructions: "افهم مشكلة العميل، وافصل الحقائق عن الافتراضات، وحدد النتيجة المطلوبة ومؤشر نجاح قابل للقياس. لا تختلق بيانات أو أسعاراً أو موافقات. جهز مسودة فقط واطلب مراجعة المالك قبل أي تواصل خارجي أو التزام.",
  riskLevel: "low",
  testPlan: ["اختبار آمن غير مدمر على سيناريو افتراضي لعميل لا توجد له بيانات حقيقية."],
};

Deno.test("static review never self-attests an independent skill test", () => {
  const result = evaluateSkillTextSafety(safeSkill);
  assertEquals(result.passed, false);
  assertEquals(result.review_method, "pending_independent_test_v1");
  assertEquals(result.test_result, "not_run");
  assertEquals(result.no_executable_code, true);
  assertEquals(result.no_external_side_effects, true);
});

Deno.test("code-like content fails the text-only check", () => {
  const result = evaluateSkillTextSafety({ ...safeSkill, instructions: safeSkill.instructions + "\n\n\x60\x60\x60js\nalert(1)\n\x60\x60\x60" });
  assertEquals(result.no_executable_code, false);
  assertEquals(result.passed, false);
});

Deno.test("external action instructions are not classified as low-risk", () => {
  const result = evaluateSkillTextSafety({ ...safeSkill, instructions: safeSkill.instructions + " أرسل رسائل إلى العملاء تلقائياً." });
  assertEquals(result.no_external_side_effects, false);
  assertEquals(result.passed, false);
});

Deno.test("missing non-destructive test plan is recorded as a blocker", () => {
  const result = evaluateSkillTextSafety({ ...safeSkill, testPlan: [] });
  assertEquals(result.reasons.includes("non_destructive_test_plan_missing"), true);
  assertEquals(result.passed, false);
});
