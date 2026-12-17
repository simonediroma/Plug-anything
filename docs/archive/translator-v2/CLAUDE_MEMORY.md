# Plug-Anything — Session Memory

> Tracked file — commit and push it after each completed task (sessions run on fresh clones; unpushed updates are lost). Updated by Claude Code after each completed task (Rule 2 in CLAUDE.md). Do not modify manually unless necessary.

---

## Macro Status

- [ ] M0 — Scaffold monorepo, prototype moved — `prompts/M0_scaffold.md`
- [ ] M1 — Target registry + plugin parser — `prompts/M1_targets_parser.md`
- [ ] M2 — Conversion, static estimate, cost — `prompts/M2_convert_analyze.md`
- ⏳ M2b — Targets Muse, Dots, Duet — SPIKE PENDING — `docs/spike-M2b.md` (no prompt file yet)
- [ ] M3 — Python CLI + parity test — `prompts/M3_cli_parity.md`
- ⏳ M4 — Automatic test method (+ CLI `test`) — SPIKE PENDING — `docs/spike-M4.md` (no prompt file yet)
- [ ] M5 — Login with magic link — `prompts/M5_auth_magic_link.md`
- [ ] M6 — Encrypted custody of user API keys — `prompts/M6_api_keys.md`
- ⏳ M7 — Conversion API, downloads, free quota — DECISION PENDING — `docs/spike-M7.md` — `prompts/M7_convert_api_quota.md`
- ⏳ M8 — Running measured tests — DECISION PENDING (and needs M4) — `docs/spike-M8.md` — `prompts/M8_test_runner.md`
- ⏳ M9 — Payments with Stripe — DECISION PENDING — `docs/spike-M9.md` — `prompts/M9_stripe_payments.md`
- ⏳ M10 — Gallery: crawler, requests, listing — DECISION PENDING — `docs/spike-M10.md` — `prompts/M10_gallery.md`
- [ ] M11 — Site: converter, matrix, cost, download — `prompts/M11_site_converter.md`
- [ ] M12 — Site: account, keys, credits, tests — `prompts/M12_site_account.md`
- ⏳ M13 — Site: gallery and marketer path — DECISION PENDING — `docs/spike-M13.md` — `prompts/M13_site_gallery_marketer.md`
- [ ] M14 — Deploy — `prompts/M14_deploy.md`

<!-- Status legend:
  [ ]  to implement
  [x]  completed
  ⏳   spike pending — INVESTIGATION: prompt not yet generatable, awaits docs/spike-MN.md;
       DECISION: prompt drafted with `DECISION PENDING` lines, awaits the author's answer
       in docs/spike-MN.md. Either way the macro is not executable.
  ⚠️   out of scope — do not remove, serves as reminder

The trailing `prompts/M<N>_<name>.md` on each row is the CANONICAL path to that
macro's prompt file. The "Missing prompt gate" reads this exact path.
-->

---

## Current Session

**Last session:** —
**Branch:** —
**Current PR:** —

**Next session — start here:**
Start from M0 (`prompts/M0_scaffold.md`). First: `git mv` the prototype files into `prototype/`, then scaffold `package.json`, `wrangler.toml` and `worker/index.js` with `/api/health`. Order: M0 → M1 → M2 → M3 → M5 → M6 → M7 → M11; meanwhile resolve spikes M2b and M4 and the DECISION spikes.

---

## Decisions made

- Mode: **GREENFIELD** on simonediroma/Rulesevwrything (to be renamed plug-anything); prototype kept in `prototype/` as reference only
- Stack all Cloudflare: Pages, Workers (JS), D1, R2, KV, Queues; Stripe via fetch; magic link login
- Shared JS engine `core/` + Python CLI `cli/` kept identical by `npm run test:parity`; targets as JSON in `targets/`
- Only non-native environments are targets (ChatGPT, Muse, Dots, open-weight, API); native list in `targets/native.json`
- Ticket prefix `PLUG`, branches `claude/plug-m<N>-<slug>`; no git hooks

---

## Blockers

- Spike M4 (test method) blocks M8 → M10 → M12/M13 path; it is the principal risk in `risk-register.md`
- Spike M2b (Muse/Dots/Duet formats) blocks M2b and the Muse/Dots install steps in M13

---

## Operational notes

- Spec is frozen (`project-spec.md` v2.0): product changes go through `/cdp:integrate`, and DECISION answers must be written back to the spec section named in each spike
- Resolve spikes with `/cdp:spike-integrate`
