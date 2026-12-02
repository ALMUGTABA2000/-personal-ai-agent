import { assertEquals, assertNotEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createExactActionHash } from "./action-hash.ts";

const base = {
  ownerId: "owner-1",
  runId: "run-1",
  actionType: "send_email",
  riskLevel: "high" as const,
  description: "Send the reviewed customer proposal",
  payload: {
    to: ["customer@example.com"],
    subject: "Proposal",
    body: "Approved text",
  },
};

Deno.test("exact action hash is deterministic across object key order", async () => {
  const first = await createExactActionHash(base);
  const reordered = await createExactActionHash({
    ...base,
    payload: { body: "Approved text", subject: "Proposal", to: ["customer@example.com"] },
  });
  assertEquals(first, reordered);
  assertEquals(first.startsWith("sha256:"), true);
});

Deno.test("digest is bound to the owner and run", async () => {
  const original = await createExactActionHash(base);
  assertNotEquals(original, await createExactActionHash({ ...base, ownerId: "owner-2" }));
  assertNotEquals(original, await createExactActionHash({ ...base, runId: "run-2" }));
});

Deno.test("changing any action field changes the digest", async () => {
  const original = await createExactActionHash(base);
  const changedBody = await createExactActionHash({
    ...base,
    payload: { ...base.payload, body: "Different text" },
  });
  const changedRecipient = await createExactActionHash({
    ...base,
    payload: { ...base.payload, to: ["other@example.com"] },
  });
  const changedRisk = await createExactActionHash({ ...base, riskLevel: "critical" });
  assertNotEquals(original, changedBody);
  assertNotEquals(original, changedRecipient);
  assertNotEquals(original, changedRisk);
});

Deno.test("invalid action envelopes are rejected", async () => {
  await assertRejects(() => createExactActionHash({ ...base, actionType: "" }));
  await assertRejects(() => createExactActionHash({ ...base, payload: [] as unknown as Record<string, unknown> }));
  await assertRejects(() => createExactActionHash({ ...base, payload: { amount: Number.NaN } }));
});

Deno.test("oversized and excessively nested action payloads are rejected", async () => {
  await assertRejects(() => createExactActionHash({
    ...base,
    payload: { body: "x".repeat(17_000) },
  }));
  let nested: unknown = "leaf";
  for (let i = 0; i < 40; i++) nested = { next: nested };
  await assertRejects(() => createExactActionHash({
    ...base,
    payload: { nested },
  }));
});

Deno.test("Python cross-runtime canonicalization fixture remains stable", async () => {
  const digest = await createExactActionHash({
    ownerId: "owner-1",
    runId: "run-1",
    actionType: "send_email",
    riskLevel: "high",
    description: "Send the reviewed message to the selected recipient",
    payload: {
      from: "sender@example.com",
      to: ["a@example.com"],
      subject: "Offer",
      text: "approved",
    },
  });
  assertEquals(digest, "sha256:7babffcf2abbdcb0d93a03bd64bc4bda73c58654ca0d023bf68f63e18986ff77");
});
