// pipeline/import/sources.json: the curated source list (CR-4). Adding a source is a reviewed PR to that file;
// the importer never searches GitHub for SKILL.md outside it.
import { REPO_RE } from "../../worker/src/catalog/provenance";

export type Source = { repo: string; path: string }; // path "" = repository root

const SOURCE_KEYS = new Set(["repo", "path"]);
const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseSources(value: unknown): Source[] {
  if (!isObject(value) || !Array.isArray(value.sources)) throw new Error("sources.json must be { sources: [{ repo, path? }] }");
  const extra = Object.keys(value).filter((k) => k !== "sources");
  if (extra.length) throw new Error(`sources.json: unknown field(s): ${extra.join(", ")}`);
  const seen = new Set<string>();
  return value.sources.map((s, i) => {
    const at = `sources.json: sources[${i}]`;
    if (!isObject(s)) throw new Error(`${at} must be an object { repo, path? }`);
    const unknown = Object.keys(s).filter((k) => !SOURCE_KEYS.has(k));
    if (unknown.length) throw new Error(`${at}: unknown field(s): ${unknown.join(", ")}`);
    // owner/repo only: a URL (and with it any credential) cannot match.
    if (typeof s.repo !== "string" || !REPO_RE.test(s.repo)) throw new Error(`${at}: repo must be owner/repo`);
    const path = s.path ?? "";
    if (typeof path !== "string" || (path !== "" && !path.split("/").every((seg) => SEGMENT_RE.test(seg) && seg !== "." && seg !== ".."))) {
      throw new Error(`${at}: path must be a relative subdirectory`);
    }
    const key = `${s.repo.toLowerCase()}/${path}`;
    if (seen.has(key)) throw new Error(`${at}: duplicate source ${s.repo}${path ? `/${path}` : ""}`);
    seen.add(key);
    return { repo: s.repo, path };
  });
}
