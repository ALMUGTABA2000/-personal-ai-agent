import { getAgentTool } from "./agent-tool-catalog.ts";

export type AutomationSpec = {
  id: string;
  title: string;
  trigger: "pg_cron";
  schedule: string;
  timezoneNote: string;
  status: "active" | "planned" | "disabled";
  toolIds: readonly string[];
  externalEffects: boolean;
  ownerScoped: boolean;
  notes: string;
};

/**
 * Read-only mirror of the three cron jobs verified in the connected project.
 * This catalogue does not create, change, or invoke pg_cron jobs.
 */
export const AGENT_AUTOMATION_CATALOG: readonly AutomationSpec[] = [
  {
    id: "personal-agent-command-worker",
    title: "Queue worker",
    trigger: "pg_cron",
    schedule: "* * * * *",
    timezoneNote: "Runs every minute according to the database cron scheduler.",
    status: "active",
    toolIds: ["create_project", "create_task", "list_projects", "list_tasks", "complete_task", "save_memory", "list_memories", "list_skills", "propose_skill", "list_prospects", "create_prospect", "update_prospect", "web_research", "web_open"],
    externalEffects: false,
    ownerScoped: true,
    notes: "Claims one queued command per invocation through the server-side worker token.",
  },
  {
    id: "daily-revenue-opportunity-scan",
    title: "Daily revenue opportunity scan",
    trigger: "pg_cron",
    schedule: "0 6 * * *",
    timezoneNote: "Cron expression is 06:00 in the database scheduler; job metadata labels Africa/Khartoum and schedule_utc 06:00. Confirm scheduler timezone before promising a local wall-clock time.",
    status: "active",
    toolIds: ["web_open", "web_research", "list_prospects", "create_prospect"],
    externalEffects: false,
    ownerScoped: true,
    notes: "Searches public sources and records only unverified prospects; the latest observed run failed on provider HTTP 503.",
  },
  {
    id: "personal-agent-weekly-self-improvement",
    title: "Weekly self-improvement review",
    trigger: "pg_cron",
    schedule: "0 7 * * 0",
    timezoneNote: "Cron expression is Sunday 07:00 in the database scheduler; job metadata labels Africa/Khartoum and schedule_utc 07:00. Confirm scheduler timezone before promising a local wall-clock time.",
    status: "active",
    toolIds: ["list_skills", "propose_skill"],
    externalEffects: false,
    ownerScoped: true,
    notes: "Reviews a single low-risk text skill proposal per week; no autonomous code changes.",
  },
] as const;

export type AutomationRunDecision =
  | { allowed: true; automation: AutomationSpec; unavailableTools: [] }
  | { allowed: false; reason: string; unavailableTools: string[] };

export function authorizeAutomationRun(id: string): AutomationRunDecision {
  const automation = AGENT_AUTOMATION_CATALOG.find((item) => item.id === id);
  if (!automation) return { allowed: false, reason: "automation_not_registered", unavailableTools: [] };
  if (automation.status !== "active") return { allowed: false, reason: "automation_not_active", unavailableTools: [] };
  if (!automation.ownerScoped) return { allowed: false, reason: "owner_scope_not_verified", unavailableTools: [] };
  if (automation.externalEffects) return { allowed: false, reason: "external_effects_require_separate_approval", unavailableTools: [] };
  const unavailableTools = automation.toolIds.filter((toolId) => getAgentTool(toolId)?.status !== "available");
  if (unavailableTools.length) return { allowed: false, reason: "automation_tool_unavailable", unavailableTools };
  return { allowed: true, automation, unavailableTools: [] };
}
