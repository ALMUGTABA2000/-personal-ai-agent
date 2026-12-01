import {
  approvalRecordFromDatabaseRow,
  validateActionApproval,
  type ApprovalDatabaseRow,
  type ApprovalDecision,
} from "./approval-policy.ts";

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
