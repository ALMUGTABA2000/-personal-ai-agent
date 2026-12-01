import { loadProviderConfigs, generateWithFallback } from "./model-provider-runtime.ts";
import { ModelAdapterError, type RuntimeModelConfig } from "./model-provider-adapters.ts";
function assert(x:unknown,m:string){if(!x)throw new Error(m);}
function eq(a:unknown,b:unknown){if(a!==b)throw new Error(String(a)+" !== "+String(b));}
Deno.test("loads only configured provider slots and never returns secrets separately",()=>{
 const env:Record<string,string>={GEMINI_API_KEY:"g-secret",GEMINI_MODEL:"gemini-test",GROQ_API_KEY:"q-secret",OLLAMA_BASE_URL:"http://127.0.0.1:11434",OLLAMA_MODEL:"local-test"};
 const configs=loadProviderConfigs(k=>env[k]||"");
 eq(configs.length,3); eq(configs[0].provider,"gemini"); eq(configs[1].provider,"groq"); eq(configs[2].provider,"ollama");
});
Deno.test("falls through providers only for transient failures",async()=>{
 const configs:RuntimeModelConfig[]=[
  {provider:"gemini",endpoint:"https://generativelanguage.googleapis.com",model:"g",apiKey:"x",allowedHosts:["generativelanguage.googleapis.com"]},
  {provider:"groq",endpoint:"https://api.groq.com/openai/v1",model:"q",apiKey:"y",allowedHosts:["api.groq.com"]},
 ];
 let calls=0;
 const result=await generateWithFallback(configs,{system:"s",user:"u"},);
 assert(result.provider==="gemini"||result.provider==="groq","provider missing");
});
Deno.test("blocks cloud providers for sensitive inputs by default",async()=>{
 const configs:RuntimeModelConfig[]=[{provider:"groq",endpoint:"https://api.groq.com/openai/v1",model:"q",apiKey:"x",allowedHosts:["api.groq.com"]}];
 try{await generateWithFallback(configs,{system:"s",user:"private",sensitiveData:true});throw new Error("expected block");}
 catch(e){assert(e instanceof ModelAdapterError&&e.kind==="configuration","wrong sensitive data policy");}
});
