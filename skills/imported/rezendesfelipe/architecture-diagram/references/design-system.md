# Design system

Generic diagrams use the design system of the repository (`CLAUDE.md`, "Design system"): dark, technical, rounded panels, a discreet cyan highlight. Nothing here is configurable from the command line.

Azure WAF topologies select the light paper palette in `scripts/lib/theme.mjs`. The overview connects subscriptions to their administrative scope. Each resource group shows examples and the predominant service family by color. These links do not imply connectivity. A separate network view uses the supplied edges. Subscription pages keep names editable, pair each resource with its service type and use the available node budget before folding resources. An unreadable subscription remains visible on the overview. Large or nested management hierarchies retain the general tree layout.

| Token | Value | Use |
|-------|-------|-----|
| background | `#0b1326` | page background, `adaptiveColors="none"` |
| surfaces | `#171f33`, `#222a3d` | nodes, containers, legend |
| border | `#45464d` | outlines and hierarchy lines |
| text | `#dae2fd` | labels |
| secondary text | `#c6c6cd` | notes, legend lines, edge labels |
| accents | `#2fd9f4` (main), `#7bd0ff`, `#5bbfae`, `#8dc63f` | the root highlight, edges, "+N more" outline |

Fonts: Space Grotesk for titles and container headers, Manrope for text, Geist Sans as the documented fallback. draw.io takes one font name per style, so cells name Space Grotesk or Manrope and the legend says "fallback: Geist Sans"; if the viewer lacks the fonts, the editor substitutes one. The cyan glow of the site has no draw.io style key that was verified, so the root node gets a 2 px cyan outline (an approximation).

Contrast: every text pair is computed with the WCAG formula and must reach 4.5:1; `build` refuses a theme with a pair below it and names the pair, and `check` tests each text color against its own fill.

## Severity badges

A letter and a count, never color alone: C, H, M, L, I. Low and Info use palette colors. Critical, High and Medium use a status color outside the palette (red, orange, amber): the maintainer approved that for severity badges only (decision Q6 of the change), contrast is checked (dark text on each fill), they are listed in the legend, and `check` refuses these colors anywhere else.

## Icons

A closed map from a resource kind to a built-in `img/lib/azure2/...` stencil, ported from `azure-terraform-stacks/diagram/icons.json`: no external image URL, so the file works offline and sends nothing anywhere. A kind with no entry is drawn as a labeled rounded box; the generator never guesses a path (a wrong one renders blank). Virtual machines, disks, SQL, public IPs and App Service have no entry yet because the source map does not have them and they were not verified. The Azure icon terms apply: do not reshape icons.
