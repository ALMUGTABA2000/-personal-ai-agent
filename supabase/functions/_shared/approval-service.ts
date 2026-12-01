import {
  approvalRecordFromDatabaseRow,
  validateActionApproval,
  type ApprovalDatabaseRow,
  type ApprovalDecision,
} from "./approval-policy.ts";
import { createExactActionHash, type ExactActionInput } from "./action-hash.ts";

type ApprovalQuery = {
  eq(column: string, value: string): ApprovalQuery;
  maybeSingle(): Promise<{ data: ApprovalDatabaseRow | null; error: unknown }>;
};
type ApprovalSelect = { eq(column: string, value: string): ApprovalQuery };
type ApprovalTable = { select(columns: string): ApprovalSelect };
export type ApprovalLookupClient = { from(table: string): unknown };

export type StoredApprovalCheck = {
  approvalId: string;
  expectedOwnerId: string;
  expectedActionHash: string;
  now?: number;
};

export type StoredApprovalDecision = ApprovalDecision | {
  allowed: false;
  reason: "approval_lookup_failed" | "approval_context_invalid";
};

/**
 * Loads approval from the server-side database, scoped by BOTH approval id and
 * owner id. Client-provided approval objects/booleans are never accepted.
 * The dedicated action_hash column is the only authoritative digest source.
 */
export async function validateStoredActionApproval(
  db: ApprovalLookupClient,
  input: StoredApprovalCheck,
): Promise<StoredApprovalDecision> {
  if (!input.approvalId || !input.expectedOwnerId || !input.expectedActionHash) {
    return { allowed: false, reason: "approval_context_invalid" };
  }

  const table = db.from("approvals") as ApprovalTable;
  const query = table.select("id,owner_id,status,action_hash,expires_at,decided_at")
    .eq("id", input.approvalId) as ApprovalQuery;
  const { data, error } = await query.eq("owner_id", input.expectedOwnerId).maybeSingle();
  if (error || !data) return { allowed: false, reason: "approval_lookup_failed" };

  return validateActionApproval({
    approval: approvalRecordFromDatabaseRow(data),
    expectedOwnerId: input.expectedOwnerId,
    expectedActionHash: input.expectedActionHash,
    now: input.now,
  });
}


type ApprovalInsertSingle = {
  single(): Promise<{ data: { id: string } | null; error: unknown }>;
};
type ApprovalInsertSelect = {
  select(columns: string): ApprovalInsertSingle;
};
type ApprovalInsertQuery = {
  insert(values: Record<string, unknown>): ApprovalInsertSelect;
};
export type ApprovalCreateClient = {
  from(table: string): unknown;
};
export type StoredApprovalCreateInput = ExactActionInput & {
  ownerId: string;
  runId: string;
  expiresAt: string;
  now?: number;
};
export type StoredApprovalCreateResult =
  | { ok: true; approvalId: string; actionHash: string }
  | { ok: false; reason: "approval_context_invalid" | "approval_insert_failed" };

/**
 * Creates an owner-bound approval using a trusted server-side database client.
 * The exact normalized action is hashed before insert; callers must never use
 * a browser/user-scoped client where approval writes are revoked.
 */
export async function createStoredActionApproval(
  db: ApprovalCreateClient,
  input: StoredApprovalCreateInput,
): Promise<StoredApprovalCreateResult> {
  const ownerId = typeof input.ownerId === "string" ? input.ownerId.trim() : "";
  const runId = typeof input.runId === "string" ? input.runId.trim() : "";
  const actionType = typeof input.actionType === "string" ? input.actionType.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const expiry = Date.parse(input.expiresAt);
  const now = input.now ?? Date.now();
  if (!ownerId || !runId || !Number.isFinite(expiry) ||
      !Number.isFinite(now) || expiry <= now ||
      expiry > now + 7 * 24 * 60 * 60 * 1000 + 60_000) {
    return { ok: false, reason: "approval_context_invalid" };
  }

  let actionHash: string;
  try {
    actionHash = await createExactActionHash({
      ownerId,
      runId,
      actionType,
      riskLevel: input.riskLevel,
      description,
      payload: input.payload,
    });
  } catch {
    return { ok: false, reason: "approval_context_invalid" };
  }

  const table = db.from("approvals") as ApprovalInsertQuery;
  const { data, error } = await table.insert({
    owner_id: ownerId,
    run_id: runId,
    action_type: actionType,
    risk_level: input.riskLevel,
    description,
    payload: input.payload,
    action_hash: actionHash,
    status: "pending",
    expires_at: input.expiresAt,
  }).select("id").single();

  if (error || !data?.id) return { ok: false, reason: "approval_insert_failed" };
  return { ok: true, approvalId: data.id, actionHash };
}
