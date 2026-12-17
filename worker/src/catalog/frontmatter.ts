import { parse } from "yaml";
import { AppError } from "../lib/errors";

export type SkillMeta = { name: string; description: string; license: string | null };

// Agent Skills `name`: lowercase letters, digits, single hyphens between parts, ≤64 chars.
export const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function invalid(message: string): AppError {
  return new AppError("invalid_frontmatter", message, 400);
}

// The frontmatter mapping, verbatim (SEP-2640 entries carry it as JSON).
export function parseFrontmatter(text: string): Record<string, unknown> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!match) throw invalid("SKILL.md must start with a YAML frontmatter block");
  let data: unknown;
  try {
    data = parse(match[1]!);
  } catch {
    throw invalid("SKILL.md frontmatter is not valid YAML");
  }
  if (typeof data !== "object" || data === null) throw invalid("SKILL.md frontmatter must be a mapping");
  return data as Record<string, unknown>;
}

export function parseSkillMd(text: string): SkillMeta {
  const { name, description, license } = parseFrontmatter(text);
  if (typeof name !== "string" || name.length > 64 || !NAME_RE.test(name)) {
    throw invalid("name must be lowercase letters, digits and single hyphens, at most 64 characters");
  }
  if (typeof description !== "string" || description.trim() === "" || description.length > 1024) {
    throw invalid("description is required, at most 1024 characters");
  }
  if (license !== undefined && typeof license !== "string") throw invalid("license must be a string");
  return { name, description, license: license ?? null };
}
