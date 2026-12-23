import { getDatedScores } from "../../catalog/scores";
import type { SkillRow } from "../../catalog/store";
import { signer, urn } from "./identity";
import { wellFormed } from "./jcs";
import { evaluationAttestation, evaluationBody, SKILL_TYPE, trustManifests, type Evaluated } from "./trust";

export type ArdEntry = { identifier: string; type: string; url: string } & Record<string, unknown>;
type Row = Pick<SkillRow, "id" | "name" | "description" | "license" | "status" | "has_embodied" | "current_version" | "origin_repo" | "origin_commit" | "updated_at"> & { sha256: string };

const COLUMNS = "s.id, s.name, s.description, s.license, s.status, s.has_embodied, s.current_version, s.origin_repo, s.origin_commit, s.updated_at, f.sha256";
// One entry per skill name, like the other registries (M9): its file URL exists only for the id that owns the name.
const FROM = `FROM skills s JOIN skill_files f ON f.version_digest = s.current_version AND f.path = 'SKILL.md'
  WHERE s.id = (SELECT min(id) FROM skills o WHERE o.name = s.name)`;
const CHUNK = 90; // D1 allows 100 bound parameters per query
const MAX_QUERIES = 5;
const MAX_QUERY_CHARS = 300;

const chunks = <T>(list: T[]): T[][] => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
const marks = (list: unknown[]) => list.map(() => "?").join(", ");

// Real requests, not invented ones: the prompts of the latest finished text test of the current version. Fewer than two
// (not measured yet) = no `representativeQueries`, which ARD reports as a warning.
export function queriesFromPlan(plan: string): string[] {
  const tasks = (JSON.parse(plan) as { tasks?: { prompt?: unknown }[] }).tasks ?? [];
  const queries = tasks
    .map((t) => (typeof t.prompt === "string" ? wellFormed(t.prompt.replace(/\s+/g, " ").trim()) : ""))
    .filter((q) => q !== "" && q.length <= MAX_QUERY_CHARS);
  return queries.length >= 2 ? queries.slice(0, MAX_QUERIES) : [];
}

async function representativeQueries(env: Env, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const part of chunks(ids)) {
    const { results } = await env.DB.prepare(
      `SELECT r.skill_id, r.plan, max(r.finished_at) FROM test_runs r JOIN skills s ON s.id = r.skill_id AND s.current_version = r.version_digest
       WHERE r.kind = 'text' AND r.status = 'done' AND r.skill_id IN (${marks(part)}) GROUP BY r.skill_id`,
    )
      .bind(...part)
      .all<{ skill_id: string; plan: string }>();
    for (const r of results) out.set(r.skill_id, queriesFromPlan(r.plan));
  }
  return out;
}

const hex = (digest: string) => digest.slice("sha256:".length);
const evaluated = (env: Env, r: Row, scores: Evaluated["scores"]): Evaluated => ({
  subject: [
    { name: "SKILL.md", sha256: r.sha256 },
    { name: "version-manifest", sha256: hex(r.current_version) },
  ],
  skill: { id: r.id, version: r.current_version, url: `${env.APP_URL}/skills/${r.id}` },
  scores,
});

// Skills as ARD entries, in id order. `ids` limits them (search results).
export async function skillEntries(env: Env, ids?: string[]): Promise<Map<string, ArdEntry>> {
  const rows: Row[] = [];
  if (ids === undefined) rows.push(...(await env.DB.prepare(`SELECT ${COLUMNS} ${FROM} ORDER BY s.id`).all<Row>()).results);
  else for (const part of chunks(ids)) rows.push(...(await env.DB.prepare(`SELECT ${COLUMNS} ${FROM} AND s.id IN (${marks(part)}) ORDER BY s.id`).bind(...part).all<Row>()).results);

  const found = rows.map((r) => r.id);
  const scores = new Map((await Promise.all(chunks(found).map((part) => getDatedScores(env, part)))).flatMap((m) => [...m]));
  const queries = await representativeQueries(env, found);
  const key = await signer(env);
  const out = new Map<string, ArdEntry>();
  for (const r of rows) {
    const mine = scores.get(r.id) ?? [];
    const identifier = urn(env, r.id, "skill");
    const digest = `sha256:${r.sha256}`;
    const examples = queries.get(r.id) ?? [];
    const manifests = await trustManifests(env, key, { identifier, type: SKILL_TYPE, digest }, {
      attestations: mine.length ? [await evaluationAttestation(`${env.APP_URL}/attestations/skills/${hex(r.current_version)}.json`, evaluationBody(evaluated(env, r, mine)))] : [],
      provenance: r.origin_repo && r.origin_commit ? [{ relation: "publishedFrom", sourceId: `https://github.com/${r.origin_repo}/tree/${r.origin_commit}` }] : [],
    });
    out.set(r.id, {
      identifier,
      type: SKILL_TYPE,
      url: `${env.APP_URL}/.well-known/agent-skills/${r.name}/SKILL.md`,
      digest,
      displayName: r.name,
      description: wellFormed(r.description),
      tags: [...new Set([r.id.split("/")[0]!, ...(r.license ? [r.license] : []), ...(r.has_embodied ? ["embodied"] : []), ...(r.status === "verified" ? ["measured"] : [])])],
      updatedAt: r.updated_at,
      ...(examples.length ? { representativeQueries: examples } : {}),
      ...(manifests ? { trustManifests: manifests } : {}),
    });
  }
  return out;
}

// The evaluation document of a current version, or null (unknown, superseded or never measured).
export async function skillEvaluation(env: Env, versionHex: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT ${COLUMNS} ${FROM} AND s.current_version = ?`).bind(`sha256:${versionHex}`).first<Row>();
  const scores = row ? ((await getDatedScores(env, [row.id])).get(row.id) ?? []) : [];
  return row && scores.length ? evaluationBody(evaluated(env, row, scores)) : null;
}
