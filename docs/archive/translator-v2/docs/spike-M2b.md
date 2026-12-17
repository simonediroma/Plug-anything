# Spike M2b — Targets Muse, Dots, Duet

**Kind:** INVESTIGATION
**Status:** RESOLVED
**Resolution date:** 2026-12-09
**Unblocked macro:** M2b — Targets Muse (Meta app) and Dots (OpenAI); native list updated

---

## Spike question

How do Muse (Meta), Dots (OpenAI) and Duet (Anthropic) accept custom instructions, knowledge or skills? Do any of them read SKILL.md natively? Are Windsurf and Cline native today?

---

## Decision made

- **Native (no conversion, add to `targets/native.json`):** Claude Duet (uses the skills of the Claude account), Muse Code (Meta's terminal agent: reads `.agents/skills/`, `.claude/skills/`, imports with `muse skills import --from claude`), Windsurf (Cascade skills), Cline (skills).
- **Non-native targets to add:**
  - `muse` — Meta Muse consumer app. No file upload of skills and no public API to drive it; skills are created from chat (Muse saves them with its `skill_forge` tool). Punch card = **one chat message** that asks Muse to save the skill, with name, when to use it and the full instructions.
  - `dots` — OpenAI dots. Per-dot custom instructions (chat or *Customize > Behavior*), separate from ChatGPT instructions; no skills, no knowledge files, no API documented. Punch card = **custom instructions text** + a chat message variant.
- **Testing:** neither app can be driven by API, so the measured test runs on the **same model family through its API** (Muse → Meta Model API, Muse Spark; Dots → OpenAI API) with the punch card as system prompt. The score is labelled "measured on <model> via API, approximates the app".

**Discarded alternative:** browser automation of the consumer apps for tests — against their terms of use, fragile, needs user accounts.

---

## Technical constraints discovered

- Muse app: no documented size limit for skills; Muse may rewrite the skill when saving it → the install step must ask the user to check the saved skill.
- Muse app runs in Meta's cloud: remote MCP servers only (Muse builds the client from chat); local stdio servers impossible → MCP components = warning.
- Dots: no stated character limit for instructions → `maxChars: null` until documented; instructions do not grant app access (plugins/permissions separate) → commands/MCP = warning.
- Muse Spark API pricing (Spark 1.3, standard endpoint): 1.25 USD / 4.25 USD per 1M input/output tokens; exact model id to read from Meta's developer docs when implementing.
- **New fact for the spec:** OpenAI "plugins" now bundle skills in SKILL.md format for ChatGPT and Codex. ChatGPT may be partly native through plugins → flag for the next demolition (scope of the `chatgpt` target).

---

## Relevant files and patterns found

| File / module | What it contains useful for M2b |
|---------------|----------------------------------|
| `targets/chatgpt.json` (M1) | Template for the new target JSON files |
| `core/convert.js` (M2) | Converter switch to extend with `muse`, `dots` |
| `targets/native.json` (M1) | Add Claude Duet, Muse Code, Windsurf, Cline |
| https://dev.meta.ai/docs/muse-code/extending | Muse Code skills locations |
| https://learn.chatgpt.com/docs/dots/controls | Dots custom instructions |
| https://docs.windsurf.com/windsurf/cascade/skills , https://docs.cline.bot/features/skills | Native skills |
| https://developers.openai.com/plugins/build/skills | ChatGPT/Codex plugin skills |

---

## New acceptance criteria (if emerged)

- [ ] `targets/muse.json` and `targets/dots.json` validate against the Target contract; `install` steps describe the chat/Customize flow
- [ ] `convert(parsed, "muse")` produces `muse-chat-message.md`; `convert(parsed, "dots")` produces `dots-instructions.txt` + `dots-chat-message.md`
- [ ] `targets/native.json` contains Claude Duet, Muse Code, Windsurf, Cline (13 entries total)
- [ ] Parity test green with the new targets
- [ ] Target JSON has `testModel: {provider, model}` (`muse` → `meta`, `dots` → `openai`) used by M4/M8

---

## Impact on other macros

- M1: native list grows (done here, M1 already merged by then).
- M4/M8: `Target.testModel` field introduced here; scores of app targets carry the "approximates the app" note.
- M6: no new provider needed (`meta`, `openai` already in `KeyProvider`).
- M13: install steps for Muse and Dots come from these JSON files.
- Spec: next demolition should review the `chatgpt` target given ChatGPT plugin skills.
