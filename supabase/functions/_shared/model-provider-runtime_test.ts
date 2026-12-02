import { loadProviderConfigs, generateWithFallback, isLikelySensitiveContent } from "./model-provider-runtime.ts";
import { ModelAdapterError, type RuntimeModelConfig } from "./model-provider-adapters.ts";
function assert(x:unknown,m:string){if(!x)throw new Error(m);}
function eq(a:unknown,b:unknown){if(a!==b)throw new Error(String(a)+" !== "+String(b));}
function asAdapter(e:unknown):ModelAdapterError{if(e instanceof ModelAdapterError)return e;throw new Error("Expected ModelAdapterError");}
const configs:RuntimeModelConfig[]=[
 {provider:"gemini",endpoint:"https://generativelanguage.googleapis.com",model:"g",apiKey:"x",allowedHosts:["generativelanguage.googleapis.com"]},
 {provider:"groq",endpoint:"https://api.groq.com/openai/v1",model:"q",apiKey:"y",allowedHosts:["api.groq.com"]},
];
Deno.test("loads configured providers from server environment only",()=>{
 const env:Record<string,string>={GEMINI_API_KEY:"g-secret",GEMINI_MODEL:"gemini-test",GROQ_API_KEY:"q-secret",OLLAMA_BASE_URL:"http://127.0.0.1:11434",OLLAMA_MODEL:"local-test"};
 const loaded=loadProviderConfigs(k=>env[k]||"");
 eq(loaded.length,3);eq(loaded[0].provider,"gemini");eq(loaded[1].provider,"groq");eq(loaded[2].provider,"ollama");
});
Deno.test("falls back to the next provider only after transient HTTP failures",async()=>{
 let calls=0;
 const result=await generateWithFallback(configs,{system:"s",user:"u"},async(_url,init)=>{
  calls++;
  if(calls===1)return new Response("busy",{status:503});
  return new Response(JSON.stringify({choices:[{message:{content:"from groq"}}]}));
 });
 eq(calls,2);eq(result.provider,"groq");eq(result.text,"from groq");
});
Deno.test("does not fall back after credential or billing failures",async()=>{
 let calls=0;
 try{await generateWithFallback(configs,{system:"s",user:"u"},async()=>{calls++;return new Response("denied",{status:401});});}
 catch(e){assert(e instanceof ModelAdapterError&&e.status===401,"wrong auth failure");}
 eq(calls,1);
});
Deno.test("blocks cloud providers for sensitive inputs by default",async()=>{
 let calls=0;
 try{await generateWithFallback(configs,{system:"s",user:"private",sensitiveData:true},async()=>{calls++;return new Response("{}");});}
 catch(e){eq(asAdapter(e).kind,"configuration");}
 eq(calls,0);
});
Deno.test("requires authentication for remote Ollama endpoints",async()=>{
 const remote:RuntimeModelConfig={provider:"ollama",endpoint:"https://ollama.example",model:"local",allowedHosts:["ollama.example"]};
 try{await generateWithFallback([remote],{system:"s",user:"u"},async()=>new Response("{}"));throw new Error("expected rejection");}
 catch(e){eq(asAdapter(e).kind,"configuration");}
});

Deno.test("flags likely credentials, financial identifiers, and Arabic personal data", () => {
  assert(isLikelySensitiveContent("my API key is abc"), "API key not detected");
  assert(isLikelySensitiveContent("كلمة المرور 12345"), "Arabic password not detected");
  assert(isLikelySensitiveContent("account number 123456789012"), "account number not detected");
  assert(!isLikelySensitiveContent("Please summarize this public article"), "ordinary text falsely flagged");
});
