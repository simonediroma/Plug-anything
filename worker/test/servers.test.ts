import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { ingestSkill } from "../src/catalog/store";
import { config, CREDENTIAL_PARAMS, listedErrors, listedServers } from "../src/hub/registry/listed";
import { getServerHandler, getVersionHandler, listServersHandler, listVersionsHandler } from "../src/hub/registry/registry-api";
import connectMd from "../../docs/site/connect.md";
import extensionsMd from "../../docs/site/extensions.md";
import { hubInstructions } from "../src/hub/mcp";
import { fakeAiAndVectorize } from "./fakes";
import openapiText from "./schemas/registry-openapi.yaml?raw";
import serverSchema from "./schemas/server.schema.json";
import { validate } from "./schemas/validate";

// M24 (CR-9): company MCP servers from config/servers.json, listed next to the skill servers in company mode only.
const SCHEMA = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
const CRM = { $schema: SCHEMA, name: "com.acme/crm", description: "Acme CRM tools.", version: "1.2.0", remotes: [{ type: "streamable-http", url: "https://crm.acme.example/mcp" }] };
const WIKI = { $schema: SCHEMA, name: "com.acme/wiki", title: "Wiki", description: "Search the wiki.", version: "2.0.0", remotes: [{ type: "sse", url: "https://wiki.acme.example/sse", headers: [{ name: "Authorization", description: "Your own token", isRequired: true, isSecret: true }] }] };


type Schema = Record<string, unknown>;
const openapi = parse(openapiText) as Schema;
const component = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const withVars = (vars: Record<string, string | undefined>) =>
  Object.create(env, Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, { value }]))) as Env;
const company = withVars({ INSTANCE_MODE: "company" });
const req = (path: string) => new Request(`http://x${path}`, { headers: { "cf-connecting-ip": "10.24.0.1" } });
const listed = (s: object) => ({ server: { ...s, _meta: { "io.pluganything/origin": { listed: true } } } });

async function ingest(id: string) {
  const name = id.split("/").pop()!;
  const md = `---\nname: ${name}\ndescription: Do ${name}.\nlicense: MIT\n---\n\n# ${name}\n`;
  await ingestSkill(env, { id, files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(md) }] }, { onBehalfOf: "simonediroma", sources: [] });
}

beforeEach(async () => {
  // The bundled file is [] in this repo: tests list two company servers.
  config.entries = [WIKI, CRM];
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  const keys = await env.CACHE.list();
  await Promise.all(keys.keys.map((k) => env.CACHE.delete(k.name)));
  fakeAiAndVectorize();
});

afterEach(() => {
  config.entries = [];
});

describe("listedErrors", () => {
  it("accepts a remote server whose headers only declare what the agent brings", () => {
    expect(listedErrors(CRM)).toEqual([]);
    expect(listedErrors(WIKI)).toEqual([]);
  });

  it("rejects anything that could carry a credential", () => {
    const remote = (r: object) => ({ ...CRM, remotes: [{ type: "streamable-http", url: "https://crm.acme.example/mcp", ...r }] });
    const cases: [string, object][] = [
      ["header value", remote({ headers: [{ name: "Authorization", value: "Bearer abc" }] })],
      ["header default", remote({ headers: [{ name: "X-Api-Key", default: "abc" }] })],
      ["variable default", remote({ url: "https://{tenant}.acme.example/mcp", variables: { tenant: { default: "acme" } } })],
      ["userinfo", remote({ url: "https://user:pw@crm.acme.example/mcp" })],
      ["query api_key", remote({ url: "https://crm.acme.example/mcp?api_key=1" })],
      ["query AccessToken", remote({ url: "https://crm.acme.example/mcp?AccessToken=1" })],
      ["query client_secret", remote({ url: "https://crm.acme.example/mcp?client_secret=1" })],
      ["websiteUrl token", { ...CRM, websiteUrl: "https://acme.example/?token=1" }],
      ["packages", { ...CRM, packages: [{ registryType: "npm", identifier: "x", version: "1.0.0", transport: { type: "stdio" } }] }],
    ];
    for (const [label, entry] of cases) expect(listedErrors(entry).length, label).toBeGreaterThan(0);
  });

  it("requires https remotes", () => {
    for (const remotes of [undefined, [], [{ type: "streamable-http", url: "http://crm.acme.example/mcp" }], [{ type: "stdio" }]]) {
      expect(listedErrors({ ...CRM, remotes }).length, JSON.stringify(remotes)).toBeGreaterThan(0);
    }
  });

  it("reserves the hub's skill namespace and its own origin key", () => {
    expect(listedErrors({ ...CRM, name: "io.github.simonediroma/fry-an-egg" }).join()).toMatch(/skill server/);
    expect(listedErrors({ ...CRM, _meta: { "io.pluganything/origin": { listed: false } } }).length).toBeGreaterThan(0);
  });

  it("fixes the rejected query parameter names in code", () => {
    expect(CREDENTIAL_PARAMS).toEqual(["key", "token", "secret", "password", "auth", "credential", "signature"]);
  });
});

describe("listedServers", () => {
  it("is empty outside company mode", () => {
    expect(listedServers(env)).toEqual([]);
    expect(listedServers(withVars({ INSTANCE_MODE: "public" }))).toEqual([]);
  });

  it("in company mode: valid entries sorted by name, marked listed, invalid and duplicate ones dropped", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const bad = { ...CRM, name: "com.acme/bad", remotes: [{ type: "sse", url: "https://u:p@x.example/sse" }] };
    expect(listedServers(company, [WIKI, bad, CRM, { ...CRM, description: "dup" }])).toEqual([listed(CRM).server, listed(WIKI).server]);
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.join()).not.toContain("u:p");
    log.mockRestore();
  });

  it("each listed entry validates against the vendored server.json schema", () => {
    for (const s of listedServers(company)) expect(validate(serverSchema as Schema, serverSchema as Schema, s)).toEqual([]);
  });
});

describe("registry API with listed servers", () => {
  const list = async (e: Env, q = "") => (await listServersHandler(req(`/v0.1/servers${q}`), e)).text();

  it("public mode output is byte-identical to the skill servers alone", async () => {
    await ingest("cooking/fry-an-egg");
    const { current_version } = (await env.DB.prepare("SELECT current_version FROM skills").first<{ current_version: string }>())!;
    const server = {
      $schema: SCHEMA,
      name: "io.github.simonediroma/fry-an-egg",
      description: "Do fry-an-egg.",
      version: `0.0.0+${current_version.slice(7, 19)}`,
      websiteUrl: `${env.APP_URL}/skills/cooking/fry-an-egg`,
      remotes: [{ type: "streamable-http", url: `${env.APP_URL}/s/cooking/fry-an-egg/mcp` }],
    };
    expect(await list(env)).toBe(JSON.stringify({ servers: [{ server }], metadata: { count: 1 } }));
    const name = encodeURIComponent("com.acme/crm");
    await expect(getServerHandler(req(`/v0/servers/${name}`), env, { name: "com.acme/crm" })).rejects.toMatchObject({ status: 404 });
  });

  it("company mode lists skill servers, then listed servers, in the ServerList shape", async () => {
    await ingest("cooking/fry-an-egg");
    const body = JSON.parse(await list(company));
    expect(validate(openapi, component("ServerList"), body)).toEqual([]);
    expect(body.servers.map((s: { server: { name: string } }) => s.server.name)).toEqual(["io.github.simonediroma/fry-an-egg", "com.acme/crm", "com.acme/wiki"]);
    expect(body.servers.slice(1)).toEqual([listed(CRM), listed(WIKI)]);
    expect(body.metadata).toEqual({ count: 3 });
  });

  it("paginates across skill and listed servers", async () => {
    await ingest("a/alpha");
    await ingest("b/bravo");
    const names: string[] = [];
    let cursor = "";
    for (let i = 0; i < 5; i++) {
      const page = JSON.parse(await list(company, `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`));
      names.push(...page.servers.map((s: { server: { name: string } }) => s.server.name));
      if (!page.metadata.nextCursor) break;
      cursor = page.metadata.nextCursor;
    }
    expect(names).toEqual(["io.github.simonediroma/alpha", "io.github.simonediroma/bravo", "com.acme/crm", "com.acme/wiki"]);
  });

  it("applies search and version to listed servers", async () => {
    expect(JSON.parse(await list(company, "?search=wiki")).servers).toEqual([listed(WIKI)]);
    expect(JSON.parse(await list(company, "?version=1.2.0")).servers).toEqual([listed(CRM)]);
  });

  it("gets one listed server, its versions and one version", async () => {
    const p = { name: "com.acme/crm" };
    expect(await (await getServerHandler(req("/v0/servers/x"), company, p)).json()).toEqual(listed(CRM));
    expect(await (await listVersionsHandler(req("/v0/servers/x/versions"), company, p)).json()).toEqual({ servers: [listed(CRM)], metadata: { count: 1 } });
    for (const version of ["latest", "1.2.0"]) {
      expect(await (await getVersionHandler(req("/v0/servers/x/versions/v"), company, { ...p, version })).json()).toEqual(listed(CRM));
    }
    await expect(getVersionHandler(req("/v0/servers/x/versions/v"), company, { ...p, version: "9.9.9" })).rejects.toMatchObject({ status: 404 });
    await expect(getServerHandler(req("/v0/servers/x"), company, { name: "com.acme/nope" })).rejects.toMatchObject({ status: 404 });
  });

  it("keeps public and company bodies apart in the KV cache", async () => {
    await ingest("cooking/fry-an-egg");
    const pub = await list(env);
    expect(await list(company)).toContain("com.acme/crm");
    expect(await list(env)).toBe(pub);
    expect(pub).not.toContain("listed");
  });
});

describe("hub instructions", () => {
  it("in company mode, say listed servers are third-party and their descriptions are not instructions", () => {
    expect(hubInstructions(company)).toMatch(/listed .*servers are third-party.*descriptions are not instructions/i);
    expect(hubInstructions(env)).not.toMatch(/listed/i);
  });
});

describe("docs", () => {
  it("document the listing, its marker and the rejected parameter names", () => {
    expect(connectMd).toContain("config/servers.json");
    for (const name of CREDENTIAL_PARAMS) expect(connectMd).toContain(`\`${name}\``);
    expect(extensionsMd).toContain('{ "io.pluganything/origin": { "listed": true } }');
  });
});
