import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { generateAndPersistProject, type GenerateAndPersistResult } from "../../../runtime/project-generator/generate-and-persist.ts";
import { createSupabaseArtifactPorts } from "../../../runtime/project-generator/supabase-adapter.ts";
import type { ProjectSpec } from "../../../runtime/project-generator/project-generator.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://almugtaba2000.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    const origin = request.headers.get("Origin");
    if (origin && origin !== "https://almugtaba2000.github.io") return new Response(null, { status: 403 });
    return new Response("ok", { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return json({ error: "content_type_must_be_json" }, 415);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);
  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) return json({ error: "unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !publicKey) return json({ error: "server_configuration_missing" }, 503);

  try {
    const raw = await request.text();
    if (raw.length > 20000) return json({ error: "request_too_large" }, 413);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
    const body = parsed as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "invalid_request" }, 400);
    const projectId = typeof body.project_id === "string" ? body.project_id : "";
    if (!UUID.test(projectId)) return json({ error: "invalid_project_id" }, 400);
    if (!body.spec || typeof body.spec !== "object" || Array.isArray(body.spec)) {
      return json({ error: "invalid_project_spec" }, 400);
    }

    const client = createClient(supabaseUrl, publicKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: authData, error: authError } = await client.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "unauthorized" }, 401);

    const { data: project, error: projectError } = await client
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("owner_id", authData.user.id)
      .maybeSingle();
    if (projectError) return json({ error: "project_lookup_failed" }, 503);
    if (!project) return json({ error: "project_not_found_or_not_owned" }, 404);

    const spec = body.spec as ProjectSpec;
    const ports = createSupabaseArtifactPorts(
      client as unknown as Parameters<typeof createSupabaseArtifactPorts>[0],
      "project-artifacts",
      token,
    );
    const result: GenerateAndPersistResult = await generateAndPersistProject(
      authData.user.id,
      projectId,
      spec,
      ports,
    );
    return json({
      ok: true,
      manifest: result.manifest,
      version: result.persistence.version,
      artifact_count: result.persistence.artifactCount,
      total_bytes: result.persistence.totalBytes,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "PROJECT_GENERATION_FAILED";
    if (message.startsWith("PROJECT_SPEC_REJECTED:") || message.startsWith("INVALID_") || message.includes("TOO_LARGE")) {
      return json({ error: message.slice(0, 240) }, 400);
    }
    if (message === "AUTHENTICATION_REQUIRED" || message === "ARTIFACT_OWNER_MISMATCH") {
      return json({ error: "unauthorized" }, 401);
    }
    console.error("project-generator failed", message.slice(0, 300));
    return json({ error: "project_generation_failed" }, 500);
  }
});
