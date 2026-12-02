import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  createStoredActionApproval,
  validateStoredActionApproval,
  type ApprovalCreateClient,
  type ApprovalLookupClient,
} from "./approval-service.ts";
import { createExactActionHash } from "./action-hash.ts";

function mockDb(row: Record<string, unknown> | null, error: unknown = null) {
  const calls: Array<[string, string]> = [];
  const db: ApprovalLookupClient = {
    from(table: string) {
      assertEquals(table, "approvals");
      return {
        select(columns: string) {
          assertEquals(columns, "id,owner_id,status,action_hash,expires_at,decided_at");
          return {
            eq(column: string, value: string) {
              calls.push([column, value]);
              return {
                eq(nextColumn: string, nextValue: string) {
                  calls.push([nextColumn, nextValue]);
                  return { maybeSingle: async () => ({ data: row, error }) };
                },
              };
            },
          };
        },
      };
    },
  };
  return { db, calls };
}

Deno.test("stored approval lookup is scoped by approval id and owner", async () => {
  const { db, calls } = mockDb({
    id: "approval-1", owner_id: "owner-1", status: "approved",
    action_hash: "hash-1", expires_at: "2030-01-01T00:00:00.000Z",
    decided_at: "2026-12-01T00:00:00.000Z",
  });
  const result = await validateStoredActionApproval(db, {
    approvalId: "approval-1", expectedOwnerId: "owner-1", expectedActionHash: "hash-1",
    now: Date.parse("2026-12-01T01:00:00.000Z"),
  });
  assertEquals(calls, [["id", "approval-1"], ["owner_id", "owner-1"]]);
  assertEquals(result, { allowed: true, reason: "approval_valid" });
});

Deno.test("payload hash cannot substitute for the dedicated action_hash column", async () => {
  const { db } = mockDb({
    id: "approval-2", owner_id: "owner-1", status: "approved",
    action_hash: null, payload: { action_hash: "hash-1" },
    expires_at: "2030-01-01T00:00:00.000Z", decided_at: "2026-12-01T00:00:00.000Z",
  });
  const result = await validateStoredActionApproval(db, {
    approvalId: "approval-2", expectedOwnerId: "owner-1", expectedActionHash: "hash-1",
    now: Date.parse("2026-12-01T01:00:00.000Z"),
  });
  assertEquals(result, { allowed: false, reason: "action_hash_mismatch" });
});

Deno.test("database errors and missing rows fail closed", async () => {
  const errored = mockDb(null, new Error("db unavailable"));
  assertEquals(await validateStoredActionApproval(errored.db, {
    approvalId: "approval-3", expectedOwnerId: "owner-1", expectedActionHash: "hash-1",
  }), { allowed: false, reason: "approval_lookup_failed" });
  const missing = mockDb(null);
  assertEquals(await validateStoredActionApproval(missing.db, {
    approvalId: "approval-3", expectedOwnerId: "owner-1", expectedActionHash: "hash-1",
  }), { allowed: false, reason: "approval_lookup_failed" });
});

Deno.test("empty approval context is rejected before database access", async () => {
  const { db, calls } = mockDb(null);
  assertEquals(await validateStoredActionApproval(db, {
    approvalId: "", expectedOwnerId: "owner-1", expectedActionHash: "hash-1",
  }), { allowed: false, reason: "approval_context_invalid" });
  assertEquals(calls.length, 0);
});


Deno.test("approval creation stores the server-derived hash for the exact action", async () => {
  const captured = new Map<string, Record<string, unknown>>();
  const db: ApprovalCreateClient = {
    from(table: string) {
      assertEquals(table, "approvals");
      return {
        insert(values: Record<string, unknown>) {
          captured.set("inserted", values);
          return {
            select(columns: string) {
              assertEquals(columns, "id");
              return { single: async () => ({ data: { id: "approval-created-1" }, error: null }) };
            },
          };
        },
      };
    },
  };
  const now = Date.parse("2026-12-01T12:00:00.000Z");
  const result = await createStoredActionApproval(db, {
    ownerId: "owner-1",
    runId: "run-1",
    actionType: "send_email",
    riskLevel: "high",
    description: "Send approved text to the specified recipient",
    payload: { to: ["customer@example.com"], body: "Reviewed proposal" },
    expiresAt: new Date(now + 60_000).toISOString(),
    now,
  });
  assertEquals(result.ok, true);
  assertEquals(result.ok ? result.approvalId : "", "approval-created-1");
  const inserted = captured.get("inserted");
  assertEquals(inserted?.owner_id, "owner-1");
  assertEquals(inserted?.run_id, "run-1");
  assertEquals(inserted?.status, "pending");
  const expectedHash = await createExactActionHash({
    ownerId: "owner-1",
    runId: "run-1",
    actionType: "send_email",
    riskLevel: "high",
    description: "Send approved text to the specified recipient",
    payload: { to: ["customer@example.com"], body: "Reviewed proposal" },
  });
  assertEquals(inserted?.action_hash, expectedHash);
});

Deno.test("approval creation rejects invalid expiry before database insert", async () => {
  let insertCalls = 0;
  const db: ApprovalCreateClient = {
    from() {
      return {
        insert() {
          insertCalls += 1;
          return { select: () => ({ single: async () => ({ data: { id: "should-not-exist" }, error: null }) }) };
        },
      };
    },
  };
  const result = await createStoredActionApproval(db, {
    ownerId: "owner-1",
    runId: "run-1",
    actionType: "send_email",
    riskLevel: "high",
    description: "Send reviewed content",
    payload: { to: ["customer@example.com"] },
    expiresAt: "2020-01-01T00:00:00.000Z",
    now: Date.parse("2026-12-01T12:00:00.000Z"),
  });
  assertEquals(result, { ok: false, reason: "approval_context_invalid" });
  assertEquals(insertCalls, 0);
});


Deno.test("approval creation fails closed when the database insert fails", async () => {
  const db: ApprovalCreateClient = {
    from() {
      return {
        insert() {
          return {
            select() {
              return { single: async () => ({ data: null, error: new Error("insert denied") }) };
            },
          };
        },
      };
    },
  };
  const now = Date.parse("2026-12-01T12:00:00.000Z");
  const result = await createStoredActionApproval(db, {
    ownerId: "owner-1",
    runId: "run-1",
    actionType: "send_email",
    riskLevel: "high",
    description: "Send reviewed content",
    payload: { to: ["customer@example.com"] },
    expiresAt: new Date(now + 60_000).toISOString(),
    now,
  });
  assertEquals(result, { ok: false, reason: "approval_insert_failed" });
});
