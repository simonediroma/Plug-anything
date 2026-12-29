# Procedure and method

The detailed procedure behind `SKILL.md`. The engine is `scripts/waf.mjs` (Node 20, no dependency); every command writes only inside `waf-review/<run-id>/` of the working folder.

## 1. Before anything is read

- The identity is dedicated to the audit: an isolated Azure CLI profile (`AZURE_CONFIG_DIR` pointing at an audit-only folder, e.g. `~/.azure-waf-audit`, created and signed into with `az login`, and kept exported in the same shell that runs `consent` and starts Claude Code), the roles Reader and Security Reader and nothing else, preferably temporary or PIM access, separate from the user's daily account. The skill never assigns roles and never uses "elevate access". Security Reader also reaches more than configuration (log data of workspaces, support tickets, deployment history); the catalog never queries those, but the identity can.
- The platform is Ubuntu on WSL with the Azure CLI inside it. `consent` refuses a Windows `az` seen from WSL (a path under `/mnt/` or ending in `.exe`, `.cmd`, `.bat`) with no acknowledgment, refuses native Windows, and refuses a profile that is not isolated.
- **Stages** (the user's choice, recorded in `consent.json`; the agent cannot pass one): `nonprod`, then `prod`, then `root-mg`. The last two need typed confirmations that the provider's retention and terms were checked against the company policy and that a security acceptance of the deviation is recorded. Assigning roles at the root management group is the user's job, by someone who holds Owner or User Access Administrator there.
- Before asking you to confirm a previous review, `consent` selects the most recent run of the preceding stage that passes `seal-check` against the installed catalog. If none qualifies, it asks you to type `SKIP PREVIOUS STAGES` and records the missing stages. A valid seal checks evidence integrity. You still need to review the report yourself.
- `plan --run-id <id> [--pillars security,reliability,cost,operations,performance]` takes scope, stage, redaction and budget from `consent.json`. A subset of pillars is allowed and is shown in `status --json`.

## 2. What the collector does

A fixed catalog of checks (Resource Graph KQL, one fixed REST read, closed `az` vectors). Each check runs two queries on the same scope, writes the offenders as JSONL parts of at most 1 MiB, and ends in exactly one state (`fail`, `pass`, `not-applicable`, `answered`, `needs-questionnaire` or `not-verified` with a reason). A failure of any page voids the check; a clean result with an incomplete scope is `not-verified:scope-incomplete`, never `pass`. Everything it writes is redacted first, then sealed in `collected/manifest.json`. `seal-check` is tamper-evident, not tamper-proof.

## 3. Evidence and confidence

| Source | Evidence kind | Confidence | Severity ceiling |
|---|---|---|---|
| Sealed collector line | `file` | verified | as classified; Critical needs the user's `reverify` with `match` |
| Azure MCP answer typed by the model (only if the user opted in) | `statement`, source `azure-mcp:<namespace>/<command>` | reported (corroborated with a second source) | Medium |
| Questionnaire answer | `statement`, source the answerer's role | reported | Medium |
| MCP answer and a sealed line for the same check and ARM id | both | verified through the sealed line | as the sealed line |
| Nothing | none | unverified, listed as not verified | n/a |

The finding text carries the check, the query hash, the time, the part and the check's `doesNotProve` sentence (`map` writes it; do not remove it). The note about a `reverify` lives in `reverify/<check>.json`, not in `rationale`.

**Instruction only.** The code does not enforce these three: a person who runs `assess.mjs render` or `assess.mjs verify` directly is not gated; the severity of non-Critical findings is not gated; `review --approve` is not enforced by code against an agent that is not under the guard. State them in the method annex of every report and follow them.

## 4. The pipeline in pt-BR

`collect`, `map --lang pt-BR`, `questionnaire`, `coverage --lang pt-BR`, `assess.mjs init --scope-file references/scope.azure-waf.pt-BR.json` (it registers the framework `azure-waf` with a version label, the read date and the URL), `inventory`, merge, `verify --catalog azure-waf=catalog/azure-waf-controls.json` (a control id that is not in the list of 59 ids fails the mapping), `classify`, `check`, `waf.mjs topology [--mode findings|dependencies|iam] --lang pt-BR` (writes `topology.json`, `topology-dependencies.json`, or `topology-iam.json` for `architecture-diagram`), then `waf.mjs render`. The report is stamped "not human reviewed"; the user approves in the main conversation (`review --approve`), never the agent.

If installation fails before the state update commits, the renderer restores the previous report or removes the first report. If restoration also fails, stop and inspect the recovery directory named in the error. Its `previous` entry holds the old report when one existed. Keep that directory private and verify the report against `.state/run.json` before resuming. An abrupt process or machine shutdown can interrupt recovery.

What goes where: the first table of `coverage.md` (also `summaryTable` of `coverage.json`) into the executive `summary`; `scopeOut` into `scope.out`; `decisions` (the unanswered questions with their text) into `decisions`. They are pasted by you, so read them back against `coverage.md`.

## 5. Re-verification by the user

`waf.mjs reverify --check <id> [--resource <ARM id>]` re-runs one catalog query with the user's login and writes `reverify/<id>.json` (`match`, `partial`, `changed`, `gone`, `error`). Without `--resource` the whole check is compared; with it, only the listed ids are covered and a Critical that cites more is not released. CI never calls the tenant; the tests use `--fixtures`.

## 6. Limits you must state

Resource Graph volume and throttling, the three local anti-joins (independent comparison of both reads and their results), the WSL profile and interop settings, the native Windows refusal on a Windows host, opening the diagram in draw.io and the usefulness of the report to the client are not verified until the user's manual tests (`manual-test.md`).

## 7. Complementary assessment (re-run on the same consent)

Because `assess.mjs init` never overwrites an existing `assessment.json` and `collect` automatically invalidates an older `collected/manifest.json` when `catalog.sha256` changes, you can re-run an existing `<run-id>` without repeating `consent`:

1. Back up `waf-review/<run-id>` (for example to `waf-review/<run-id>-v1`), then delete `run.json`, `assessment.json`, `inventory.json`, `state.json`, `severity-summary.json`, and `report/` inside `waf-review/<run-id>/` (keep `consent.json` and `collected/`).
2. Run `plan --run-id <id>` (reuses `consent.json` and writes a new `run.json` with the current `catalog.sha256`), then `collect --run <id>`, `seal-check --run <id>`, `coverage --run <id> --lang pt-BR`, `questionnaire --run <id>`, `map --run <id> --lang pt-BR`, and `topology --run <id>` (for `findings`, `--mode dependencies`, and `--mode iam`).
3. Re-run `assess.mjs` (`init`, `inventory`, merge `map.json` + valid prior notes, `verify`, `classify`, `check`), `waf.mjs render --run <id>`, and after human approval (`review --approve`), re-render PDF/DOCX through `docs-generator`.

## Consent inside Claude Code

This opt-in local stdio adapter uses MCP form elicitation in the main conversation. It does not enable the Azure MCP server or give the reviewer another tool. Use a trusted interactive client with no automated elicitation answers. A local client can impersonate a human, just as another process can operate a pseudo-terminal. The consent screen includes real subscription names and IDs, role scopes and local paths even in strict mode. Check the client's history and logging policies. Never enter credentials into a form.

After signing into an isolated Azure CLI profile, register once in your audit directory. Keep that profile exported when starting Claude Code. The server checks the directory against the registration path.

```bash
cd ~/waf-homologacao
WAF="$HOME/agent-skills/plugins/azure-waf-review/skills/azure-waf-review"
claude mcp add --transport stdio --scope local waf-consent -- node "$WAF/scripts/claude-consent.mjs" "$PWD"
```

Start Claude Code with the review and assessment plugins in this same directory. In `/mcp`, check that `waf-consent` is connected. Ask the main conversation to call `mcp__waf-consent__request_consent` with no arguments. Only after success, delegate the returned run ID to the reviewer. Cancel if the complete consent text is unavailable or any tenant or count differs. Do not supply answers as chat messages. A client without form support is refused. To remove the local registration, run `claude mcp remove waf-consent --scope local`.

Pass the returned ID to the reviewer. Its consent check is a single Bash call, for example `test -f waf-review/slmit02/consent.json`. No output is expected. Read the exit status directly. Never append `&& echo ok` or another command. Exit 0 allows planning. Exit 1 returns `CONSENT_REQUIRED` to the main session for the interactive form. A guard denial is a separate failure. Report it and stop without retrying or requesting fresh consent. After planning, show the scope and wait for the user before collection.

Enter the run ID in the first form only. The MCP call has no arguments. New CLI and MCP consents store IDs in lowercase. For example, `SLMIT02` and `slmit02` refer to the same run. Check the ID in the count form. Changing case cannot reuse an existing consent. Use the returned ID for planning and delegation. Existing mixed-case folders retain their spelling. Resolve conflicting folders before continuing. Use the exact stored ID for purge.

Read the consent preview in full. If it is cut off, expand it or cancel. The required field “Conferiu grupos e permissões herdadas?” has no default. In Claude Code, press → to expand it. Select “Sim, conferi pessoalmente” only after checking group memberships and inherited role assignments yourself, then press Accept. Choose “Não, interromper” to stop. The client controls the Accept button. Accept alone cannot confirm the check. The terminal CLI and subsequent typed confirmations are unchanged.

`groups-not-seen` means the check was not confirmed. Azure metadata has already been read at this point. No consent is written on this failure. Start a new request only when ready.

The user enters a new run ID, stage (prod or nonprod) and one or more literal name fragments separated by commas (100 characters total). A name containing any fragment matches, ignoring case and surrounding whitespace. For example, `North, South` selects North OR South. Each subscription counts once. Empty fragments are rejected. Only matching subscriptions in the active tenant are selected. A disabled match blocks that run. The next form shows the tenant suffix, match count and number of other matching tenants visible in the profile. Check the expected count independently. Additional tenants require separate sign-ins and runs. The existing consent engine checks Resource Graph and roles and requests each exact confirmation. The tool result contains only the run ID, stage, counts and redaction mode. The CLI remains available for root management groups. The live Claude Code UI remains to be verified.

If consent stops, report the returned stage and reason. Each form expires after three minutes (`form-timeout`). Distinguish `declined`, `cancelled`, `client-cancelled`, `invalid-form` and `form-error`. A failure after scope selection may follow read-only Azure requests. Never infer who cancelled, retry automatically or collect without successful consent.

## Resume a sealed run after inventory

The main session checks `waf.mjs status --run <id> --json` and `waf.mjs seal-check --run <id>`. Stop on seal failure. Never reset a run to recover a stopped reviewer. Use known paths and Read, never a bare directory listing. On an empty delegate response, check the saved state and communicate the last completed step before resuming.

1. Finish pending questions in the main session per `references/questionnaire.md`. Wait for answers or explicit skips. Refresh coverage. Reuse the existing map, assessment and inventory. Never rerun plan, collect or init for this recovery.
2. If inventory is complete and the assessment is empty, or the reviewer returns `ASSESSMENT_PREPARATION_REQUIRED`, run `node <waf-engine> prepare-assessment --run <id>` in the main session only. This local command compares the map against sealed data and fills the empty draft with candidates, cited evidence, scope exclusions and open decisions. Evidence for passing checks stays in the map. It refuses to replace work. Never use it to retry a denied command.
3. Verify the saved count with status. Resume the reviewer at the first incomplete pillar. Use Read and Edit on assessment.json, preserving evidence and adding only justified judgments. Save each pillar before starting another. Continue verify, classify, actions, check, summary with coverage table, diagrams and gated render. Report blockers and actual saved paths if interrupted. Never claim a report exists solely because a delegate finished.

## Resume after classification

Keep both sessions at the audit root, the directory containing `waf-review/`. Use run-relative paths. If the reviewer stops because its working directory changed, restart the reviewer from that root. Never change guard permissions or repeat consent to fix a directory error.

The main session records only answers confirmed by the user. Never take a delegated summary as approval. Refresh coverage, reconcile the assessment summary, scope exclusions and decisions with the updated coverage, and follow assessment-report status through the required checks. Preserve existing findings. Do not rerun prepare-assessment on a populated assessment.

Use `waf.mjs render --run <id>` after the checks. It looks for the sibling plugin, a matching version in the same Claude marketplace cache or an installed user skill such as `~/.claude/skills/assessment-report/scripts/assess.mjs`. If missing, install assessment-report at user scope. Never copy a renderer into the audit directory. Generate dependencies and IAM separately using the two topology modes and check each diagram.
