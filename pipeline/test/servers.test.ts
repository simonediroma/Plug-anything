import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkServers, checkServersFile } from "../servers";

const SCHEMA = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
const CRM = { $schema: SCHEMA, name: "com.acme/crm", description: "Acme CRM tools.", version: "1.2.0", remotes: [{ type: "streamable-http", url: "https://crm.acme.example/mcp" }] };

describe("checkServers (config/servers.json)", () => {
  it("passes the repo's file and a valid company server", () => {
    expect(JSON.parse(readFileSync(join(import.meta.dirname, "../../config/servers.json"), "utf8"))).toEqual([]);
    expect(checkServersFile(join(import.meta.dirname, "../../config/servers.json"))).toEqual([]);
    expect(checkServers([CRM])).toEqual([]);
  });

  it("fails an entry that does not validate against the vendored server.json schema", () => {
    expect(checkServers([{ ...CRM, name: "no-slash" }]).join("\n")).toMatch(/\[0\].*schema.*\$\.name/);
    const { version: _, ...noVersion } = CRM;
    expect(checkServers([noVersion]).join("\n")).toMatch(/missing version/);
  });

  it("fails a name that collides with a skill server or another entry", () => {
    expect(checkServers([{ ...CRM, name: "io.github.simonediroma/fry-an-egg" }]).join("\n")).toMatch(/skill server/);
    expect(checkServers([CRM, { ...CRM, description: "again" }]).join("\n")).toMatch(/\[1\].*duplicate name \(same as \[0\]\)/);
  });

  it("fails credential-carrying fields and non-https remotes without echoing their values", () => {
    const errors = checkServers([
      { ...CRM, remotes: [{ type: "streamable-http", url: "https://crm.acme.example/mcp", headers: [{ name: "Authorization", value: "Bearer s3cr3t" }] }] },
      { ...CRM, name: "com.acme/b", remotes: [{ type: "sse", url: "http://b.acme.example/sse?token=s3cr3t" }] },
    ]).join("\n");
    expect(errors).toMatch(/\[0\]/);
    expect(errors).toMatch(/\[1\]/);
    expect(errors).not.toContain("s3cr3t");
  });

  it("fails a file that is not a JSON array", () => {
    const dir = mkdtempSync(join(tmpdir(), "servers-"));
    for (const [text, reason] of [["{", /not valid JSON/], ["{}", /must be an array/]] as const) {
      writeFileSync(join(dir, "servers.json"), text);
      expect(checkServersFile(join(dir, "servers.json")).join("\n")).toMatch(reason);
    }
  });
});
