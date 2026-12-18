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

---

## CR-3 — M8 — Contributor BYOK keys — bind keys to the GitHub numeric user id, not the login

**Date:** 2026-12-18
**Status:** APPLIED

**Original requirement (from PRD)**
M8 data contract: `contributor_keys` is keyed by `github_login` (+ `provider`); the measured-test consumer finds a skill's BYOK key through `skills.on_behalf_of` (the merged PR author's login). The session cookie carries the login.

**Changed requirement**
Keys belong to the GitHub account, identified by its immutable numeric id:
- `contributor_keys.github_id INTEGER NOT NULL` replaces `github_login` in the primary key (`github_id, provider`); `github_login` stays as a display column, refreshed at each sign-in.
- `skills.on_behalf_of_id INTEGER` stored at ingest next to `on_behalf_of`: `ingest.yml` reads `user.id` of the merged PR author (fallback: the actor's id) and sends it with the provenance; the pipeline keeps checking the login against the PR author.
- The consumer looks up BYOK keys by `skills.on_behalf_of_id`; a skill without an id (ingested before this change) runs on the project key, within the cap.
- OAuth callback reads `id` and `login` from `GET /user`; the session cookie carries `{id, login, exp}`; the key page, saves and deletes use the id.
- AES-GCM AAD becomes `id:provider` (binds each ciphertext to the account, not to a name that can change hands).

**Reason**
M8 security review: a GitHub login can be renamed and then registered by someone else. With login-keyed rows, the new holder of an old login could sign in, manage the previous owner's keys and run measured tests on the previous owner's key (their skills are still attributed to that login). The numeric id never changes and is never reused.

**Impact**
- Macro affected: M8
- Other macros impacted: M5 (ingest sends the PR author id), M7 (consumer lookup), M1 (ingest stores the id; `parseProvenance` accepts it from the endpoint, never from `PROVENANCE.json`)
- Migration: new `migrations/0005_contributor_keys_github_id.sql`. Production has **0** rows in `contributor_keys` (checked 2026-12-18), so the table can be rebuilt with no re-encryption; `skills.on_behalf_of_id` is backfilled once for the 3 skills already ingested (all `simonediroma`)
- PRD sections to update: M8 data contract (`contributor_keys`), §3 ingest (`on_behalf_of_id`), security notes on contributor keys
- Key-encryption change (AAD): needs the dedicated review required by CLAUDE.md

**Action taken**
- [ ] Macro prompt M8 updated / generated (Step 2)
- [x] PRD sections updated (via /cdp:integrate; spec v2.4, re-frozen 2026-12-18)
- [x] Implement in a dedicated PR (`claude/plug-m8-github-id`), TDD, security checklist + dedicated review of the AAD change

**Jira:** not connected — this entry is authoritative
