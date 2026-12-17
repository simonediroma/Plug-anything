# Plug-Anything — Lessons

Consolidated patterns and errors to avoid. Seeded from the exploratory prototype (`prototype/`); add new entries as macros land.

## From the prototype

- **Rounding mismatch:** Python `round()` is banker's rounding, JS `Math.round` is not. Use `int(x + 0.5)` / `Math.floor(x + 0.5)` everywhere a score is rounded, or parity breaks.
- **Regexes must be identical** in JS and Python (fidelity heuristics): keep them in one place per language and cover them with the parity test.
- **Link rewriting:** paths to support files (`references/x.md`, `scripts/y.py`) must be rewritten to where the files land in the output, or the punch card points to nothing.
- **ChatGPT limit:** instructions max 8000 chars; overflow goes to knowledge files with a warning, never truncated.
- **GitHub from the browser:** unauthenticated API = 60 req/hour and CORS issues; load repos server-side.
- **Repo URL parsing:** strip the `https://github.com/` prefix before matching `owner/repo[@ref][/subdir]`.
- **Popularity proxy:** GitHub has no public download counts; use stars + 2×forks + recent push (≤120 days).

## Decisions already made

- Stack all on Cloudflare (Pages, Workers, D1, R2, KV, Queues) — see `architecture-context.md`.
- Only non-native environments are conversion targets; native ones are listed in `targets/native.json`.
