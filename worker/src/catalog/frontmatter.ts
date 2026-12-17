import { parse } from "yaml";
import { AppError } from "../lib/errors";

export type Embodied = { embodiment: string[]; sensors: string[]; actuators: string[] };
export type SkillMeta = { name: string; description: string; license: string | null; embodied: Embodied | null };

// Embodied layer (declared extension io.pluganything/embodied): comma-separated values in the Agent Skills `metadata` map.
const EMBODIED_KEYS = {
  embodiment: "io.pluganything/embodiment",
  sensors: "io.pluganything/sensors",
  actuators: "io.pluganything/actuators",
} as const;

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

// `null` when the skill declares none of the embodied keys. Values must be strings (validated by parseSkillMd).
export function embodiedMeta(frontmatter: Record<string, unknown>): Embodied | null {
  const metadata = frontmatter.metadata;
  if (typeof metadata !== "object" || metadata === null) return null;
  const m = metadata as Record<string, unknown>;
  if (!Object.values(EMBODIED_KEYS).some((k) => k in m)) return null;
  const values = (key: string) => {
    const v = m[key];
    if (v !== undefined && typeof v !== "string") throw invalid(`metadata ${key} must be a string of comma-separated values`);
    return (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  };
  return { embodiment: values(EMBODIED_KEYS.embodiment), sensors: values(EMBODIED_KEYS.sensors), actuators: values(EMBODIED_KEYS.actuators) };
}

export function parseSkillMd(text: string): SkillMeta {
  const frontmatter = parseFrontmatter(text);
  const { name, description, license } = frontmatter;
  if (typeof name !== "string" || name.length > 64 || !NAME_RE.test(name)) {
    throw invalid("name must be lowercase letters, digits and single hyphens, at most 64 characters");
  }
  if (typeof description !== "string" || description.trim() === "" || description.length > 1024) {
    throw invalid("description is required, at most 1024 characters");
  }
  if (license !== undefined && typeof license !== "string") throw invalid("license must be a string");
  return { name, description, license: license ?? null, embodied: embodiedMeta(frontmatter) };
}
