/** Server-side non-streaming adapters. Caller owns secret loading and fallback policy. */
export type RuntimeProvider = "gemini" | "groq" | "openrouter" | "ollama";
export type RuntimeModelConfig = { provider: RuntimeProvider; endpoint: string; model: string; apiKey?: string; allowedHosts: readonly string[]; timeoutMs?: number; maxResponseBytes?: number };
export type ModelOutput = { provider: RuntimeProvider; model: string; text: string };
export class ModelAdapterError extends Error {
  constructor(message: string, readonly kind: "configuration" | "http" | "network" | "timeout" | "invalid_response", readonly status?: number) { super(message); this.name = "ModelAdapterError"; }
}
function baseUrl(c: RuntimeModelConfig): URL {
  if (!c.endpoint || !c.model || !c.allowedHosts?.length) throw new ModelAdapterError("MODEL_CONFIGURATION_INCOMPLETE","configuration");
  let u: URL; try { u = new URL(c.endpoint); } catch { throw new ModelAdapterError("MODEL_ENDPOINT_INVALID","configuration"); }
  if (u.username || u.password || u.search || u.hash || !c.allowedHosts.some(h => h.toLowerCase() === u.hostname.toLowerCase())) throw new ModelAdapterError("MODEL_ENDPOINT_NOT_ALLOWLISTED","configuration");
  if (c.provider === "ollama") {
    const loopback = ["localhost","127.0.0.1","[::1]"].includes(u.hostname);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) throw new ModelAdapterError("OLLAMA_ENDPOINT_MUST_BE_LOCAL_OR_HTTPS","configuration");
    if (!loopback && !c.apiKey?.trim()) throw new ModelAdapterError("REMOTE_OLLAMA_AUTH_REQUIRED","configuration");
  } else if (u.protocol !== "https:") throw new ModelAdapterError("CLOUD_PROVIDER_REQUIRES_HTTPS","configuration");
  if (c.provider !== "ollama" && !c.apiKey?.trim()) throw new ModelAdapterError("MODEL_CREDENTIAL_MISSING","configuration");
  return u;
}
function urlFor(base: URL, path: string) { return new URL(base.pathname.replace(/\/+$/,"") + "/" + path.replace(/^\/+/, ""), base.origin).toString(); }
function request(c: RuntimeModelConfig, base: URL, system: string, user: string, json: boolean): { url: string; headers: Record<string, string>; body: unknown } {
  const instruction = json ? system + "\nReturn valid JSON only." : system;
  if (c.provider === "gemini") return {
    url: urlFor(base, "v1beta/models/" + encodeURIComponent(c.model) + ":generateContent"),
    headers: { "x-goog-api-key": c.apiKey!, "Content-Type": "application/json" },
    body: { systemInstruction: { parts: [{ text: instruction }] }, contents: [{ role: "user", parts: [{ text: user }] }], ...(json ? { generationConfig: { responseMimeType: "application/json" } } : {}) },
  };
  if (c.provider === "ollama") return {
    url: urlFor(base,"api/chat"), headers: { "Content-Type":"application/json", ...(c.apiKey ? { Authorization:"Bearer "+c.apiKey } : {}) },
    body: { model:c.model, stream:false, messages:[{role:"system",content:instruction},{role:"user",content:user}], ...(json ? {format:"json"} : {}) },
  };
  return {
    url:urlFor(base,"chat/completions"),
    headers:{ Authorization:"Bearer "+c.apiKey, "Content-Type":"application/json", ...(c.provider === "openrouter" ? {"HTTP-Referer":"https://ktus.app","X-Title":"KTUS Personal Agent"} : {}) },
    body:{ model:c.model, stream:false, temperature:0, messages:[{role:"system",content:instruction},{role:"user",content:user}], ...(json ? {response_format:{type:"json_object"}} : {}) },
  };
}
async function boundedText(r: Response, max: number): Promise<string> {
  if (Number(r.headers.get("content-length") || 0) > max) { try { await r.body?.cancel(); } catch {} throw new ModelAdapterError("MODEL_RESPONSE_TOO_LARGE","invalid_response"); }
  if (!r.body) return "";
  const reader=r.body.getReader(), chunks:Uint8Array[]=[]; let size=0;
  try { while(true) { const {done,value}=await reader.read(); if(done) break; size+=value.byteLength; if(size>max) { try { await reader.cancel(); } catch {} throw new ModelAdapterError("MODEL_RESPONSE_TOO_LARGE","invalid_response"); } chunks.push(value); } }
  finally { reader.releaseLock(); }
  const all=new Uint8Array(size); let at=0; for(const chunk of chunks){all.set(chunk,at);at+=chunk.length;} return new TextDecoder().decode(all);
}
function responseText(provider: RuntimeProvider, p: any): string {
  const s=provider==="gemini" ? p?.candidates?.[0]?.content?.parts?.map((x:any)=>typeof x?.text==="string"?x.text:"").join("") : provider==="ollama" ? p?.message?.content : p?.choices?.[0]?.message?.content;
  if(typeof s!=="string" || !s.trim()) throw new ModelAdapterError("MODEL_RESPONSE_CONTENT_MISSING","invalid_response");
  return s.trim();
}
/** One bounded model generation call; no automatic retry or cross-provider side effects. */
export async function generateWithProvider(c: RuntimeModelConfig, input: {system:string;user:string;json?:boolean}, fetcher: typeof fetch = fetch): Promise<ModelOutput> {
  const req=request(c,baseUrl(c),input.system,input.user,!!input.json);
  let r:Response;
  try { r=await fetcher(req.url,{method:"POST",headers:req.headers,body:JSON.stringify(req.body),signal:AbortSignal.timeout(Math.min(60000,Math.max(1000,c.timeoutMs??20000))),redirect:"error"}); }
  catch(e) { const n=e instanceof Error?e.name:""; throw new ModelAdapterError(n==="TimeoutError"||n==="AbortError"?"MODEL_REQUEST_TIMEOUT":"MODEL_NETWORK_FAILURE",n==="TimeoutError"||n==="AbortError"?"timeout":"network"); }
  if(!r.ok) { try{await r.body?.cancel();}catch{} throw new ModelAdapterError("MODEL_PROVIDER_HTTP_"+r.status,"http",r.status); }
  let p:unknown; try{p=JSON.parse(await boundedText(r,Math.min(4000000,Math.max(1024,c.maxResponseBytes??1000000))));}catch(e){if(e instanceof ModelAdapterError) throw e; throw new ModelAdapterError("MODEL_RESPONSE_INVALID_JSON","invalid_response");}
  return {provider:c.provider,model:c.model,text:responseText(c.provider,p)};
}
