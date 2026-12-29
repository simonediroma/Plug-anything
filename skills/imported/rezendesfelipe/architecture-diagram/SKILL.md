---
name: architecture-diagram
description: Generates an editable draw.io architecture diagram from a topology JSON that code produced (nodes, edges, levels), with a deterministic layout, the design system of the project and checks that need no draw.io. Use when the user asks to draw, diagram or visualize a tenant, subscriptions or a network as a .drawio file, or to check or regenerate one. It does not place boxes by hand and does not read the cloud itself.
license: MIT
---

# Architecture diagram

Turns a **topology** (data: nodes, edges, levels) into one `.drawio` file with several pages: L0 landscape, L1 one page per subscription, L2 network, L3 by attribute. The generator owns the layout, so the same topology gives the same bytes. Azure is the first icon set; the input is generic.

## When to use

- A topology file exists (for Azure: `node <azure-waf-review>/scripts/waf.mjs topology --run <id>` writes `topology.json` from sealed data) and the user wants the diagram.
- The user wants an existing generated diagram checked, rebuilt or exported.
- Not for a free-form sketch, and not to read a tenant: this skill only draws what the topology says.

## Rules

- You write **no coordinates, sizes or styles**. The topology takes a title, the levels and short labels; anything else in it is refused.
- Nothing secret goes in: no key, token, connection string, client secret or personal data. `check` runs the secret scanner on every value.
- Resource ids (ARM ids) stay out of the file. `--arm-ids` puts them in tooltips only, for a private copy, never in labels.
- **Severity badges** come only from `severity-summary.json` (written by `waf.mjs cap-check` when it passes). Give `--severity-summary` and `--assessment`; if the recorded hash differs, no badge is drawn. Never type a severity into the topology.
- A page has at most 80 nodes and 120 edges; the rest becomes a "+N more" node and stays in `topology.json`.
- If the user edited the `.drawio`, `build` refuses to overwrite it. Ask the user first; run `--force` only with their yes.

## Steps

1. Build: `node scripts/diagram.mjs build --topology <topology.json> --out <file.drawio> --lang pt-BR` (add `--severity-summary <file> --assessment <file>` for badges). The topology format is in `references/topology-format.md`.
2. Check: `node scripts/diagram.mjs check <file.drawio>`. A failure names the cell and the rule. Fix the topology, never the XML by hand.
3. Report the page names and counts the build printed, what the topology says it does not cover (the "Limits" page), and whether the export ran. `--export svg|png` runs only when the draw.io desktop CLI exists; otherwise it says "export skipped" and the file is still complete.
4. Opening in draw.io was not verified by this skill's tests: say so unless the user opened it (manual test M-4 of azure-waf-review).

## Design system

Dark technical look, rounded panels, cyan accent, Space Grotesk titles, Manrope text, Geist Sans as the documented fallback, contrast of at least 4.5:1. Tokens, the severity badge letters and the icon policy: `references/design-system.md`. A kind with no built-in stencil is a labeled box; the skill never guesses an icon.

## Examples

**Input:** "Draw the landscape and the network view of this run, using the project design system."
**Output:** `build` then `check` on the run's `topology.json`; a `.drawio` with `L0`, `L1` per subscription and `L2` pages, and a list of what was not covered.

More prompts, with what each produces and what not to ask: `references/prompts.md`.
