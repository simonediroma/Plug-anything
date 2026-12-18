# SEP-2640 conformance (M2)

Every ingested skill is its own SEP-2640 server at `/s/<skill-id>/mcp` (`worker/src/skills/`). The official MCP conformance runner checks one of them against `wrangler dev`.

## Run

```bash
npm run conformance           # seed fixture → wrangler dev --local → SEP-2640 scenarios → stop dev
npm run conformance -- seed   # only seed the fixture into local D1/R2
```

What `scripts/conformance.ts` does:

1. Applies local D1 migrations and writes the fixture skill `conformance/boil-an-egg` straight into local D1 (`skills`, `skill_versions`, `skill_files`) and R2 (`files/<sha256>`), with the same canonical manifest as ingest. It bypasses `POST /admin/ingest` because ingest needs Workers AI and Vectorize, which exist only remotely.
2. Starts `wrangler dev --local` on port 8787 (`--local` disables remote bindings: no Cloudflare token needed).
3. Runs every scenario whose name contains `skills` from `npx @modelcontextprotocol/conformance@0.2.0-alpha.12 list` against `http://localhost:8787/s/conformance/boil-an-egg/mcp`. The runner writes its reports to `results/`: do not commit them.
4. Exits non-zero if any scenario fails.

The runner version is pinned in the script; bump it deliberately.

## Manual check

With the fixture seeded and `npx wrangler dev --local` running:

```bash
curl -s -X POST localhost:8787/s/conformance/boil-an-egg/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"skills/list","params":{}}'
```

Expected behaviour (also covered by `worker/test/skills.test.ts`):

- `initialize` declares `capabilities.extensions["io.modelcontextprotocol/skills"]`
- `skills/list` / `skills/get` return the stored manifest of the current version
- `resources/read` of a file not in the manifest → JSON-RPC `-32602`
- unknown skill id → HTTP 404 `{ "error": { "code": "not_found", … } }`
- `GET` → 405 (stateless server, no SSE stream)

## Last run (2026-12-18)

Verify workflow run 50320026126 (Actions → Verify → `conformance`), runner `0.2.0-alpha.12`: **3/3 SEP-2640 scenarios passed, 0 warnings** — `skills-directory` 1/1, `skills-enumeration` 32/32, `skills-manifest` 6/6. The earlier run (50310205375) had two SHOULD warnings (SKILL.md resource name/description vs frontmatter), fixed by `listResources` in `worker/src/skills/source.ts` (#28).
