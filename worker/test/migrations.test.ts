import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../src/lib/crypto";

const KEK = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const migration = (prefix: string) => env.TEST_MIGRATIONS.find((m) => m.name.startsWith(prefix))!;
const insert = (id: number, provider: string, ciphertext: Uint8Array, iv: Uint8Array, model: string | null) =>
  env.DB.prepare(
    "INSERT INTO contributor_keys (github_id, github_login, provider, ciphertext, iv, model, last4, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, `user-${id}`, provider, ciphertext, iv, model, "abcd", "2026-12-20T00:00:00.000Z");
const allRows = async () =>
  (await env.DB.prepare("SELECT * FROM contributor_keys ORDER BY github_id, provider").all<Record<string, unknown>>()).results;

describe("migration 0008: contributor_keys providers (M20)", () => {
  it("rebuilds the table with google and nvidia; existing rows are copied unchanged and still decrypt", async () => {
    // Back to the CR-3 table (0005), seeded with encrypted rows as production could hold them.
    const old = migration("0005_").queries.find((q) => q.includes("CREATE TABLE contributor_keys"))!;
    await env.DB.batch([env.DB.prepare("DROP TABLE contributor_keys"), env.DB.prepare(old)]);
    const seeded: [number, string, string | null][] = [
      [1, "anthropic", null],
      [1, "openai", "gpt-5-mini"],
      [7, "openrouter", "z-ai/glm-5.3-flash"],
    ];
    for (const [id, provider, model] of seeded) {
      const { ciphertext, iv } = await encryptSecret(KEK, `key-${id}-${provider}`, `${id}:${provider}`);
      await insert(id, provider, ciphertext, iv, model).run();
    }
    await expect(insert(9, "google", new Uint8Array(16), new Uint8Array(12), null).run()).rejects.toThrow(/CHECK/);
    const before = await allRows();

    // Applied as one batch: D1 runs a batch in a single transaction, as wrangler applies a migration file.
    await env.DB.batch(migration("0008_").queries.map((q) => env.DB.prepare(q)));

    const after = await allRows();
    expect(after).toHaveLength(3);
    expect(after).toEqual(before);
    for (const row of after) {
      const plain = await decryptSecret(
        KEK,
        new Uint8Array(row.ciphertext as ArrayBuffer),
        new Uint8Array(row.iv as ArrayBuffer),
        `${row.github_id}:${row.provider}`,
      );
      expect(plain).toBe(`key-${row.github_id}-${row.provider}`);
    }
    await insert(9, "google", new Uint8Array(16), new Uint8Array(12), null).run();
    await insert(9, "nvidia", new Uint8Array(16), new Uint8Array(12), null).run();
    await expect(insert(9, "mistral", new Uint8Array(16), new Uint8Array(12), null).run()).rejects.toThrow(/CHECK/);
    // Primary key (github_id, provider) kept.
    await expect(insert(9, "nvidia", new Uint8Array(16), new Uint8Array(12), null).run()).rejects.toThrow(/UNIQUE|PRIMARY/);
    await expect(insert(0, "nvidia", new Uint8Array(16), new Uint8Array(12), null).run()).rejects.toThrow(/CHECK/);
    await env.DB.prepare("DELETE FROM contributor_keys").run();
  });
});
