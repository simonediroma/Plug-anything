import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.toml" },
        // Vectorize and Workers AI exist only remotely: tests inject fakes instead.
        remoteBindings: false,
        miniflare: { bindings: { TEST_MIGRATIONS: migrations, INGEST_TOKEN: "test-token" } },
      }),
    ],
    test: { setupFiles: ["./worker/test/apply-migrations.ts"] },
  };
});
