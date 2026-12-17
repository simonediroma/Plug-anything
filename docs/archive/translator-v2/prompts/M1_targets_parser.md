# M1 — Target registry and plugin parser

## Context
Depends on: M0 complete. Expected state: monorepo scaffold, `npm test` green.

## Existing modules to read first
1. `prototype/pluganything.py` — how skills, commands, `.mcp.json`, CLAUDE.md are detected; `LLMS` capability table
2. `project-spec.md` §3 points 2-3 and §8 — component perimeter, non-native targets, native environments

## Objective
Define the target registry as JSON (read by JS and Python) and a pure parser that turns a file map of a Claude skill/plugin into typed components with warnings.

## Out of scope (do not do)
- Conversion and scores (M2); Muse/Dots/Duet target files (M2b)
- Loading from GitHub, zip or disk (M3 CLI, M7 Worker)

## Acceptance criteria
- [ ] `targets/chatgpt.json`, `targets/openweight.json`, `targets/api.json` validate against the Target contract — Test: `core/targets.test.js`
- [ ] `targets/native.json` lists the 9 native environments of spec §8 (Claude Code, Codex CLI, Gemini CLI, Antigravity, Cursor, GitHub Copilot, OpenCode, Amp, Goose)
- [ ] `parsePlugin(fixtures/sample-plugin)` returns 6 components, one per kind, and a `not-portable` warning for the hook — Test: `core/parse.test.js`
- [ ] `parsePlugin` of a single pasted SKILL.md (`fromPaste(text)`) returns 1 skill component with frontmatter `name`/`description`
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `Target.id` | `string` | yes | `^[a-z0-9-]+$`, equals filename | this macro |
| `Target.name`, `Target.vendor` | `string` | yes | — | this macro |
| `Target.native` | `boolean` | yes | always `false` in `targets/<id>.json` | this macro |
| `Target.format` | `enum TargetFormat { instructions, system-prompt }` | yes | — | this macro |
| `Target.limits.maxChars` | `number \| null` | yes | chatgpt = 8000 | this macro |
| `Target.capabilities` | `{subagents, mcp, web, commands, files: number}` | yes | each 0..1 (1 = full support) | this macro |
| `Target.pricing` | `{model: string, inputPerMTok: number, outputPerMTok: number}` | yes | USD | this macro |
| `Target.install` | `string[]` | yes | English steps shown to the user | this macro |
| `Component.kind` | `enum ComponentKind { skill, command, mcp, claude-md, agent, hook }` | yes | — | this macro |
| `Component.name`, `.path`, `.text` | `string` | yes | `path` relative to plugin root | this macro |
| `Component.files` | `{path: string, text: string}[]` | yes | support files of a skill (text only) | this macro |
| `Component.meta` | `{description?: string}` | yes | from SKILL.md frontmatter | this macro |
| `ParseResult` | `{name: string, components: Component[], warnings: Warning[]}` | — | — | this macro |
| `Warning` | `{code: string, component?: string, message: string}` | — | codes kebab-case | this macro |

## Files that will be created or modified
- `targets/chatgpt.json`, `targets/openweight.json`, `targets/api.json`, `targets/native.json`
- `core/targets.js` — `loadTargets()`, `getTarget(id)`, `isNative(name)`
- `core/parse.js` — `parsePlugin(fileMap)`, `fromPaste(text)`
- `core/frontmatter.js` — minimal YAML frontmatter reader (key: value, no deps)
- `core/targets.test.js`, `core/parse.test.js`
- `fixtures/sample-plugin/` — `skills/demo/SKILL.md` (+ `references/notes.md`), `commands/hello.md`, `.mcp.json`, `CLAUDE.md`, `agents/reviewer.md`, `hooks/hooks.json`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: no.
- [ ] Binary files in the file map are skipped with a warning, never parsed

## Notes for Claude Code
- `fileMap` is `Record<string, string>` (path → text) — same shape the Worker (M7) and the site (M11) will pass.
- Capability values for chatgpt/openweight/api: start from `prototype/pluganything.py` `LLMS`; they are estimates (spec §10).
- `install` steps for ChatGPT: Custom GPT or Project, paste instructions, upload knowledge files.
