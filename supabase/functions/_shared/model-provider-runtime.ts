import { isProviderFailureFallbackEligible, selectModelProviders, type ModelProviderId, type ModelProviderState } from "./model-provider-router.ts";
import { generateWithProvider, ModelAdapterError, type RuntimeModelConfig } from "./model-provider-adapters.ts";

export type ProviderEnvironment = (name: string) => string;
export type ProviderAttempt = { provider: ModelProviderId; model: string; text: string };

/** Conservative heuristic; explicit server policy is still required to send flagged content to cloud providers. */
export function isLikelySensitiveContent(value: string): boolean {
  return /(?:password|passcode|one[- ]time|\\botp\\b|api[\\s_-]?key|secret|access token|private key|credit card|\\bcvv\\b|bank account|\\biban\\b|passport|national id|medical record)/i.test(value) ||
    /(?:كلمة\\s*المرور|رمز\\s*التحقق|كود\\s*التحقق|مفتاح\\s*(?:سري|api)|رقم\\s*(?:البطاقة|الحساب|الهوية)|جواز\\s*السفر|بيانات\\s*صحية|كشف\\s*طبي)/u.test(value) ||
    /\\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}\\b/i.test(value) ||
    /(?:\\+?\\d[\\d\\s()-]{8,}\\d)/.test(value);
}

function hostOf(value: string): string {
  try { return new URL(value).hostname.toLowerCase(); } catch { return ""; }
}

/** Loads only server-side environment values. Never return or log credential values. */
export function loadProviderConfigs(env: ProviderEnvironment): RuntimeModelConfig[] {
  const configs: RuntimeModelConfig[] = [];
  const legacyUrl = env("LLM_BASE_URL");
  const legacyHost = hostOf(legacyUrl);
  const legacyKey = env("LLM_API_KEY");
  const legacyModel = env("LLM_MODEL");

  const geminiKey = env("GEMINI_API_KEY") || (legacyHost === "generativelanguage.googleapis.com" ? legacyKey : "");
  const geminiModel = env("GEMINI_MODEL") || (legacyHost === "generativelanguage.googleapis.com" ? legacyModel : "gemini-2.5-flash");
  if (geminiKey && geminiModel) configs.push({ provider: "gemini", endpoint: "https://generativelanguage.googleapis.com", model: geminiModel, apiKey: geminiKey, allowedHosts: ["generativelanguage.googleapis.com"] });

  const groqKey = env("GROQ_API_KEY") || (legacyHost === "api.groq.com" ? legacyKey : "");
  const groqModel = env("GROQ_MODEL") || (legacyHost === "api.groq.com" ? legacyModel : "openai/gpt-oss-120b");
  if (groqKey && groqModel) configs.push({ provider: "groq", endpoint: "https://api.groq.com/openai/v1", model: groqModel, apiKey: groqKey, allowedHosts: ["api.groq.com"] });

  const routerKey = env("OPENROUTER_API_KEY") || (legacyHost === "openrouter.ai" ? legacyKey : "");
  const routerModel = env("OPENROUTER_MODEL");
  if (routerKey && routerModel) configs.push({ provider: "openrouter", endpoint: "https://openrouter.ai/api/v1", model: routerModel, apiKey: routerKey, allowedHosts: ["openrouter.ai"] });

  const ollamaUrl = env("OLLAMA_BASE_URL");
  const ollamaModel = env("OLLAMA_MODEL");
  const ollamaHost = hostOf(ollamaUrl);
  const allowedOllamaHosts = env("OLLAMA_ALLOWED_HOSTS").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const localHosts = ["localhost", "127.0.0.1", "[::1]"];
  if (ollamaUrl && ollamaModel && (allowedOllamaHosts.includes(ollamaHost) || (localHosts.includes(ollamaHost) && !allowedOllamaHosts.length))) {
    configs.push({ provider: "ollama", endpoint: ollamaUrl, model: ollamaModel, apiKey: env("OLLAMA_API_KEY") || undefined, allowedHosts: allowedOllamaHosts.length ? allowedOllamaHosts : localHosts });
  }
  return configs;
}

export async function generateWithFallback(
  configs: readonly RuntimeModelConfig[],
  input: { system: string; user: string; json?: boolean; sensitiveData?: boolean; allowCloudForSensitiveData?: boolean },
  fetcher: typeof fetch = fetch,
): Promise<ProviderAttempt> {
  const states: ModelProviderState[] = configs.map(c => ({
    id: c.provider, enabled: true, credentialAvailable: c.provider === "ollama" || !!c.apiKey,
    endpointConfigured: !!c.endpoint, modelConfigured: !!c.model, healthy: true,
    supportsJson: true, supportsTools: false, supportsVision: false, local: c.provider === "ollama",
  }));
  const decision = selectModelProviders(states, {
    json: !!input.json, sensitiveData: !!input.sensitiveData,
    allowCloudForSensitiveData: !!input.allowCloudForSensitiveData,
  });
  if (!decision.orderedCandidates.length) throw new ModelAdapterError("NO_ELIGIBLE_MODEL_PROVIDER", "configuration");
  const byId = new Map(configs.map(c => [c.provider, c]));
  let lastTransient: ModelAdapterError | null = null;
  for (const provider of decision.orderedCandidates) {
    const config = byId.get(provider);
    if (!config) continue;
    try {
      const result = await generateWithProvider(config, input, fetcher);
      return { ...result, provider };
    } catch (error) {
      if (!(error instanceof ModelAdapterError)) throw new ModelAdapterError("MODEL_ADAPTER_FAILURE", "network");
      const eligible = isProviderFailureFallbackEligible({
        provider, kind: error.kind === "http" ? "http" : error.kind === "timeout" ? "timeout" : "network",
        ...(error.status ? { status: error.status } : {}),
      });
      if (!eligible) throw error;
      lastTransient = error;
    }
  }
  throw lastTransient ?? new ModelAdapterError("MODEL_PROVIDER_EXHAUSTED", "network");
}
