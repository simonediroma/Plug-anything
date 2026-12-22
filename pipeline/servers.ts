// PR check for config/servers.json (M24, CR-9): the company MCP servers a company instance lists in its registry.
// Usage: npx tsx pipeline/servers.ts [config/servers.json]. Exits 1 with each reason; never prints a value from the file.
// Rules: the vendored server.json schema 2025-12-11, then the Worker's own listing rules (listedErrors: https remotes,
// no credential-carrying field, the hub's skill namespace reserved), then unique names.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listedErrors } from "../worker/src/hub/registry/listed";
import { validate } from "../worker/test/schemas/validate";

type Schema = Record<string, unknown>;
const SCHEMA = JSON.parse(readFileSync(join(import.meta.dirname, "../worker/test/schemas/server.schema.json"), "utf8")) as Schema;

export function checkServers(entries: unknown): string[] {
  if (!Array.isArray(entries)) return ["config/servers.json must be an array of server.json objects"];
  const seen = new Map<string, number>();
  return entries.flatMap((entry, i) => {
    const at = `config/servers.json[${i}]`;
    // Schema messages carry paths and schema text, never the value.
    const errs = validate(SCHEMA, SCHEMA, entry).map((e) => `${at}: schema: ${e}`);
    errs.push(...listedErrors(entry).map((e) => `${at}: ${e}`));
    const name = (entry as { name?: unknown } | null)?.name;
    if (typeof name === "string") {
      if (seen.has(name)) errs.push(`${at}: duplicate name (same as [${seen.get(name)}]): names must be unique`);
      else seen.set(name, i);
    }
    return errs;
  });
}

export function checkServersFile(path: string): string[] {
  let entries: unknown;
  try {
    entries = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return [`${path} is not valid JSON`];
  }
  return checkServers(entries);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const errors = checkServersFile(process.argv[2] ?? "config/servers.json");
  for (const e of errors) console.log(e);
  if (errors.length) process.exit(1);
  console.log("config/servers.json: ok");
}
