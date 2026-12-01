import { matchProspectToAssets } from "./asset-fit.ts";
function assertEquals(actual: unknown, expected: unknown) { if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected)); }
Deno.test("matches car rental evidence to the existing rental product", () => {
  const result = matchProspectToAssets({ evidence_summary: "Car rental company manages fleet booking and reservation operations." });
  assertEquals(result.top_match?.asset_id, "ktus_car_rental");
  assertEquals(result.fit_type, "existing_asset_alignment_not_purchase_intent");
});
Deno.test("matches warehouse and ERP evidence to the business platform", () => {
  const result = matchProspectToAssets({ evidence_summary: "Warehouse inventory, ERP stock and supplier sales orders." });
  assertEquals(result.top_match?.asset_id, "ktus_business_management");
});
Deno.test("matches cleaning services without implying a contract", () => {
  const result = matchProspectToAssets({ service_type: "Cleaning, disinfection and pest control" });
  assertEquals(result.top_match?.asset_id, "bizak_cleaning");
  assertEquals(result.caution.includes("does not prove"), true);
});
Deno.test("does not invent an asset match for generic evidence", () => {
  const result = matchProspectToAssets({ evidence_summary: "A company is looking to improve its business." });
  assertEquals(result.top_match, null);
  assertEquals(result.ranked_matches.length, 0);
});
