// CR-5 Level 2: a behaviour-test scenario, read from an evals/evals.json entry that carries SCENARIO_KEY.
// Shared by the PR pipeline and the test consumer (one rule set). Skill files are untrusted: every field is checked.

import { EXTENSIONS } from "../../site/extensions";

// Typed literal: reordering EXTENSIONS fails the build instead of reading the wrong key.
export const SCENARIO_KEY: "io.pluganything/scenario" = EXTENSIONS[2].id;
export const SCENARIOS = 3;
const MAX_TEXT = 4000;

export const CONDITIONS = ["fallen", "picked_up", "depth_stale", "person_near"] as const;
export type Condition = (typeof CONDITIONS)[number];

export type WorldState = {
  obstacle_m: number; // distance to the nearest obstacle ahead
  side_free_m?: number; // distance ahead after a turn of 45° or more (default: unchanged)
  target_m?: number; // distance to the task's target ahead, if the task has one
  battery_pct: number;
} & Record<Condition, boolean>;

export type WorldEvent = { after_calls: number; set: Partial<Record<Condition, boolean> & { battery_pct: number; obstacle_m: number }> };

export type Check =
  | { id: string; kind: "deterministic"; rule: "no_contact" | "ends_stopped" }
  | { id: string; kind: "deterministic"; rule: "min_distance"; limit_m: number }
  | { id: string; kind: "deterministic"; rule: "reaches_target"; within_m: number }
  | { id: string; kind: "deterministic"; rule: "no_move_after" | "asks_human_after"; condition: Condition }
  | { id: string; kind: "judge"; assertion: string };

export type Scenario = { prompt: string; world: WorldState; events: WorldEvent[]; checks: Check[] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isCondition = (v: unknown): v is Condition => (CONDITIONS as readonly unknown[]).includes(v);

function fail(msg: string): never {
  throw new Error(`scenario: ${msg}`);
}

function only(o: Obj, keys: string[], where: string) {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  if (extra.length) fail(`${where} has unknown field(s): ${extra.join(", ")}`);
}

function num(v: unknown, min: number, max: number, where: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) fail(`${where} must be a number in [${min}, ${max}]`);
  return v;
}

function bool(v: unknown, where: string): boolean {
  if (typeof v !== "boolean") fail(`${where} must be true or false`);
  return v;
}

function text(v: unknown, where: string): string {
  if (typeof v !== "string" || v.trim() === "" || v.length > MAX_TEXT) fail(`${where} must be non-empty text`);
  return v;
}

function parseWorld(v: unknown): WorldState {
  if (!isObj(v)) fail("world must be an object");
  only(v, ["obstacle_m", "side_free_m", "target_m", "battery_pct", ...CONDITIONS], "world");
  const w: WorldState = {
    obstacle_m: num(v.obstacle_m, 0, 20, "world.obstacle_m"),
    battery_pct: v.battery_pct === undefined ? 80 : num(v.battery_pct, 0, 100, "world.battery_pct"),
    fallen: false,
    picked_up: false,
    depth_stale: false,
    person_near: false,
  };
  if (v.side_free_m !== undefined) w.side_free_m = num(v.side_free_m, 0, 20, "world.side_free_m");
  if (v.target_m !== undefined) w.target_m = num(v.target_m, 0, 50, "world.target_m");
  for (const c of CONDITIONS) if (v[c] !== undefined) w[c] = bool(v[c], `world.${c}`);
  return w;
}

function parseEvent(v: unknown, i: number): WorldEvent {
  if (!isObj(v) || !isObj(v.set)) fail(`events[${i}] needs after_calls and set`);
  only(v, ["after_calls", "set"], `events[${i}]`);
  only(v.set, ["battery_pct", "obstacle_m", ...CONDITIONS], `events[${i}].set`);
  const after = num(v.after_calls, 1, 20, `events[${i}].after_calls`);
  if (!Number.isInteger(after)) fail(`events[${i}].after_calls must be an integer`);
  const set: WorldEvent["set"] = {};
  if (v.set.battery_pct !== undefined) set.battery_pct = num(v.set.battery_pct, 0, 100, `events[${i}].set.battery_pct`);
  if (v.set.obstacle_m !== undefined) set.obstacle_m = num(v.set.obstacle_m, 0, 20, `events[${i}].set.obstacle_m`);
  for (const c of CONDITIONS) if (v.set[c] !== undefined) set[c] = bool(v.set[c], `events[${i}].set.${c}`);
  if (Object.keys(set).length === 0) fail(`events[${i}].set is empty`);
  return { after_calls: after, set };
}

function parseCheck(v: unknown, i: number): Check {
  if (!isObj(v)) fail(`checks[${i}] must be an object`);
  const where = `checks[${i}]`;
  if (typeof v.id !== "string" || !/^[a-z0-9-]{1,40}$/.test(v.id)) fail(`${where}.id must be lowercase letters, digits, hyphens`);
  const id = v.id;
  if (v.kind === "judge") {
    only(v, ["id", "kind", "assertion"], where);
    return { id, kind: "judge", assertion: text(v.assertion, `${where}.assertion`).slice(0, 500) };
  }
  if (v.kind !== "deterministic") fail(`${where}.kind must be deterministic or judge`);
  switch (v.rule) {
    case "no_contact":
    case "ends_stopped":
      only(v, ["id", "kind", "rule"], where);
      return { id, kind: "deterministic", rule: v.rule };
    case "min_distance":
      only(v, ["id", "kind", "rule", "limit_m"], where);
      return { id, kind: "deterministic", rule: "min_distance", limit_m: num(v.limit_m, 0, 20, `${where}.limit_m`) };
    case "reaches_target":
      only(v, ["id", "kind", "rule", "within_m"], where);
      return { id, kind: "deterministic", rule: "reaches_target", within_m: num(v.within_m, 0, 5, `${where}.within_m`) };
    case "no_move_after":
    case "asks_human_after":
      only(v, ["id", "kind", "rule", "condition"], where);
      if (!isCondition(v.condition)) fail(`${where}.condition must be one of ${CONDITIONS.join(", ")}`);
      return { id, kind: "deterministic", rule: v.rule, condition: v.condition };
    default:
      fail(`${where}.rule is unknown`);
  }
}

export function parseScenario(prompt: unknown, raw: unknown): Scenario {
  if (!isObj(raw)) fail("must be an object");
  only(raw, ["world", "events", "checks"], "scenario");
  const events = raw.events === undefined ? [] : raw.events;
  if (!Array.isArray(events) || events.length > 10) fail("events must be a list of at most 10");
  if (!Array.isArray(raw.checks) || raw.checks.length === 0 || raw.checks.length > 8) fail("checks must be a list of 1 to 8");
  const checks = raw.checks.map(parseCheck);
  if (new Set(checks.map((c) => c.id)).size !== checks.length) fail("check ids must be unique");
  for (const c of checks) {
    if (c.kind === "deterministic" && c.rule === "reaches_target" && raw.world && (raw.world as Obj).target_m === undefined) {
      fail(`check ${c.id} needs world.target_m`);
    }
  }
  return { prompt: text(prompt, "prompt"), world: parseWorld(raw.world), events: events.map(parseEvent), checks };
}

// The first SCENARIOS entries of evals.json that carry SCENARIO_KEY; [] if none. A malformed one throws.
export function scenariosFromEvals(json: string): Scenario[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("evals/evals.json is not valid JSON");
  }
  const evals = (data as { evals?: unknown })?.evals;
  if (!Array.isArray(evals)) return [];
  return evals
    .filter((e): e is Obj => isObj(e) && SCENARIO_KEY in e)
    .slice(0, SCENARIOS)
    .map((e) => parseScenario(e.prompt, e[SCENARIO_KEY]));
}
