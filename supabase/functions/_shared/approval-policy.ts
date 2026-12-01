export type ApprovalStatus = "pending" | "approved" | "rejected" | "revoked" | "expired";

export type ApprovalRecord = {
  id: string;
  ownerId: string;
  status: ApprovalStatus;
  actionHash: string;
  expiresAt: string;
  approvedAt?: string | null;
  revokedAt?: string | null;
};

export type ApprovalDatabaseRow = {
  id: string;
  owner_id: string;
  status: string;
  action_hash?: string | null;
  expires_at?: string | null;
  decided_at?: string | null;
  payload?: Record<string, unknown> | null;
};

/** Converts the existing approvals table shape to the policy model. Unknown or
 * legacy values are preserved only as fail-closed inputs (empty hash/expiry).
 */
export function approvalRecordFromDatabaseRow(row: ApprovalDatabaseRow): ApprovalRecord {
  const knownStatuses: ApprovalStatus[] = ["pending", "approved", "rejected", "revoked", "expired"];
  const status = knownStatuses.includes(row.status as ApprovalStatus)
    ? row.status as ApprovalStatus
    : "pending";
  return {
    id: row.id,
    ownerId: row.owner_id,
    status,
    // Only the dedicated server-written column is authoritative. Never trust
    // a mutable JSON payload as an alternate authorization source.
    actionHash: typeof row.action_hash === "string" ? row.action_hash : "",
    expiresAt: typeof row.expires_at === "string" ? row.expires_at : "",
    approvedAt: status === "approved" ? row.decided_at ?? null : null,
    revokedAt: status === "revoked" ? row.decided_at ?? "revoked" : null,
  };
}

export type ApprovalCheckInput = {
  approval: ApprovalRecord | null | undefined;
  expectedOwnerId: string;
  expectedActionHash: string;
  now?: number;
};

export type ApprovalDecision = {
  allowed: boolean;
  reason:
    | "approval_missing"
    | "owner_mismatch"
    | "action_hash_mismatch"
    | "approval_not_approved"
    | "approval_expired"
    | "approval_revoked"
    | "approval_timestamp_invalid"
    | "approval_valid";
};

/**
 * Pure fail-closed policy. The caller must derive expectedActionHash from the
 * complete immutable action payload using a trusted canonical hashing routine.
 * This function never treats a client-supplied boolean as authorization.
 */
export function validateActionApproval(input: ApprovalCheckInput): ApprovalDecision {
  const approval = input.approval;
  if (!approval) return { allowed: false, reason: "approval_missing" };
  if (!input.expectedOwnerId || approval.ownerId !== input.expectedOwnerId) {
    return { allowed: false, reason: "owner_mismatch" };
  }
  if (!input.expectedActionHash || approval.actionHash !== input.expectedActionHash) {
    return { allowed: false, reason: "action_hash_mismatch" };
  }
  if (approval.status === "revoked" || approval.revokedAt) {
    return { allowed: false, reason: "approval_revoked" };
  }
  if (approval.status !== "approved") {
    return { allowed: false, reason: "approval_not_approved" };
  }
  const expiry = Date.parse(approval.expiresAt);
  const approved = approval.approvedAt ? Date.parse(approval.approvedAt) : Number.NaN;
  const now = input.now ?? Date.now();
  if (!Number.isFinite(expiry) || !Number.isFinite(approved) || !Number.isFinite(now)) {
    return { allowed: false, reason: "approval_timestamp_invalid" };
  }
  if (expiry <= now) return { allowed: false, reason: "approval_expired" };
  if (approved > now) return { allowed: false, reason: "approval_timestamp_invalid" };
  return { allowed: true, reason: "approval_valid" };
}
