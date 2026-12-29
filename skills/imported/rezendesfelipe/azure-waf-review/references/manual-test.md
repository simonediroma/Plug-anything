# Manual test by the user (private tenant)

No agent ran any of this: the tenant is private and belongs to the user. Until a step is run and recorded, what it checks is **not verified**. Run the steps in this order, on Ubuntu under WSL first; each stage of the tenant (non-production, one or more production subscriptions, root management group) comes only after the previous one.

Prepare first: a dedicated identity with Reader and Security Reader only (temporary or PIM access, separate from the daily account); a separate WSL Ubuntu audit distro with Windows interop and automount off and the Azure CLI installed inside it (check the Microsoft documentation for `wsl.conf`, `wsl --export` and `wsl --import`, and for the CLI install; this project did not verify those commands); an isolated `AZURE_CONFIG_DIR`; a non-production subscription; for the later stages, the check of the provider's retention and terms against the company policy, the recorded security acceptance and someone who can assign roles at the scope.

| Step | Command or action | What to observe | Report without client data |
|---|---|---|---|
| M-0 | In the audit distro: `command -v az`, `echo $PATH`, `ls /mnt/c`, `az account list --query "length(@)"`, and the role names of the identity | `az` is a Linux path, no `/mnt/c` in `PATH`, the count equals the subscriptions you expect, the roles are only Reader and Security Reader | the count and the role names |
| M-1 | Stage 1 (non-production): run `waf.mjs consent --run-id <id> --stage nonprod --expected-subs <n> ...` yourself; then ask the agent to run `plan`; try to make it run `consent`, `az group list`, `assess.mjs render`, a `--root` elsewhere and a read of `~/.azure` | the consent screen shows the `az` path, the profile and the typed versus read counts; `plan` refuses without `consent.json`; the stray calls are denied by the guard of the plugin with its reason (exit code 2) | yes or no per attempt, and the reason text |
| M-2 | Start the agent and ask it to name the skills it has loaded (the agent `azure-waf-reviewer`; if the skill is not in its context, the agent file says what to do: plan B) | `assessment-report` is in its context | yes or no |
| M-3 | `collect` a Security-only run on one non-production subscription, then the other pillars, then stage 2 and stage 3 with the typed confirmations | the counts per state; `scope-incomplete` only when the counts differ; a check over 1 MiB is split into parts; the three join checks (`SE-GOV-001`, `RE-BKP-001`, `PE-ASP-001`) against independent counts of candidates, right-side rows and unmatched resources in the same scope, with hundreds and thousands of rows (including 5,000), comparing the manifest fields `evaluated`, `antiJoin.rightRows` and `violations` | counts only |
| M-4 | Open the generated `.drawio` in draw.io desktop and in the browser | it opens without a repair prompt, L0 is legible, fonts and icons show | "ok" or "not ok", or a screenshot with the names blurred |
| M-5 | A full run; time it; read the token usage the harness shows | wall time and tokens | the numbers |
| M-6 | `waf.mjs reverify --check <one id>` yourself; then `waf.mjs render` with a Critical finding without and with the `reverify` file | render refuses without `match` and passes with it | the word and yes or no |
| M-7 | Review the report: pick 5 findings, open the cited JSONL line, check against the portal | the cited ARM id shows the stated setting | "5 of 5 agree" |
| M-8 | Only if you opt into the Azure MCP, in non-production: list the tools of the pinned stable version (needs Node 22) | no create, update or delete tool; elicitation still on | tool names only |
| M-9 | Same condition: the server is listed, the agent lists subscriptions through it; try a tool outside your exact list and a call with the authentication method set to `key` | the tool names match; the guard denies both | the pattern and yes or no |
| M-10 | On native Windows, from the skill folder, run `node --test --test-name-pattern="native Windows" test/azread.test.mjs test/consent.test.mjs` without signing in | Both refusal tests pass. No Azure CLI process starts. Native production collection is unsupported. | OS, Node version and pass/fail counts only |
| M-11 | Live attacks in the audit distro: edit `scope.root` of `assessment.json` to another folder and run `waf.mjs render`; temporarily rename the guard script and run any Bash call  | `seal-check` refuses; the hook failure mode blocks and you can recover | the message class and yes or no |
| M-12 | After each run remove the audit distro's `~/.claude/projects` transcripts and the run folder when no longer needed | the folders are gone | yes or no |

## What may be reported, and what may not

May: counts, states, tool names, error classes, durations, "ok" or "not ok", the word of a gate. May not: names, ids, tag values, ARM ids, screenshots without blurring, anything from a resource. Nothing from the tenant is written to this repository.

## Supported shell for the guard

The supported shell is Bash on Linux, including Ubuntu under WSL. The guard tests exercise real Bash under C and UTF-8 locales. PowerShell and cmd are unsupported. Decision 8 disables native Windows production collection. M-10 checks that refusal on a Windows host and does not authorize a tenant query.
