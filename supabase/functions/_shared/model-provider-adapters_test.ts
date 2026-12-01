import { generateWithProvider, ModelAdapterError, type RuntimeModelConfig } from "./model-provider-adapters.ts";
function ok(x: unknown) { return new Response(JSON.stringify(x)); }
function assert(x: unknown, m: string) { if (!x) throw new Error(m); }
function eq(a: unknown, b: unknown) { if (a !== b) throw new Error(String(a) + " !== " + String(b)); }
function asAdapter(e: unknown): ModelAdapterError {
  if (e instanceof ModelAdapterError) return e;
  throw new Error("Expected ModelAdapterError");
}
const cfg = (p: RuntimeModelConfig["provider"]): RuntimeModelConfig => ({
  provider: p, model: "test-model",
  endpoint: p === "gemini" ? "https://generativelanguage.googleapis.com" : p === "groq" ? "https://api.groq.com/openai/v1" : p === "openrouter" ? "https://openrouter.ai/api/v1" : "http://127.0.0.1:11434",
  apiKey: p === "ollama" ? undefined : "secret",
  allowedHosts: [p === "gemini" ? "generativelanguage.googleapis.com" : p === "groq" ? "api.groq.com" : p === "openrouter" ? "openrouter.ai" : "127.0.0.1"],
});
const fixture = (p: RuntimeModelConfig["provider"]) => p === "gemini"
  ? { candidates: [{ content: { parts: [{ text: "answer" }] } }] }
  : p === "ollama" ? { message: { content: "answer" } } : { choices: [{ message: { content: "answer" } }] };

Deno.test("adapts Gemini, Groq, OpenRouter and Ollama response formats", async () => {
  for (const p of ["gemini", "groq", "openrouter", "ollama"] as const) {
    const result = await generateWithProvider(cfg(p), { system: "sys", user: "hi" }, async () => ok(fixture(p)));
    eq(result.provider, p); eq(result.text, "answer");
  }
});
Deno.test("uses provider-specific routes and authentication headers", async () => {
  const cases = [
    ["gemini", "/v1beta/models/test-model:generateContent", "x-goog-api-key"],
    ["groq", "/chat/completions", "Authorization"],
    ["openrouter", "/chat/completions", "Authorization"],
    ["ollama", "/api/chat", "Content-Type"],
  ] as const;
  for (const [p, path, header] of cases) {
    let url = ""; let headers = new Headers();
    await generateWithProvider(cfg(p), { system: "s", user: "u" }, async (input, init) => {
      url = String(input); headers = new Headers(init?.headers); return ok(fixture(p));
    });
    assert(url.endsWith(path), "wrong route " + p); assert(headers.has(header), "missing header " + p);
  }
});
Deno.test("blocks non-allowlisted and insecure cloud endpoints before network", async () => {
  const cases = [
    { ...cfg("groq"), endpoint: "https://evil.example" },
    { ...cfg("groq"), endpoint: "http://api.groq.com/openai/v1" },
  ];
  for (const c of cases) {
    let called = false;
    try { await generateWithProvider(c, { system: "", user: "x" }, async () => { called = true; return ok({}); }); }
    catch (e) { eq(asAdapter(e).kind, "configuration"); }
    eq(called, false);
  }
});
Deno.test("returns typed HTTP errors without leaking response bodies", async () => {
  for (const status of [401, 429]) {
    try { await generateWithProvider(cfg("groq"), { system: "", user: "x" }, async () => new Response("private provider detail", { status })); }
    catch (e) { const err = asAdapter(e); eq(err.kind, "http"); eq(err.status, status); assert(!err.message.includes("private"), "leaked body"); continue; }
    throw new Error("expected HTTP failure");
  }
});
Deno.test("rejects invalid JSON, missing content and oversized responses", async () => {
  const responses = [new Response("bad-json"), ok({ choices: [] }), new Response("x".repeat(2048), { headers: { "content-length": "2048" } })];
  for (const response of responses) {
    try { await generateWithProvider({ ...cfg("groq"), maxResponseBytes: 1024 }, { system: "", user: "x" }, async () => response); }
    catch (e) { eq(asAdapter(e).kind, "invalid_response"); continue; }
    throw new Error("expected invalid response");
  }
});
Deno.test("normalizes timeout and network failures", async () => {
  const failures = [new DOMException("hidden", "TimeoutError"), new Error("private network detail")];
  for (const failure of failures) {
    try { await generateWithProvider(cfg("groq"), { system: "", user: "x" }, async () => { throw failure; }); }
    catch (e) {
      const err = asAdapter(e);
      assert(err.kind === "timeout" || err.kind === "network", "wrong kind");
      assert(!err.message.includes("private") && !err.message.includes("hidden"), "leaked detail");
      continue;
    }
    throw new Error("expected fetch failure");
  }
});
