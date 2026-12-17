# Spike M8 — Contributor BYOK keys

**Kind:** DECISION
**Status:** RESOLVED
**Macro blocked:** M8
**Created by:** /cdp:spec-to-code on 2026-12-17

---

## d1 — Question

How does a contributor give us their LLM API key, given that the hub has no accounts and contributors are identified only by their GitHub account?

### Why the PRD doesn't answer it

§3 says contributors can bring their own keys and §9 how keys are stored, but not how a contributor proves who they are when submitting a key, nor how the key is linked to their PRs.

### Options

- A — "Sign in with GitHub" (OAuth) on the site, only for contributors; a key form linked to their GitHub login; PRs by that login use the key — impact: OAuth app, session cookie, one settings page
- B — No storage: the contributor runs the test pipeline in their own fork with their key as a GitHub secret, and the result is attached to the PR — impact: no key custody at all, but results are self-reported and must be re-checked
- C — Both: B in v1, A later

### Generator's default

A. It keeps results produced by our pipeline (trustworthy scores) and the custody rules in §9 already assume we store keys.

### Decision (to be filled by the author)

**Chosen:** A — "Sign in with GitHub" (OAuth) on the site, only for contributors
**Rationale:** Author accepted the generator's default (2026-12-17). Keeps scores produced by our pipeline; custody rules of §9 already assume stored keys.
**PRD section to update:** [§3 Contributions; §9 User API keys]

### Impact on other macros

M8: GitHub OAuth app + signed session cookie, contributor-only key settings page (served by M8's routes). UI-2: link to it from /docs/contribute. New env vars: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`.
