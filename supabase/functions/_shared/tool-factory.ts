/**
 * Static intake gate for proposed agent tools.
 *
 * This module NEVER executes proposed source. Passing it only means a draft
 * may be considered for a separately isolated test environment; it is not
 * a security certification or permission to deploy.
 */
export type ToolDraftManifest = {
  id: string;
  version: string;
  description: string;
  target: "isolated_sandbox" | "local" | "cloud_worker" | "external_service";
  risk: "low" | "medium" | "high" | "critical";
  effects: Array<"read" | "write_internal" | "network_read" | "external_write" | "code_execution" | "financial">;
  requiredCapabilities: string[];
  requiresOwnerApproval: boolean;
  dependencies?: string[];
};

export type ToolDraftFile = { path: string; content: string };
export type ToolDraftReview = {
  status: "blocked" | "eligible_for_isolated_review";
  blockers: string[];
  warnings: string[];
  files_reviewed: number;
  bytes_reviewed: number;
  execution_performed: false;
  security_certified: false;
};

const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const CAP = /^[a-z][a-z0-9:_-]{1,63}$/;
const SAFE_PATH = /^(src\/)?[a-zA-Z0-9._/-]+\.(ts|tsx|js|mjs|json)$/;

const BLOCKED_SOURCE_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:Deno|process|Bun)\.env\b/, "environment_secret_access"],
  [/\b(?:eval|Function)\s*\(/, "dynamic_code_evaluation"],
  [/\bimport\s*\(/, "dynamic_import"],
  [/\b(?:Deno\.Command|child_process|node:child_process|Bun\.spawn)\b/, "process_execution"],
  [/\b(?:Deno\.(?:writeFile|writeTextFile|remove|rename|mkdir|makeTempFile)|(?:fs|fs\/promises)\.(?:writeFile|rm|unlink|rename|mkdir))\b/, "filesystem_mutation"],
  [/\b(?:WebSocket|Deno\.connect|node:net|node:http|node:https)\b/, "raw_network_capability"],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, "embedded_private_key"],
  [/\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/, "possible_embedded_secret"],
];

export function reviewToolDraft(
  manifest: ToolDraftManifest,
  files: ToolDraftFile[],
): ToolDraftReview {
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (!ID.test(manifest.id)) blockers.push("invalid_tool_id");
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) blockers.push("invalid_semver");
  if (manifest.description.trim().length < 20) blockers.push("description_too_short");
  if (!manifest.requiredCapabilities.length || !manifest.requiredCapabilities.every((x) => CAP.test(x))) {
    blockers.push("invalid_or_missing_capabilities");
  }
  if (manifest.dependencies?.length) {
    blockers.push("external_dependencies_require_separate_dependency_review");
  }
  if (manifest.effects.some((effect) => effect === "financial" || effect === "external_write") &&
      !manifest.requiresOwnerApproval) {
    blockers.push("external_or_financial_effect_missing_owner_approval");
  }
  if (manifest.effects.includes("code_execution") && manifest.target !== "isolated_sandbox") {
    blockers.push("code_execution_must_target_isolated_sandbox");
  }
  if (files.length < 1 || files.length > 20) blockers.push("invalid_file_count");

  let bytes = 0;
  const paths = new Set<string>();
  for (const file of files) {
    if (!SAFE_PATH.test(file.path) || file.path.startsWith("/") || file.path.split("/").includes("..")) {
      blockers.push("unsafe_file_path:" + file.path.slice(0, 100));
      continue;
    }
    if (paths.has(file.path)) blockers.push("duplicate_file_path:" + file.path);
    paths.add(file.path);
    bytes += new TextEncoder().encode(file.content).length;
    if (file.content.length > 100_000) blockers.push("file_too_large:" + file.path);
    for (const [pattern, code] of BLOCKED_SOURCE_PATTERNS) {
      if (pattern.test(file.content)) blockers.push(code + ":" + file.path);
    }
    if (/^\s*import\s+.*?from\s+["'](?:https?:|npm:|jsr:|node:)/m.test(file.content)) {
      warnings.push("non_relative_import_requires_dependency_review:" + file.path);
    }
    if (/\bfetch\s*\(/.test(file.content)) {
      warnings.push("network_access_requires_separate_capability_review:" + file.path);
    }
  }
  if (bytes > 500_000) blockers.push("draft_bundle_too_large");
  if (manifest.risk === "critical") warnings.push("critical_risk_requires_manual_security_review");
  warnings.push("static_screen_only_not_a_security_certificate");

  return {
    status: blockers.length ? "blocked" : "eligible_for_isolated_review",
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    files_reviewed: files.length,
    bytes_reviewed: bytes,
    execution_performed: false,
    security_certified: false,
  };
}
