# Spike M2 — SEP-2640 server per skill

**Kind:** INVESTIGATION
**Status:** OPEN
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

**Status:** OPEN → change to RESOLVED when complete

**Decision made:**
[TO BE FILLED BY INVESTIGATOR]

**Discarded alternative:**
[TO BE FILLED BY INVESTIGATOR]

**Technical constraints discovered:**
[TO BE FILLED BY INVESTIGATOR]

**Files and patterns found:**

| File / module | What it contains useful for M2 |
|---------------|----------------------------------|
| [TO BE FILLED] | |

**New acceptance criteria (if emerged):**
[TO BE FILLED BY INVESTIGATOR — or "none"]

**Impact on other macros:**
[TO BE FILLED BY INVESTIGATOR — or "none"] (M4, M9, M10, M11 depend on M2)
