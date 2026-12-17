# Spike M2 — SEP-2640 server per skill

**Kind:** INVESTIGATION
**Status:** RESOLVED
**Macro blocked:** M2 — SEP-2640 server per skill (`/s/<skill-id>/mcp`)
**Created by:** /cdp:spec-to-code on 2026-12-17

---

## Open question

Can `@olaservo/ext-skills` 0.16.0 (peer `@modelcontextprotocol/server` ^2) run inside a Cloudflare Worker, serving many skills from one Worker over Streamable HTTP, with skill files read from R2/D1 instead of the filesystem? If not, what must be ported from the official Python SDK (python-sdk#3485) or written against the raw MCP server SDK?

## Why it blocks M2

The whole macro (files, handler shape, manifest generation, `skills/list` / `skills/get` / `resources/read`) depends on whether we wrap the library or implement the SEP-2640 methods ourselves.

## Hypotheses to verify

- `@modelcontextprotocol/server` v2 exposes a fetch/Web-standard Streamable HTTP transport usable in Workers (no Node `http`).
- `@olaservo/ext-skills` reads skills through a pluggable source, or can be given in-memory/R2-backed content instead of a directory.
- One server instance per request, keyed by the path's skill id, is acceptable for latency (cold path < 50 ms CPU).
- The official SEP-2640 conformance tests (`sep-2640.yaml`) can run against `wrangler dev`.

## Expected output (fill in after investigation)

**Status:** RESOLVED (2026-12-17)

**Decision made:**
Use the official SDK, not `@olaservo/ext-skills`. `@modelcontextprotocol/server` 2.5.0 ships SEP-2640 itself as the subpath `@modelcontextprotocol/server/ext/skills` (`SkillsExtension`, `SkillSource`, `skillEntry`, `SKILL_LIMITS`). M2 implements one `SkillSource` per skill backed by D1 (manifest) + R2 (files by sha256), attaches it with `new SkillsExtension({ source }).attach(server)`, and serves it through `createMcpHandler(factory)` (fetch-shaped, one server instance per request) at `/s/<skill-id>/mcp`.

Verified in `wrangler dev` (workerd, `nodejs_compat`, compatibility date 2026-12-01) with a prototype of ~50 lines: `initialize` declares `extensions["io.modelcontextprotocol/skills"]`; `skills/list` and `skills/get` return `{uri, frontmatter, resources[{uri, digest "sha256:…", size}]}`; `resources/read` returns the file; an unknown file returns JSON-RPC `-32602 Resource not found`; an unknown skill id gets the router's HTTP 404. Bundle: 785 KiB raw / 160 KiB gzip.

**Discarded alternative:**
`@olaservo/ext-skills` 0.16.0: its discovery reads the filesystem (`node:fs`, `node:path`); only its handler builders are pure, and serving from memory needs snapshot fields filled by hand. It duplicates what the official SDK now provides and is not maintained by the SDK team. Hand-writing the SEP-2640 methods on the raw server is also discarded: the SDK already enforces limits, frontmatter rules and the method shapes.

**Technical constraints discovered:**
- Pin `@modelcontextprotocol/server` exactly (2.5.0); `SkillsExtension.attach` is marked `@experimental` (wiring may change in a minor release).
- `compatibility_flags = ["nodejs_compat"]` and a compatibility date ≥ 2025-05-05 (otherwise no `WeakRef`, and catalog change notifications are not tracked).
- `createMcpHandler` serves 2025-era traffic statelessly by default (`legacy: 'stateless'`): GET/DELETE answer 405. No sessions, so nothing to keep between requests — fits Workers.
- `skillEntry(skillPath, files)` computes digests from all file bytes: call it at **ingest** (M1) and store the result in D1; at request time `list`/`get` return the stored entry, never recompute.
- A `SkillSource` read is not checked against the published digest (only `SkillCatalog` does that). Integrity comes from R2 keys being the sha256 (M1); `read` must fetch `files/<sha256>` taken from the stored manifest, never by path.
- `SkillReadResult` is `{text, mimeType?}` or `{bytes, mimeType?}`: serve markdown as text, anything else as bytes.
- Not run: the SEP-2640 conformance suite and a CPU-time measurement under load; both move into M2's acceptance criteria.

**Files and patterns found:**

| File / module | What it contains useful for M2 |
|---------------|----------------------------------|
| `@modelcontextprotocol/server/ext/skills` (`dist/extension-*.d.mts`) | `SkillSource {list, get, read, readDirectory?, listResources?}`, `SkillsExtension`, `SkillsOptions {cacheHint, strict, onWarning}`, `SKILL_LIMITS` |
| `@modelcontextprotocol/server` `createMcpHandler` | `createMcpHandler(factory, {legacy, onerror})` → `{fetch(request), close(), notify}` |
| Prototype (not committed, reproduced below) | Per-request: match `/s/<id>/mcp` → `new SkillsExtension({source})` → `createMcpHandler(() => { const s = new McpServer(...); ext.attach(s); return s; }).fetch(req)` |

**New acceptance criteria (if emerged):**
- `initialize` on `/s/<id>/mcp` declares `capabilities.extensions["io.modelcontextprotocol/skills"]`.
- `resources/read` of a file not in the manifest returns JSON-RPC `-32602`, not an HTTP error.
- File bytes are fetched from R2 by the digest in the stored manifest; a missing object is logged and answered as not found.
- The SEP-2640 conformance scenarios pass against `wrangler dev`.

**Impact on other macros:**
- M1: ingest must store the `skillEntry` result (uri, frontmatter, resources with digest/size) per version in D1.
- M4 (proxy) and M9 (registry): reuse the same `SkillSource` factory; no second implementation.
- `docs/architecture.md`, `docs/lessons.md`, `CLAUDE.md` and `project-spec.md` §9 name `@olaservo/ext-skills`: replace with `@modelcontextprotocol/server/ext/skills` (spec change goes through `/cdp:integrate`).

## Appendix — prototype (`src/index.ts`, tested in wrangler dev)

```ts
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { SkillsExtension, skillEntry, type SkillSource } from "@modelcontextprotocol/server/ext/skills";

// Stand-in for D1 (metadata) + R2 (files by sha256): a map skillId -> files.
const STORE: Record<string, Record<string, string>> = {
  "cooking/egg": {
    "SKILL.md": "---\nname: egg\ndescription: Cook an egg. Use when asked to boil or fry an egg.\n---\n# Egg\nSee [guide](references/GUIDE.md).\n",
    "references/GUIDE.md": "# Guide\nBoil 7 minutes.\n",
  },
  "martial-arts/kung-fu": {
    "SKILL.md": "---\nname: kung-fu\ndescription: Basic kung-fu stances. Use when asked about horse stance.\n---\n# Kung fu\n",
  },
};

function sourceFor(id: string): SkillSource {
  const files = STORE[id];
  const entryP = skillEntry(id, files); // digests + sizes + frontmatter checks
  const base = `skill://${id}/`;
  return {
    async list() { return { skills: [await entryP] }; },
    async get(uri) { const e = await entryP; return e.uri === uri ? e : undefined; },
    async read(uri) {
      if (!uri.startsWith(base)) return undefined;
      const text = files[uri.slice(base.length)];
      return text === undefined ? undefined : ({ text, mimeType: "text/markdown" });
    },
  };
}

export default {
  async fetch(req: Request): Promise<Response> {
    const m = new URL(req.url).pathname.match(/^\/s\/(.+)\/mcp$/);
    if (!m || !STORE[m[1]]) return Response.json({ error: { code: "not_found", message: "no skill" } }, { status: 404 });
    const ext = new SkillsExtension({ source: sourceFor(m[1]) });
    const handler = createMcpHandler(() => {
      const s = new McpServer({ name: `plug-anything/${m[1]}`, version: "0.0.0" });
      ext.attach(s);
      return s;
    });
    return handler.fetch(req);
  },
};
```
