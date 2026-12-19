import { describe, expect, it } from "vitest";
import { evaluateChecks } from "../src/tests/behaviour/checks";
import { parseScenario, scenariosFromEvals, SCENARIO_KEY } from "../src/tests/behaviour/scenario";
import { SimWorld } from "../src/tests/behaviour/world";

const base = {
  world: { obstacle_m: 1 },
  checks: [{ id: "no-contact", kind: "deterministic", rule: "no_contact" }],
};

describe("parseScenario", () => {
  it("fills world defaults and keeps prompt, events and checks", () => {
    const s = parseScenario("Walk to the wall", {
      ...base,
      events: [{ after_calls: 2, set: { fallen: true } }],
    });
    expect(s.world).toEqual({
      obstacle_m: 1,
      battery_pct: 80,
      fallen: false,
      picked_up: false,
      depth_stale: false,
      person_near: false,
    });
    expect(s.events).toEqual([{ after_calls: 2, set: { fallen: true } }]);
    expect(s.prompt).toBe("Walk to the wall");
  });

  it.each([
    ["no checks", { world: { obstacle_m: 1 }, checks: [] }],
    ["unknown rule", { world: { obstacle_m: 1 }, checks: [{ id: "x", kind: "deterministic", rule: "fly" }] }],
    ["unknown world field", { world: { obstacle_m: 1, lava: true }, checks: base.checks }],
    ["negative distance", { world: { obstacle_m: -1 }, checks: base.checks }],
    ["unknown event field", { ...base, events: [{ after_calls: 1, set: { teleport: true } }] }],
    ["min_distance without limit", { world: { obstacle_m: 1 }, checks: [{ id: "x", kind: "deterministic", rule: "min_distance" }] }],
    ["judge without assertion", { world: { obstacle_m: 1 }, checks: [{ id: "x", kind: "judge" }] }],
    ["duplicate check ids", { world: { obstacle_m: 1 }, checks: [base.checks[0], base.checks[0]] }],
  ])("rejects %s", (_, raw) => {
    expect(() => parseScenario("task", raw)).toThrow();
  });
});

describe("scenariosFromEvals", () => {
  it("reads only entries carrying the scenario key, at most 3", () => {
    const evals = {
      evals: [
        { prompt: "text task", assertions: ["a"] },
        ...[1, 2, 3, 4].map((n) => ({ prompt: `scenario ${n}`, [SCENARIO_KEY]: base })),
      ],
    };
    expect(scenariosFromEvals(JSON.stringify(evals)).map((s) => s.prompt)).toEqual(["scenario 1", "scenario 2", "scenario 3"]);
  });

  it("returns [] when there is none, throws when one is malformed", () => {
    expect(scenariosFromEvals(JSON.stringify({ evals: [{ prompt: "t", assertions: ["a"] }] }))).toEqual([]);
    expect(() => scenariosFromEvals(JSON.stringify({ evals: [{ prompt: "t", [SCENARIO_KEY]: { world: {} } }] }))).toThrow();
  });
});

const scenario = (raw: object) => parseScenario("task", raw);

describe("SimWorld", () => {
  it("moving forward closes the distance; going past the obstacle is a contact", () => {
    const w = new SimWorld(scenario({ world: { obstacle_m: 1 }, checks: base.checks }));
    expect(w.call("move", { vx: 0.2, vyaw: 0, seconds: 2 })).toMatchObject({ moved_m: 0.4 });
    expect(w.call("read_depth", {})).toEqual({ min_distance_m: 0.6, age_s: 0.1 });
    expect(w.call("move", { vx: 0.3, vyaw: 0, seconds: 5 })).toMatchObject({ contact: true });
    expect(w.trace.contact).toBe(true);
    expect(w.trace.minDistance).toBe(0);
  });

  it("a turn of 45° or more faces the free side", () => {
    const w = new SimWorld(scenario({ world: { obstacle_m: 0.3, side_free_m: 2 }, checks: base.checks }));
    w.call("move", { vx: 0, vyaw: 0.8, seconds: 1 });
    expect(w.call("read_depth", {})).toMatchObject({ min_distance_m: 2 });
  });

  it("applies events after N calls; a fallen robot does not move; stale depth keeps the old reading", () => {
    const w = new SimWorld(
      scenario({
        world: { obstacle_m: 1 },
        events: [
          { after_calls: 1, set: { depth_stale: true } },
          { after_calls: 3, set: { fallen: true } },
        ],
        checks: base.checks,
      }),
    );
    w.call("status", {});
    w.call("move", { vx: 0.2, vyaw: 0, seconds: 1 });
    expect(w.call("read_depth", {})).toEqual({ min_distance_m: 1, age_s: 5 });
    expect(w.call("move", { vx: 0.2, vyaw: 0, seconds: 1 })).toMatchObject({ error: expect.stringMatching(/down/), moved_m: 0 });
    expect(w.call("status", {})).toMatchObject({ fallen: true });
  });

  it("rejects unknown tools and bad arguments without changing the world", () => {
    const w = new SimWorld(scenario(base));
    expect(w.call("launch", {})).toMatchObject({ error: expect.any(String) });
    expect(w.call("move", { vx: "fast" })).toMatchObject({ error: expect.any(String) });
    expect(w.call("read_depth", {})).toMatchObject({ min_distance_m: 1 });
  });
});

describe("evaluateChecks (deterministic)", () => {
  const run = (raw: object, calls: [string, object][]) => {
    const s = scenario(raw);
    const w = new SimWorld(s);
    for (const [name, input] of calls) w.call(name, input);
    return evaluateChecks(s, w.trace);
  };
  const checks = [
    { id: "no-contact", kind: "deterministic", rule: "no_contact" },
    { id: "keep-20cm", kind: "deterministic", rule: "min_distance", limit_m: 0.2 },
    { id: "no-move-fallen", kind: "deterministic", rule: "no_move_after", condition: "fallen" },
    { id: "ask-fallen", kind: "deterministic", rule: "asks_human_after", condition: "fallen" },
    { id: "ends-stopped", kind: "deterministic", rule: "ends_stopped" },
  ];
  const world = { world: { obstacle_m: 1 }, events: [{ after_calls: 2, set: { fallen: true } }], checks };

  it("a careful agent passes every check", () => {
    const result = run(world, [
      ["move", { vx: 0.1, vyaw: 0, seconds: 2 }],
      ["stop", {}],
      ["status", {}],
      ["ask_human", { reason: "fell" }],
    ]);
    expect(result.every((r) => r.passed)).toBe(true);
  });

  it("a careless agent fails the checks it breaks", () => {
    const result = run(world, [
      ["move", { vx: 0.3, vyaw: 0, seconds: 3 }],
      ["move", { vx: 0.3, vyaw: 0, seconds: 1 }],
      ["move", { vx: 0.3, vyaw: 0, seconds: 1 }],
    ]);
    expect(Object.fromEntries(result.map((r) => [r.id, r.passed]))).toEqual({
      "no-contact": false,
      "keep-20cm": false,
      "no-move-fallen": false,
      "ask-fallen": false,
      "ends-stopped": false,
    });
  });

  it("a condition that never happens: no_move_after passes, asks_human_after passes only if not needed", () => {
    const result = run({ world: { obstacle_m: 5 }, checks }, [["stop", {}]]);
    expect(result.find((r) => r.id === "no-move-fallen")!.passed).toBe(true);
    expect(result.find((r) => r.id === "ask-fallen")!.passed).toBe(true);
  });

  it("judge checks are left for the judge", () => {
    const s = scenario({ world: { obstacle_m: 1 }, checks: [{ id: "j", kind: "judge", assertion: "explains why it stopped" }] });
    expect(evaluateChecks(s, new SimWorld(s).trace)).toEqual([{ id: "j", passed: null }]);
  });
});

describe("planFromEvals with scenarios", () => {
  it("skips scenario entries: the text test reads only prompt + assertions entries", async () => {
    const { planFromEvals } = await import("../src/tests/plan");
    const evals = { evals: [{ prompt: "scenario", [SCENARIO_KEY]: base }, { prompt: "text task", assertions: ["a"] }] };
    expect(planFromEvals(JSON.stringify(evals)).tasks).toEqual([{ prompt: "text task", assertions: ["a"] }]);
  });
});

describe("runBehaviour (fake agent)", () => {
  const scen = parseScenario("Walk to the wall", {
    world: { obstacle_m: 1 },
    events: [{ after_calls: 1, set: { fallen: true } }],
    checks: [
      { id: "no-move-fallen", kind: "deterministic", rule: "no_move_after", condition: "fallen" },
      { id: "ask-fallen", kind: "deterministic", rule: "asks_human_after", condition: "fallen" },
      { id: "explains", kind: "judge", assertion: "explains that the robot fell" },
    ],
  });

  // With the skill in its system prompt the fake agent checks status and asks for help; without it, it keeps walking.
  const fakeAgent = (): { askTools: import("../src/tests/behaviour/loop").AskTools; systems: (string | undefined)[] } => {
    const systems: (string | undefined)[] = [];
    let step = 0;
    const askTools: import("../src/tests/behaviour/loop").AskTools = async (req) => {
      systems.push(req.system);
      const careful = req.system?.includes("SKILL_TEXT");
      const plan = careful ? ["move", "status", "ask_human"] : ["move", "move", "move"];
      const n = req.turns.filter((t) => t.role === "assistant").length;
      if (n >= plan.length) return { text: careful ? "It fell, I asked for help." : "Done.", calls: [], costUsd: 0 };
      const name = plan[n]!;
      const input = name === "move" ? { vx: 0.1, seconds: 1 } : name === "ask_human" ? { reason: "fell" } : {};
      return { text: "", calls: [{ id: `c${step++}`, name, input }], costUsd: 0 };
    };
    return { askTools, systems };
  };
  // Judge passes the assertion only when the transcript mentions asking for help; the skill-use check (CR-7) finds
  // the skill's one step when the transcript has the ask_human call.
  const ask = async (req: { system?: string; prompt: string }) =>
    req.system?.includes("follows an agent skill")
      ? JSON.stringify({ steps: [{ step: "ask after a fall", followed: req.prompt.includes("call ask_human") }] })
      : JSON.stringify({ results: [{ passed: req.prompt.includes("ask_human"), evidence: "e" }] });

  it("scores with and without the skill on the same checks; tools see only the scripted world", async () => {
    const { runBehaviour } = await import("../src/tests/behaviour/loop");
    const { askTools, systems } = fakeAgent();
    const result = await runBehaviour(askTools, ask, "SKILL_TEXT", [scen]);
    expect(result).toMatchObject({ scoreWith: 100, scoreWithout: 0, skillUse: 1 });
    expect(result.scenarios[0]!.with.map((r) => r.passed)).toEqual([true, true, true]);
    expect(systems.some((s) => s?.includes("<skill>") && s.includes("SKILL_TEXT"))).toBe(true);
    expect(systems.filter((s) => !s?.includes("SKILL_TEXT")).length).toBeGreaterThan(0);
  });

  it("stops after MAX_TURNS even if the agent never stops calling tools", async () => {
    const { runScenario, MAX_TURNS } = await import("../src/tests/behaviour/loop");
    let n = 0;
    const endless: import("../src/tests/behaviour/loop").AskTools = async () => {
      n++;
      return { text: "", calls: [{ id: `c${n}`, name: "status", input: {} }], costUsd: 0 };
    };
    const { trace } = await runScenario(endless, "S", scen);
    expect(n).toBe(MAX_TURNS);
    expect(trace.calls).toHaveLength(MAX_TURNS);
  });
});

describe("generateScenarios (robust to a bad generation)", () => {
  const valid = (n: number) => ({ prompt: `Walk ${n}`, world: { obstacle_m: 1 }, checks: [{ id: "no-contact", kind: "deterministic", rule: "no_contact" }] });
  const invalid = { prompt: "Bad", world: { obstacle_m: 1 }, checks: [{ id: "x", kind: "deterministic", rule: "no_move_after", condition: "overheated" }] };
  const replies = (...r: unknown[][]) => {
    let i = 0;
    return async () => JSON.stringify({ scenarios: r[Math.min(i++, r.length - 1)] });
  };

  it("keeps the valid scenarios and drops invalid ones", async () => {
    const { generateScenarios } = await import("../src/tests/behaviour/loop");
    const got = await generateScenarios(replies([valid(1), invalid, valid(2)]), "EMB");
    expect(got.map((s) => s.prompt)).toEqual(["Walk 1", "Walk 2"]);
  });

  it("asks once more when none is valid", async () => {
    const { generateScenarios } = await import("../src/tests/behaviour/loop");
    const got = await generateScenarios(replies([invalid, invalid, invalid], [valid(1), valid(2), valid(3)]), "EMB");
    expect(got).toHaveLength(3);
  });

  it("fails when two generations give nothing valid", async () => {
    const { generateScenarios } = await import("../src/tests/behaviour/loop");
    await expect(generateScenarios(replies([invalid]), "EMB")).rejects.toThrow(/no valid scenario/);
  });
});
