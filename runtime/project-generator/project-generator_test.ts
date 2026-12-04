import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { generateProjectScaffold, validateProjectSpec, type ProjectSpec } from "./project-generator.ts";

function fixture(stack: ProjectSpec["stack"] = "supabase-fullstack"): ProjectSpec {
  return { slug: "demo-workspace", displayName: "Demo Workspace", description: "A small experimental project scaffold.", stack };
}

Deno.test("generates static frontend, docs, and unit tests", () => {
  const project = generateProjectScaffold(fixture("static-web"));
  const paths = project.files.map((file) => file.path);
  assert(paths.includes("index.html"));
  assert(paths.includes("src/app.js"));
  assert(paths.includes("src/styles.css"));
  assert(paths.includes("tests/input_test.ts"));
  assert(paths.includes("docs/ACCEPTANCE.md"));
  assertEquals(project.review.executionEnabled, false);
  assertEquals(project.review.networkEnabled, false);
  assertEquals(project.review.productionMutationEnabled, false);
});

Deno.test("generates Supabase backend and owner-scoped RLS migration", () => {
  const project = generateProjectScaffold(fixture());
  const api = project.files.find((file) => file.path === "supabase/functions/api/index.ts");
  const sql = project.files.find((file) => file.path === "supabase/migrations/0001_owner_items.sql");
  const config = project.files.find((file) => file.path === "supabase/config.toml");
  assert(api && sql && config);
  assertStringIncludes(config.content, "verify_jwt = true");
  assertStringIncludes(sql.content, "enable row level security");
  assertStringIncludes(sql.content, "(select auth.uid()) = owner_id");
  assertStringIncludes(sql.content, "with check ((select auth.uid()) = owner_id)");
  assert(!api.content.includes("service_role"));
});

Deno.test("escapes untrusted display values in HTML", () => {
  const spec = fixture("static-web");
  spec.displayName = '<img src=x onerror="alert(1)">';
  const project = generateProjectScaffold(spec);
  const html = project.files.find((file) => file.path === "index.html")!.content;
  assert(!html.includes('<img src=x'));
  assertStringIncludes(html, "&lt;img");
});

Deno.test("rejects path traversal and malformed metadata", () => {
  const spec = fixture();
  spec.slug = "../escape";
  const review = validateProjectSpec(spec);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("invalid_project_slug"));
});

Deno.test("rejects unsupported stacks and invalid descriptions", () => {
  const spec = fixture();
  spec.stack = "unknown" as ProjectSpec["stack"];
  spec.description = "x";
  const review = validateProjectSpec(spec);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("unsupported_stack"));
  assert(review.blockers.includes("invalid_description"));
});

Deno.test("fails closed for a null specification", () => {
  const review = validateProjectSpec(null as unknown as ProjectSpec);
  assertEquals(review.valid, false);
  assert(review.blockers.includes("invalid_project_spec"));
});

Deno.test("manifest artifact count matches emitted files", () => {
  const project = generateProjectScaffold(fixture());
  assertEquals(project.manifest.artifactCount, project.files.length);
});
