import { assertEquals } from "jsr:@std/assert@1";
import { normalizeFilePath } from "./security.ts";

Deno.test("accepts ordinary source paths", () => {
  assertEquals(normalizeFilePath("src/app/page.tsx"), "src/app/page.tsx");
  assertEquals(normalizeFilePath("/README.md"), "README.md");
});

Deno.test("rejects traversal and malformed paths", () => {
  assertEquals(normalizeFilePath("../.env"), null);
  assertEquals(normalizeFilePath("src/../../secrets.txt"), null);
  assertEquals(normalizeFilePath("src\\private.ts"), null);
  assertEquals(normalizeFilePath(""), null);
  assertEquals(normalizeFilePath(null), null);
});

Deno.test("rejects common secret-bearing paths", () => {
  assertEquals(normalizeFilePath(".env"), null);
  assertEquals(normalizeFilePath("config/.env.production"), null);
  assertEquals(normalizeFilePath("certs/client.pem"), null);
  assertEquals(normalizeFilePath("credentials.json"), null);
});
