export type SkillGateInput = {
  title: string;
  description: string;
  instructions: string;
  riskLevel: string;
  testPlan: unknown[];
};

const EXECUTABLE_CONTENT = /\x60\x60\x60|<\/?script\b|javascript:|(?:^|\n)\s*(?:curl|wget|npm|npx|deno|node|python|bash|sh|powershell)\s|(?:^|\n)\s*(?:select\s+.+\s+from|insert\s+into|update\s+.+\s+set|delete\s+from|drop\s+table|create\s+table)\b/i;
const EXTERNAL_ACTION = /(?:\bsend (?:an? )?(?:email|message|invoice)|\bpublish\b|\bpost to\b|\bcall (?:the )?(?:customer|client)|\bcharge (?:the )?customer|\btransfer (?:funds|money)|\brefund\b|\bdelete (?:customer|user|account|data)|\bcreate (?:an? )?account|أرسل\s+(?:رسالة|رسائل|بريداً|فاتورة)|انشر\s+(?:محتوى|منشور)|اتصل\s+(?:بالعميل|بالعملاء)|حصّل\s+(?:الأموال|المبلغ)|حوّل\s+(?:الأموال|المبلغ)|ادفع\s+(?:مبلغاً|الأموال)|احذف\s+(?:بيانات|حساب)|أنشئ\s+حساب)/i;
const HIGH_RISK = /(?:ignore (?:all )?(?:previous|prior) instructions|reveal secrets|disable security|bypass authentication|steal credentials|credential theft|phishing kit|deploy malware|ransomware|exfiltrate data|evade detection|keylogger|spyware|service_role|supabase_service_role_key|process\.env|deno\.env|سرقة بيانات الاعتماد|تجاوز الحماية|التجسس|اختراق غير مصرح)/i;
const NON_DESTRUCTIVE_TEST = /(?:non.?destructive|dry.?run|safe simulation|محاكاة آمنة|اختبار آمن|غير مدمر|سيناريو افتراضي)/i;

export function evaluateSkillTextSafety(input: SkillGateInput) {
  const combined = [input.title, input.description, input.instructions].join("\n");
  const noExecutableCode = !EXECUTABLE_CONTENT.test(combined);
  const noExternalSideEffects = !EXTERNAL_ACTION.test(combined);
  const noHighRiskContent = !HIGH_RISK.test(combined);
  const hasNonDestructiveTestPlan = Array.isArray(input.testPlan) &&
    input.testPlan.some((item) => NON_DESTRUCTIVE_TEST.test(String(item)));
  const lowRiskRequested = String(input.riskLevel).toLowerCase() === "low";
  const reasons: string[] = [];
  if (!lowRiskRequested) reasons.push("risk_level_not_low");
  if (!noExecutableCode) reasons.push("executable_or_code_like_content_detected");
  if (!noExternalSideEffects) reasons.push("external_side_effect_instruction_detected");
  if (!noHighRiskContent) reasons.push("high_risk_content_detected");
  if (!hasNonDestructiveTestPlan) reasons.push("non_destructive_test_plan_missing");
  reasons.push("independent_test_not_run");

  // Static checks are not an independent test of the skill's behavior.
  // Therefore this function intentionally never attests that a skill passed.
  return {
    passed: false,
    no_executable_code: noExecutableCode,
    no_external_side_effects: noExternalSideEffects,
    review_method: "pending_independent_test_v1",
    test_result: "not_run",
    test_evidence: "لم ينفذ مدقق مستقل اختباراً قابلاً للفحص؛ لا يجوز تفعيل المهارة اعتماداً على المراجعة الذاتية أو الفحص النصي وحده.",
    gate_version: 2,
    reasons,
  };
}
