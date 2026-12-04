/**
 * Deterministic multi-stack project scaffold generator.
 * Returns reviewed text artifacts only. No filesystem, network, execution,
 * dependency installation, Supabase mutation, or deployment is performed.
 */
export type ProjectStack = "static-web" | "supabase-fullstack";
export type ProjectSpec = { slug: string; displayName: string; description: string; stack: ProjectStack };
export type GeneratedArtifact = { path: string; content: string; kind: "frontend" | "backend" | "database" | "documentation" | "test" | "configuration" };
export type ProjectGenerationReview = { valid: boolean; blockers: string[]; warnings: string[]; executionEnabled: false; networkEnabled: false; productionMutationEnabled: false };
export type GeneratedProject = { generatorVersion: "0.1.0"; manifest: { slug: string; displayName: string; stack: ProjectStack; artifactCount: number }; files: GeneratedArtifact[]; review: ProjectGenerationReview };

const SLUG = /^[a-z][a-z0-9-]{1,39}$/;
const STACKS = new Set<ProjectStack>(["static-web", "supabase-fullstack"]);

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
function escapeMarkdown(value: string): string {
  return value.replace(/[\x60*_{}\[\]()#+.!|<>]/g, "\\$&").replace(/\r?\n/g, " ");
}
function artifact(path: string, content: string, kind: GeneratedArtifact["kind"]): GeneratedArtifact {
  return { path, content, kind };
}

export function validateProjectSpec(spec: ProjectSpec): ProjectGenerationReview {
  const blockers: string[] = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    return { valid: false, blockers: ["invalid_project_spec"], warnings: [], executionEnabled: false, networkEnabled: false, productionMutationEnabled: false };
  }
  if (typeof spec.slug !== "string" || !SLUG.test(spec.slug)) blockers.push("invalid_project_slug");
  if (typeof spec.displayName !== "string" || spec.displayName.trim().length < 2 || spec.displayName.length > 80 || /[\u0000-\u001f\u007f]/.test(spec.displayName)) blockers.push("invalid_display_name");
  if (typeof spec.description !== "string" || spec.description.trim().length < 8 || spec.description.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(spec.description)) blockers.push("invalid_description");
  if (!STACKS.has(spec.stack)) blockers.push("unsupported_stack");
  return {
    valid: blockers.length === 0, blockers,
    warnings: ["generated_artifacts_are_untrusted_until_reviewed", "no_dependencies_installed_or_code_executed", "no_supabase_project_or_production_data_accessed"],
    executionEnabled: false, networkEnabled: false, productionMutationEnabled: false,
  };
}

function commonFiles(spec: ProjectSpec): GeneratedArtifact[] {
  const title = escapeHtml(spec.displayName);
  const description = escapeHtml(spec.description);
  const mdTitle = escapeMarkdown(spec.displayName);
  const mdDescription = escapeMarkdown(spec.description);
  const html = '<!doctype html>\n<html lang="en">\n<head>\n' +
    '  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '  <meta name="description" content="' + description + '">\n  <title>' + title + '</title>\n' +
    '  <link rel="stylesheet" href="./src/styles.css">\n</head>\n<body>\n  <main class="container">\n' +
    '    <p class="eyebrow">Experimental scaffold</p>\n    <h1>' + title + '</h1>\n    <p>' + description + '</p>\n' +
    '    <form id="demo-form"><label for="demo-title">Create a sample item</label>\n' +
    '      <input id="demo-title" name="title" maxlength="120" required>\n      <button type="submit">Add item</button>\n' +
    '    </form>\n    <p id="feedback" role="status" aria-live="polite"></p>\n    <ul id="items"></ul>\n' +
    '  </main>\n  <script type="module" src="./src/app.js"></script>\n</body>\n</html>\n';
  const css = ':root { color-scheme: light; font-family: system-ui, sans-serif; }\n' +
    '* { box-sizing: border-box; }\nbody { margin: 0; background: #f4f7f8; color: #17212b; }\n' +
    '.container { width: min(680px, calc(100% - 2rem)); margin: 8vh auto; padding: 2rem; background: white; border-radius: 1rem; box-shadow: 0 12px 36px #15202b12; }\n' +
    '.eyebrow { color: #287d70; font-size: .8rem; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; }\n' +
    'form { display: grid; gap: .75rem; margin-top: 2rem; }\ninput, button { font: inherit; padding: .8rem 1rem; border-radius: .5rem; }\n' +
    'input { border: 1px solid #aab8c2; }\nbutton { border: 0; background: #176b5b; color: white; cursor: pointer; }\nli { padding: .4rem 0; }\n';
  const inputJs = 'export function normalizeTitle(value) {\n' +
    '  if (typeof value !== "string") return "";\n' +
    '  return value.trim().replace(/\\s+/g, " ").slice(0, 120);\n}\n';
  const appJs = 'import { normalizeTitle } from "./lib/input.js";\n\n' +
    'const form = document.querySelector("#demo-form");\nconst input = document.querySelector("#demo-title");\n' +
    'const feedback = document.querySelector("#feedback");\nconst list = document.querySelector("#items");\n\n' +
    'form.addEventListener("submit", (event) => {\n  event.preventDefault();\n  const title = normalizeTitle(input.value);\n' +
    '  if (!title) { feedback.textContent = "Enter a title first."; return; }\n  const item = document.createElement("li");\n' +
    '  item.textContent = title;\n  list.append(item);\n  input.value = "";\n' +
    '  feedback.textContent = "Sample item added locally. It has not been saved to a server.";\n});\n';
  const tests = 'import { assertEquals } from "jsr:@std/assert@1";\n' +
    'import { normalizeTitle } from "../src/lib/input.js";\n\n' +
    'Deno.test("normalizes whitespace and trims titles", () => { assertEquals(normalizeTitle("  sample   item  "), "sample item"); });\n' +
    'Deno.test("rejects non-string input", () => { assertEquals(normalizeTitle(null as unknown as string), ""); });\n' +
    'Deno.test("caps titles at 120 characters", () => { assertEquals(normalizeTitle("x".repeat(130)).length, 120); });\n';
  const readme = '# ' + mdTitle + '\n\n' + mdDescription + '\n\n' +
    '## Included\n- Semantic HTML, CSS, and browser JavaScript modules.\n- Pure input helper with Deno unit tests.\n- No external service calls or data persistence in the demo.\n\n' +
    '## Run locally\nServe this directory with any static file server and open its local URL.\n\n' +
    '## Test\nInstall Deno separately, then run:\n\n~~~sh\ndeno test tests/input_test.ts\n~~~\n\n' +
    '## Safety\nThis is a starting point, not a production-ready application. Review generated files and dependencies before use. The generator does not execute code.\n';
  const acceptance = '# Acceptance checklist\n\n- [ ] Page loads on current mobile and desktop browsers.\n' +
    '- [ ] Form adds a normal title using textContent.\n- [ ] Empty and whitespace-only titles are rejected.\n' +
    '- [ ] Long titles are capped at 120 characters.\n- [ ] Deno unit tests pass.\n- [ ] No personal data, credentials, or production endpoints are present.\n';
  return [
    artifact("index.html", html, "frontend"),
    artifact("src/styles.css", css, "frontend"),
    artifact("src/lib/input.js", inputJs, "frontend"),
    artifact("src/app.js", appJs, "frontend"),
    artifact("tests/input_test.ts", tests, "test"),
    artifact("README.md", readme, "documentation"),
    artifact("docs/ACCEPTANCE.md", acceptance, "documentation"),
    artifact("project.json", JSON.stringify({ slug: spec.slug, displayName: spec.displayName, description: spec.description, stack: spec.stack, generatedBy: "personal-ai-agent/project-generator@0.1.0" }, null, 2) + "\n", "configuration"),
  ];
}

function supabaseFiles(): GeneratedArtifact[] {
  const config = '[functions.api]\nverify_jwt = true\n';
  const api = 'import { createClient } from "npm:@supabase/supabase-js@2";\n\n' +
    'const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), {\n' +
    '  status, headers: { "content-type": "application/json; charset=utf-8" },\n});\n\n' +
    'Deno.serve(async (request: Request) => {\n  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);\n' +
    '  const authorization = request.headers.get("Authorization");\n  if (!authorization?.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);\n' +
    '  const supabaseUrl = Deno.env.get("SUPABASE_URL");\n  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");\n' +
    '  if (!supabaseUrl || !anonKey) return json({ error: "server_configuration_missing" }, 503);\n' +
    '  const client = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });\n' +
    '  const token = authorization.slice("Bearer ".length);\n  const { data, error } = await client.auth.getUser(token);\n' +
    '  if (error || !data.user) return json({ error: "unauthorized" }, 401);\n' +
    '  return json({ ok: true, userId: data.user.id });\n});\n';
  const sql = 'create table if not exists public.items (\n  id uuid primary key default gen_random_uuid(),\n' +
    '  owner_id uuid not null references auth.users(id) on delete cascade,\n  title text not null check (char_length(title) between 1 and 120),\n' +
    '  created_at timestamptz not null default now(),\n  updated_at timestamptz not null default now()\n);\n\n' +
    'alter table public.items enable row level security;\n' +
    'grant select, insert, update, delete on table public.items to authenticated;\n\n' +
    'create policy "items_select_own" on public.items for select to authenticated using ((select auth.uid()) = owner_id);\n' +
    'create policy "items_insert_own" on public.items for insert to authenticated with check ((select auth.uid()) = owner_id);\n' +
    'create policy "items_update_own" on public.items for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);\n' +
    'create policy "items_delete_own" on public.items for delete to authenticated using ((select auth.uid()) = owner_id);\n';
  const security = '# Security notes\n\n- The API function requires JWT verification and validates the caller with Supabase Auth.\n' +
    '- Browser code must use only a publishable/anon key. Never put secret keys or service_role in browser code.\n' +
    '- The sample table enables RLS and restricts CRUD operations to auth.uid() = owner_id.\n' +
    '- UPDATE uses both USING and WITH CHECK to prevent ownership reassignment.\n' +
    '- Configure environment values through the Supabase secret manager. Never commit .env files or credentials.\n' +
    '- This template does not create a Supabase project, apply migrations, or deploy functions.\n';
  const deployment = '# Manual deployment guide (review required)\n\n1. Select a non-production Supabase project.\n' +
    '2. Review the SQL migration and confirm RLS policies.\n3. Configure function environment values in the secret manager.\n' +
    '4. Apply migrations only to the intended development project after review.\n5. Deploy the Edge Function only after testing JWT and ownership behavior.\n' +
    '6. Configure the frontend with a publishable key and development project URL.\n' +
    '7. Run acceptance tests before considering a production rollout.\n\nThe generator performs none of these actions.\n';
  return [
    artifact("supabase/config.toml", config, "configuration"),
    artifact("supabase/functions/api/index.ts", api, "backend"),
    artifact("supabase/migrations/0001_owner_items.sql", sql, "database"),
    artifact("docs/SECURITY.md", security, "documentation"),
    artifact("docs/DEPLOYMENT.md", deployment, "documentation"),
  ];
}

/** Returns source artifacts in memory; callers must separately review and persist them. */
export function generateProjectScaffold(spec: ProjectSpec): GeneratedProject {
  const review = validateProjectSpec(spec);
  if (!review.valid) throw new Error("PROJECT_SPEC_REJECTED:" + review.blockers.join(","));
  const files = commonFiles(spec);
  if (spec.stack === "supabase-fullstack") files.push(...supabaseFiles());
  return {
    generatorVersion: "0.1.0",
    manifest: { slug: spec.slug, displayName: spec.displayName, stack: spec.stack, artifactCount: files.length },
    files, review,
  };
}
