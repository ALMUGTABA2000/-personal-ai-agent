import { scoreProspectEvidence } from "./prospect-priority.ts";

Deno.test("empty prospect receives low evidence completeness and actionable gaps", () => {
  const result = scoreProspectEvidence({});
  if (result.score !== 0) throw new Error("empty prospect must score zero");
  if (result.band !== "needs_research") throw new Error("empty prospect should need research");
  if (!result.missing_evidence.includes("رابط مصدر قابل للتحقق")) throw new Error("missing source not reported");
});

Deno.test("invalid URL and amount do not earn evidence points", () => {
  const result = scoreProspectEvidence({
    source_url: "javascript:alert(1)", estimated_value: -50, currency: "USD",
    problem_hypothesis: "A clearly written problem hypothesis without supporting evidence.", evidence_summary: "Some unverified text",
  });
  if (result.breakdown.source_and_problem_evidence !== 5) throw new Error("invalid source should not score");
  if (result.breakdown.commercial_economics !== 0) throw new Error("invalid amount should not score");
});

Deno.test("purchase signals improve willingness evidence but never mark a prospect qualified", () => {
  const result = scoreProspectEvidence({
    source_url: "https://example.org/tender", evidence_summary: "A sufficiently detailed evidence summary from an official tender announcement.",
    problem_hypothesis: "A clearly described operational problem supported by the announcement.",
    proposed_solution: "A scoped service response that directly addresses the documented need.",
    service_type: "software", estimated_value: 5000, currency: "USD",
    next_action: "Review tender requirements", contact_channel: "official website",
    notes: "Tender and procurement notice. Check license required and operational constraints.",
  });
  if (result.breakdown.willingness_to_pay_signals !== 12) throw new Error("tender signal not detected");
  if (result.score_type !== "evidence_completeness_not_conversion_probability") throw new Error("score type missing");
  if (!result.missing_evidence.includes("تكلفة تنفيذ وهامش ربح موثقان")) throw new Error("missing economics not reported");
});
