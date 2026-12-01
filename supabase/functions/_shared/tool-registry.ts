/**
 * Internal tool registry v1.
 *
 * This module describes capabilities and enforces a default-deny policy.
 * It does not execute tools, grant credentials, or create external integrations.
 */
export type ToolRisk = "low" | "medium" | "high" | "critical";
export type ToolTarget = "local" | "cloud_database" | "cloud_worker" | "isolated_sandbox" | "external_service";
export type ToolStatus = "available" | "planned" | "disabled";
export type ToolEffect = "read" | "write_internal" | "network_read" | "external_write" | "code_execution" | "financial";

export type ToolDefinition = {
  id: string;
  version: string;
  title: string;
  description: string;
  category: "reasoning" | "research" | "data" | "crm" | "software" | "communication" | "finance";
  target: ToolTarget;
  risk: ToolRisk;
  status: ToolStatus;
  effects: ToolEffect[];
  requiredCapabilities: string[];
  requiresOwnerApproval: boolean;
  costClass: "free_local" | "self_hosted" | "quota_limited" | "paid_or_unknown";
};

export type ToolApproval = {
  id: string;
  toolId: string;
  actionHash: string;
  status: "approved" | "pending" | "rejected";
};

export type ToolAccessContext = {
  ownerId: string;
  grantedCapabilities: string[];
  approval?: ToolApproval;
  actionHash?: string;
};

export type ToolAccessDecision =
  | { allowed: true; tool: ToolDefinition }
  | { allowed: false; reason: string };

const TOOL_ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const CAPABILITY = /^[a-z][a-z0-9:_-]{1,63}$/;

export function createToolRegistry(definitions: ToolDefinition[]) {
  const byId = new Map<string, ToolDefinition>();
  for (const definition of definitions) {
    if (!TOOL_ID.test(definition.id)) throw new Error("INVALID_TOOL_ID:" + definition.id);
    if (byId.has(definition.id)) throw new Error("DUPLICATE_TOOL_ID:" + definition.id);
    if (!/^\d+\.\d+\.\d+$/.test(definition.version)) throw new Error("INVALID_TOOL_VERSION:" + definition.id);
    if (!definition.requiredCapabilities.every((capability) => CAPABILITY.test(capability))) {
      throw new Error("INVALID_TOOL_CAPABILITY:" + definition.id);
    }
    if (definition.requiresOwnerApproval && definition.risk === "low") {
      throw new Error("LOW_RISK_TOOL_SHOULD_NOT_REQUIRE_MANUAL_APPROVAL:" + definition.id);
    }
    byId.set(definition.id, Object.freeze({
      ...definition,
      effects: Object.freeze([...definition.effects]) as unknown as ToolEffect[],
      requiredCapabilities: Object.freeze([...definition.requiredCapabilities]) as unknown as string[],
    }));
  }

  return Object.freeze({
    list: () => [...byId.values()],
    get: (id: string) => byId.get(id),
    authorize: (id: string, context: ToolAccessContext): ToolAccessDecision => {
      const tool = byId.get(id);
      if (!tool) return { allowed: false, reason: "tool_not_registered" };
      if (!context.ownerId.trim()) return { allowed: false, reason: "owner_context_missing" };
      if (tool.status !== "available") return { allowed: false, reason: "tool_not_available" };

      const granted = new Set(context.grantedCapabilities);
      const missing = tool.requiredCapabilities.filter((capability) => !granted.has(capability));
      if (missing.length) return { allowed: false, reason: "missing_capabilities:" + missing.join(",") };

      const hasExternalEffect = tool.effects.some((effect) =>
        effect === "external_write" || effect === "financial" || effect === "code_execution"
      );
      if (hasExternalEffect && !tool.requiresOwnerApproval) {
        return { allowed: false, reason: "unsafe_manifest_missing_approval_requirement" };
      }
      if (tool.requiresOwnerApproval) {
        const approval = context.approval;
        if (!approval || approval.status !== "approved") {
          return { allowed: false, reason: "owner_approval_required" };
        }
        if (approval.toolId !== tool.id || !context.actionHash || approval.actionHash !== context.actionHash) {
          return { allowed: false, reason: "approval_scope_mismatch" };
        }
      }
      return { allowed: true, tool };
    },
  });
}

/**
 * Registry catalogue. Planned/disabled entries are discoverable but cannot execute.
 * Only read-only internal capabilities are marked available in this initial release.
 */
export const INTERNAL_TOOL_CATALOG: ToolDefinition[] = [
  {
    id: "agent.memory.search", version: "1.0.0", title: "بحث الذاكرة",
    description: "استرجاع ذاكرة المالك ضمن نطاقه فقط.", category: "reasoning",
    target: "cloud_database", risk: "low", status: "available", effects: ["read"],
    requiredCapabilities: ["memory:read"], requiresOwnerApproval: false, costClass: "quota_limited",
  },
  {
    id: "agent.crm.read", version: "1.0.0", title: "قراءة فرص العملاء",
    description: "قراءة فرص CRM المملوكة للمستخدم دون تغيير مراحلها.", category: "crm",
    target: "cloud_database", risk: "low", status: "available", effects: ["read"],
    requiredCapabilities: ["crm:read"], requiresOwnerApproval: false, costClass: "quota_limited",
  },
  {
    id: "agent.web.research", version: "1.0.0", title: "بحث الويب",
    description: "بحث خارجي للقراءة فقط مع حفظ المصادر والأدلة.", category: "research",
    target: "cloud_worker", risk: "medium", status: "available", effects: ["network_read"],
    requiredCapabilities: ["network:read"], requiresOwnerApproval: false, costClass: "quota_limited",
  },
  {
    id: "agent.tool.propose", version: "1.0.0", title: "اقتراح أداة",
    description: "إنشاء مواصفات أداة كمسودة دون تنفيذ شيفرة.", category: "software",
    target: "cloud_database", risk: "low", status: "planned", effects: ["write_internal"],
    requiredCapabilities: ["tools:propose"], requiresOwnerApproval: false, costClass: "quota_limited",
  },
  {
    id: "agent.tool.sandbox-test", version: "1.0.0", title: "اختبار أداة معزولة",
    description: "اختبار شيفرة في بيئة مؤقتة بلا أسرار أو شبكة أو بيانات إنتاج.", category: "software",
    target: "isolated_sandbox", risk: "high", status: "planned", effects: ["code_execution"],
    requiredCapabilities: ["tools:test"], requiresOwnerApproval: true, costClass: "self_hosted",
  },
  {
    id: "agent.communication.send", version: "1.0.0", title: "إرسال تواصل خارجي",
    description: "إرسال رسالة عبر موصل رسمي بعد موافقة محددة على المحتوى والمستلم.", category: "communication",
    target: "external_service", risk: "high", status: "planned", effects: ["external_write"],
    requiredCapabilities: ["communication:send"], requiresOwnerApproval: true, costClass: "paid_or_unknown",
  },
  {
    id: "agent.finance.collect", version: "1.0.0", title: "تحصيل دفعة",
    description: "تحصيل عبر مزود دفع رسمي بعد موافقة صريحة والتحقق من المبلغ والعملة.", category: "finance",
    target: "external_service", risk: "critical", status: "disabled", effects: ["financial", "external_write"],
    requiredCapabilities: ["finance:collect"], requiresOwnerApproval: true, costClass: "paid_or_unknown",
  },
];

export const internalToolRegistry = createToolRegistry(INTERNAL_TOOL_CATALOG);
