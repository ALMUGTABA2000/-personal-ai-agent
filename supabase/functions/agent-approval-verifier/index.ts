import { withSupabase } from "npm:@supabase/server";
import { createExactActionHash, type ExactActionInput } from "../_shared/action-hash.ts";
import { validateStoredActionApproval } from "../_shared/approval-service.ts";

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

  // withSupabase verifies the user's JWT. Derive the owner only from verified
  // JWT claims; never accept an owner ID supplied separately by the caller.
  const ownerId = typeof ctx.jwtClaims?.sub === "string" ? ctx.jwtClaims.sub : "";
  if (!ownerId) return json({ error: "UNAUTHENTICATED" }, 401);

  let body: { approvalId?: unknown; action?: unknown };
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 24_576) {
      return json({ error: "REQUEST_TOO_LARGE" }, 413);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const approvalId = typeof body.approvalId === "string" ? body.approvalId.trim() : "";
  const action = body.action as ExactActionInput | undefined;
  if (!approvalId || !action || typeof action !== "object" || Array.isArray(action)) {
    return json({ error: "APPROVAL_CONTEXT_INVALID" }, 400);
  }
  if (action.ownerId !== ownerId) return json({ error: "OWNER_MISMATCH" }, 403);

  let expectedActionHash: string;
  try {
    expectedActionHash = await createExactActionHash(action);
  } catch {
    return json({ error: "ACTION_SPEC_INVALID" }, 400);
  }

  const decision = await validateStoredActionApproval(ctx.supabaseAdmin, {
    approvalId,
    expectedOwnerId: ownerId,
    expectedActionHash,
  });

  return json({
    allowed: decision.allowed,
    reason: decision.reason,
    actionHash: expectedActionHash,
  }, decision.allowed ? 200 : 403);
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    const origin = req.headers.get("Origin");
    if (origin && origin !== allowedOrigin) return new Response(null, { status: 403 });
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  return await authenticatedHandler(req);
});
