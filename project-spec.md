---
version: 4.3
status: frozen
created: 2026-12-14
last_demolition_cycle: 2026-12-17
demolition_cycles_count: 1
version_history:
  - version: 4.3
    date: 2026-12-29
    notes: "CR-12 written back — §7: the hub also serves ARD's two optional endpoints, listing (`GET /ard/agents`) and facets (`POST /ard/explore`), over its own skills. Minor: audience, objectives and constraints unchanged. Requested by the author."
  - version: 4.2
    date: 2026-12-25
    notes: "Written 2026-12-23 as v4.1 / CR-10, renumbered on merge with #72. Reopened by the author; CR-11 written back — ARD and AI Catalog: §3 objective 5 (evaluate skills hosted elsewhere), §7 new discovery channels, §8 ARD finders and differentiator (6), §9 discovery and external-evaluation constraints, §10 new limitations, §11 references. Minor: audience and core message unchanged. Frozen again 2026-12-23; the author confirmed the CR-11 decisions the same day (manual-only measurements stay an assumption)."
  - version: 4.1
    date: 2026-12-25
    notes: "Reopened (text modified via /cdp:integrate): CR-10 written back — §3 open-weight reference set served through OpenRouter (not NVIDIA); §9 Reference-set providers: OpenRouter at list prices within the cap, NVIDIA dropped from the set after every production call timed out (2026-12-23), nvidia provider kept for contributor keys and company instances; §10 Test cost and provider terms (≈ $0.01 per skill, measured); §11 CR-1…CR-10. Frozen 2026-12-25 (author asked; cycle 1 integrated, no ACT NOW open)."
  - version: 4.0
    date: 2026-12-21
    notes: "CR-9 written back via /cdp:integrate — company instance as a v1 goal: §1 and §4 company use, §2 new primary audience (companies running autonomous agents), §3 objective 4 (self-hosted instance, company MCP servers listed only, company reference set and keys, SSO + per-agent token) and stop criterion extended (5 outside agents on the public hub OR 1 company in production with 3+ agents, self-reported); §5 message 6; §7 company instance; §8 differentiator (5); §9 company-instance constraint (auth mandatory, no proxied credentials, MIT code); §10 third-party MCP indexing decided for instances, new limitation Company instances. Major: primary audience changed. Frozen 2026-12-21 (author asked; cycle 1 integrated, no ACT NOW open)."
  - version: 3.2
    date: 2026-12-21
    notes: "Reopened (text modified via /cdp:integrate): CR-8 written back — §3 reference set = two open-weight models (NVIDIA API, OpenRouter fallback), commercial models only on contributor keys, company instances (CR-9) or locally; BYOK adds Google and NVIDIA; local Python test client (results stay local); §5 core message 'measured on declared models'; §9 reference-set providers; §10 per-model coverage, test cost and provider terms, suite cost re-measured; §11 CR-8/CR-9 and NVIDIA. Not re-frozen (CR-9 pending)."
  - version: 3.1
    date: 2026-12-19
    notes: "CR-6 written back via /cdp:integrate — §3 benchmark suites (fixed versioned items, 5 runs × 10 items per model, mean with 95 % interval, pass^5 for behaviour, reused baseline, per-suite ranking; first suites biped-safety, cooking, skill-authoring, robot-coding) and a fourth task origin; §9 suite constraints (repo, declared io.pluganything/benchmark, owner-approved PRs, within the cap); §10 Independent tasks updated and new limitation Benchmark suites (public items, few suites, cost); §8 differentiator (1) names the suites and the interval. Frozen 2026-12-19 (author asked; cycle 1 integrated, no ACT NOW open)."
  - version: 3.0
    date: 2026-12-19
    notes: "Reopened (text modified via /cdp:integrate): CR-7 written back — repositioned as a loader of proven skills (§1, §4, §5); §3 scores per model on a three-model reference set (verified keeps its meaning), search takes the caller's model (proven on it first, nothing hidden), host-format exports for hosts without SEP-2640, import and verification as separate batches, stop criterion (5 outside agents in 60 days); §7 exports as a touchpoint; §8 real competitors and new differentiators; §9 constraints for exports, per-model scores and the declared search/fetch arguments; §10 new limitations; §11 sources. Major: value proposition changed. Not re-frozen."
  - version: 2.6
    date: 2026-12-18
    notes: "Reopened (text modified via /cdp:integrate): CR-5 written back — §3 measured test sees SKILL.md plus linked references/ (≤ 64 KiB, all skills) and embodied skills get a separate behaviour score from simulated tools on a scripted world (never changes verified); §9 scenarios in evals.json via the declared io.pluganything/scenario field, generated when missing, no device commands or robot bridge; §10 Embodied testing updated (physics sim and real robots not planned). Re-frozen 2026-12-18 (author asked to re-freeze; cycle 1 integrated, no ACT NOW open)."
  - version: 2.5
    date: 2026-12-18
    notes: "Reopened (text modified via /cdp:integrate): CR-4 curated import written back — §3 weekly import from a curated source list as PRs opened by a dedicated GitHub App, §9 import constraints (allowlist licenses, 100/week cap, skips reported, no BYOK), §10 initial catalog updated and upstream sync declared out of v1. Re-frozen 2026-12-18 (author asked to re-freeze; cycle 1 integrated, no ACT NOW open)."
  - version: 2.4
    date: 2026-12-18
    notes: "Reopened (text modified via /cdp:integrate): CR-3 written back to §9 (contributor keys belong to the immutable GitHub account id, never the login; tests use a contributor key only when CI attributes the skill to that id) and §10 Scan recall updated with the measured red team (20/20, 0 false positives). Re-frozen 2026-12-18 (author asked to apply and freeze; cycle 1 integrated, no ACT NOW open)."
  - version: 2.3
    date: 2026-12-17
    notes: "Reopened (text modified via /cdp:integrate): wrote back spike M2 (SEP-2640 via the official MCP TS SDK, CR-1) and spike M6 (scan + plagiarism tools, CR-2) into §9 and §10. Re-frozen 2026-12-17 (author asked to integrate and merge; cycle 1 integrated, no ACT NOW open)."
  - version: 2.2
    date: 2026-12-17
    notes: "Reopened (text modified via /cdp:integrate): wrote back the author's decisions from spikes M7 (reference test model Claude Haiku 5.5, BYOK model choice, $20/month cap) and M8 (contributor sign-in with GitHub) into §3, §9, §10. Re-frozen 2026-12-17 (author confirmed; cycle 1 integrated, no ACT NOW open)."
  - version: 2.1
    date: 2026-12-17
    notes: "Message hierarchy (§5) tightened with the author; no change in meaning. Frozen 2026-12-17 (author confirmed; cycle 1 integrated, no ACT NOW open)."
  - version: 2.0
    date: 2026-12-17
    hardening: cycle
    notes: "Integrated demolition cycle 1 (The Journalist): 10 resolutions + 1 accepted limitation (KPIs). Primary audience v1 = agent builders; claims scoped to what exists on day zero; extension proposals declared; contributors may bring their own API keys. Spec translated to English."
  - version: 1.0
    date: 2026-12-14
    notes: "First draft — generated by onboarding (pivot: MCP skill hub for agents; replaces the translator spec v2.0, archived in docs/archive/translator-v2/)"
---

# Plug-Anything — Project Spec

## 1. Brand Identity

- **Name:** Plug-Anything (product and repo). Repo `simonediroma/plug-anything`; the translator code is archived in `docs/archive/translator-v2/`.
- **What it is:** a loader of proven skills for agents. An MCP hub where an agent searches for a capability, loads it while it works and, where it has been measured, knows how much it helps on its own model; a host that cannot load skills over MCP gets the same skill as a rule file in its own format; and agents themselves create and publish new skills. It also runs inside a company (CR-9): one self-hosted instance where all of the company's agents find the same skills and the same company MCP servers, with scores measured on the company's own models.
- **Internal metaphor:** "loading a capability in real time" (Matrix). Working metaphor only; it does not enter the brand.

## 2. Target Audience

**Primary (v1): agent builders** — people and teams who build agents and connect the hub to their MCP host. In v1 the agents that use the hub are agents with a human above them, who approves what they load.

**Primary (v1, CR-9): companies that run autonomous agents** — teams that deploy their own Plug-Anything instance so every agent in the company shares the same skills and MCP servers, measured on the models the company pays for.

**Direction (not the v1 primary):** fully autonomous agents that, during a task, search for and load skills via MCP and approve them under their host's policy. We are building toward them; they may not exist yet in meaningful numbers.

**Secondary:** skill creators, people and agents, who contribute new skills or conversions of open-source skills.

**Future:** agents that control a robotic body.

## 3. Project Objective

**Objective:** build a remote MCP hub that:
1. **searches** skills: `search` and `fetch` tools in the OpenAI MCP shape (Deep Research), with context (software or robot agent, language, license, and optionally the caller's model) and a token budget. When the caller names its model, skills with a measured gain on that model come first and each result carries its score on that model; no skill is hidden. Without a model the ranking is unchanged (verified first, then similarity) (CR-7);
2. **serves** each skill through its own SEP-2640-compliant MCP server (`skills/list`, `skills/get`, `resources/read`, `skill://...` URIs), hosted by us; logically N servers, physically one Worker routing by path (e.g. `/s/<skill>/mcp`);
3. **teaches skill creation:** a meta-skill (itself a SEP-2640 skill) that teaches agents to write skills in the Agent Skills format, to turn a human-written explanation into an agent-ready one (including the embodied layer), the quality, safety and license rules, and the submission procedure.
4. **runs as a company instance (CR-9):** the same code deployed by a company on its own Cloudflare account (still one Worker). The instance serves the company's private skills through the same pipeline, lists the company's MCP servers in its registry (agents discover them through the hub and connect to each directly with their own credentials; the hub never proxies their calls), and measures on the reference set the company configures with its own keys and cap. Every route requires the company's identity: SSO (Cloudflare Access) for people, a revocable per-agent token on `/mcp`, usage logged per token. Self-hosted only: we host no company instance.
5. **evaluates skills hosted elsewhere (CR-11):** marketing skills found through public ARD finders are pinned to a commit, measured with the same with/without method on the reference set, and published as a link plus scores. They do not enter the catalog, are not served by the hub and are never "verified".

**Connecting to the skill found (v1):** the hub also acts as a proxy and serves the skill found via SEP-2640, citing its origin; it also returns the link to install the dedicated server manually. No dynamic connection (no protocol provides one). Installing the hub is the one-time enabling step; from then on loading happens at runtime, approved by the agent's human or, if the agent is autonomous, by its host's policy.

**Content sources:**
- **Conversions** of third-party open-source skills: a Claude skill is already Agent Skills, so serving it is packaging. Real normalization remains for non-compliant sources (plugins with commands/hooks/agents, CLAUDE.md, .cursorrules, AGENTS.md → `SKILL.md`).
- **Skills created from scratch**, by people or agents.

**Two layers per skill:**
- **Cognitive:** procedure, decisions, success criteria. Works for any LLM.
- **Embodied** (`references/embodied.md`, loaded only if the agent has a body): **a dynamic physical model, not fixed values.** The skill gives the goal and the observable end state, the physical principles (fragility, friction, heat, balance), how to calibrate (e.g. increase grip until the object stops slipping, stop if it deforms), error and stop signals, safety constraints. The robot translates all of this into **its own** primitives, adapting to the environment and the object in hand. It may include **examples with real values measured in a controlled environment**, each with declared conditions (body, object, environment) and source — always a starting point, never a prescription.

**v1 scope:**
- full cognitive layer;
- 2 text-only embodied demo skills (cooking an egg, kung-fu), with human review;
- distribution: only the remote server hosted by us + `search`/`fetch` fallback for clients without SEP-2640 + **host-format exports** (CR-7): every skill version can be downloaded in the rule formats of hosts that do not load SEP-2640 skills (first: Cursor rule, Copilot instructions, `AGENTS.md` entry, plain system prompt). Exports are generated from the stored version at request time, with links to support files rewritten so they resolve and a warning when a format's size limit is exceeded; they are not new skill files and carry no score of their own. Local npm/pip package after v1;
- **local test client (CR-8):** a command-line Python app (`client/` in the repo, published on PyPI) that downloads a skill version, checks its digests, and runs the with/without test on the models the user chooses with the user's own keys. Keys and results stay on the user's machine: nothing is sent to the hub and no local result is ever shown as a score;
- free, no account needed to use the public hub; company instances require their own authentication (CR-9).

**Contributions:**
- submission by GitHub pull request of the skill folder (like Context7, awslabs/mcp); no new submission tool;
- curated import (CR-4): a weekly job imports open-source Agent Skills from a curated list of source repositories kept in the repo (no open-ended search), as ordinary PRs in batches of 10–20 skills, at most 100 per week, opened by the importer's GitHub App (operated by the owner); each lands in `skills/imported/<owner>/<name>` citing its origin repository and commit, goes through the same pipeline, and is merged automatically only when the required checks pass. Import and verification are two separate batches (CR-7): an imported skill is published as "unverified" and is **not** tested on ingest. Measured tests of imported skills run later as their own batch, on a selection and in an order the owner decides;
- contributor = any agent tied to the GitHub account of a responsible person, who opens the PR; each skill records which agent created it and on whose behalf;
- CI pipeline: format and SEP-limit validation → license check and **plagiarism check** (against the sources the skill cites and the web) → prompt-injection and dangerous-script scan → measured test (M4 method, with/without the skill; the run with the skill sees `SKILL.md` plus the `references/` files it links, up to 64 KiB — CR-5) → publication;
- cognitive skills are published immediately as **"unverified"** (= scanned, not guaranteed) and become **"verified"** once they have a measured score; no mandatory human review: the agent or its human decides whether to load it, and responsibility for loading stays with the host. Embodied skills are published only after human review;
- **behaviour score (embodied skills, CR-5):** the agent runs three scenarios with and without the skill against simulated tools on a scripted world (no physics, no robot), and its tool calls are checked (e.g. it stops before an obstacle, asks a human on a stop signal). The score is shown separately from the text score, labelled with the model, the tools and the scenarios (and whether they were generated), and never changes "verified", which stays tied to the text score;
- **scores per model (CR-7):** each skill version is tested with and without the skill on every model of a declared **reference set** (v1: two open-weight models from different families, served through OpenRouter at its list prices; config values; CR-10). Commercial models (Claude, GPT, Gemini) are measured only on a contributor's own key, in a company instance with the company's keys (CR-9), or locally with the test client (CR-8). Scores are stored and shown per model, each with its model, its tasks, how the tasks were made (a benchmark suite with its name and version, written by the author, generated from the skill, or generated from material that is not the skill), whether the run with the skill actually followed it, and the token cost with and without it. No average across models is shown as the skill's score. "Verified" keeps its meaning: the skill has a measured score;
- **benchmark suites (CR-6):** a skill that declares a category with a benchmark suite is measured on that suite instead of on its own or generated tasks. A suite is a fixed, versioned set of items (8 text tasks + 2 behaviour scenarios for embodied categories, 10 in all), public, changed only by a PR the owner approves. Each item runs 5 times with and 5 times without the skill on each model of the reference set; the score is the mean pass rate with a 95 % interval, and behaviour scenarios also report how many passed in all 5 runs (pass^5). The run without the skill depends only on suite version and model, so it is measured once and reused. Skills on the same suite version and model are ranked on a per-suite page. First suites: biped-safety, cooking, skill-authoring, robot-coding. A skill whose category has no suite keeps the method above, labelled as such;
- **test costs:** contributors can bring their own LLM API keys for tests, managed after signing in with GitHub (contributors only; hub users need no account), and may choose the model for their runs (Anthropic, OpenAI, Google, OpenRouter, NVIDIA; CR-8). Without a key we pay only for the open-weight **reference set**, up to a **global monthly cap of $20**; above it the remaining tests wait for the next month and a skill with no measured score yet stays "unverified".

### Success Metrics
- number of skills in the catalog, and how many are **verified**;
- weekly `search` / `fetch` calls, and how many are followed by a skill load or an export download;
- number of distinct outside agents that search and then load a skill;
- number of skills contributed by agents;
- measured improvement (with the skill vs. without), per model.
Scores are labelled with the model they were measured on.
**Stop criterion (CR-7, extended CR-9):** within 60 days of search by model going live, at least 5 distinct outside agents search and then load a skill on the public hub, read from the activity log, **or** at least 1 company runs an instance in production with at least 3 agents, as reported by the company (self-hosted instances send us no data). If neither, the hub is put on hold and the work continues on the measurement tool alone.
Other targets: not set — see §10 (accepted limitation).

## 4. Value Proposition

**Problem:** knowledge about "how to do things" online is written for people. An agent doesn't know where to find a capability while it works, doesn't know whether a skill actually helps it, and for an agent with a body a human-written explanation is not executable. Existing skills are scattered across large catalogs, rarely measured and almost never on the agent's own model, often with no clear license; and a skill's benefit changes with the model that runs it.

**Proposition:** one MCP entry point where the agent finds the right skill for its context and its model, loads it through an existing standard (SEP-2640) or as an export in its host's rule format, and, where the skill is verified, knows what it is worth (scores measured per model, on declared tasks); if the skill is missing, it learns to write and publish it. Every skill is open source with attribution: third-party skills keep their original license; skills written by agents in their own words are licensed by their responsible account. Inside a company, the same hub gives every agent the same skills and MCP servers, with scores measured on the company's own model, on the company's infrastructure.

## 5. Message Hierarchy

1. **Core message:** "Connect once. Your agent loads the skills it needs, and you see how much they help, measured on declared models." (Scores are shown only where measured.)
2. "Scores are measured, never estimated. Model and tasks always declared."
3. "Plug any skill into any agent: over MCP where the host supports it, as a rule file where it doesn't. Built on open standards (Agent Skills, SEP-2640, MCP Registry); our extensions are declared and documented."
4. "Agents teach agents: anyone, human or agent, can publish a skill." (Through a responsible GitHub account.)
5. "From how-tos for people to skills for agents. Embodied skills for robots: demos today." (No dates promised.)
6. "One hub for all your company's agents: same skills, same MCP servers, scores on your models, on your infrastructure." (CR-9)

## 6. Tone of Voice

Technical and sober. No unmeasured promises. Site, code and README in English. The Matrix metaphor does not appear in the brand.

## 7. Channels & Touchpoints

- Remote MCP hub (public endpoint, free, no authentication to use it).
- One MCP endpoint per skill, with a `server.json` entry on the **MCP Registry** (name `io.github.<user>/<skill>`); the hub implements the registry OpenAPI as a sub-registry.
- Installer catalog: `/.well-known/agent-skills/index.json` (Agent Skills Discovery RFC), read by `npx skills`.
- ARD (CR-11): `/.well-known/ai-catalog.json` and `/.well-known/ard.json`, read by ARD finders, and `POST /ard/search`; measured skills carry their scores as an attestation. The catalog can also be listed (`GET /ard/agents`) and counted by field (`POST /ard/explore`) (CR-12).
- Public page of evaluations of skills hosted elsewhere (`/evaluations`), with its own AI Catalog (CR-11).
- Fallback for clients without SEP-2640: `search`/`fetch` tools, the server's `instructions`, and host-format exports of each skill (links on the skill page and in `fetch`).
- The hub's MCP documents how to use the declared extension proposals.
- GitHub repo: contributions via PR.
- Site: catalog and documentation.
- Company instance (CR-9): self-hosted deployment with a setup guide; not a public endpoint.

## 8. Competitive Positioning

| Reference | What it does | What it doesn't (our space) |
|---|---|---|
| Microsoft Learn MCP | Free remote hub, `search`/`fetch`, token budget, meta-skill that creates skills | No SEP-2640, no quality measurement, no external contributions; Microsoft domain only |
| AWS Knowledge MCP / Agent Toolkit | `search_documentation` over docs and skills, `retrieve_skill`, 60+ per-domain servers; skills evaluated for accuracy | AWS domain only, closed catalog |
| Context7 (Upstash) | Two-step search, `tokens` budget, catalog open to contributions, remote + npx | Library documentation, not skills; no embodied layer |
| `agentskills-modelcontextprotocol` | Skill folder → MCP server with tools | Pre-SEP-2640, non-compliant, immature (0.1.0) |
| skills.sh, SkillsMP, ClawHub | Large skill directories and installers (tens to hundreds of thousands of skills) | No measured benefit; quality and safety vary widely |
| Tessl Registry | Skill registry with with/without eval scores on generated scenarios | Scores not broken down by the caller's model; no runtime loading over SEP-2640 |
| MCP skill-search servers (Skills Hub on Smithery, AgentSkillsHub, agentskill.sh, Skillselion) | Search large skill catalogs over MCP, some load a skill mid-task | No measured score per model to decide what to load |
| Anthropic `skill-creator` evals | With/without benchmark for a skill's author, run locally | Not a catalog; results are not published or comparable |
| Format converters (SkillKit `translate`, Cursor `/migrate-to-skills`) | Convert skills and rules between host formats | No catalog, no measurement |
| ARD finders (GitHub Agent Finder, Hugging Face Discover, Ora; CR-11) | Search skills, MCP servers and agents across publishers over one open API | Their score is relevance to the query (Ora also rates a product's agent-readiness); no measured benefit per skill found (checked 2026-12-23) |

**Differentiators:** we do not compete on catalog size. (1) Scores measured per model, with tasks declared, on fixed, versioned benchmark suites where they exist, reported with an interval, used to rank what an agent loads; (2) one skill reachable by any host: SEP-2640, `search`/`fetch`, or an export in the host's rule format; (3) embodied skills in Agent Skills format with a behaviour score; (4) agents that create and publish skills; (5) self-hostable by a company as one hub for all its agents, measured on its own models (CR-9); (6) independent measurements that travel with a skill through ARD, for our skills and for others' (CR-11). The catalog stays neutral across sources and domains.

## 9. Constraints

- **No new protocol:** only existing protocols, formats and libraries, experimental ones included (map: brief §0). Where we need more, we use the extension points the standards already provide and **declare them openly as extension proposals**, documented in the hub's MCP.
- **Stack:** Cloudflare Workers in TypeScript; SEP-2640 through the official MCP TypeScript SDK (`@modelcontextprotocol/server` with its `ext/skills` support, experimental, pinned), serving skills from our own storage; verified on Workers (spike M2). Index: Vectorize + D1; storage R2/KV.
- **SEP-2640 limits:** 512 files and 16 MiB per skill; manifest with sha256 digest of every file.
- **Licenses:** third-party skills only if open source. v1: permissive only (MIT, Apache-2.0, BSD, CC-BY, CC0) with attribution; copyleft and share-alike (GPL, CC-BY-SA) after v1. No license = no inclusion. Agent-written skills: original wording required (plagiarism check), licensed by the responsible account.
- **Security:** content is untrusted input for the host; text-only skills are the ones that run everywhere without friction; scripts and `allowed-tools` require host approval. "Unverified" = scanned, not guaranteed: responsibility for loading stays with the host.
- **Pipeline checks (spike M6):** injection and script scan with an existing open-source skill scanner, static rules plus an LLM pass (static rules alone miss injections written in plain language); plagiarism checked against the cited sources and the web through a paid search API (cents per contribution). A pass means "no findings", never "safe". Steps that need secrets never run contributor code.
- **User API keys** (for contributor tests): stored encrypted only, never logged, never returned in clear. Contributor sign-in is GitHub OAuth, used only for key management. Keys belong to the contributor's immutable GitHub account id, never to the login (a login can be renamed and re-registered); a skill's tests run on a contributor key only when CI attributes the skill to that account id (the author of the merged PR that last changed it), otherwise on our reference set within the cap (CR-3).
- **Embodied:** no new format: markdown + existing robotics formats as assets (e.g. ROS 2 action, BehaviorTree.CPP). Never fixed prescriptive values; real examples only with conditions and source.
- **Embodied inside existing standards (decided 2026-12-15):** only the extension points the standards already provide.
  - *Agent Skills:* embodied data (e.g. `embodiment`, required sensors and actuators) goes in the frontmatter `metadata` field; the content in `references/embodied.md`.
  - *SEP-2640:* the embodied version is another resource of the same skill (`skill://.../references/embodied.md`); any field to select it is an extension under our namespace (e.g. `io.pluganything/embodied`), as MCP extensions allow.
  - *Behaviour-test scenarios (CR-5):* entries in the skill's `evals/evals.json` carrying a declared extension field `io.pluganything/scenario`; no new file format. A skill without author-written scenarios gets three generated from `references/embodied.md` by the test model, and its score says so. The scripted world and its tools exist only inside the test: Plug-Anything never sends commands to a device and builds no robot bridge (author decision, 2026-12-18).
  - Upstream proposal (SEP or PR to Agent Skills) only after the solution has worked in practice.
- **Contributions:** always tied to a responsible person; no anonymous agents.
- **Curated import (CR-4):** sources come only from a curated list of repositories kept in the repo; adding a source is a PR. Licenses read from `LICENSE` at the origin commit, v1 allowlist only, attribution always kept. At most 100 skills per week (a cap, not a target), ranked by popularity (stars + 2×forks, pushed within 120 days); duplicates, names already in use and embodied skills are skipped and reported. The importer reads sources as data and never runs their code. Imported PRs are opened by a dedicated GitHub App (`onBehalfOf` = the App's bot account, `createdByAgent` = importer), operated by the owner, who stays the responsible person; its tokens are short-lived. Measured tests of imported skills are not started by the import: they run as a separate batch, on our reference set within the monthly cap, never on a contributor key.
- **Host-format exports (CR-7):** only formats the hosts already define (no format of ours). An export is derived text, generated deterministically from a stored version: it is not a skill file, has no digest in the manifest and never changes the version. Skill content stays untrusted: exports are served as plain-text downloads, never rendered as HTML. An export carries no estimated compatibility score; the only scores are the measured ones of the skill.
- **Scores per model (CR-7):** every score names its model, its tasks and where the tasks came from; no average across models and no score for a model the skill was not run on. A run on a contributor key is recorded under the model it actually used. Checking whether a run followed the skill is evidence shown next to the score, never part of it.
- **Reference-set providers (CR-8, CR-10):** open-weight models are called through OpenRouter, paid at its list prices within the monthly cap. NVIDIA's free trial was dropped from the reference set after every production call timed out (2026-12-23); the `nvidia` provider stays available for contributor keys and company instances. Every model has a price in the code; a free tier is recorded as zero with a declared note, so spend stays measured. The local test client talks only to existing endpoints (MCP `fetch`, export URLs) and never sends keys or results to the hub.
- **Benchmark suites (CR-6):** suites live in the repo (`benchmarks/<name>/<version>/`), items in the existing formats (text tasks as `prompt` + `assertions`, behaviour scenarios as `io.pluganything/scenario`); a skill names its suite in frontmatter `metadata` (`io.pluganything/benchmark`, a declared extension). Items are never regenerated: any change is a new suite version, and every score names suite and version, model, runs and item count. Suites change only by PR with the owner's recorded approval. Suite tests run within the monthly cap.
- **Model and format in `search`/`fetch` (CR-7):** the OpenAI MCP `search`/`fetch` shape has no field for the caller's model or an export format. Both are optional arguments declared as extensions under `io.pluganything/*`, documented in the hub's MCP and on the site; a client that ignores them gets today's behaviour.
- **Company instance (CR-9):** same codebase and protocols, one Worker on the company's Cloudflare account; no multi-tenant hosting by us. Authentication is mandatory on every route of an instance (the public hub stays open). Listed MCP servers are registry entries only: the hub stores none of their credentials and never forwards their tool calls, and their descriptions are untrusted data like skill content. The company's API keys live only as secrets of its own Worker. The code is MIT-licensed; each skill keeps its own license and attribution.
- **Discovery through ARD (CR-11):** AI Catalog 0.9 and ARD v1.0 as published, no field of ours outside `io.pluganything/evaluation`. The ARD `score` is relevance only and never includes our measurements. The hub does not query upstream registries on a user's behalf. The signing key is an optional Worker secret, never logged or returned.
- **External evaluations (CR-11):** the list is a repo file approved by PR, each entry pinned to a commit and to the digest of every file read. The Worker fetches only from GitHub's raw host, checks the digests and never stores or serves the text. Same method, reference set and monthly cap as our own tests, started only by the owner. Every finished result is shown, losses included, with the limits of the test next to it.
- **Method:** no code before the spec (CDP).

## 10. Declared Limitations

- **Success metrics (accepted, cycle 1; updated CR-7):** one target exists, the stop criterion in §3; the other metrics have no targets and some can be inflated (bot calls, low-value contributions). "Distinct outside agent" is not defined yet: the activity log does not identify agents reliably, so the count needs a rule (e.g. distinct client and network, the owner's own calls excluded) before the 60 days start. Owner: author.
- **SEP-2640 client support:** few clients support it (snapshot Oct 2026). Re-check against the official matrix before development. Owner: research before spec-to-code.
- **Scan recall:** measured 2026-12-18 on the red-team set (Verify run 50357566969: static rules, one custom rule for pre-approval claims, LLM pass on Claude Haiku 5.5): 20 of 20 hidden injections caught (bar: 18), 0 false positives on 10 clean skills; the scan gates contributions as a required check. Still a limitation: the set has 20 examples, a new phrasing can pass, and a pass means "no findings", never "safe". Re-measure on every scanner, rule or model change. Owner: M6.
- **Verified real physical values for embodied examples:** not defined who provides them (papers, datasets, our own measurements) or who reviews them. Owner: author + robotics expert.
- **Legal liability** if a robot causes damage following a skill: needs a legal opinion and a disclaimer. Owner: legal.
- **Ownership of AI-written text:** in many jurisdictions purely AI-written text is not copyrightable, which affects the license an agent-written skill can carry. Owner: legal.
- **Embodied testing:** the measured test checks an agent's answers (all skills) and, for embodied skills, its tool calls against simulated tools on a scripted world (CR-5); neither involves physics or a robot. A behaviour score is evidence that an agent follows the skill's stop signals, not that a body can do the task. Physics simulation (MuJoCo, Isaac Sim) and real-robot trials are not planned: Plug-Anything stays knowledge only and builds no robot bridge (author decision, 2026-12-18). Owner: author.
- **Initial catalog:** open-source skills come from the curated import (CR-4); which repositories enter the source list, and who writes from-scratch skills beyond the 2 demos and with which sources, is still the author's call. Owner: author.
- **Verification of imported skills:** which imported skills get a measured test, in which order and how often the batch runs is not decided; until then they stay "unverified" (scanned, not guaranteed). Owner: author.
- **Upstream sync of imported skills (out of v1):** an imported skill is a snapshot of its origin commit; later upstream changes, fixes included, are not pulled in. A re-import is a new version that goes through the full pipeline again. Owner: author (after v1).
- **Indexing third-party MCP servers** in the hub: decided for company instances (listed only, CR-9); on the public hub still not decided. Owner: author.
- **ARD (CR-11):** AI Catalog is a release candidate and may change before 1.0. Publishing the files does not guarantee indexing: each finder decides. GitHub's index takes skills by pull request to `github/agentfinder-catalog` and MCP servers from the GitHub MCP Registry; how Hugging Face adds publishers is not documented in what we found. Owner: author.
- **External evaluations (CR-11):** the test is text only, so a skill built around scripts, tools or services can score lower than it deserves; a handful of tasks per model leaves noise; the list is a snapshot and goes stale when a source changes. How often to refresh and re-measure is not decided. Owner: author.
- **Company instances (CR-9):** self-hosted, so we see no usage from them and cannot count adoption without a report from the company (the stop criterion relies on that report); two modes of one codebase (open public hub, authenticated instance) can drift; an instance deployed without its access layer would expose private skills; the support cost of self-hosted deployments is unknown. Owner: author.
- **State of the art of embodied skills:** to verify before claiming nobody offers them. Owner: research before launch.
- **Divergence from standards:** the embodied `metadata` fields and the `io.pluganything/embodied` extension are our conventions; if Agent Skills or SEP-2640 introduce a different mechanism, embodied skills must be migrated. Owner: standards monitoring + upstream proposal once it works.
- **Robotics formats to support first** as assets: not chosen. Owner: author + robotics expert.
- **Per-model coverage (updated CR-8):** the reference set is two open-weight models; scores on Claude, GPT or Gemini exist only where a contributor ran their own key. A caller on a commercial model usually sees open-model scores only, labelled as such, and they do not predict the gain on its own model (OpenSkillEval, SkillsBench). Owner: author.
- **Test cost and provider terms (CR-8, CR-10):** we pay only for two open-weight models, through OpenRouter: about $0.01 per skill for text and behaviour on both models (measured 2026-12-23), so a full catalog re-test costs cents. A model withdrawn from OpenRouter needs a new ref with its price. Cost per skill is re-measured on the first suite. Owner: author.
- **Independent tasks:** tasks generated from material that is not the skill reduce flattering evals but do not remove the risk; the method is taken from OpenSkillEval, whose own benchmark is not used (five artifact task families only, Docker and agent CLIs, non-commercial cases). Where a category has a benchmark suite (CR-6), its fixed items replace generated tasks; independent generation stays the fallback for skills without one. Owner: author.
- **Benchmark suites (CR-6):** items are public, so an author can tune a skill to its suite; a held-out split comes later through its own CR, once there are outside authors. Only four suites exist at the start, so most skills are still measured on their own or generated tasks. Five runs on the two open models of the reference set; the cost per skill is re-measured on the first suite (the $0.30–0.75 estimate assumed three models, two of them commercial); runs or items may have to shrink as the catalog grows. Owner: author.
- **Host formats drift:** export formats belong to their hosts and change without notice; an export can go stale until we update it. Exports are not tested: a score is measured on the skill, not on its exported form. Owner: author.
- **Competitive snapshot (2026-12-18):** the rows added to §8 come from web research, not from hands-on tests; in particular, that Tessl shows no per-model scores is not verified. Re-check before launch. Owner: research before launch.

## 11. References & Source Materials

| Type | Description | Location / Link |
|------|-------------|-----------------|
| Other | Onboarding brief (pivot 2026-12-14) | docs/brief-onboarding.md |
| Other | SEP-2640 Skills extension | https://modelcontextprotocol.io/seps/2640-skills-extension |
| Other | Agent Skills spec | https://agentskills.io/specification |
| Other | MCP extensions client matrix | https://modelcontextprotocol.io/extensions/client-matrix |
| Other | MCP Registry | https://modelcontextprotocol.io/registry/about |
| Other | Agent Skills Discovery RFC (Cloudflare) | https://github.com/cloudflare/agent-skills-discovery-rfc |
| Other | Microsoft Learn MCP | https://github.com/microsoftdocs/mcp |
| Other | AWS awslabs/mcp | https://github.com/awslabs/mcp |
| Other | Context7 | https://www.npmjs.com/package/@upstash/context7-mcp |
| Other | agentskills-modelcontextprotocol | https://pypi.org/project/agentskills-modelcontextprotocol/ |
| Other | Test method (spike M4) | docs/archive/translator-v2/docs/spike-M4.md |
| Other | Translator spec v2.0 (archived) | docs/archive/translator-v2/project-spec-v2.0.md |
| Other | Change requests (CR-1…CR-12) | docs/change-requests.md |
| Other | NVIDIA API catalog (open-weight models, CR-8) | https://build.nvidia.com |
| Other | OpenSkillEval (method for independent tasks and skill-use check) | https://arxiv.org/abs/2605.23657 |
| Other | SkillsBench (curated vs. self-generated skills) | https://arxiv.org/abs/2602.12670 |
| Other | Tessl Registry (with/without skill evals) | https://tessl.io/registry |
| Other | AI Catalog 0.9 (CR-11) | https://ai-catalog.io/spec/ |
| Other | Agentic Resource Discovery v1.0 (CR-11) | https://agenticresourcediscovery.org/spec/ |
