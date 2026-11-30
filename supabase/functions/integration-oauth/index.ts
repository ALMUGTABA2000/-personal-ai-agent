import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const APP_URL = Deno.env.get("INTEGRATION_OAUTH_APP_URL") ?? "https://almugtaba2000.github.io/-personal-ai-agent/";
const REDIRECT_URI = Deno.env.get("INTEGRATION_OAUTH_REDIRECT_URI") ?? SUPABASE_URL + "/functions/v1/integration-oauth";
const ALLOWED_ORIGIN = "https://almugtaba2000.github.io";

const providers = {
  google: {
    clientId: Deno.env.get("GOOGLE_OAUTH_CLIENT_ID") ?? "",
    clientSecret: Deno.env.get("GOOGLE_OAUTH_CLIENT_SECRET") ?? "",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    userInfoUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scopes: ["openid", "email", "profile"],
  },
  microsoft: {
    clientId: Deno.env.get("MICROSOFT_OAUTH_CLIENT_ID") ?? "",
    clientSecret: Deno.env.get("MICROSOFT_OAUTH_CLIENT_SECRET") ?? "",
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    userInfoUrl: "https://graph.microsoft.com/oidc/userinfo",
    scopes: ["openid", "profile", "email", "offline_access"],
  },
} as const;

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
};

const admin = () => createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function randomBytes(length: number) {
  return crypto.getRandomValues(new Uint8Array(length));
}

function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function encryptTokens(tokens: Record<string, unknown>) {
  const encodedKey = Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY") ?? "";
  if (!encodedKey) throw new Error("TOKEN_ENCRYPTION_NOT_CONFIGURED");
  let raw: Uint8Array;
  try {
    raw = Uint8Array.from(atob(encodedKey), c => c.charCodeAt(0));
  } catch {
    throw new Error("TOKEN_ENCRYPTION_KEY_INVALID");
  }
  if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY_INVALID");
  const iv = randomBytes(12);
  const keyBuffer = new ArrayBuffer(raw.length);
  new Uint8Array(keyBuffer).set(raw);
  const key = await crypto.subtle.importKey("raw", keyBuffer, { name: "AES-GCM" }, false, ["encrypt"]);
  const plaintext = new TextEncoder().encode(JSON.stringify(tokens));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext));
  return { ciphertext: base64url(ciphertext), iv: base64url(iv) };
}

function redirectResult(provider: string, status: string) {
  const url = new URL(APP_URL);
  url.searchParams.set("integration", provider);
  url.searchParams.set("integration_status", status);
  return Response.redirect(url.toString(), 303);
}

async function startOAuth(req: Request) {
  const authHeader = req.headers.get("Authorization") ?? "";
  const jwt = authHeader.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  if (!jwt || !SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) return json({ error: "AUTH_REQUIRED" }, 401);
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser(jwt);
  if (userError || !userData.user) return json({ error: "INVALID_SESSION" }, 401);

  const body = await req.json().catch(() => ({}));
  const rawProvider = body?.provider;
  if (rawProvider !== "google" && rawProvider !== "microsoft") return json({ error: "UNSUPPORTED_PROVIDER" }, 400);
  const providerName: "google" | "microsoft" = rawProvider;
  const provider = providers[providerName];
  if (!provider.clientId || !provider.clientSecret || !Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY")) {
    return json({ error: "OAUTH_PROVIDER_NOT_CONFIGURED", provider: providerName, message: "يحتاج هذا المزود إلى Client ID وClient Secret ومفتاح تشفير على الخادم." }, 503);
  }
  if (!REDIRECT_URI.startsWith(SUPABASE_URL + "/functions/v1/")) return json({ error: "INVALID_REDIRECT_URI" }, 500);

  const verifier = base64url(randomBytes(48));
  const challenge = base64url(await sha256(verifier));
  const state = base64url(randomBytes(32));
  const stateHash = hex(await sha256(state));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const db = admin();
  const { error: insertError } = await db.from("integration_oauth_states").insert({
    state_hash: stateHash,
    owner_id: userData.user.id,
    provider: providerName,
    code_verifier: verifier,
    redirect_uri: REDIRECT_URI,
    expires_at: expiresAt,
  });
  if (insertError) {
    console.error("oauth state insert failed", insertError.message);
    return json({ error: "OAUTH_STATE_CREATE_FAILED" }, 500);
  }

  const authorize = new URL(provider.authorizeUrl);
  authorize.searchParams.set("client_id", provider.clientId);
  authorize.searchParams.set("redirect_uri", REDIRECT_URI);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", provider.scopes.join(" "));
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");
  if (providerName === "google") {
    authorize.searchParams.set("access_type", "offline");
    authorize.searchParams.set("prompt", "consent");
  }
  return json({ authorization_url: authorize.toString(), expires_in: 600 });
}

async function handleCallback(url: URL) {
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (url.searchParams.has("error")) return redirectResult("oauth", "denied");
  if (!state || !code || !SERVICE_KEY) return redirectResult("oauth", "invalid_callback");

  const stateHash = hex(await sha256(state));
  const db = admin();
  const { data: oauthState, error: stateError } = await db
    .from("integration_oauth_states")
    .update({ consumed_at: new Date().toISOString() })
    .eq("state_hash", stateHash)
    .is("consumed_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("owner_id,provider,code_verifier,redirect_uri")
    .maybeSingle();
  if (stateError || !oauthState) return redirectResult("oauth", "expired_or_replayed");

  const rawProviderName = oauthState.provider;
  if (rawProviderName !== "google" && rawProviderName !== "microsoft") return redirectResult("oauth", "invalid_state");
  const providerName: "google" | "microsoft" = rawProviderName;
  const provider = providers[providerName];
  const encryptionKey = Deno.env.get("INTEGRATION_TOKEN_ENCRYPTION_KEY") ?? "";
  if (!provider?.clientId || !provider.clientSecret || !encryptionKey) {
    return redirectResult(providerName, "server_not_configured");
  }

  const tokenResponse = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: oauthState.redirect_uri,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
      code_verifier: oauthState.code_verifier,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!tokenResponse.ok) {
    console.error("oauth token exchange failed", providerName, tokenResponse.status);
    return redirectResult(providerName, "token_exchange_failed");
  }
  const tokens = await tokenResponse.json();
  if (typeof tokens.access_token !== "string" || !tokens.access_token) return redirectResult(providerName, "invalid_token_response");

  const profileResponse = await fetch(provider.userInfoUrl, {
    headers: { Authorization: "Bearer " + tokens.access_token, Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!profileResponse.ok) {
    console.error("oauth userinfo failed", providerName, profileResponse.status);
    return redirectResult(providerName, "profile_lookup_failed");
  }
  const profile = await profileResponse.json();
  const externalId = typeof profile.sub === "string" ? profile.sub : "";
  if (!externalId) return redirectResult(providerName, "profile_missing_subject");

  const encrypted = await encryptTokens({
    access_token: tokens.access_token,
    refresh_token: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
    token_type: tokens.token_type ?? "Bearer",
    scope: tokens.scope ?? provider.scopes.join(" "),
    expires_at: typeof tokens.expires_in === "number" ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null,
    id_token: typeof tokens.id_token === "string" ? tokens.id_token : null,
  });
  const displayName = typeof profile.name === "string" ? profile.name.slice(0, 180) : (typeof profile.email === "string" ? profile.email.slice(0, 180) : providerName);
  const grantedScopes = typeof tokens.scope === "string" ? tokens.scope.split(/\s+/).filter(Boolean) : [...provider.scopes];
  const { data: integration, error: integrationError } = await db.from("integrations").upsert({
    owner_id: oauthState.owner_id,
    provider: providerName,
    external_account_id: externalId,
    display_name: displayName,
    status: "pending",
    granted_scopes: grantedScopes,
    metadata: { account_email: typeof profile.email === "string" ? profile.email.slice(0, 254) : null, account_name: displayName, connected_at: new Date().toISOString() },
  }, { onConflict: "owner_id,provider,external_account_id" }).select("id").single();
  if (integrationError || !integration) {
    console.error("oauth integration upsert failed", integrationError?.message);
    return redirectResult(providerName, "database_write_failed");
  }

  const expiresAt = typeof tokens.expires_in === "number" ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : null;
  const { data: credential, error: credentialError } = await db.from("integration_credentials").upsert({
    owner_id: oauthState.owner_id,
    integration_id: integration.id,
    ciphertext: encrypted.ciphertext,
    iv: encrypted.iv,
    key_version: 1,
    expires_at: expiresAt,
    refresh_token_present: typeof tokens.refresh_token === "string" && tokens.refresh_token.length > 0,
    updated_at: new Date().toISOString(),
  }, { onConflict: "integration_id" }).select("id").single();
  if (credentialError || !credential) {
    await db.from("integrations").update({ status: "error" }).eq("id", integration.id);
    console.error("oauth credential save failed", credentialError?.message);
    return redirectResult(providerName, "secure_storage_failed");
  }

  const { error: finalUpdateError } = await db.from("integrations").update({
    status: "connected",
    secret_reference: "integration_credentials:" + credential.id,
    updated_at: new Date().toISOString(),
  }).eq("id", integration.id);
  if (finalUpdateError) {
    console.error("oauth final status update failed", finalUpdateError.message);
    return redirectResult(providerName, "finalization_failed");
  }
  return redirectResult(providerName, "connected");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "POST") {
    try {
      const body = await req.clone().json().catch(() => ({}));
      if (body?.action !== "start") return json({ error: "INVALID_ACTION" }, 400);
      return await startOAuth(req);
    } catch (error) {
      console.error("oauth start failed", error instanceof Error ? error.message : "unknown");
      return json({ error: "OAUTH_START_FAILED" }, 500);
    }
  }
  if (req.method === "GET") {
    try {
      return await handleCallback(new URL(req.url));
    } catch (error) {
      console.error("oauth callback failed", error instanceof Error ? error.message : "unknown");
      return redirectResult("oauth", "callback_failed");
    }
  }
  return json({ error: "METHOD_NOT_ALLOWED" }, 405);
});
