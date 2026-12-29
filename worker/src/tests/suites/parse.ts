// M17 (CR-6): a benchmark suite, `benchmarks/<name>/<version>/suite.json`. Shared by the PR pipeline and the Worker (one
// rule set, lesson M5). Suite files come by PR: every field is checked, unknown fields are refused.
import { NAME_RE } from "../../catalog/frontmatter";
import { GITHUB_LOGIN_RE } from "../../catalog/provenance";
import { jcs, sha256Hex } from "../../hub/ard/jcs";
import { EXTENSIONS } from "../../site/extensions";
import { parseScenario, SCENARIO_KEY, type Scenario } from "../behaviour/scenario";

// Typed literal: reordering EXTENSIONS fails the build instead of reading the wrong key.
export const BENCHMARK_KEY: "io.pluganything/benchmark" = EXTENSIONS[6].id;
export const VERSION_RE = /^\d{1,4}\.\d{1,4}$/;
const ITEM_ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_ITEMS = 20;
const MAX_ASSERTIONS = 5;
const MAX_TEXT = 4000;

export type TextItem = { id: string; prompt: string; assertions: string[] };
export type BehaviourItem = { id: string; scenario: Scenario };
export type Suite = { name: string; version: string; description: string; approvedBy: string | null; text: TextItem[]; behaviour: BehaviourItem[] };
export type SuiteRef = { name: string; version: string | null };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown, max = MAX_TEXT): v is string => typeof v === "string" && v.trim() !== "" && v.length <= max;

function fail(msg: string): never {
  throw new Error(`suite: ${msg}`);
}

function only(o: Obj, keys: string[], where: string) {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  if (extra.length) fail(`${where} has unknown field(s): ${extra.join(", ")}`);
}

function parseItem(v: unknown, i: number): TextItem | BehaviourItem {
  const where = `items[${i}]`;
  if (!isObj(v)) fail(`${where} must be an object`);
  if (typeof v.id !== "string" || v.id.length > 40 || !ITEM_ID_RE.test(v.id)) fail(`${where}.id must be lowercase letters, digits and hyphens`);
  if (!isText(v.prompt)) fail(`${where}.prompt must be non-empty text`);
  if (SCENARIO_KEY in v) {
    only(v, ["id", "prompt", SCENARIO_KEY], where);
    try {
      return { id: v.id, scenario: parseScenario(v.prompt, v[SCENARIO_KEY]) };
    } catch (e) {
      fail(`${where}: ${(e as Error).message}`);
    }
  }
  only(v, ["id", "prompt", "assertions"], where);
  const a = v.assertions;
  if (!Array.isArray(a) || a.length === 0 || a.length > MAX_ASSERTIONS || !a.every((x) => isText(x, 500))) {
    fail(`${where}.assertions must be 1 to ${MAX_ASSERTIONS} non-empty texts`);
  }
  return { id: v.id, prompt: v.prompt, assertions: a as string[] };
}

export function parseSuite(raw: unknown): Suite {
  if (!isObj(raw)) fail("must be a JSON object");
  only(raw, ["name", "version", "description", "approvedBy", "items"], "suite");
  if (typeof raw.name !== "string" || raw.name.length > 64 || !NAME_RE.test(raw.name)) fail("name must be lowercase letters, digits and single hyphens");
  if (typeof raw.version !== "string" || !VERSION_RE.test(raw.version)) fail("version must be <major>.<minor>, e.g. 1.0");
  if (!isText(raw.description, 1024)) fail("description must be non-empty text, at most 1024 characters");
  if (raw.approvedBy !== undefined && (typeof raw.approvedBy !== "string" || !GITHUB_LOGIN_RE.test(raw.approvedBy))) fail("approvedBy must be a GitHub login");
  if (!Array.isArray(raw.items) || raw.items.length === 0 || raw.items.length > MAX_ITEMS) fail(`items must be a list of 1 to ${MAX_ITEMS}`);
  const items = raw.items.map(parseItem);
  if (new Set(items.map((x) => x.id)).size !== items.length) fail("item ids must be unique");
  const text = items.filter((x): x is TextItem => "assertions" in x);
  if (text.length === 0) fail("needs at least one text item");
  return {
    name: raw.name,
    version: raw.version,
    description: raw.description,
    approvedBy: (raw.approvedBy as string | undefined) ?? null,
    text,
    behaviour: items.filter((x): x is BehaviourItem => "scenario" in x),
  };
}

// sha256 of the parsed file in JCS (RFC 8785): the pipeline and the Worker get the same digest whatever the formatting.
export const suiteDigest = async (raw: unknown): Promise<string> => `sha256:${await sha256Hex(jcs(raw))}`;

// `metadata["io.pluganything/benchmark"]` = "<name>" (latest approved version) or "<name>@<version>" (pinned).
export function benchmarkRef(frontmatter: Record<string, unknown>): SuiteRef | null {
  const metadata = frontmatter.metadata;
  if (!isObj(metadata) || !(BENCHMARK_KEY in metadata)) return null;
  const v = metadata[BENCHMARK_KEY];
  const m = typeof v === "string" ? /^([a-z0-9]+(?:-[a-z0-9]+)*)(?:@(\d{1,4}\.\d{1,4}))?$/.exec(v) : null;
  if (!m || m[1]!.length > 64) throw new Error(`metadata ${BENCHMARK_KEY} must be "<suite>" or "<suite>@<major>.<minor>"`);
  return { name: m[1]!, version: m[2] ?? null };
}

export function compareVersions(a: string, b: string): number {
  const [am, an] = a.split(".").map(Number) as [number, number];
  const [bm, bn] = b.split(".").map(Number) as [number, number];
  return am - bm || an - bn;
}

// Only approved suite versions are ever run; the pinned one, else the latest.
export function latestApproved(suites: Suite[], ref: SuiteRef): Suite | null {
  const ok = suites.filter((s) => s.name === ref.name && s.approvedBy !== null && (ref.version === null || s.version === ref.version));
  return ok.sort((a, b) => compareVersions(b.version, a.version))[0] ?? null;
}
