import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import { parseFilter, parsePath } from "../src/hub/ard/filter";
import { jcs, wellFormed } from "../src/hub/ard/jcs";
import { invalidateRegistryCache } from "../src/hub/registry/cache";
import { fakeAiAndVectorize, seedScore } from "./fakes";
import ardSchema from "./schemas/ard-entry.schema.json";
import { validate } from "./schemas/validate";

type Schema = Record<string, unknown>;
type Manifest = { contributor: string; subject: Schema; attestations?: { type: string; uri: string; digest: string; size: number }[]; provenance?: Schema[]; signature?: Record<string, string> };
type Entry = { identifier: string; type: string; url: string; digest?: string; trustManifests?: Manifest[]; representativeQueries?: string[]; tags?: string[]; score?: number };
type Catalog = { specVersion: string; host: Schema; entries: Entry[] };
const schema = ardSchema as unknown as Schema;
const check = (def: string, v: unknown) => validate(schema, { $ref: `#/$defs/${def}` }, v);

const APP_URL = env.APP_URL;
const HOST = new URL(APP_URL).hostname;
const secrets = env as unknown as { ARD_SIGNING_KEY?: string };
let ip = 0;
const get = (path: string) => exports.default.fetch(`http://x${path}`, { headers: { "cf-connecting-ip": `10.7.0.${++ip}` } });
const post = (path: string, body: unknown) =>
  exports.default.fetch(`http://x${path}`, { method: "POST", headers: { "cf-connecting-ip": `10.7.0.${++ip}` }, body: typeof body === "string" ? body : JSON.stringify(body) });
const catalog = async () => (await get("/.well-known/ai-catalog.json")).json<Catalog>();
const skill = (c: Catalog, id: string) => c.entries.find((e) => e.identifier === `urn:air:${HOST}:${id}:skill`)!;
const sha256 = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function ingest(id: string, origin?: { repo: string; commit: string }) {
  const name = id.split("/").pop()!;
  const bytes = new TextEncoder().encode(`---\nname: ${name}\ndescription: Do ${name}.\nlicense: MIT\n---\n\n# ${name}\n`);
  await ingestSkill(env, { id, files: [{ path: "SKILL.md", bytes }] }, { onBehalfOf: "simonediroma", sources: [] });
  if (origin) await env.DB.prepare("UPDATE skills SET origin_repo = ?, origin_commit = ? WHERE id = ?").bind(origin.repo, origin.commit, id).run();
}

beforeEach(async () => {
  await env.DB.batch(["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await Promise.all((await env.CACHE.list()).keys.map((k) => env.CACHE.delete(k.name)));
  fakeAiAndVectorize();
});
afterEach(() => {
  delete secrets.ARD_SIGNING_KEY;
});

describe("AI Catalog / ARD manifest (M26)", () => {
  it("serves one valid ARD document at both well-known paths", async () => {
    await ingest("marketing/cold-email");
    await ingest("cooking/fry-an-egg");
    const [a, b] = await Promise.all([get("/.well-known/ai-catalog.json"), get("/.well-known/ard.json")]);
    expect(a.headers.get("content-type")).toBe("application/ai-catalog+json");
    expect(a.headers.get("access-control-allow-origin")).toBe("*");
    const text = await a.text();
    expect(await b.text()).toBe(text);
    const body = JSON.parse(text) as Catalog;
    expect(check("ArdManifest", body)).toEqual([]);
    expect(body.specVersion).toBe("0.9");
    expect(new Set(body.entries.map((e) => e.identifier)).size).toBe(body.entries.length);
    expect(skill(body, "marketing/cold-email")).toMatchObject({ type: "application/agent-skills+md", url: `${APP_URL}/.well-known/agent-skills/cold-email/SKILL.md`, tags: ["marketing", "MIT"] });
  });

  it("the digest is that of the bytes served at url", async () => {
    await ingest("cooking/fry-an-egg");
    const e = skill(await catalog(), "cooking/fry-an-egg");
    const res = await get(new URL(e.url).pathname);
    expect(e.digest).toBe(`sha256:${await sha256(await res.arrayBuffer())}`);
  });

  it("takes representative queries from the measured tasks, and none when there are fewer than two", async () => {
    await ingest("cooking/fry-an-egg");
    await seedScore("cooking/fry-an-egg");
    expect(skill(await catalog(), "cooking/fry-an-egg").representativeQueries).toBeUndefined();
    await env.DB.prepare("UPDATE test_runs SET plan = ?").bind(JSON.stringify({ tasks: [{ prompt: "Fry\n an egg" }, { prompt: "Fry two eggs" }, { prompt: "x".repeat(400) }] })).run();
    await invalidateRegistryCache(env);
    expect(skill(await catalog(), "cooking/fry-an-egg").representativeQueries).toEqual(["Fry an egg", "Fry two eggs"]);
  });

  it("every hub entry's url answers, and is advertised in robots.txt and in pages", async () => {
    for (const e of (await catalog()).entries) if (e.type !== "application/ai-registry+json") expect((await get(new URL(e.url).pathname)).status, e.url).toBe(200);
    expect((await get("/mcp/server-card")).headers.get("content-type")).toBe("application/mcp-server-card+json");
    expect(await (await get("/robots.txt")).text()).toContain(`Agentmap: ${APP_URL}/.well-known/ai-catalog.json`);
    expect(await (await get("/")).text()).toContain('<link rel="ai-catalog" type="application/ai-catalog+json" href="/.well-known/ai-catalog.json">');
  });
});

describe("evaluation attestations (M27)", () => {
  it("links the scores by digest: the document served is the one the catalog names", async () => {
    await ingest("marketing/cold-email", { repo: "octo/skills", commit: "a".repeat(40) });
    await seedScore("marketing/cold-email", { with: 90, without: 50 });
    await seedScore("marketing/cold-email", { model: "openai:gpt-5-mini", with: 40, without: 60 });
    const body = await catalog();
    expect(check("ArdManifest", body)).toEqual([]);
    const e = skill(body, "marketing/cold-email");
    const [m] = e.trustManifests!;
    expect(m).toMatchObject({ contributor: `https://${HOST}`, subject: { identifier: e.identifier, type: e.type, digest: e.digest } });
    expect(m!.signature).toBeUndefined();
    expect(m!.provenance).toEqual([{ relation: "publishedFrom", sourceId: `https://github.com/octo/skills/tree/${"a".repeat(40)}` }]);
    const a = m!.attestations![0]!;
    expect(a.type).toBe("io.pluganything/evaluation");
    const bytes = await (await get(new URL(a.uri).pathname)).arrayBuffer();
    expect(a).toMatchObject({ digest: `sha256:${await sha256(bytes)}`, size: bytes.byteLength });
    const st = JSON.parse(new TextDecoder().decode(bytes));
    expect(st._type).toBe("https://in-toto.io/Statement/v1");
    expect(`sha256:${st.subject[0].digest.sha256}`).toBe(e.digest);
    // Per model, losses included, never an average.
    expect(st.predicate.results.map((r: Schema) => [r.model, r.scoreWith, r.scoreWithout])).toEqual([["anthropic:claude-haiku-5-5", 90, 50], ["openai:gpt-5-mini", 40, 60]]);
  });

  it("an unmeasured skill carries no manifest, and unknown evaluations are 404", async () => {
    await ingest("cooking/fry-an-egg");
    expect(skill(await catalog(), "cooking/fry-an-egg").trustManifests).toBeUndefined();
    for (const f of [`${"0".repeat(64)}.json`, "nope.json"]) expect((await get(`/attestations/skills/${f}`)).status).toBe(404);
  });

  it("signs with did-web-v1: the signature verifies with the key in the DID document", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
    secrets.ARD_SIGNING_KEY = JSON.stringify(jwk);
    await ingest("cooking/fry-an-egg");
    await seedScore("cooking/fry-an-egg");
    const text = await (await get("/.well-known/ai-catalog.json")).text();
    expect(check("ArdManifest", JSON.parse(text))).toEqual([]);
    const didText = await (await get("/.well-known/did.json")).text();
    for (const t of [text, didText]) expect(t).not.toContain(jwk.d!);
    const didDoc = JSON.parse(didText);
    const m = skill(JSON.parse(text), "cooking/fry-an-egg").trustManifests![0]!;
    const { jws, ...signature } = m.signature!;
    const [header, middle, sig] = jws!.split(".");
    expect(middle).toBe("");
    const head = JSON.parse(new TextDecoder().decode(fromB64url(header!)));
    expect(head).toEqual({ alg: "ES256", typ: "ai-catalog-trust-manifest+jws", kid: didDoc.verificationMethod[0].id });
    expect([m.contributor, signature.signer, didDoc.id]).toEqual(Array(3).fill(`did:web:${HOST}`));
    const key = await crypto.subtle.importKey("jwk", didDoc.verificationMethod[0].publicKeyJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const verify = (payload: unknown) => {
      const p = btoa(String.fromCharCode(...new TextEncoder().encode(jcs(payload)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromB64url(sig!), new TextEncoder().encode(`${header}.${p}`));
    };
    expect(await verify({ ...m, signature })).toBe(true);
    expect(await verify({ ...m, signature, subject: { ...m.subject, digest: "sha256:0" } })).toBe(false);
  });

  it("without a usable key: unsigned, no DID document, and the value is never logged", async () => {
    expect((await get("/.well-known/did.json")).status).toBe(404);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    secrets.ARD_SIGNING_KEY = '{"kty":"EC","d":"super-private"}';
    expect((await get("/.well-known/did.json")).status).toBe(404);
    expect((await get("/.well-known/ai-catalog.json")).status).toBe(200);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain("super-private");
  });

  it("jcs follows RFC 8785", () => {
    expect(jcs({ "\u20ac": 1, "\r": 2, b: [1e21, 0.000001, -0, "\u000f\"\\"], a: undefined })).toBe('{"\\r":2,"b":[1e+21,0.000001,0,"\\u000f\\"\\\\"],"\u20ac":1}');
    expect(wellFormed("a\ud800b")).toBe("a\ufffdb");
  });
});

describe("POST /ard/search (M28)", () => {
  const search = async (body: unknown) => {
    const res = await post("/ard/search", body);
    expect(res.status, await res.clone().text()).toBe(200);
    return res.json<{ results: Entry[]; pageToken?: string; referrals?: unknown[] }>();
  };
  const match = (...list: [string, number][]) =>
    vi.spyOn(env.VECTORIZE, "query").mockResolvedValue({ matches: list.map(([id, score]) => ({ id, score })), count: list.length } as never);

  it("ranks by similarity only, with the score 0–100, and drops what is irrelevant or gone", async () => {
    for (const id of ["a/one", "a/two", "a/far"]) await ingest(id);
    await seedScore("a/two", { with: 100, without: 0 }); // a high gain must not lift it
    match(["a/two", 0.6], ["a/one", 0.81], ["a/far", 0.2], ["a/deleted", 0.8]);
    const { results } = await search({ query: { text: "one" } });
    expect(results.map((r) => [r.identifier, r.score])).toEqual([[`urn:air:${HOST}:a/one:skill`, 81], [`urn:air:${HOST}:a/two:skill`, 60]]);
    expect(results[0]).toMatchObject({ source: `${APP_URL}/ard`, updatedAt: expect.any(String) });
    expect(results[1]!.trustManifests).toHaveLength(1);
    for (const { score: _, ...r } of results) expect(check("ArdEntry", r)).toEqual([]);
  });

  it("pages, and pageSize 0 returns nothing", async () => {
    for (const id of ["a/one", "a/two", "a/three"]) await ingest(id);
    match(["a/one", 0.9], ["a/two", 0.8], ["a/three", 0.7]);
    const p1 = await search({ query: { text: "x" }, pageSize: 2 });
    expect([p1.results.length, p1.pageToken]).toEqual([2, "2"]);
    const p2 = await search({ query: { text: "x" }, pageSize: 2, pageToken: p1.pageToken, federation: "referrals" });
    expect([p2.results.length, p2.pageToken, p2.referrals]).toEqual([1, undefined, []]);
    expect(await search({ query: { text: "x" }, pageSize: 0 })).toEqual({ results: [] });
  });

  it("filters", async () => {
    for (const id of ["marketing/one", "cooking/two"]) await ingest(id);
    match(["marketing/one", 0.9], ["cooking/two", 0.8]);
    const ids = async (filter: unknown) => (await search({ query: { text: "x", filter } })).results.map((r) => r.identifier.split(":")[3]);
    expect(await ids({ tags: ["cooking", "other"] })).toEqual(["cooking/two"]);
    expect(await ids({ publisher: HOST, type: ["application/agent-skills+md"] })).toHaveLength(2);
    expect(await ids({ type: ["application/mcp-server-card+json"] })).toEqual([]);
    expect(await ids({ "$.tags[*]": "marketing" })).toEqual(["marketing/one"]);
  });

  it("answers errors in the ARD shape and in ours", async () => {
    const bad = [{}, { query: {} }, { query: { text: " " } }, { query: { text: "x" }, pageSize: 101 }, { query: { text: "x" }, federation: "all" }, { query: { text: "x" }, pageToken: "x" }, { query: { text: "x", filter: { nope: 1 } } }, "not json", "[]"];
    for (const b of bad) {
      const res = await post("/ard/search", b);
      expect(res.status, JSON.stringify(b)).toBe(400);
      expect(await res.json()).toEqual({ error: { code: "invalid_request", message: expect.any(String) }, errorCode: "INVALID_ARGUMENT", message: expect.any(String) });
    }
    expect((await post("/ard/search", "x".repeat(17_000))).status).toBe(413);
    // Other routes keep the project's shape alone.
    expect(Object.keys(await (await get("/attestations/skills/x.json")).json<object>())).toEqual(["error"]);
  });

  it("is rate limited per IP", async () => {
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await exports.default.fetch("http://x/ard/search", { method: "POST", headers: { "cf-connecting-ip": "10.77.0.1" }, body: "{}" })).status;
    expect(last).toBe(429);
  });

  it("accepts only the filter path profile", () => {
    expect(parsePath("$.a['b c'][*].*")).toHaveLength(4);
    for (const p of ["$", "$..a", "$[0]", "$[1:2]", "$[?(@.a)]", "$['a','b']", "$.a b", "$.a["]) expect(() => parsePath(p), p).toThrow();
    const e = { identifier: "urn:air:h:x:skill", type: "t", url: "u", metadata: { n: 1, a: null } };
    expect(parseFilter({ "$.metadata.n": 1 })(e)).toBe(true);
    expect(parseFilter({ "$.metadata.n": "1" })(e)).toBe(false);
    expect(parseFilter({ "$.metadata.a": null })(e)).toBe(true);
    expect(parseFilter({ "$.metadata.missing": null })(e)).toBe(false);
    expect(parseFilter({ "$.metadata.constructor": "x" })(e)).toBe(false);
  });
});

describe("GET /ard/agents (M30)", () => {
  type List = { items: Entry[]; total: number; pageToken?: string };
  const list = async (params: Record<string, string> = {}) => {
    const res = await get(`/ard/agents?${new URLSearchParams(params)}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return res.json<List>();
  };
  const names = (l: List) => l.items.map((e) => e.identifier.split(":")[3]);

  it("lists the skills the search covers as valid entries, in pages, with the total", async () => {
    for (const id of ["a/one", "a/two", "b/three"]) await ingest(id);
    const p1 = await list({ pageSize: "2" });
    expect([names(p1), p1.total, p1.pageToken]).toEqual([["a/one", "a/two"], 3, "2"]);
    for (const e of p1.items) expect(check("ArdEntry", e)).toEqual([]);
    const p2 = await list({ pageSize: "2", pageToken: "2" });
    expect([names(p2), p2.total, p2.pageToken]).toEqual([["b/three"], 3, undefined]);
    expect(await list({ pageToken: "50" })).toEqual({ items: [], total: 3 });
  });

  it("filters with the Appendix A expression and orders", async () => {
    for (const id of ["a/one", "a/two", "b/three"]) await ingest(id);
    await env.DB.batch([
      env.DB.prepare("UPDATE skills SET created_at = '2026-01-01T00:00:00.000Z', updated_at = '2026-03-01T00:00:00.000Z' WHERE id = 'a/one'"),
      env.DB.prepare("UPDATE skills SET created_at = '2026-02-01T00:00:00.000Z', updated_at = '2026-02-01T00:00:00.000Z' WHERE id = 'a/two'"),
    ]);
    await invalidateRegistryCache(env);
    const type = "application/agent-skills+md";
    expect(names(await list({ filter: "displayName = 'ONE'" }))).toEqual(["a/one"]);
    expect(names(await list({ filter: `type = 'x/y, ${type}' AND publisherId = ${HOST}` }))).toHaveLength(3);
    expect(names(await list({ filter: "type = 'x/y'" }))).toEqual([]);
    expect(names(await list({ filter: "createdAfter > '2026-01-15' AND updatedAfter = '2026-02-15T00:00:00Z'" }))).toEqual(["b/three"]);
    expect(names(await list({ orderBy: "displayName" }))).toEqual(["a/one", "b/three", "a/two"]);
    expect(names(await list({ orderBy: "updatedAt DESC" }))).toEqual(["b/three", "a/one", "a/two"]);
    expect(names(await list({ orderBy: "type desc, created_at" }))).toEqual(["a/one", "a/two", "b/three"]);
  });

  it("shows a new skill at once: ingest drops the cached list", async () => {
    await ingest("a/one");
    expect((await list()).total).toBe(1);
    await ingest("a/two");
    expect((await list()).total).toBe(2);
  });

  it("answers bad parameters in the ARD shape", async () => {
    const bad: Record<string, string>[] = [
      { pageSize: "101" }, { pageSize: "-1" }, { pageSize: "x" }, { pageToken: "x" }, { orderBy: "nope" }, { orderBy: "displayName UP" },
      ...["nope = 'x'", "type > 'x'", "type = 'x' OR type = 'y'", "type = 'x", "type", "type = ''", "createdAfter > 'soon'", "type = 'x' AND", "x".repeat(2001)].map((filter) => ({ filter })),
    ];
    for (const p of bad) {
      const res = await get(`/ard/agents?${new URLSearchParams(p)}`);
      expect(res.status, JSON.stringify(p).slice(0, 80)).toBe(400);
      expect(await res.json()).toMatchObject({ errorCode: "INVALID_ARGUMENT" });
    }
  });
});

describe("POST /ard/explore (M30)", () => {
  type Facets = Record<string, { buckets: { value: string; count: number }[]; otherCount?: number }>;
  const explore = async (facets: unknown[], query?: unknown) => {
    const res = await post("/ard/explore", { ...(query ? { query } : {}), resultType: { facets } });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await res.json<{ resultType: string; facets: Facets }>();
    expect(body.resultType).toBe("facets");
    return body.facets;
  };

  it("counts the whole catalog without a query", async () => {
    for (const id of ["cooking/one", "cooking/two", "marketing/three"]) await ingest(id);
    const f = await explore([{ field: "tags" }, { field: "publisher" }, { field: "$.tags[*]", limit: 1 }]);
    expect(f.tags).toEqual({ buckets: [{ value: "MIT", count: 3 }, { value: "cooking", count: 2 }, { value: "marketing", count: 1 }] });
    expect(f.publisher).toEqual({ buckets: [{ value: HOST, count: 3 }] });
    // Every entry has a tag beyond the first bucket: entries are counted, not buckets.
    expect(f["$.tags[*]"]).toEqual({ buckets: [{ value: "MIT", count: 3 }], otherCount: 3 });
    expect((await explore([{ field: "tags", minCount: 2 }])).tags!.buckets.map((b) => b.value)).toEqual(["MIT", "cooking"]);
    expect((await explore([{ field: "version" }])).version).toEqual({ buckets: [] });
  });

  it("counts the set Search matches: same cutoff, same filters", async () => {
    for (const id of ["a/one", "a/two", "b/far"]) await ingest(id);
    vi.spyOn(env.VECTORIZE, "query").mockResolvedValue({ matches: [{ id: "a/one", score: 0.8 }, { id: "a/two", score: 0.7 }, { id: "b/far", score: 0.1 }], count: 3 } as never);
    expect((await explore([{ field: "tags" }], { text: "x" })).tags!.buckets).toEqual([{ value: "MIT", count: 2 }, { value: "a", count: 2 }]);
    expect((await explore([{ field: "displayName" }], { text: "x", filter: { displayName: "two" } })).displayName!.buckets).toEqual([{ value: "two", count: 1 }]);
    expect((await explore([{ field: "displayName" }], { filter: { tags: "b" } })).displayName!.buckets).toEqual([{ value: "far", count: 1 }]);
  });

  it("answers bad requests in the ARD shape", async () => {
    const ok = { facets: [{ field: "type" }] };
    const bad = [
      {}, { resultType: "facets" }, { resultType: {} }, { resultType: { facets: [] } }, { resultType: { facets: [{}] } }, { resultType: { facets: [{ field: "nope" }] } },
      { resultType: { facets: [{ field: "type", limit: 0 }] } }, { resultType: { facets: [{ field: "type", minCount: 1.5 }] } }, { resultType: { facets: [{ field: "type" }, { field: "type" }] } },
      { resultType: { facets: Array.from({ length: 11 }, (_, i) => ({ field: `$.a${i}` })) } }, { resultType: ok, query: "x" }, { resultType: ok, query: { text: " " } }, { resultType: ok, query: { filter: [] } },
    ];
    for (const b of bad) {
      const res = await post("/ard/explore", b);
      expect(res.status, JSON.stringify(b).slice(0, 80)).toBe(400);
      expect(await res.json()).toMatchObject({ errorCode: "INVALID_ARGUMENT" });
    }
  });

  it("is rate limited per IP", async () => {
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await exports.default.fetch("http://x/ard/explore", { method: "POST", headers: { "cf-connecting-ip": "10.78.0.1" }, body: "{}" })).status;
    expect(last).toBe(429);
  });
});
