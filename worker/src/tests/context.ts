import { wrap } from "./plan";

// CR-5 Level 1: the run with the skill sees SKILL.md plus the references/ files it links, up to 64 KiB in total.
export const CONTEXT_CAP_BYTES = 64 * 1024;
const TEXT_EXT = /\.(md|txt|json|ya?ml|xml|csv)$/i;
const LINK = /\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

export type Omitted = { path: string; reason: "cap" | "missing" | "not_text" };
export type SkillContext = { text: string; included: string[]; omitted: Omitted[] };
// Paths of the stored version → reader of that file (by manifest digest, never by a request path).
export type FileReaders = Map<string, () => Promise<string>>;

function normalize(href: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(href.split("#")[0]!.replace(/^\.\//, ""));
  } catch {
    return null;
  }
  if (!path.startsWith("references/") || path.split("/").some((s) => s === ".." || s === "." || s === "")) return null;
  return path;
}

// Relative references/ links in SKILL.md, in order of first appearance.
export function linkedReferences(skillMd: string): string[] {
  const out: string[] = [];
  for (const m of skillMd.matchAll(LINK)) {
    const path = normalize(m[1]!);
    if (path && !out.includes(path)) out.push(path);
  }
  return out;
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

export async function buildSkillContext(skillMd: string, files: FileReaders, required: string[] = []): Promise<SkillContext> {
  const paths = [...required, ...linkedReferences(skillMd)].filter((p, i, all) => all.indexOf(p) === i);
  let text = skillMd;
  const included: string[] = [];
  const omitted: Omitted[] = [];
  for (const path of paths) {
    const read = files.get(path);
    if (!read) omitted.push({ path, reason: "missing" });
    else if (!TEXT_EXT.test(path)) omitted.push({ path, reason: "not_text" });
    else {
      const block = `\n\n${wrap("reference", `path: ${path}\n\n${await read()}`)}`;
      if (bytes(text) + bytes(block) > CONTEXT_CAP_BYTES) omitted.push({ path, reason: "cap" });
      else {
        text += block;
        included.push(path);
      }
    }
  }
  return { text, included, omitted };
}
