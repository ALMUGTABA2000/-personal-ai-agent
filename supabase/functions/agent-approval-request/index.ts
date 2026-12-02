import { withSupabase } from "npm:@supabase/server";
import { createExactActionHash, type ExactActionInput } from "../_shared/action-hash.ts";
import { createStoredActionApproval } from "../_shared/approval-service.ts";

const allowedOrigin = "https://almugtaba2000.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

const authenticatedHandler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);
  const contentLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > 24_576) {
    return json({ error: "REQUEST_TOO_LARGE" }, 413);
  }
  if (!(req.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return json({ error: "CONTENT_TYPE_REQUIRED" }, 415);
  }

  // The Supabase wrapper verifies the user JWT; owner identity is never
  // accepted from request JSON.
  const ownerId = typeof ctx.jwtClaims?.sub === "string" ? ctx.jwtClaims.sub : "";
  if (!ownerId) return json({ error: "UNAUTHENTICATED" }, 401);

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 24_576) {
      return json({ error: "REQUEST_TOO_LARGE" }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const runId = typeof body.runId === "string" ? body.runId.trim() : "";
  const actionType = typeof body.actionType === "string" ? body.actionType.trim() : "";
  const riskLevel = body.riskLevel;
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const payload = body.payload;
  const allowedActions = new Set(["send_email", "send_whatsapp", "github_write"]);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(runId) ||
      !allowedActions.has(actionType) ||
      (riskLevel !== "high" && riskLevel !== "critical") ||
      !description || description.length > 1000 ||
      !payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "APPROVAL_CONTEXT_INVALID" }, 400);
  }

  const { data: run, error: runError } = await ctx.supabase
    .from("agent_runs")
    .select("id")
    .eq("id", runId)
    .eq("owner_id", ownerId)
    .maybeSingle();
  if (runError) return json({ error: "RUN_LOOKUP_FAILED" }, 500);
  if (!run) return json({ error: "RUN_NOT_FOUND" }, 404);

  const action: ExactActionInput = {
    ownerId,
    runId,
    actionType,
    riskLevel,
    description,
    payload: payload as Record<string, unknown>,
  };
  let actionHash: string;
  try {
    actionHash = await createExactActionHash(action);
  } catch {
    return json({ error: "ACTION_SPEC_INVALID" }, 400);
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const existingResult = await ctx.supabaseAdmin
    .from("approvals")
    .select("id,expires_at")
    .eq("owner_id", ownerId)
    .eq("action_hash", actionHash)
    .eq("status", "pending")
    .gt("expires_at", now.toISOString())
    .maybeSingle();
  if (existingResult.error) return json({ error: "APPROVAL_LOOKUP_FAILED" }, 500);
  if (existingResult.data?.id) {
    return json({
      approvalId: existingResult.data.id,
      actionHash,
      status: "pending",
      expiresAt: existingResult.data.expires_at,
      reused: true,
    });
  }

  const created = await createStoredActionApproval(ctx.supabaseAdmin, {
    ...action,
    expiresAt,
  });
  if (!created.ok) return json({ error: "APPROVAL_CREATE_FAILED" }, 500);

  return json({
    approvalId: created.approvalId,
    actionHash: created.actionHash,
    status: "pending",
    expiresAt,
    reused: false,
  }, 201);
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("Origin");
    if (origin && origin !== allowedOrigin) return new Response(null, { status: 403 });
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  return await authenticatedHandler(req);
});
