// Spec "Design system": the palette of the project's CLAUDE.md, contrast of at least 4.5:1 computed by the generator.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readText } from "./helpers.mjs";
import { repoRoot } from "./helpers.mjs";
import { join } from "node:path";
import { existsSync } from "node:fs";

const lib = () => import("../scripts/lib/theme.mjs");

test("the tokens are exactly the design system of the repository", async () => {
  const { THEME, PALETTE, FONTS } = await lib();
  assert.equal(THEME.background, "#0b1326");
  assert.equal(THEME.surface, "#171f33");
  assert.equal(THEME.surface2, "#222a3d");
  assert.equal(THEME.border, "#45464d");
  assert.equal(THEME.text, "#dae2fd");
  assert.equal(THEME.textSecondary, "#c6c6cd");
  assert.deepEqual([THEME.accent, ...THEME.accents.slice(1)], ["#2fd9f4", "#7bd0ff", "#5bbfae", "#8dc63f"]);
  assert.deepEqual([...PALETTE].sort(), ["#0b1326", "#171f33", "#222a3d", "#2fd9f4", "#45464d", "#5bbfae", "#7bd0ff", "#8dc63f", "#c6c6cd", "#dae2fd"]);
  assert.deepEqual([...FONTS].sort(), ["Geist Sans", "Manrope", "Space Grotesk"]);
});

test("the tokens agree with the CLAUDE.md of the repository when it is present", async () => {
  const root = repoRoot();
  const f = root && join(root, "CLAUDE.md");
  if (!f || !existsSync(f)) return; // outside the repository: nothing to compare (skipped on purpose, not a pass of the rule)
  const text = readText(f).toLowerCase();
  const { PALETTE } = await lib();
  for (const c of PALETTE) assert.ok(text.includes(c), `${c} is not in CLAUDE.md`);
});

test("every text token pair has a contrast of at least 4.5:1 and every severity badge too", async () => {
  const { THEME, contrast, themeProblems, SEVERITY_BADGES } = await lib();
  assert.deepEqual(themeProblems(THEME), []);
  for (const surface of [THEME.background, THEME.surface, THEME.surface2]) for (const text of [THEME.text, THEME.textSecondary]) assert.ok(contrast(text, surface) >= 4.5, `${text} on ${surface}`);
  for (const [name, b] of Object.entries(SEVERITY_BADGES)) assert.ok(contrast(b.text, b.fill) >= 4.5, `badge ${name}`);
  assert.deepEqual(Object.keys(SEVERITY_BADGES).sort(), ["Critical", "High", "Info", "Low", "Medium"]);
  assert.deepEqual(Object.values(SEVERITY_BADGES).map((b) => b.letter).sort(), ["C", "H", "I", "L", "M"]);
});

test("contrast is the WCAG ratio (black on white is 21:1)", async () => {
  const { contrast } = await lib();
  assert.ok(Math.abs(contrast("#000000", "#ffffff") - 21) < 0.01);
  assert.ok(Math.abs(contrast("#ffffff", "#ffffff") - 1) < 0.01);
});

test("a theme with a low-contrast pair is refused and the pair is named", async () => {
  const { THEME, themeProblems } = await lib();
  const bad = { ...THEME, text: "#2a3350" };
  const p = themeProblems(bad);
  assert.ok(p.length > 0);
  assert.match(p.join("\n"), /text/);
  assert.match(p.join("\n"), /#2a3350/);
  assert.match(p.join("\n"), /4\.5/);
});

test("build refuses a theme with a low-contrast pair and names it", async () => {
  const { THEME } = await lib();
  const { buildDiagram } = await import("../scripts/lib/build.mjs");
  const { topology } = await import("./helpers.mjs");
  assert.throws(() => buildDiagram(topology(), { theme: { ...THEME, textSecondary: "#30384f" } }), /textSecondary.*#30384f|#30384f.*textSecondary/s);
});
