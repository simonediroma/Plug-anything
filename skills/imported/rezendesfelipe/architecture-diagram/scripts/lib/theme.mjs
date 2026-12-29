// The design system of the project (CLAUDE.md of the repository) as tokens, the closed palette, the approved severity badge colors
// and the WCAG contrast routine (the same formula as azure-terraform-stacks/scripts/lib/diagram.mjs; a parity test compares them).
export const THEME = Object.freeze({
  background: "#0b1326",
  surface: "#171f33",
  surface2: "#222a3d",
  border: "#45464d",
  text: "#dae2fd",
  textSecondary: "#c6c6cd",
  accent: "#2fd9f4",
  accents: Object.freeze(["#2fd9f4", "#7bd0ff", "#5bbfae", "#8dc63f"]),
  fontHeading: "Space Grotesk",
  fontBody: "Manrope",
  fontFallback: "Geist Sans",
});

/** The only colors a panel, a line or a text may use. */
export const PALETTE = Object.freeze(new Set([THEME.background, THEME.surface, THEME.surface2, THEME.border, THEME.text, THEME.textSecondary, ...THEME.accents]));
/** draw.io takes one font name per style: Geist Sans is the documented fallback (legend and design-system.md), not a style value of a cell. */
export const FONTS = Object.freeze(new Set([THEME.fontHeading, THEME.fontBody, THEME.fontFallback]));

/**
 * Severity badges. The project palette has no red or amber; the maintainer approved (decision Q6) a status color outside the palette for
 * severity badges ONLY, each with a letter (never color alone), contrast checked here, and listed in the legend. Low and Info stay in the palette.
 */
export const SEVERITY_BADGES = Object.freeze({
  Critical: Object.freeze({ letter: "C", fill: "#ff6b6b", text: "#0b1326", approved: true }),
  High: Object.freeze({ letter: "H", fill: "#ff9f43", text: "#0b1326", approved: true }),
  Medium: Object.freeze({ letter: "M", fill: "#f6c945", text: "#0b1326", approved: true }),
  Low: Object.freeze({ letter: "L", fill: "#7bd0ff", text: "#0b1326", approved: false }),
  Info: Object.freeze({ letter: "I", fill: "#c6c6cd", text: "#0b1326", approved: false }),
});
export const BADGE_COLORS = Object.freeze(new Set(Object.values(SEVERITY_BADGES).filter((b) => b.approved).map((b) => b.fill)));
export const SEVERITY_ORDER = ["Critical", "High", "Medium", "Low", "Info"];

function luminance(hex) {
  const c = hex.replace("#", "").match(/../g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The pairs the generator uses: a text color on the surface it is drawn on. Each must reach 4.5:1. */
export function themePairs(t) {
  const pairs = [];
  for (const text of ["text", "textSecondary"]) for (const surface of ["background", "surface", "surface2"]) pairs.push([text, surface]);
  pairs.push(["accent", "background"]);
  return pairs;
}

/** @returns {string[]} one message per pair below 4.5:1 that names both tokens and their colors; empty when the theme is usable */
export function themeProblems(t) {
  const out = [];
  for (const k of ["background", "surface", "surface2", "border", "text", "textSecondary", "accent"])
    if (!/^#[0-9a-f]{6}$/i.test(t?.[k] ?? "")) out.push(`theme.${k} must be a #rrggbb color`);
  if (out.length) return out;
  for (const [a, b] of themePairs(t)) {
    const r = contrast(t[a], t[b]);
    if (r < 4.5) out.push(`theme: ${a} ${t[a]} on ${b} ${t[b]} has contrast ${r.toFixed(2)}:1, below 4.5:1`);
  }
  for (const [name, b] of Object.entries(SEVERITY_BADGES)) {
    const r = contrast(b.text, b.fill);
    if (r < 4.5) out.push(`badge ${name}: text ${b.text} on ${b.fill} has contrast ${r.toFixed(2)}:1, below 4.5:1`);
  }
  return out;
}

// Light paper palette for the Azure architecture views. A category is a
// service family, never a severity, deployment stage or inferred traffic path.
export const PAPER = Object.freeze({
  ...THEME, background: "#ffffff", surface: "#f6f9ff", surface2: "#f2f4f7",
  text: "#14243b", textSecondary: "#384b64", border: "#8a94a6", accent: "#2457b8",
  accents: ["#2457b8", "#426695", "#1e7f3e", "#2e9e9e"],
});
export const FAMILIES = {
  network: ["#eef4ff", "#9db8f2", "Rede", "Network"],
  compute: ["#e7f6ec", "#8bcb9f", "Computação", "Compute"],
  data: ["#f3eeff", "#b9a6f0", "Dados", "Data"],
  security: ["#fdecec", "#eba3a3", "Segurança", "Security"],
  operations: ["#e6f6f6", "#2e9e9e", "Operações", "Operations"],
  other: ["#f2f4f7", "#b8c0cc", "Outros", "Other"],
};
export const PAPER_COLORS = new Set([...PALETTE, ...Object.values(PAPER).flat(), ...Object.values(FAMILIES).flat()].filter((s) => s.startsWith("#")));
