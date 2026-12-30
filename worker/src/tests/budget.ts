import { price, type Provider } from "../lib/llm";

const MAX_DELAY_SECONDS = 12 * 3600; // Queues limit on delaySeconds.

export function monthStart(now: Date, offset = 0): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
}

// Spend = sum of project-key test_runs.cost_usd this UTC month (BYOK runs are paid by the contributor): no separate counter.
export async function spentThisMonth(env: Env, now: Date): Promise<number> {
  // External evaluations (CR-11) are project-key spend too: same cap. Suite runs (M17) meter each unit on its own row.
  const row = await env.DB.prepare(
    `SELECT (SELECT COALESCE(SUM(cost_usd), 0) FROM test_runs WHERE key_mode = 'project' AND finished_at >= ?1)
          + (SELECT COALESCE(SUM(cost_usd), 0) FROM external_runs WHERE finished_at >= ?1)
          + (SELECT COALESCE(SUM(cost_usd), 0) FROM suite_units WHERE key_mode = 'project' AND finished_at >= ?1) AS spent`,
  )
    .bind(monthStart(now).toISOString())
    .first<{ spent: number }>();
  return row?.spent ?? 0;
}

// Not-a-number caps fail closed: nothing runs.
export function monthlyCap(env: Env): number {
  const cap = Number(env.TEST_MONTHLY_CAP_USD);
  return Number.isFinite(cap) ? cap : 0;
}

// Project-key runs only, priced on the run's own provider and model (CR-7 reference set). Upper bound: every call uses
// its max output and every judge and skill-use call is asked twice (both retry a malformed reply); skill text ≈ 4 chars
// per token. Planning: independent candidates (1 call), their verifier (skill + 5 tasks, possibly twice) and, if none
// passes, the fallback plan from the skill. Per task: 2 agent runs, 2 judge calls and 1 skill-use call (skill + answer),
// the last 3 possibly twice.
export function estimateCost(model: string, skillChars: number, tasks: number, provider: Provider = "anthropic"): number {
  const skill = Math.ceil(skillChars / 4);
  const planning = { input: 1000 + 2 * (skill + 2500) + skill + 500, output: 4000 + 2 * 2000 + 4000 };
  const input = planning.input + tasks * (skill + 500 + 500 + 4 * (4000 + 1000) + 2 * (skill + 4000 + 1000));
  const output = planning.output + tasks * (2 * 4000 + 4 * 2000 + 2 * 2000);
  const p = price(provider, model);
  return (input * p.input + output * p.output) / 1_000_000;
}

// Deferred jobs come back at most every 12 h until the month rolls over.
export function deferDelaySeconds(now: Date): number {
  const untilNextMonth = Math.ceil((monthStart(now, 1).getTime() - now.getTime()) / 1000);
  return Math.max(1, Math.min(MAX_DELAY_SECONDS, untilNextMonth));
}

// CR-5 behaviour test upper bound: scenario generation, then per scenario two tool loops of MAX_TURNS turns whose input
// grows with the transcript, plus up to 8 single-assertion judge calls per run and one skill-use call over the
// transcript (CR-7), each possibly asked twice. Same pricing as estimateCost.
export function estimateBehaviourCost(model: string, contextChars: number, scenarios = 3, turns = 10, provider: Provider = "anthropic"): number {
  const ctx = Math.ceil(contextChars / 4);
  const loop = (system: number) => turns * (system + 1000 + turns * 600);
  const input = ctx + 1500 + scenarios * (loop(ctx + 300) + loop(300) + 32 * 3000 + 2 * (ctx + turns * 1000 + 1000));
  const output = 4000 + scenarios * (2 * turns * 1000 + 32 * 2000 + 2 * 2000);
  const p = price(provider, model);
  return (input * p.input + output * p.output) / 1_000_000;
}


// M17 suite unit upper bound: one item run once with the skill and, unless the baseline is reused, once without. Same
// terms as estimateCost / estimateBehaviourCost per task or scenario, with no planning (suite items are fixed): text =
// agent call, judge (twice) and skill use (twice) with the skill, agent call and judge (twice) without; behaviour = a tool
// loop of `turns` turns per side, up to 8 single-assertion judge calls per side (twice), skill use (twice).
export function estimateSuiteUnitCost(
  kind: "text" | "behaviour",
  model: string,
  contextChars: number,
  withoutToo: boolean,
  provider: Provider = "anthropic",
  turns = 10,
): number {
  const ctx = Math.ceil(contextChars / 4);
  const side = (skill: number) =>
    kind === "text"
      ? { input: skill + 500 + 2 * 5000, output: 4000 + 2 * 2000 }
      : { input: turns * (skill + 300 + 1000 + turns * 600) + 16 * 3000, output: turns * 1000 + 16 * 2000 };
  const use = kind === "text" ? { input: 2 * (ctx + 5000), output: 2 * 2000 } : { input: 2 * (ctx + turns * 1000 + 1000), output: 2 * 2000 };
  const w = side(ctx);
  const wo = withoutToo ? side(0) : { input: 0, output: 0 };
  const p = price(provider, model);
  return ((w.input + use.input + wo.input) * p.input + (w.output + use.output + wo.output) * p.output) / 1_000_000;
}
