import { createClient } from "npm:@supabase/supabase-js@2";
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return json({ error: "UNAUTHENTICATED" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const publicKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !publicKey || !serviceRoleKey) {
    return json({ error: "APPROVAL_VERIFIER_SERVER_CONFIG_MISSING" }, 503);
  }

  const userClient = createClient(supabaseUrl, publicKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "UNAUTHENTICATED" }, 401);

  let body: { approvalId?: unknown; action?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const approvalId = typeof body.approvalId === "string" ? body.approvalId.trim() : "";
  const action = body.action as ExactActionInput | undefined;
  if (!approvalId || !action || typeof action !== "object" || Array.isArray(action)) {
    return json({ error: "APPROVAL_CONTEXT_INVALID" }, 400);
  }
  if (action.ownerId !== userData.user.id) return json({ error: "OWNER_MISMATCH" }, 403);

  let expectedActionHash: string;
  try {
    expectedActionHash = await createExactActionHash(action);
  } catch {
    return json({ error: "ACTION_SPEC_INVALID" }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const decision = await validateStoredActionApproval(adminClient, {
    approvalId,
    expectedOwnerId: userData.user.id,
    expectedActionHash,
  });

  return json({
    allowed: decision.allowed,
    reason: decision.reason,
    actionHash: expectedActionHash,
  }, decision.allowed ? 200 : 403);
});
