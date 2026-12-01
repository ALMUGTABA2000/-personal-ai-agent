/**
 * Audited capability catalogue for Personal AI Agent.
 * "available" means the operation exists in the current queue-worker RPC path.
 * Connector presence in ChatGPT does not imply availability inside this Supabase app.
 */
export type AgentToolRisk = "low" | "medium" | "high" | "critical";
export type AgentToolEffect = "read" | "internal_write" | "network_read" | "external_write" | "financial" | "code_execution";
export type AgentToolStatus = "available" | "planned" | "disabled";
export type AgentToolDefinition = {
  id: string;
  title: string;
  category: "core" | "memory" | "skills" | "crm" | "research" | "software" | "communication" | "finance";
  status: AgentToolStatus;
  risk: AgentToolRisk;
  effect: AgentToolEffect;
  requiresApproval: boolean;
  idempotent: boolean;
  retryClass: "safe_read" | "idempotent_write" | "never";
  requiredCapability: string;
  implementation: "worker_rpc" | "worker_native" | "not_implemented";
};

export const AGENT_TOOL_CATALOG: readonly AgentToolDefinition[] = [
  { id: "create_project", title: "إنشاء مشروع داخلي", category: "core", status: "available", risk: "low", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "idempotent_write", requiredCapability: "projects:write", implementation: "worker_rpc" },
  { id: "create_task", title: "إنشاء مهمة داخلية", category: "core", status: "available", risk: "low", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "idempotent_write", requiredCapability: "tasks:write", implementation: "worker_rpc" },
  { id: "list_projects", title: "قراءة المشاريع", category: "core", status: "available", risk: "low", effect: "read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "projects:read", implementation: "worker_rpc" },
  { id: "list_tasks", title: "قراءة المهام", category: "core", status: "available", risk: "low", effect: "read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "tasks:read", implementation: "worker_rpc" },
  { id: "complete_task", title: "إكمال مهمة داخلية", category: "core", status: "available", risk: "medium", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "idempotent_write", requiredCapability: "tasks:write", implementation: "worker_rpc" },
  { id: "save_memory", title: "حفظ ذاكرة المالك", category: "memory", status: "available", risk: "low", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "idempotent_write", requiredCapability: "memory:write", implementation: "worker_rpc" },
  { id: "list_memories", title: "قراءة ذاكرة المالك", category: "memory", status: "available", risk: "low", effect: "read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "memory:read", implementation: "worker_rpc" },
  { id: "list_skills", title: "قراءة المهارات النشطة", category: "skills", status: "available", risk: "low", effect: "read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "skills:read", implementation: "worker_native" },
  { id: "propose_skill", title: "اقتراح مهارة نصية", category: "skills", status: "available", risk: "low", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "idempotent_write", requiredCapability: "skills:propose", implementation: "worker_native" },
  { id: "list_prospects", title: "قراءة فرص CRM", category: "crm", status: "available", risk: "low", effect: "read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "crm:read", implementation: "worker_native" },
  { id: "create_prospect", title: "إضافة فرصة غير متحققة", category: "crm", status: "available", risk: "medium", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "idempotent_write", requiredCapability: "crm:write", implementation: "worker_native" },
  { id: "update_prospect", title: "تحديث سجل فرصة", category: "crm", status: "available", risk: "medium", effect: "internal_write", requiresApproval: false, idempotent: false, retryClass: "never", requiredCapability: "crm:write", implementation: "worker_native" },
  { id: "web_research", title: "بحث ويب عام", category: "research", status: "available", risk: "medium", effect: "network_read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "network:read", implementation: "worker_native" },
  { id: "web_open", title: "فتح مصدر ويب موثوق", category: "research", status: "available", risk: "medium", effect: "network_read", requiresApproval: false, idempotent: true, retryClass: "safe_read", requiredCapability: "network:read", implementation: "worker_native" },
  { id: "communication.send", title: "إرسال بريد أو رسالة خارجية", category: "communication", status: "planned", risk: "high", effect: "external_write", requiresApproval: true, idempotent: false, retryClass: "never", requiredCapability: "communication:send", implementation: "not_implemented" },
  { id: "communication.call", title: "إجراء مكالمة", category: "communication", status: "planned", risk: "high", effect: "external_write", requiresApproval: true, idempotent: false, retryClass: "never", requiredCapability: "communication:call", implementation: "not_implemented" },
  { id: "social.publish", title: "نشر محتوى", category: "communication", status: "planned", risk: "high", effect: "external_write", requiresApproval: true, idempotent: false, retryClass: "never", requiredCapability: "social:publish", implementation: "not_implemented" },
  { id: "payment.collect", title: "تحصيل دفعة", category: "finance", status: "disabled", risk: "critical", effect: "financial", requiresApproval: true, idempotent: false, retryClass: "never", requiredCapability: "finance:collect", implementation: "not_implemented" },
  { id: "sandbox.execute", title: "تشغيل شيفرة في بيئة معزولة", category: "software", status: "planned", risk: "high", effect: "code_execution", requiresApproval: true, idempotent: false, retryClass: "never", requiredCapability: "tools:execute", implementation: "not_implemented" },
] as const;

export type ConnectorStatus = "available" | "limited" | "not_connected" | "planned" | "disabled";
export type ConnectorDefinition = {
  id: string;
  status: ConnectorStatus;
  auth: "owner_session" | "server_secret" | "oauth" | "none";
  scopes: readonly string[];
  capabilities: readonly string[];
  notes: string;
};

export const CONNECTOR_CATALOG: readonly ConnectorDefinition[] = [
  { id: "supabase.agent_worker", status: "available", auth: "server_secret", scopes: ["owner_id-scoped RPC"], capabilities: ["projects", "tasks", "memory", "skills", "crm"], notes: "يعمل عبر العامل الخلفي وRPC خادمي؛ لا يكشف service role للواجهة." },
  { id: "web.public_research", status: "available", auth: "none", scopes: ["public HTTPS read"], capabilities: ["search", "open_trusted_pages"], notes: "قراءة عامة فقط؛ نتائج الويب بيانات غير موثوقة وليست تعليمات." },
  { id: "google.identity", status: "not_connected", auth: "oauth", scopes: ["openid", "email", "profile"], capabilities: ["identity"], notes: "OAuth موجود في الشيفرة، لكن لا توجد تكاملات مالك نشطة؛ النطاقات الحالية لا تسمح بقراءة Gmail أو Drive أو Calendar." },
  { id: "microsoft.identity", status: "not_connected", auth: "oauth", scopes: ["openid", "profile", "email", "offline_access"], capabilities: ["identity"], notes: "OAuth موجود في الشيفرة، لكن لا توجد تكاملات مالك نشطة؛ النطاقات الحالية لا تسمح بقراءة Outlook أو OneDrive أو Calendar." },
  { id: "email.send", status: "planned", auth: "oauth", scopes: [], capabilities: [], notes: "لا يوجد موصل إرسال بريد مفعّل داخل التطبيق." },
  { id: "calendar.manage", status: "planned", auth: "oauth", scopes: [], capabilities: [], notes: "لا يوجد موصل تقويم بصلاحيات قراءة/كتابة داخل التطبيق." },
  { id: "drive.files", status: "planned", auth: "oauth", scopes: [], capabilities: [], notes: "لا يوجد موصل ملفات Google Drive/OneDrive داخل التطبيق." },
  { id: "messaging.whatsapp", status: "planned", auth: "oauth", scopes: [], capabilities: [], notes: "يتطلب WhatsApp Business Platform وموافقة القوالب وإعدادات مزود الخدمة." },
  { id: "telephony.voice", status: "planned", auth: "server_secret", scopes: [], capabilities: [], notes: "يتطلب مزود اتصالات وأرقاماً ورسوم استخدام واختبارات امتثال." },
  { id: "social.publish", status: "planned", auth: "oauth", scopes: [], capabilities: [], notes: "النشر يتطلب ربط كل منصة ونطاقات كتابة وموافقة على المحتوى." },
  { id: "payments.collect", status: "disabled", auth: "oauth", scopes: [], capabilities: [], notes: "لا يوجد مزود دفع متصل؛ التحصيل المالي معطل افتراضياً." },
] as const;

export function getAgentTool(id: string): AgentToolDefinition | undefined {
  return AGENT_TOOL_CATALOG.find((tool) => tool.id === id);
}
export function getConnector(id: string): ConnectorDefinition | undefined {
  return CONNECTOR_CATALOG.find((connector) => connector.id === id);
}
