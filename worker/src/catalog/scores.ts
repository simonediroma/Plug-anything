import type { SkillRow } from "./store";

// CR-5: the behaviour score is never shown without its declaration, so it cannot read as a robot test.
export const BEHAVIOUR_NOTE = "simulated tools — no physics, no robot";

export type BehaviourScore = { with: number; without: number; model: string; detail: string };

export function behaviourScore(row: SkillRow): BehaviourScore | null {
  if (row.behaviour_with === null || row.behaviour_without === null || !row.behaviour_model || !row.behaviour_scenarios) return null;
  const n = row.behaviour_scenarios;
  const generated = row.behaviour_source === "generated" ? "generated " : "";
  return {
    with: row.behaviour_with,
    without: row.behaviour_without,
    model: row.behaviour_model,
    detail: `simulated tools, ${n} ${generated}scenario${n === 1 ? "" : "s"} — no physics, no robot`,
  };
}
