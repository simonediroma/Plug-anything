// Links in exported text (M15). Only a relative path to a file stored for this version becomes a live link, to its
// absolute URL; anything else (unknown files, `..`, absolute paths, other schemes, images) becomes plain text, so an
// export never carries a link the skill could not publish (lesson: link rewriting; DDR: hostile links).
import type { ExportWarning } from "./types";

const LINK = /(!?)\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)(?:\s+"[^"]*")?\s*\)/g;
// Reference-style definition (`[label]: target "title"`) on its own line: a link target like an inline one.
const DEFINITION = /^( {0,3})\[([^\]\n]+)\]:[ \t]*(?:<([^>\n]*)>|(\S+))(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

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

export function rewriteLinks(text: string, files: ReadonlySet<string>, base: string | null): { text: string; warnings: ExportWarning[] } {
  const warnings: ExportWarning[] = [];
  // The absolute URL of a stored file, or null when the target must stay text.
  function storedUrl(href: string): string | null {
    const target = storedPath(href);
    if (!target) return null;
    if (!files.has(target.path)) {
      warnings.push({ code: "link_not_in_manifest", message: `link to ${target.path} is not a file of this skill: kept as text` });
      return null;
    }
    if (!base) {
      warnings.push({ code: "no_file_url", message: `link to ${target.path} cannot be published for this skill: kept as text` });
      return null;
    }
    return `${base}${target.path.split("/").map(encodeURIComponent).join("/")}${target.anchor}`;
  }
  const http = (href: string) => /^https?:\/\//i.test(href);

  // Fenced code blocks are examples, not links: copied as they are.
  let fence: string | null = null;
  const out = text.split("\n").map((line) => {
    const f = FENCE.exec(line)?.[1];
    if (fence) {
      if (f && f[0] === fence[0] && f.length >= fence.length) fence = null;
      return line;
    }
    if (f) {
      fence = f;
      return line;
    }
    const def = DEFINITION.exec(line);
    if (def) {
      const [, indent, label] = def as unknown as [string, string, string];
      const href = def[3] ?? def[4] ?? "";
      if (http(href)) return `${indent}${label}: ${href}`;
      const url = storedUrl(href);
      // Without brackets the line is no longer a definition, so `[x][label]` stays plain text.
      return url ? `${indent}[${label}]: ${url}` : `${indent}${label}`;
    }
    return line.replace(LINK, (_m, bang: string, label: string, href: string) => {
      if (bang) return label;
      if (http(href)) return `${label} (${href})`;
      const url = storedUrl(href);
      return url ? `[${label}](${url})` : label;
    });
  });
  return { text: out.join("\n"), warnings };
}
