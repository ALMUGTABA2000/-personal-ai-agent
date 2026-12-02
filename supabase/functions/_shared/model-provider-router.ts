/** Provider selection policy only. This module does not make network calls or read secrets. */
export type ModelProviderId = "gemini" | "groq" | "openrouter" | "ollama";
export type ModelProviderState = {
  id: ModelProviderId;
  enabled: boolean;
  credentialAvailable: boolean;
  endpointConfigured: boolean;
  modelConfigured: boolean;
  healthy: boolean;
  supportsJson: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  local: boolean;
};
export type ModelTaskRequirements = {
  json?: boolean;
  tools?: boolean;
  vision?: boolean;
  sensitiveData?: boolean;
  allowCloudForSensitiveData?: boolean;
};
export type ProviderFailure = {
  provider: ModelProviderId;
  kind: "http" | "network" | "timeout";
  status?: number;
};
export type ProviderDecision = {
  selected: ModelProviderId | null;
  orderedCandidates: ModelProviderId[];
  skipped: Array<{ provider: ModelProviderId; reason: string }>;
  reason: string;
};

const PRIORITY: ModelProviderId[] = ["ollama", "gemini", "groq", "openrouter"];

export function isProviderFailureFallbackEligible(failure: ProviderFailure): boolean {
  if (failure.kind === "network" || failure.kind === "timeout") return true;
  const status = failure.status ?? 0;
  // Quota/rate-limit and transient upstream failures only. Invalid credentials,
  // unsupported models, policy refusals and billing errors must not be hidden.
  return [408, 425, 429, 500, 502, 503, 504].includes(status);
}

export function selectModelProviders(
  providers: readonly ModelProviderState[],
  requirements: ModelTaskRequirements = {},
  excluded: readonly ModelProviderId[] = [],
): ProviderDecision {
  const skipped: ProviderDecision["skipped"] = [];
  const candidates: ModelProviderId[] = [];
  const byId = new Map(providers.map((provider) => [provider.id, provider]));

  for (const id of PRIORITY) {
    const provider = byId.get(id);
    if (!provider) continue;
    let reason = "";
    if (excluded.includes(id)) reason = "provider_already_failed_for_this_request";
    else if (!provider.enabled) reason = "provider_disabled";
    else if (!provider.endpointConfigured || !provider.modelConfigured) reason = "provider_configuration_incomplete";
    else if (provider.local ? false : !provider.credentialAvailable) reason = "provider_credential_missing";
    else if (!provider.healthy) reason = "provider_health_not_confirmed";
    else if (requirements.sensitiveData && !provider.local && !requirements.allowCloudForSensitiveData) reason = "cloud_provider_blocked_for_sensitive_data";
    else if (requirements.json && !provider.supportsJson) reason = "json_capability_missing";
    else if (requirements.tools && !provider.supportsTools) reason = "tool_calling_capability_missing";
    else if (requirements.vision && !provider.supportsVision) reason = "vision_capability_missing";
    if (reason) skipped.push({ provider: id, reason });
    else candidates.push(id);
  }
  return {
    selected: candidates[0] ?? null,
    orderedCandidates: candidates,
    skipped,
    reason: candidates.length ? "first_eligible_provider_selected; retry only on explicitly transient/quota failures" : "no_configured_healthy_provider_matches_task_requirements",
  };
}

export function nextProviderAfterFailure(
  providers: readonly ModelProviderState[],
  failed: ProviderFailure,
  requirements: ModelTaskRequirements = {},
  alreadyExcluded: readonly ModelProviderId[] = [],
): ProviderDecision {
  if (!isProviderFailureFallbackEligible(failed)) {
    return { selected: null, orderedCandidates: [], skipped: [], reason: "failure_is_not_fallback_eligible" };
  }
  return selectModelProviders(providers, requirements, [...alreadyExcluded, failed.provider]);
}
