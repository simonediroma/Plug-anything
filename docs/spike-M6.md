# Spike M6 — Plagiarism check + injection/script scan

**Kind:** INVESTIGATION
**Status:** OPEN
**Macro blocked:** M6 — Plagiarism check + injection/script scan
**Created by:** /cdp:spec-to-code on 2026-12-17

---

## Open question

Which existing tools (no new protocols) do we use in the PR pipeline for (1) the plagiarism check of agent-written skills against the sources they cite and the web, and (2) the prompt-injection and dangerous-script scan? What do they cost per PR, and what false-positive rate is acceptable?

## Why it blocks M6

The macro's files, CI steps, secrets and pass/fail thresholds all depend on the chosen tools.

## Hypotheses to verify

- Plagiarism vs cited sources: fetch each cited URL and compare with n-gram/shingle similarity (e.g. winnowing) — no external service needed.
- Plagiarism vs the web: a search API (which one, and its cost) or skip in v1 and rely on cited sources + reviewer reports.
- Injection scan: an existing open-source scanner for prompt injection in markdown (candidates to evaluate) plus static rules (hidden text, base64 blobs, URLs with exfiltration patterns, instructions to read env/secrets).
- Script scan: static analysis of `scripts/` (e.g. Semgrep rules, shellcheck) and a rule that scripts mark the skill as requiring host approval.
- Red-team set (risk register R2): 20 skills with hidden injections to measure the scan.

## Expected output (fill in after investigation)

**Status:** OPEN → change to RESOLVED when complete

**Decision made:**
[TO BE FILLED BY INVESTIGATOR]

**Discarded alternative:**
[TO BE FILLED BY INVESTIGATOR]

**Technical constraints discovered:**
[TO BE FILLED BY INVESTIGATOR]

**Files and patterns found:**

| File / module | What it contains useful for M6 |
|---------------|----------------------------------|
| [TO BE FILLED] | |

**New acceptance criteria (if emerged):**
[TO BE FILLED BY INVESTIGATOR — or "none"]

**Impact on other macros:**
[TO BE FILLED BY INVESTIGATOR — or "none"]
