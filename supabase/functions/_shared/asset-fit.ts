/**
 * Deterministic matching of public prospect evidence to the owner's existing assets.
 * This estimates product/service fit only, never purchase intent, conversion, or revenue.
 */
export type AssetFitInput = {
  company_name?: unknown;
  evidence_summary?: unknown;
  problem_hypothesis?: unknown;
  proposed_solution?: unknown;
  service_type?: unknown;
};
type Keyword = { term: string; weight: number };
type Asset = { id: string; name: string; keywords: Keyword[] };
const ASSETS: Asset[] = [
  {
    id: "ktus_car_rental",
    name: "KTUS Car Rental Management System",
    keywords: [
      { term: "car rental", weight: 30 }, { term: "rent a car", weight: 30 },
      { term: "car hire", weight: 25 }, { term: "rental operations", weight: 20 },
      { term: "rental booking", weight: 18 }, { term: "vehicle fleet", weight: 15 },
      { term: "reservation", weight: 12 }, { term: "booking", weight: 12 },
      { term: "availability", weight: 8 }, { term: "fleet", weight: 10 },
      { term: "تأجير سيارات", weight: 30 }, { term: "تأجير السيارات", weight: 30 },
      { term: "حجوزات", weight: 12 }, { term: "أسطول", weight: 15 },
      { term: "تسليم واستلام", weight: 10 },
    ],
  },
  {
    id: "ktus_business_management",
    name: "KTUS Business Management Technology",
    keywords: [
      { term: "erp", weight: 18 }, { term: "inventory", weight: 18 },
      { term: "warehouse", weight: 18 }, { term: "stock", weight: 12 },
      { term: "sales admin", weight: 12 }, { term: "sales orders", weight: 12 },
      { term: "invoices", weight: 8 }, { term: "procurement", weight: 10 },
      { term: "supplier", weight: 8 }, { term: "multiple companies", weight: 12 },
      { term: "operations", weight: 8 }, { term: "مخزون", weight: 18 },
      { term: "مستودع", weight: 18 }, { term: "مبيعات", weight: 12 },
      { term: "مشتريات", weight: 12 }, { term: "فواتير", weight: 8 },
      { term: "تقارير", weight: 8 }, { term: "موارد بشرية", weight: 8 },
    ],
  },
  {
    id: "bizak_cleaning",
    name: "Bizak Cleaning and Facility Services",
    keywords: [
      { term: "cleaning", weight: 25 }, { term: "disinfection", weight: 25 },
      { term: "sanitizing", weight: 20 }, { term: "facility management", weight: 12 },
      { term: "ac maintenance", weight: 15 }, { term: "carpet cleaning", weight: 20 },
      { term: "pest control", weight: 20 }, { term: "تنظيف", weight: 25 },
      { term: "تعقيم", weight: 20 }, { term: "مكافحة الحشرات", weight: 20 },
      { term: "تنظيف المكيفات", weight: 15 }, { term: "تنظيف السجاد", weight: 15 },
      { term: "تنظيف الكنب", weight: 15 },
    ],
  },
];
function normalize(value: string): string {
  return " " + value.toLocaleLowerCase().normalize("NFKC")
    .replace(/[\p{P}\p{S}]+/gu, " ").replace(/\s+/g, " ").trim() + " ";
}
function asText(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
export type AssetFitResult = {
  fit_type: "existing_asset_alignment_not_purchase_intent";
  top_match: { asset_id: string; asset_name: string; score: number; matched_signals: string[] } | null;
  ranked_matches: Array<{ asset_id: string; asset_name: string; score: number; matched_signals: string[] }>;
  caution: string;
};
export function matchProspectToAssets(input: AssetFitInput): AssetFitResult {
  const text = normalize([
    input.company_name, input.evidence_summary, input.problem_hypothesis,
    input.proposed_solution, input.service_type,
  ].map(asText).filter(Boolean).join(" "));
  const ranked = ASSETS.map((asset) => {
    const matched = asset.keywords.filter(({ term }) => text.includes(normalize(term).trim()));
    const score = Math.min(100, matched.reduce((sum, item) => sum + item.weight, 0));
    return {
      asset_id: asset.id, asset_name: asset.name, score,
      matched_signals: matched.map((item) => item.term),
    };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score || a.asset_id.localeCompare(b.asset_id));
  const top = ranked[0] && ranked[0].score >= 20 ? ranked[0] : null;
  return {
    fit_type: "existing_asset_alignment_not_purchase_intent",
    top_match: top,
    ranked_matches: ranked.slice(0, 3),
    caution: "Heuristic fit to existing assets only; it does not prove a problem, budget, buying intent, conversion, or revenue.",
  };
}
