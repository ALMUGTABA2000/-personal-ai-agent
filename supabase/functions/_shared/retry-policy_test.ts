import { fetchWithTransientRetry } from "./retry-policy.ts";

function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error("assertion failed: " + String(actual) + " !== " + String(expected));
}

Deno.test("retries one transient 503 then returns a successful response", async () => {
  let calls = 0;
  const delays: number[] = [];
  const response = await fetchWithTransientRetry("https://provider.example/v1", {}, async () => {
    calls++;
    return calls === 1 ? new Response("busy", { status: 503 }) : new Response("ok", { status: 200 });
  }, async (ms) => { delays.push(ms); });
  assertEquals(calls, 2);
  assertEquals(delays.join(","), "500");
  assertEquals(response.status, 200);
});

Deno.test("does not retry permanent client errors", async () => {
  let calls = 0;
  const response = await fetchWithTransientRetry("https://provider.example/v1", {}, async () => {
    calls++;
    return new Response("bad request", { status: 400 });
  }, async () => { throw new Error("unexpected delay"); });
  assertEquals(calls, 1);
  assertEquals(response.status, 400);
});

Deno.test("caps repeated transient failures at two attempts", async () => {
  let calls = 0;
  const delays: number[] = [];
  const response = await fetchWithTransientRetry("https://provider.example/v1", {}, async () => {
    calls++;
    return new Response("unavailable", { status: 503 });
  }, async (ms) => { delays.push(ms); });
  assertEquals(calls, 2);
  assertEquals(delays.join(","), "500");
  assertEquals(response.status, 503);
});

Deno.test("retries one network exception and then succeeds", async () => {
  let calls = 0;
  const response = await fetchWithTransientRetry("https://provider.example/v1", {}, async () => {
    calls++;
    if (calls === 1) throw new Error("connection reset");
    return new Response("ok", { status: 200 });
  }, async () => {});
  assertEquals(calls, 2);
  assertEquals(response.status, 200);
});
