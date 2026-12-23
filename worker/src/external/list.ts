import bundled from "../../../config/external-skills.json";
import { isCompany } from "../lib/access";

// M29 (CR-10): skills hosted elsewhere that we measure but never ingest. The list is written by `npm run discover` from
// public ARD finders and approved by the owner in a PR. Each entry is pinned to a commit and to the digest of every file
// a run reads. Names and descriptions are untrusted data.
export type ExternalFile = { path: string; sha256: string; size: number };
export type ExternalSkill = {
  id: string; // <owner>/<repo>/<folder>
  identifier: string; // as the finder gave it, preserved exactly
  name: string;
  description: string;
  repo: string;
  commit: string;
  dir: string;
  license: string | null; // SPDX id detected at the commit, information only: nothing is redistributed
  finder: string;
  version: string; // sha256 of the file list (versionOfFiles)
  files: ExternalFile[]; // SKILL.md first, then the references it links
};

const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const PATH_RE = /^[^\\?#%\x00-\x1f]+$/;
const safePath = (p: string) => PATH_RE.test(p) && !p.split("/").some((s) => s === "" || s === "." || s === "..");

// Shared with the discovery tool. Bounds what a bundled entry can make the Worker fetch: one host, pinned commits.
export function isExternalSkill(v: unknown): v is ExternalSkill {
  const e = (v ?? {}) as Partial<ExternalSkill>;
  return (
    [e.id, e.identifier, e.name, e.description, e.finder].every((s) => typeof s === "string" && s !== "") &&
    typeof e.repo === "string" && REPO_RE.test(e.repo) &&
    typeof e.commit === "string" && /^[0-9a-f]{40}$/.test(e.commit) &&
    typeof e.dir === "string" && (e.dir === "" || safePath(e.dir)) &&
    typeof e.version === "string" && /^sha256:[0-9a-f]{64}$/.test(e.version) &&
    Array.isArray(e.files) && e.files[0]?.path === "SKILL.md" &&
    e.files.every((f) => safePath(f.path) && /^[0-9a-f]{64}$/.test(f.sha256) && Number.isInteger(f.size) && f.size <= 1024 * 1024)
  );
}

export const rawUrl = (e: Pick<ExternalSkill, "repo" | "commit" | "dir">, path: string): string =>
  `https://raw.githubusercontent.com/${e.repo}/${e.commit}/${[...(e.dir ? e.dir.split("/") : []), ...path.split("/")].map(encodeURIComponent).join("/")}`;
export const sourceUrl = (e: ExternalSkill): string => `https://github.com/${e.repo}/tree/${e.commit}/${e.dir.split("/").map(encodeURIComponent).join("/")}`;

// Tests replace `config.entries` (as in registry/listed.ts).
export const config: { entries: unknown[] } = { entries: bundled };

// Public hub only: a company instance publishes no evaluation of ours.
export const externalAvailable = (env: Env): boolean => !isCompany(env);
export const externalSkills = (env: Env): ExternalSkill[] => (externalAvailable(env) ? config.entries.filter(isExternalSkill) : []);
