import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isProviderFailureFallbackEligible, nextProviderAfterFailure, selectModelProviders, type ModelProviderState } from "./model-provider-router.ts";

const base: ModelProviderState[] = [
  { id: "gemini", enabled: true, credentialAvailable: true, endpointConfigured: true, modelConfigured: true, healthy: true, supportsJson: true, supportsTools: true, supportsVision: true, local: false },
  { id: "groq", enabled: true, credentialAvailable: true, endpointConfigured: true, modelConfigured: true, healthy: true, supportsJson: true, supportsTools: true, supportsVision: false, local: false },
  { id: "openrouter", enabled: true, credentialAvailable: true, endpointConfigured: true, modelConfigured: true, healthy: true, supportsJson: true, supportsTools: true, supportsVision: true, local: false },
  { id: "ollama", enabled: true, credentialAvailable: false, endpointConfigured: true, modelConfigured: true, healthy: true, supportsJson: true, supportsTools: false, supportsVision: false, local: true },
];

Deno.test("selects local Ollama first when configured and healthy", () => {
  assertEquals(selectModelProviders(base).selected, "ollama");
});
Deno.test("falls back to Gemini then Groq then OpenRouter after transient/quota failures", () => {
  const first = nextProviderAfterFailure(base, { provider: "ollama", kind: "http", status: 503 });
  assertEquals(first.selected, "gemini");
  const second = nextProviderAfterFailure(base, { provider: "gemini", kind: "http", status: 429 }, {}, ["ollama"]);
  assertEquals(second.selected, "groq");
});
Deno.test("does not hide invalid credential or billing failures with fallback", () => {
  assertEquals(isProviderFailureFallbackEligible({ provider: "gemini", kind: "http", status: 401 }), false);
  assertEquals(isProviderFailureFallbackEligible({ provider: "gemini", kind: "http", status: 402 }), false);
  assertEquals(nextProviderAfterFailure(base, { provider: "gemini", kind: "http", status: 401 }).selected, null);
});
Deno.test("blocks cloud providers for sensitive data unless explicitly permitted", () => {
  const result = selectModelProviders(base.filter(p => !p.local), { sensitiveData: true });
  assertEquals(result.selected, null);
  assertEquals(selectModelProviders(base.filter(p => !p.local), { sensitiveData: true, allowCloudForSensitiveData: true }).selected, "gemini");
});
Deno.test("skips providers lacking requested capability or configuration", () => {
  const result = selectModelProviders(base, { vision: true, tools: true });
  assertEquals(result.selected, "gemini");
  const noVision = selectModelProviders(base.filter(p => p.id !== "ollama"), { vision: true });
  assertEquals(noVision.orderedCandidates, ["gemini", "openrouter"]);
});
Deno.test("network and timeout failures are fallback eligible", () => {
  assertEquals(isProviderFailureFallbackEligible({ provider: "groq", kind: "network" }), true);
  assertEquals(isProviderFailureFallbackEligible({ provider: "groq", kind: "timeout" }), true);
});
