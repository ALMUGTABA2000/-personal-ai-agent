export type ExactActionInput = {
  ownerId: string;
  runId: string;
  actionType: string;
  riskLevel: "high" | "critical";
  description: string;
  payload: Record<string, unknown>;
};

const MAX_CANONICAL_BYTES = 16_384;
const MAX_DEPTH = 32;
const MAX_NODES = 4_096;

function canonicalJson(value: unknown, depth = 0, budget = { nodes: 0 }): string {
  budget.nodes += 1;
  if (budget.nodes > MAX_NODES || depth > MAX_DEPTH) {
    throw new Error("ACTION_SPEC_COMPLEXITY_LIMIT");
  }
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("ACTION_SPEC_NON_FINITE_NUMBER");
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map((item) => canonicalJson(item, depth + 1, budget)).join(",") + "]";
  }
  if (typeof value === "object") {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error("ACTION_SPEC_NON_PLAIN_OBJECT");
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return "{" + keys.map((key) =>
      JSON.stringify(key) + ":" + canonicalJson(record[key], depth + 1, budget)
    ).join(",") + "}";
  }
  throw new Error("ACTION_SPEC_UNSUPPORTED_VALUE");
}

/**
 * Hashes the exact normalized action specification, including owner and run
 * context, so the same payload cannot reuse an approval across owners or runs.
 * The lookup still independently enforces owner scope and approved status.
 */
export async function createExactActionHash(input: ExactActionInput): Promise<string> {
  if (!input || typeof input.ownerId !== "string" || input.ownerId.trim().length < 1 ||
      typeof input.runId !== "string" || input.runId.trim().length < 1 ||
      typeof input.actionType !== "string" ||
      input.actionType.trim().length < 1 || input.actionType.length > 100 ||
      !["high", "critical"].includes(input.riskLevel) ||
      typeof input.description !== "string" ||
      input.description.trim().length < 1 || input.description.length > 1000 ||
      !input.payload || typeof input.payload !== "object" || Array.isArray(input.payload)) {
    throw new Error("ACTION_SPEC_INVALID");
  }

  const canonical = canonicalJson({
    schemaVersion: 1,
    ownerId: input.ownerId,
    runId: input.runId,
    actionType: input.actionType,
    riskLevel: input.riskLevel,
    description: input.description,
    payload: input.payload,
  });
  const bytes = new TextEncoder().encode(canonical);
  if (bytes.byteLength > MAX_CANONICAL_BYTES) throw new Error("ACTION_SPEC_TOO_LARGE");

  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return "sha256:" + hex;
}
