# From a human how-to to agent steps

Guides written for people rely on common sense, pictures and "you'll know it when you see it". An agent needs the same knowledge made explicit.

## Rewrite each instruction

For every step of the human guide, write down:

1. **Precondition** — what must be true before the step starts.
2. **Action** — one concrete action, with quantities and units where they matter.
3. **Check** — how the agent knows the step worked (an observable result, a test, a value in range).
4. **Stop or fallback** — what to do when the check fails or something unsafe happens.

Example:

| Human guide | Agent step |
|---|---|
| "Season to taste." | Add salt in 1 g steps, up to 3 g per serving; ask the user before exceeding it. |
| "Review the draft until it reads well." | Check each paragraph against the checklist below; stop after two passes with no change. |

Replace vague words ("a bit", "until ready", "carefully") with a number, a range, or an observable criterion. If you cannot find a reliable value, say so and tell the agent to ask the user instead of guessing.

## Local vs. dynamic content

Split what the skill knows into two kinds:

- **Local content** is stable and essential: the procedure, the decision rules, the safety limits, definitions. It lives in `SKILL.md` and `references/`.
- **Dynamic content** changes or is too large to ship: prices, API versions, current regulations, product catalogues, long documentation. Do not copy it into the skill. Instead write *where and how to look it up* (which source, which query, what to extract) and what to do when the lookup fails.

A good test: if the content would be wrong in six months, it is dynamic.

## Make it checkable

Every skill should let someone verify that an agent used it well. While writing, collect 3 realistic tasks a user might ask and, for each, 3-5 assertions that a correct answer must satisfy. They become `evals/evals.json` (see submit).

## Embodied layer

If a robot or other physical agent could use the skill, keep the cognitive `SKILL.md` as is and add `references/embodied.md` with: goal and end state, physical principles, calibration values with their sources, stop signals and safety limits. The embodied conventions are documented on the site under Extensions (`io.pluganything/embodied`); follow them rather than inventing fields. Physical values must come from verifiable sources — never invent forces, temperatures or speeds.
