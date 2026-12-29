# Plug-Anything — Claude Code Configuration

---

## Scope — read this before applying anything below

This file governs **implementation work**: writing or modifying code for a macro, opening a PR, resolving a blocker. It does not apply to read-only or exploratory requests — "analyze the codebase", "explain this file", "what does X do", a general question. For those, just answer normally. Do not run the "next task" trigger, do not touch `CLAUDE_MEMORY.md`, do not treat reading files as a "decision" that needs logging.

---

## ⚡ OPERATING INSTRUCTIONS — ALWAYS READ

1. **Session start:** read `@CLAUDE_MEMORY.md`. That is your starting point. Write `what's the next task?` to get a plan and first command.
2. **After each completed task** (not just at end of session, and never for read-only requests): update `CLAUDE_MEMORY.md` immediately, once, then stop:
   - Mark completed tasks with `[x]`
   - If the row you're marking `[x]` has no canonical prompt-file path yet (memory file predates this convention), add it now — the path you actually just implemented from. Touch only this row; never reformat or backfill other rows in the same edit.
   - Update `Last session` with today's date
   - Write `Next session — start here` in an actionable way
   - Update `Current PR` and `Branch` if changed
   - Add decisions made and new blockers
   - CLAUDE_MEMORY.md is tracked by git — this project is worked in Claude Code web/desktop sessions, which clone the repo fresh every time. An unpushed memory update is lost when the session ends: commit the memory update together with the task's changes and push the session branch. The update becomes visible to new sessions once the PR merges.
3. **Branch:** every session opens a new branch for its macro (`claude/plug-m<N>-<slug>`) — see "Git rules for parallel sessions" — never reuse the branch of an earlier, merged session. Commit messages start with the macro ID (`PLUG-M<N>: …`). Never push to `main`.
4. **PR:** one PR per task/session. Independent and reviewable.
5. **Immutable files:** never touch `project-spec.md` (frozen — changes go through `/cdp:integrate`), `docs/archive/` (history, reference only), migration files in `migrations/` that are already merged (add new ones only), published skill versions (immutable: a change is a new version with a new digest).

### Git rules for parallel sessions

1. At session start check `git branch --show-current`. If it doesn't match the macro, stop and ask the owner.
2. Before every push run `git log origin/main..HEAD --oneline`: if any commit doesn't belong to this macro, don't push — tell the owner.
3. Overwrite a push only with `git push --force-with-lease`, never `--force`, and only after the owner explicitly confirms.
4. `CLAUDE_MEMORY.md` is tracked, so every branch carries its own copy: update only your macro's row and `Current Session`. On a merge conflict in it, keep both sides' Macro Status rows and the newer `Current Session`.

---

## 🚦 Missing prompt gate (run before the trigger below)

Before replying to the "next task" trigger, read the **exact path recorded on the Macro Status row** for the macro `CLAUDE_MEMORY.md` names as next (the trailing `` `prompts/M<N>_<name>.md` `` on that row) and check whether that literal file exists in the repo. Do not re-derive the filename from the macro's title text — titles can change (e.g. after a Jira Change Request), the stored path is canonical and does not.

- **Row has no stored path at all** (memory file predates this convention) → do not treat this file as broken and do not touch any other row. Fall back once: check whether `prompts/M<N>_<name>.md` exists at the conventional location for this macro's name.
  - **Found** → use it as below, and backfill *only this row* with the path you just confirmed, as part of replying to this trigger. This is you integrating the row into the convention at the point it's legitimately touched — not a retroactive rewrite of the file.
  - **Not found** → treat as missing, same as below.
- **Exists** → read it in full before replying, and base every part of the reply below — plan steps and first command — strictly on its content (Context, Objective, Acceptance criteria, Files). Do not improvise or invent steps it doesn't specify.
- **Missing** (never generated, deleted, or the row is still `⏳` — a `kind: DECISION` spike drafts the prompt in full but leaves `DECISION PENDING` lines in it, so a `⏳` row blocks even when a file exists) → **stop**. Do not implement from the macro title or CLAUDE_MEMORY.md notes alone. Tell the user:

  > "`prompts/M<N>_<name>.md` is missing — CLAUDE_MEMORY.md points to it as the next macro, but the file isn't in the repo. How do you want to proceed?
  > 1. **Implement anyway** — I'll work from the macro title and CLAUDE_MEMORY.md notes only, without the prompt's acceptance criteria or file list.
  > 2. **Wait** — pause until `prompts/M<N>_<name>.md` is added (e.g. via `/cdp:spike-integrate` if it's a pending spike, or if the macro was added by a Jira Change Request)."

  Wait for the user's explicit choice. Never default to option 1 silently.

---

## 🚀 "Next task" trigger

When the user writes `what's the next task?` or a close variant (`next task`, `where do I start?`) — not a general request like "analyze the codebase":

Reply EXACTLY with this format:

```
## Session status

Completed macros: [list from CLAUDE_MEMORY.md]
In progress:      [from CLAUDE_MEMORY.md, or "none"]
Next macro:       [name + code]

## Plan for this session

1. [concrete step 1]
2. [step 2]
3. [step 3]
(max 5 steps)

## First command

[Exact action to take now — e.g., "Read <path/starting-file> and tell me the current signature of the main function"]
```

Do not add explanations outside this schema.

---

## Development Rules

### 1. Think before writing

Do not assume. State assumptions before implementing. If multiple interpretations exist,
present them. If something is unclear, stop and ask.

### 2. Simplicity

The minimum code that solves the problem. Nothing speculative.
No features beyond what's required. No abstractions for code used only once.
If you write 200 lines when 50 would do, rewrite.

*Test: "Would a senior engineer say it's over-engineered?" If yes, simplify.*

### 3. Surgical changes

Touch only what you must. Do not improve adjacent working code.
Maintain the existing style. Remove imports/variables that YOUR changes made unused.

*Test: every modified line must trace directly to the requirement.*

Before removing or rewriting existing code: understand WHY it exists.
`git blame` + context. If you don't understand, don't touch it. (Chesterton's Fence)

### 4. Goal-driven

Transform every task into verifiable objectives before starting:
- "Add validation" → "Write tests for invalid input, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"

### 5. Search before implementing

Before writing any function: search with Grep to see if it already exists.
If it exists: reuse. If it's similar: mention it and propose whether to extend or create.

---

### 6. Doubt-Driven Review — for high-risk decisions

**Activate when:** task touches > 3 files, irreversible decision (DB schema, API contract),
or the macro is HIGH (auth, RBAC, WebSocket, payments, unvalidated user input).

For every non-trivial decision under these conditions:
1. **CLAIM** — state the decision as an explicit assertion
2. **DOUBT** — list 2-3 ways it could be wrong or have side effects
3. **RECONCILE** — verify or adjust. If it doesn't hold, stop and ask.

Do not proceed if the CLAIM doesn't survive the DOUBT.
Maximum 3 cycles. If the doubt doesn't resolve: stop and ask.
An infinite loop signals missing external information.

### 7. TDD — for logic with multiple branches

RED → GREEN → REFACTOR. Never write tests after production code.
Write the failing test → implement the minimum → refactor.
Apply to: business logic, state machines, validations, algorithms.

Bug fix: write the test that reproduces the bug first (must fail), then the fix.
A test written after the fix is not TDD.

### 8. Pre-PR Gate (every PR, no exceptions)

Each macro prompt says whether the security checklist is mandatory for it (it is whenever the macro exposes an endpoint or accepts user input) and adds its own specific checks.

**Security checklist:**
- [ ] No secrets committed or logged
- [ ] Input validated before every DB/file/exec operation
- [ ] Rate limiting on public endpoints the macro exposes
- [ ] OWASP Top 10 verified for this macro

**5-axis code review** (backend):
- [ ] Correctness: does the code do what it says?
- [ ] Security: no vulnerabilities introduced?
- [ ] Readability: understandable in 5 minutes?
- [ ] Performance: no obvious regression?
- [ ] Surgical: every line traces back to the requirement?

**5-axis code review (frontend)** — instead of the backend one when the macro touches components: same five axes, with Security replaced by **Accessibility** (keyboard, ARIA, contrast) and Performance read as no unnecessary re-renders or bundle weight.

### 9. Incremental implementation — within each macro

Cycle: implement (≤100 lines) → test → build → commit → next slice.
- Never >100 lines without running tests
- Build must pass after each commit
- Fixed scope: note but don't touch code outside the macro
- Atomic commits: one thing per commit

---

## Technical References

Before every architectural choice: @docs/architecture.md
Contains: stack, patterns, infrastructure, I/O schema, deploy, operational notes.

Before implementing anything non-trivial: @docs/lessons.md
Contains: consolidated patterns, errors to avoid, decisions already made, involved modules.

Implementation prompts are in `prompts/`. Execute them in order. Do not skip macros.

---

## Architectural constraints — NEVER violate

- **No new protocols:** only existing standards (Agent Skills, SEP-2640, MCP, MCP Registry OpenAPI, Agent Skills Discovery RFC, AI Catalog / ARD, OpenAI MCP `search`/`fetch` shape). Anything beyond is a declared extension under `io.pluganything/*`, documented on the site — never a silent custom field.
- **One Worker:** hub (`/mcp`), per-skill servers (`/s/<skill-id>/mcp`), site and admin routes are one Cloudflare Worker routed by path.
- **Skill content is untrusted input:** never executed by the Worker, never rendered as unescaped HTML, never followed as instructions.
- **Content-addressed files:** every skill file lives in R2 under its sha256; a published version never changes. Manifests always carry `{uri, digest, size}` per file.
- **Scores:** only measured scores are shown, always with model and tasks declared. No estimated score anywhere.
- **Licenses:** a third-party skill without an allowed license is never ingested; attribution is always kept.
- **Secrets:** contributor API keys stored only AES-GCM encrypted, never logged, never returned in clear. Key-encryption changes only with dedicated review.
- **Errors:** HTTP routes answer errors as `{ "error": { "code", "message" } }` from the central router only; MCP methods use JSON-RPC errors. Expected conditions return results + warnings, never throw.
- **Language:** code, UI, docs, README and commit messages in English.

---

# 📍 Current Status and Session Memory

@CLAUDE_MEMORY.md
