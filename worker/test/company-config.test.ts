import { describe, expect, it } from "vitest";
import publicToml from "../../wrangler.toml?raw";
import companyToml from "../../wrangler.company.example.toml?raw";

// M25: the company template must declare the same bindings as the public config, so the two cannot drift.
// A minimal reader for the subset both files use: `[table]` / `[[array]]` headers and `key = value` lines.
type Table = { header: string; entries: Record<string, string> };

function tables(toml: string): Table[] {
  const out: Table[] = [{ header: "", entries: {} }];
  for (const raw of toml.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line);
    if (header) out.push({ header: header[1]!, entries: {} });
    else {
      const kv = /^([A-Za-z0-9_]+)\s*=\s*(.+)$/.exec(line);
      if (kv) out.at(-1)!.entries[kv[1]!] = kv[2]!;
    }
  }
  return out;
}

const unquote = (v: string | undefined) => v?.replace(/^"|"$/g, "");

// Every binding (and each queue consumer, which has no binding name) as "<table>:<name>".
function bindings(toml: string): string[] {
  return tables(toml)
    .filter((t) => t.entries.binding !== undefined || t.header === "queues.consumers")
    .map((t) => `${t.header}:${unquote(t.entries.binding ?? t.entries.queue)}`)
    .sort();
}

const table = (toml: string, header: string) => tables(toml).find((t) => t.header === header)?.entries ?? {};
const vars = (toml: string) => table(toml, "vars");

describe("wrangler.company.example.toml (M25)", () => {
  it("declares the same bindings as wrangler.toml", () => {
    expect(bindings(publicToml).length).toBeGreaterThan(5);
    expect(bindings(companyToml)).toEqual(bindings(publicToml));
  });

  it("keeps the same required secrets, main module, flags and docs rule", () => {
    for (const key of ["main", "compatibility_date", "compatibility_flags"]) expect(table(companyToml, "")[key]).toBe(table(publicToml, "")[key]);
    expect(table(companyToml, "secrets").required).toBe(table(publicToml, "secrets").required);
    expect(table(companyToml, "rules")).toEqual(table(publicToml, "rules"));
    expect(table(companyToml, "d1_databases").migrations_dir).toBe(table(publicToml, "d1_databases").migrations_dir);
  });

  it("sets company mode with the variables the instance needs", () => {
    const v = vars(companyToml);
    expect(unquote(v.INSTANCE_MODE)).toBe("company");
    for (const name of ["APP_URL", "ACCESS_TEAM_DOMAIN", "ACCESS_AUD", "TEST_MODEL", "REFERENCE_MODELS", "REFERENCE_FALLBACKS", "TEST_MONTHLY_CAP_USD"]) {
      expect(v[name], name).toBeDefined();
    }
  });

  it("is never reachable outside Access: no workers.dev, no preview URLs, Worker before assets", () => {
    const top = table(companyToml, "");
    expect(top.workers_dev).toBe("false");
    expect(top.preview_urls).toBe("false");
    expect(table(companyToml, "assets").run_worker_first).toBe("true");
  });

  it("carries placeholders, never the public deployment's ids or domain", () => {
    const ids = [...publicToml.matchAll(/^\s*(?:database_id|id|CF_ZONE_ID)\s*=\s*"([^"]+)"/gm)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(companyToml).not.toContain(id);
    expect(companyToml).not.toContain("pluganything.com");
    expect(companyToml).not.toMatch(/\b[0-9a-f]{32}\b/);
    expect(companyToml).not.toMatch(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/);
  });
});
