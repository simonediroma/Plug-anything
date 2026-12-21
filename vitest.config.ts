import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: "./wrangler.toml" },
              // Vectorize and Workers AI exist only remotely: tests inject fakes instead.
              remoteBindings: false,
              // REFERENCE_MODELS pinned to the M16 pair and REFERENCE_FALLBACKS to none: consumer tests exercise the runner,
              // not the public set (M19), which worker/test/models.test.ts checks against wrangler.toml itself.
              miniflare: {
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  INGEST_TOKEN: "test-token",
                  ANTHROPIC_API_KEY: "sk-test-not-a-real-key",
                  REFERENCE_MODELS: "anthropic:claude-haiku-5-5,openai:gpt-5-mini",
                  REFERENCE_FALLBACKS: "",
                },
              },
            }),
          ],
          test: { name: "worker", include: ["worker/test/**/*.test.ts"], setupFiles: ["./worker/test/apply-migrations.ts"] },
        },
        // CI checks run in Node, like in GitHub Actions.
        { test: { name: "pipeline", include: ["pipeline/test/**/*.test.ts"], environment: "node" } },
      ],
    },
  };
});
