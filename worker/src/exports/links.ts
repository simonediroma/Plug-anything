// Links in exported text (M15). Only a relative path to a file stored for this version becomes a live link, to its
// absolute URL; anything else (unknown files, `..`, absolute paths, other schemes, images) becomes plain text, so an
// export never carries a link the skill could not publish (lesson: link rewriting; DDR: hostile links).
const LINK = /(!?)\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\s*\)/g;

function storedPath(href: string): { path: string; anchor: string } | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/") || href.startsWith("#")) return null;
  const [rawPath, anchor = ""] = href.split("#", 2) as [string, string?];
  let path: string;
  try {
    path = decodeURIComponent(rawPath.replace(/^\.\//, ""));
  } catch {
    return null;
  }
  if (path === "" || path.split("/").some((s) => s === "" || s === "." || s === "..")) return null;
  return { path, anchor: anchor ? `#${anchor}` : "" };
}

export function rewriteLinks(text: string, files: ReadonlySet<string>, base: string | null): { text: string; warnings: string[] } {
  const warnings: string[] = [];
  const out = text.replace(LINK, (_m, bang: string, label: string, href: string) => {
    if (bang) return label;
    if (/^https?:\/\//i.test(href)) return `${label} (${href})`;
    const target = storedPath(href);
    if (!target) return label;
    if (!files.has(target.path)) {
      warnings.push(`link to ${target.path} is not a file of this skill: kept as text`);
      return label;
    }
    if (!base) {
      warnings.push(`link to ${target.path} cannot be published for this skill: kept as text`);
      return label;
    }
    return `[${label}](${base}${target.path.split("/").map(encodeURIComponent).join("/")}${target.anchor})`;
  });
  return { text: out, warnings };
}
