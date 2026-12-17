# Change Requests

Append-only log. One entry per scope change discovered after the PRD was frozen.
This file is the primary record — a Jira ticket, if one exists, mirrors an entry
here and links back to it; it is never the only place a change is recorded.

---

## CR-1 — M2 — SEP-2640 server per skill — official SDK `ext/skills` replaces `@olaservo/ext-skills`

**Date:** 2026-12-17
**Status:** APPLIED

**Original requirement (from PRD)**
§9 Stack: "SEP-2640 TS SDK `@olaservo/ext-skills` (experimental, Apache-2.0), to be extended or by porting what's missing from the Python SDK." §10: "`@olaservo/ext-skills` compatibility with Workers: not verified."

**Changed requirement**
SEP-2640 is served with `@modelcontextprotocol/server` 2.5.0 `ext/skills` (`SkillSource` on D1 + R2, `createMcpHandler`), verified on workerd. New M2 criteria: extension declared on `initialize`, `-32602` for unknown files, R2 read by manifest digest, conformance scenarios pass.

**Reason**
Spike M2 found the official SDK now ships SEP-2640 with a pluggable source, while `@olaservo/ext-skills` discovers skills from the filesystem.

**Impact**
- Macro affected: M2
- Other macros impacted: M0 (note on dependencies), M3/M4/M9 (reuse `skillSource()`)
- PRD sections to update: §9 Constraints (Stack), §10 Declared Limitations (remove the compatibility item)

**Action taken**
- [x] Macro prompt M2 updated / generated (Step 2)
- [x] PRD section 9 and 10 updated (spec v2.3)
- [ ] Re-run /cdp:spec-to-code for affected macros if scope change is significant

**Jira:** not connected — this entry is authoritative

---

## CR-2 — M6 — Plagiarism check + injection/script scan — LLM scan layer, web search service, red-team gate

**Date:** 2026-12-17
**Status:** APPLIED

**Original requirement (from PRD)**
§3 pipeline: "plagiarism check (against the sources the skill cites and the web) → prompt-injection and dangerous-script scan", tools not chosen.

**Changed requirement**
Cisco `skill-scanner` (static + LLM layer on `claude-haiku-5-5`), own winnowing for cited sources, Brave Search API for the web (new secret `BRAVE_SEARCH_API_KEY`, ≤ $0.025 per PR). Secret-using steps run in a `workflow_run` job that never checks out PR code. Merge gate: red-team set, ≥ 18/20 injections caught, 0/10 false positives.

**Reason**
Spike M6 showed pattern-only scanning misses plain-language exfiltration, so an LLM layer (paid, shares the project key) is required; web plagiarism needs a paid search API.

**Impact**
- Macro affected: M6
- Other macros impacted: M5 (workflows), M7 (shared API key and cost), M12 (new Actions secret)
- PRD sections to update: §9 Constraints (pipeline tools, cost), risk register R2 (cheapest test now an acceptance criterion)

**Action taken**
- [x] Macro prompt M6 updated / generated (Step 2)
- [x] PRD section 9 updated (spec v2.3)
- [ ] Re-run /cdp:spec-to-code for affected macros if scope change is significant

**Jira:** not connected — this entry is authoritative
