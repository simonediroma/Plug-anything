// Usage: npm run conformance            seed a fixture skill, start `wrangler dev --local`, run the SEP-2640 scenarios
//        npm run conformance -- seed    only seed the fixture into local D1/R2 (then use `wrangler dev --local`, MCP Inspector…)
// Seeds local storage directly: /admin/ingest needs Workers AI and Vectorize, which exist only remotely.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RUNNER = "@modelcontextprotocol/conformance@0.2.0-alpha.12";
const PORT = 8787;
const ID = "conformance/boil-an-egg";
const FILES: Record<string, string> = {
  "SKILL.md": "---\nname: boil-an-egg\ndescription: Boil an egg. Use when asked to boil an egg.\nlicense: MIT\n---\n\n# Boil\nSee [guide](references/GUIDE.md).\n",
  "references/GUIDE.md": "# Guide\nSeven minutes.\n",
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const sql = (s: string) => `'${s.replaceAll("'", "''")}'`;
const wrangler = (...args: string[]) => execFileSync("npx", ["wrangler", ...args], { stdio: "inherit" });

function seed(): void {
  // Same canonical manifest as worker/src/catalog/manifest.ts: files sorted by path, version = sha256 of the JSON.
  const files = Object.keys(FILES)
    .sort()
    .map((path) => ({ path, digest: `sha256:${sha256(FILES[path]!)}`, size: Buffer.byteLength(FILES[path]!) }));
  const manifest = JSON.stringify({ files });
  const version = `sha256:${sha256(manifest)}`;
  const now = new Date().toISOString();

  wrangler("d1", "migrations", "apply", "DB", "--local");
  const dir = mkdtempSync(join(tmpdir(), "conformance-"));
  for (const f of files) {
    const path = join(dir, f.digest.slice(7));
    writeFileSync(path, FILES[f.path]!);
    wrangler("r2", "object", "put", `plug-anything-skill-files/files/${f.digest.slice(7)}`, "--local", "--file", path);
  }
  const statements = [
    `DELETE FROM skill_files WHERE version_digest IN (SELECT digest FROM skill_versions WHERE skill_id = ${sql(ID)})`,
    `DELETE FROM skills WHERE id = ${sql(ID)}`,
    `DELETE FROM skill_versions WHERE skill_id = ${sql(ID)}`,
    `INSERT INTO skill_versions (digest, skill_id, manifest, created_at) VALUES (${sql(version)}, ${sql(ID)}, ${sql(manifest)}, ${sql(now)})`,
    `INSERT INTO skills (id, name, description, license, current_version, created_at, updated_at, on_behalf_of)
     VALUES (${sql(ID)}, 'boil-an-egg', 'Boil an egg.', 'MIT', ${sql(version)}, ${sql(now)}, ${sql(now)}, 'conformance')`,
    ...files.map(
      (f) => `INSERT INTO skill_files (version_digest, path, sha256, size) VALUES (${sql(version)}, ${sql(f.path)}, ${sql(f.digest.slice(7))}, ${f.size})`,
    ),
  ];
  wrangler("d1", "execute", "DB", "--local", "--command", statements.join(";\n"));
}

async function waitForHealth(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://localhost:${PORT}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("wrangler dev did not start");
}

async function main(): Promise<void> {
  seed();
  if (process.argv[2] === "seed") return;
  const dev = spawn("npx", ["wrangler", "dev", "--local", "--port", String(PORT)], { stdio: "ignore", detached: true });
  try {
    await waitForHealth();
    const url = `http://localhost:${PORT}/s/${ID}/mcp`;
    const scenarios = execFileSync("npx", ["-y", RUNNER, "list"], { encoding: "utf8" })
      .split("\n")
      .map((l) => /^\s*-?\s*([a-z0-9-]*skills[a-z0-9-]*)/.exec(l)?.[1])
      .filter((s): s is string => s !== undefined);
    if (scenarios.length === 0) throw new Error("no SEP-2640 scenarios found in the runner's list");
    let failed = 0;
    for (const scenario of scenarios) {
      try {
        execFileSync("npx", ["-y", RUNNER, "server", "--url", url, "--scenario", scenario], { stdio: "inherit" });
      } catch {
        failed++;
      }
    }
    console.log(`${scenarios.length - failed}/${scenarios.length} SEP-2640 scenarios passed`);
    process.exitCode = failed === 0 ? 0 : 1;
  } finally {
    process.kill(-dev.pid!);
  }
}

await main();
