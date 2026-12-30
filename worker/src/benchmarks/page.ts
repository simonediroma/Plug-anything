// M17 (CR-6): one page per benchmark suite, `/benchmarks/<name>`, listing the skills measured on each suite version and
// model, ranked by measured score only, and only within the same suite version, model and kind (scores on another
// version or model are not comparable). Skill text is untrusted: every value goes through the escaping templates.
import { scoreCells, toScore, type ScoreRow } from "../catalog/scores";
import { sha256Hex } from "../hub/ard/jcs";
import { AppError } from "../lib/errors";
import { html, type SafeHtml } from "../site/html";
import { cachedPage, htmlPage } from "../site/layout";
import { markdownResponse, mdText } from "../site/markdown-twin";
import { SITE_NAME } from "../site/seo";
import { compareVersions } from "../tests/suites/parse";
import { bundledSuites, type BundledSuite } from "../tests/suites/bundled";

export const SUITE_SOURCE = "https://github.com/simonediroma/plug-anything/blob/main/benchmarks";
const NOTES = [
  "Each item runs 5 times with the skill and 5 times without it on each model (configurable; the row says how many). The score is the mean share of checks passed, 0–100, with a 95 % interval computed over items, because runs of the same item are not independent.",
  "The without side depends only on the suite version and the model, so it is measured once and shared by every skill on that suite and model.",
  "Behaviour items use simulated tools — no physics, no robot. Their rows add pass^5: how many scenarios passed in every run.",
  "Items are public and change only by a new version, approved by the owner. Skills are ranked by their measured score with the skill, only against skills on the same suite version, model and kind.",
];

// Approved versions of one suite, newest first.
export function suiteVersions(name: string): BundledSuite[] {
  return bundledSuites()
    .filter((s) => s.name === name && s.approvedBy !== null)
    .sort((a, b) => compareVersions(b.version, a.version));
}

type Ranked = { name: string; skillId: string; row: ScoreRow };
type Group = { version: string; model: string; kind: "text" | "behaviour"; skills: Ranked[] };

// Current-version suite scores, grouped by (version, model, kind), each group ranked by score with the skill, then id.
async function groups(env: Env, versions: BundledSuite[]): Promise<Group[]> {
  const out: Group[] = [];
  for (const v of versions) {
    const { results } = await env.DB.prepare(
      `SELECT sc.*, s.name AS skill_name FROM skill_scores sc JOIN skills s ON s.id = sc.skill_id AND s.current_version = sc.version_digest
       WHERE sc.task_origin = ? AND sc.runs IS NOT NULL ORDER BY sc.kind DESC, sc.model, sc.score_with DESC, sc.skill_id`,
    )
      .bind(`suite:${v.name}@${v.version}`)
      .all<ScoreRow & { skill_name: string }>();
    for (const r of results) {
      const last = out.at(-1);
      const entry = { name: r.skill_name, skillId: r.skill_id, row: r };
      if (last && last.version === v.version && last.model === r.model && last.kind === r.kind) last.skills.push(entry);
      else out.push({ version: v.version, model: r.model, kind: r.kind, skills: [entry] });
    }
  }
  return out;
}

const HEAD = ["Rank", "Skill", "With the skill", "Without", "Items and runs", "Tokens"];
const cellsOf = (r: Ranked, i: number) => {
  const c = scoreCells(toScore(r.row));
  return [String(i + 1), c.with, c.without, c.tasks, c.tokens];
};
const groupTitle = (g: Group, name: string) => `${name}@${g.version} on ${g.model}, ${scoreCells(toScore(g.skills[0]!.row)).kind}`;

function gate(name: string): BundledSuite[] {
  const versions = suiteVersions(name);
  if (versions.length === 0) throw new AppError("not_found", "No such benchmark suite", 404);
  return versions;
}

// Changes with a deploy that changes the bundled suites; scores purge the cache through skills.updated_at.
const stamp = () => sha256Hex(JSON.stringify(bundledSuites().map((s) => [s.name, s.version, s.approvedBy])));

const itemsLine = (v: BundledSuite) =>
  `${v.text.length} text item${v.text.length === 1 ? "" : "s"}${v.behaviour.length ? `, ${v.behaviour.length} behaviour item${v.behaviour.length === 1 ? "" : "s"}` : ""}`;

export async function benchmarkPage(_request: Request, env: Env, { name = "" }: { name?: string }): Promise<Response> {
  const versions = gate(name);
  return cachedPage(env, `/benchmarks/${name}`, async () => {
    const list = await groups(env, versions);
    const latest = versions[0]!;
    const table = (g: Group): SafeHtml => html`<table><caption>${groupTitle(g, name)}</caption><thead><tr>${HEAD.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>
${g.skills.map((r, i) => {
  const [rank, ...rest] = cellsOf(r, i);
  return html`<tr><td>${rank}</td><th scope="row"><a href="/skills/${r.skillId}">${r.name}</a></th>${rest.map((c) => html`<td>${c}</td>`)}</tr>
`;
})}</tbody></table>`;
    return htmlPage(
      env,
      {
        title: `Benchmark suite ${name} — ${SITE_NAME}`,
        description: `Skills measured on the ${name} benchmark suite, per model, ranked by measured score.`,
        path: `/benchmarks/${name}`,
        jsonLd: { "@context": "https://schema.org", "@type": "Dataset", name: `${name} benchmark suite results`, description: latest.description, url: `${env.APP_URL}/benchmarks/${name}` },
      },
      html`<h1>Benchmark suite ${name}</h1>
<p>${latest.description}</p>
<ul>${versions.map((v) => html`<li>Version ${v.version}: ${itemsLine(v)}, approved by ${v.approvedBy}. <a href="${SUITE_SOURCE}/${name}/${v.version}/suite.json">Items</a></li>`)}</ul>
<ul>${NOTES.map((n) => html`<li>${n}</li>`)}</ul>
${list.length ? list.map(table) : html`<p>No skill measured on this suite yet.</p>`}
<p>How suites work and how to propose items: <a href="/docs/contribute">Contribute</a>.</p>`,
    );
  }, await stamp());
}

export async function benchmarkTwin(_request: Request, env: Env, { name = "" }: { name?: string }): Promise<Response> {
  const versions = gate(name);
  return cachedPage(env, `/benchmarks/${name}.md`, async () => {
    const list = await groups(env, versions);
    const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
    const tables = list.flatMap((g) => [
      `## ${mdText(groupTitle(g, name))}`,
      "",
      row(HEAD),
      row(HEAD.map(() => "---")),
      ...g.skills.map((r, i) => {
        const [rank, ...rest] = cellsOf(r, i);
        return row([rank!, `[${mdText(r.name)}](${env.APP_URL}/skills/${r.skillId})`, ...rest.map(mdText)]);
      }),
      "",
    ]);
    return markdownResponse(
      [
        `# Benchmark suite ${name}`,
        "",
        mdText(versions[0]!.description),
        "",
        ...versions.map((v) => `- Version ${v.version}: ${itemsLine(v)}, approved by ${v.approvedBy}. Items: <${SUITE_SOURCE}/${name}/${v.version}/suite.json>`),
        "",
        ...NOTES.map((n) => `- ${n}`),
        "",
        ...(tables.length ? tables : ["No skill measured on this suite yet.", ""]),
        `How suites work and how to propose items: <${env.APP_URL}/docs/contribute>`,
        "",
      ].join("\n"),
    );
  }, await stamp());
}

// The suite file itself, as bundled (items are public, CR-6): the latest approved version, or the one named.
export function suiteFile(_request: Request, _env: Env, { name = "", version }: { name?: string; version?: string }): Response {
  const versions = gate(name);
  const s = version === undefined ? versions[0] : versions.find((v) => v.version === version);
  if (!s) throw new AppError("not_found", "No such benchmark suite version", 404);
  return Response.json(s.raw, { headers: { "cache-control": "public, max-age=300" } });
}
