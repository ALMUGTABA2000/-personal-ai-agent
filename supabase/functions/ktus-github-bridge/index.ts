import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://almugtaba2000.github.io";
const OWNER_HISTORY_CUTOFF = "2026-11-29T00:00:00.000Z";
const REPOSITORY = "KTUS-Business-Management-Technology/KTUS";
const GITHUB_API = "https://api.github.com";
const MAX_FILE_BYTES = 32 * 1024;

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

export function normalizeFilePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim().replace(/^\/+/, "");
  if (!path || path.length > 240 || path.includes("\\") || path.includes("\0")) return null;
  const segments = path.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  if (/(^|\/)(\.env(?:\.|$)|\.npmrc|\.pypirc|id_rsa|id_ed25519)(\/|$)/i.test(path)) return null;
  if (/(secret|credential|private[-_]?key|access[-_]?token|\.pem$|\.p12$)/i.test(path)) return null;
  return path;
}

async function githubGet(path: string, token: string): Promise<any> {
  const response = await fetch(GITHUB_API + path, {
    method: "GET",
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Personal-AI-Agent-KTUS-Bridge",
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    const status = response.status;
    await response.body?.cancel().catch(() => {});
    if (status === 401) throw new Error("GITHUB_TOKEN_INVALID_OR_EXPIRED");
    if (status === 403) throw new Error("GITHUB_ACCESS_FORBIDDEN_OR_RATE_LIMITED");
    if (status === 404) throw new Error("GITHUB_REPOSITORY_OR_FILE_NOT_FOUND_OR_NOT_AUTHORIZED");
    throw new Error("GITHUB_API_HTTP_" + status);
  }
  return await response.json();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);

  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!jwt) return json({ error: "UNAUTHENTICATED" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const publicKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl || !publicKey) return json({ error: "SUPABASE_AUTH_CONFIG_MISSING" }, 500);

  const supabase = createClient(supabaseUrl, publicKey, {
    global: { headers: { Authorization: "Bearer " + jwt } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser(jwt);
  if (authError || !authData.user) return json({ error: "UNAUTHENTICATED" }, 401);

  // Only the pre-existing owner account that had agent history before this bridge
  // was introduced may access the connected private KTUS repository.
  const { data: priorRuns, error: historyError } = await supabase
    .from("agent_runs")
    .select("id")
    .eq("owner_id", authData.user.id)
    .lt("created_at", OWNER_HISTORY_CUTOFF)
    .limit(1);
  if (historyError || !priorRuns?.length) return json({ error: "OWNER_NOT_ALLOWED" }, 403);

  const token = Deno.env.get("KTUS_GITHUB_TOKEN") || "";
  if (!token) return json({ error: "GITHUB_SECRET_NOT_CONFIGURED" }, 503);

  let body: { action?: unknown; path?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "REQUEST_TOO_LARGE" }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";
  try {
    if (action === "status") {
      const repo = await githubGet("/repos/" + REPOSITORY, token);
      const main = await githubGet("/repos/" + REPOSITORY + "/git/ref/heads/main", token);
      return json({
        ok: true,
        action,
        repository: {
          full_name: repo.full_name,
          private: repo.private,
          default_branch: repo.default_branch,
          html_url: repo.html_url,
          updated_at: repo.updated_at,
        },
        main: { sha: main.object?.sha, type: main.object?.type },
        capabilities: { read_repository: true, write_repository: false, create_pull_request: false, merge: false, deploy: false },
      });
    }

    if (action === "branches") {
      const branches = await githubGet("/repos/" + REPOSITORY + "/branches?per_page=100", token);
      return json({
        ok: true,
        action,
        branches: Array.isArray(branches)
          ? branches.map((branch: any) => ({ name: branch.name, protected: Boolean(branch.protected), sha: branch.commit?.sha }))
          : [],
      });
    }

    if (action === "read_file") {
      const path = normalizeFilePath(body.path);
      if (!path) return json({ error: "FILE_PATH_NOT_ALLOWED" }, 400);
      const file = await githubGet(
        "/repos/" + REPOSITORY + "/contents/" + path.split("/").map(encodeURIComponent).join("/") + "?ref=main",
        token,
      );
      if (file.type !== "file" || typeof file.content !== "string" || file.size > MAX_FILE_BYTES) {
        return json({ error: "FILE_NOT_TEXT_OR_TOO_LARGE" }, 413);
      }
      const bytes = Uint8Array.from(atob(file.content.replace(/\s/g, "")), (char) => char.charCodeAt(0));
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return json({ ok: true, action, path, size: file.size, sha: file.sha, content });
    }

    return json({ error: "ACTION_NOT_ALLOWED", allowed_actions: ["status", "branches", "read_file"] }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "GITHUB_BRIDGE_FAILED";
    console.error("ktus-github-bridge failed", { action, error: message.slice(0, 160) });
    return json({ error: message.slice(0, 180) }, 502);
  }
});
