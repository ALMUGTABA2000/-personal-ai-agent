/**
 * Evidence-led, deterministic prospect triage.
 *
 * Scores completeness of available evidence, not probability of winning or revenue.
 * This is advisory only: it never changes CRM qualification or pipeline status.
 */
export type ProspectEvidence = {
  source_url?: unknown;
  evidence_summary?: unknown;
  problem_hypothesis?: unknown;
  proposed_solution?: unknown;
  service_type?: unknown;
  estimated_value?: unknown;
  currency?: unknown;
  next_action?: unknown;
  contact_channel?: unknown;
  notes?: unknown;
  qualification_status?: unknown;
  pipeline_status?: unknown;
};

export type ProspectPriority = {
  score: number;
  band: "needs_research" | "review" | "stronger_evidence";
  score_type: "evidence_completeness_not_conversion_probability";
  breakdown: {
    source_and_problem_evidence: number;
    willingness_to_pay_signals: number;
    reachability: number;
    commercial_economics: number;
    solution_fit: number;
    operational_next_step: number;
    risk_clarity: number;
  };
  missing_evidence: string[];
};

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function validHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}
function hasAny(text: string, terms: string[]): boolean {
  const value = text.toLowerCase();
  return terms.some((term) => value.includes(term.toLowerCase()));
}

export function scoreProspectEvidence(input: ProspectEvidence): ProspectPriority {
  const source = str(input.source_url);
  const evidence = str(input.evidence_summary);
  const problem = str(input.problem_hypothesis);
  const solution = str(input.proposed_solution);
  const service = str(input.service_type);
  const amount = Number(input.estimated_value);
  const currency = str(input.currency);
  const next = str(input.next_action);
  const channel = str(input.contact_channel);
  const notes = str(input.notes);
  const combined = [evidence, problem, solution, service, notes].join(" ");
  const missing: string[] = [];

  let sourceAndProblem = 0;
  if (validHttpUrl(source)) sourceAndProblem += 8;
  else missing.push("رابط مصدر قابل للتحقق");
  if (evidence.length >= 80) sourceAndProblem += 7;
  else missing.push("ملخص دليل محدد من المصدر");
  if (problem.length >= 30) sourceAndProblem += 5;
  else missing.push("وصف مشكلة مدعوم بأدلة");

  let willingness = 0;
  if (hasAny(combined, ["request for proposal", "rfp", "tender", "procurement", "budget", "pricing", "paid", "quote request", "مناقصة", "طلب عرض سعر", "ميزانية", "سعر", "مدفوع", "شراء"])) {
    willingness = 12;
  } else {
    missing.push("إشارة موثقة إلى ميزانية أو شراء أو طلب عرض");
  }
  if (hasAny(combined, ["contract awarded", "purchase order", "signed contract", "عقد موقع", "ترسية", "أمر شراء"])) {
    willingness = 20;
  }

  let reachability = 0;
  if (channel.length >= 3) reachability += 8;
  else missing.push("قناة تواصل عامة ومشروعة");
  if (validHttpUrl(source) && /contact|about|team|company|اتصل|تواصل/i.test(source)) reachability += 4;
  if (hasAny(notes, ["public contact", "official contact", "contact page", "جهة الاتصال", "بيانات التواصل"])) reachability += 3;

  let economics = 0;
  if (Number.isFinite(amount) && amount > 0 && currency.length >= 3) economics += 5;
  else missing.push("قيمة تقديرية وعملة مدعومتان بمصدر");
  if (hasAny(combined, ["delivery cost", "implementation cost", "gross margin", "cost breakdown", "تكلفة التنفيذ", "هامش الربح", "تكلفة التشغيل"])) economics += 10;
  else missing.push("تكلفة تنفيذ وهامش ربح موثقان");

  let fit = 0;
  if (solution.length >= 30) fit += 8;
  else missing.push("حل واضح يطابق المشكلة");
  if (service.length >= 3) fit += 4;
  if (hasAny(combined, ["existing product", "existing service", "current capability", "منتج قائم", "خدمة قائمة", "قدرات حالية"])) fit += 3;

  let operations = 0;
  if (next.length >= 10) operations += 6;
  else missing.push("خطوة تالية قابلة للتنفيذ");
  if (channel.length >= 3) operations += 4;

  let riskClarity = 0;
  if (hasAny(notes, ["regulatory review", "license required", "legal review", "compliance check", "مراجعة قانونية", "ترخيص", "امتثال"])) riskClarity = 5;
  else if (notes.length >= 60) riskClarity = 2;
  else missing.push("مراجعة المخاطر والاشتراطات المحلية");

  const score = Math.max(0, Math.min(100,
    sourceAndProblem + willingness + reachability + economics + fit + operations + riskClarity
  ));
  return {
    score,
    band: score >= 70 ? "stronger_evidence" : score >= 40 ? "review" : "needs_research",
    score_type: "evidence_completeness_not_conversion_probability",
    breakdown: {
      source_and_problem_evidence: sourceAndProblem,
      willingness_to_pay_signals: willingness,
      reachability,
      commercial_economics: economics,
      solution_fit: fit,
      operational_next_step: operations,
      risk_clarity: riskClarity,
    },
    missing_evidence: [...new Set(missing)],
  };
}
