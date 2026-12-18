import { AppError } from "../lib/errors";

// PROVENANCE.json, shared by the PR pipeline and the ingest endpoint.
export type Provenance = {
  onBehalfOf: string;
  createdByAgent?: string;
  sources: string[];
  origin?: { repo: string; commit: string };
  reviewedBy?: string; // GitHub login of the human who reviewed an embodied skill
};

// v1: permissive licenses only (SPDX ids). Copyleft is a later change to this list, not a flag.
export const LICENSE_ALLOWLIST = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "CC-BY-4.0", "CC0-1.0"];

export const GITHUB_LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// The curated importer's GitHub App (M13, CR-4): its PRs are authored by this exact bot login. Accepted
// wherever a GitHub login is, and no other `[bot]` login is. The App's slug must match (docs/deploy-setup.md).
export const IMPORTER_LOGIN = "pluganything-importer[bot]";
export const isLogin = (v: unknown): v is string => typeof v === "string" && (GITHUB_LOGIN_RE.test(v) || v === IMPORTER_LOGIN);
export const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/[A-Za-z0-9._-]{1,100}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const KEYS = new Set(["onBehalfOf", "createdByAgent", "sources", "origin", "reviewedBy"]);

function invalid(message: string): AppError {
  return new AppError("invalid_provenance", `PROVENANCE.json: ${message}`, 400);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isHttpUrl(v: unknown): boolean {
  if (typeof v !== "string") return false;
  try {
    return ["http:", "https:"].includes(new URL(v).protocol);
  } catch {
    return false;
  }
}

export function parseProvenance(value: unknown): Provenance {
  if (!isObject(value)) throw invalid("must be an object { onBehalfOf, createdByAgent?, sources, origin?, reviewedBy? }");
  const unknown = Object.keys(value).filter((k) => !KEYS.has(k));
  if (unknown.length) throw invalid(`unknown field(s): ${unknown.join(", ")}`);
  const { onBehalfOf, createdByAgent, sources, origin, reviewedBy } = value;
  if (!isLogin(onBehalfOf)) throw invalid("onBehalfOf must be a GitHub login");
  if (createdByAgent !== undefined && (typeof createdByAgent !== "string" || createdByAgent.length > 100)) {
    throw invalid("createdByAgent must be a string of at most 100 characters");
  }
  if (!Array.isArray(sources) || !sources.every(isHttpUrl)) throw invalid("sources must be an array of http(s) URLs");
  const result: Provenance = { onBehalfOf, sources: sources as string[] };
  if (createdByAgent !== undefined) result.createdByAgent = createdByAgent as string;
  if (reviewedBy !== undefined) {
    if (typeof reviewedBy !== "string" || !GITHUB_LOGIN_RE.test(reviewedBy)) throw invalid("reviewedBy must be a GitHub login");
    result.reviewedBy = reviewedBy;
  }
  if (origin !== undefined) {
    if (!isObject(origin) || typeof origin.repo !== "string" || !REPO_RE.test(origin.repo)) throw invalid("origin.repo must be owner/repo");
    if (typeof origin.commit !== "string" || !COMMIT_RE.test(origin.commit)) throw invalid("origin.commit must be a 40-hex commit sha");
    result.origin = { repo: origin.repo, commit: origin.commit };
  }
  return result;
}
