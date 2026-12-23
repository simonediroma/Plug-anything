import { scoreCells, type DatedScore } from "../catalog/scores";
import { sha256Hex } from "../hub/ard/jcs";
import { AppError } from "../lib/errors";
import { html, type SafeHtml } from "../site/html";
import { cachedPage, htmlPage } from "../site/layout";
import { markdownResponse, mdText } from "../site/markdown-twin";
import { SITE_NAME } from "../site/seo";
import { externalAvailable, externalSkills, sourceUrl, type ExternalSkill } from "./list";
import { externalScores, minGain } from "./store";

const REPORT_URL = "https://github.com/simonediroma/plug-anything/issues/new";
const TITLE = "Do these skills help?";
const INTRO =
  "Skills hosted elsewhere, found through public ARD finders and measured by us with and without the skill, on declared models. We link to each skill at the exact version tested and do not host it. Every finished measurement is shown, good or bad.";
const NOTES = [
  "Scores are the share of checks passed (0–100) on a few text tasks per model, so a small difference can be noise. They are shown per model, never averaged.",
  "The test reads SKILL.md and the reference files it links, up to 64 KiB. Scripts, tools and external services are not run, so a skill built around them can score lower than it deserves.",
  "A score says nothing about safety. These skills have not gone through the checks of our own catalog.",
];

type Item = { skill: ExternalSkill; scores: DatedScore[]; gain: number | null };

// Measured first, by the smallest gain over the models; then the skills still waiting, by id.
async function items(env: Env): Promise<Item[]> {
  const skills = externalSkills(env);
  const scores = await externalScores(env, skills);
  return skills
    .map((skill) => ({ skill, scores: scores.get(skill.id) ?? [], gain: minGain(scores.get(skill.id) ?? []) }))
    .sort((a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity) || (a.skill.id < b.skill.id ? -1 : 1));
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const HEAD = ["Skill", "Source", "License", "Model", "With the skill", "Without", "Difference", "Tasks", "Tokens", "Measured"];

const rowsOf = ({ scores }: Item): string[][] =>
  scores.length
    ? scores.map((s) => {
        const c = scoreCells(s);
        return [c.model, c.with, c.without, signed(s.with - s.without), c.tasks, c.tokens, s.measuredAt.slice(0, 10)];
      })
    : [["not measured yet", "", "", "", "", "", ""]];

function table(list: Item[]): SafeHtml {
  return html`<table><thead><tr>${HEAD.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>
${list.map((item) =>
  rowsOf(item).map(
    (cells) => html`<tr><td><a href="${sourceUrl(item.skill)}" rel="nofollow">${item.skill.name}</a></td><td>${item.skill.repo}</td><td>${item.skill.license ?? "not detected"}</td>${cells.map((c) => html`<td>${c}</td>`)}</tr>
`,
  ),
)}</tbody></table>`;
}

function gate(env: Env): void {
  if (!externalAvailable(env)) throw new AppError("not_found", "No external evaluations on this instance", 404);
}

// Changes with a new list (deploy) or a finished run, so a cached page is never behind either.
async function stamp(env: Env): Promise<string> {
  const last = await env.DB.prepare("SELECT max(finished_at) AS t FROM external_runs WHERE status = 'done'").first<string>("t");
  return sha256Hex(JSON.stringify([last, externalSkills(env)]));
}

export async function evaluationsPage(_request: Request, env: Env): Promise<Response> {
  gate(env);
  return cachedPage(env, "/evaluations", async () => {
    const list = await items(env);
    return htmlPage(
      env,
      {
        title: `${TITLE} — ${SITE_NAME}`,
        description: "Independent with/without measurements of agent skills hosted elsewhere.",
        path: "/evaluations",
        jsonLd: { "@context": "https://schema.org", "@type": "Dataset", name: "Independent agent skill evaluations", description: INTRO, url: `${env.APP_URL}/evaluations` },
      },
      html`<h1>${TITLE}</h1>
<p>${INTRO}</p>
<ul>${NOTES.map((n) => html`<li>${n}</li>`)}</ul>
${list.length ? table(list) : html`<p>No skills listed yet.</p>`}
<p>Wrong or outdated result, or your skill and you want it removed? <a href="${REPORT_URL}">Open an issue</a>.</p>
<p>For agents: <a href="/evaluations/ai-catalog.json">AI Catalog with attestations</a>.</p>`,
    );
  }, await stamp(env));
}

export async function evaluationsTwin(_request: Request, env: Env): Promise<Response> {
  gate(env);
  return cachedPage(env, "/evaluations.md", async () => {
    const list = await items(env);
    const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
    const rows = list.flatMap((item) =>
      rowsOf(item).map((cells) => row([`[${mdText(item.skill.name)}](${sourceUrl(item.skill)})`, mdText(item.skill.repo), mdText(item.skill.license ?? "not detected"), ...cells.map(mdText)])),
    );
    const body = list.length ? [row(HEAD), row(HEAD.map(() => "---")), ...rows] : ["No skills listed yet."];
    return markdownResponse(
      [`# ${TITLE}`, "", INTRO, "", ...NOTES.map((n) => `- ${n}`), "", ...body, "", `Report a wrong result or ask for removal: <${REPORT_URL}>`, "", `AI Catalog with attestations: <${env.APP_URL}/evaluations/ai-catalog.json>`, ""].join("\n"),
    );
  }, await stamp(env));
}
