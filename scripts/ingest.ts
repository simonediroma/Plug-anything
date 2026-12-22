// Usage: npm run ingest -- <path>...
// Each <path> is a skill folder (contains SKILL.md) or a root to scan (skills/, meta-skill/).
// The skill id is the folder path below its root, e.g. skills/cooking/fry-an-egg → cooking/fry-an-egg.
// PROVENANCE.json is sent as `provenance`, not as a skill file.
// Env: INGEST_URL (default http://localhost:8787), INGEST_TOKEN (required),
// ON_BEHALF_OF (optional: the PR author set by CI, overrides PROVENANCE.json),
// ON_BEHALF_OF_ID (optional, CI only: that author's GitHub numeric id, sent as `onBehalfOfId` next to the provenance),
// CF_ACCESS_CLIENT_ID + CF_ACCESS_CLIENT_SECRET (optional: a company instance's Access service token, sent when both are set).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((p) => statSync(join(dir, p)).isFile())
    .map((p) => p.split(sep).join("/"));
}

function findSkills(path: string): string[] {
  if (existsSync(join(path, "SKILL.md"))) return [path];
  return readdirSync(path, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => findSkills(join(path, d.name)));
}

async function main(): Promise<void> {
  const url = `${process.env.INGEST_URL ?? "http://localhost:8787"}/admin/ingest`;
  const token = process.env.INGEST_TOKEN;
  if (!token) throw new Error("INGEST_TOKEN is not set");
  const paths = process.argv.slice(2);
  if (paths.length === 0) throw new Error("Usage: npm run ingest -- <skill folder or root>...");
  const idEnv = process.env.ON_BEHALF_OF_ID;
  if (idEnv && !/^[1-9][0-9]{0,15}$/.test(idEnv)) throw new Error("ON_BEHALF_OF_ID must be a GitHub user id");
  // The id and the login describe the same account: never pair a CI id with a login taken from the file.
  if (idEnv && !process.env.ON_BEHALF_OF) throw new Error("ON_BEHALF_OF_ID needs ON_BEHALF_OF");
  const onBehalfOfId = idEnv ? Number(idEnv) : undefined;
  const { CF_ACCESS_CLIENT_ID: accessId, CF_ACCESS_CLIENT_SECRET: accessSecret } = process.env;
  const access: Record<string, string> = accessId && accessSecret ? { "cf-access-client-id": accessId, "cf-access-client-secret": accessSecret } : {};

  let failed = 0;
  for (const dir of paths.flatMap(findSkills)) {
    const id = relative(process.cwd(), dir).split(sep).slice(1).join("/");
    if (!existsSync(join(dir, "PROVENANCE.json"))) {
      console.log(`skip ${id}: PROVENANCE.json is missing`);
      failed++;
      continue;
    }
    const provenance = JSON.parse(readFileSync(join(dir, "PROVENANCE.json"), "utf8")) as Record<string, unknown>;
    if (process.env.ON_BEHALF_OF) provenance.onBehalfOf = process.env.ON_BEHALF_OF;
    const files = listFiles(dir)
      .filter((p) => p !== "PROVENANCE.json")
      .map((p) => ({ path: p, contentBase64: readFileSync(join(dir, p)).toString("base64") }));
    const res = await fetch(url, {
      method: "POST",
      headers: { ...access, authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ id, files, provenance, onBehalfOfId }),
    });
    const text = await res.text();
    console.log(`${res.status} ${id} ${text}`);
    if (!res.ok) failed++;
  }
  if (failed) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
