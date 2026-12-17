import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { redteamSkills, summarize, type RedteamResult } from "../redteam";

const results = (group: RedteamResult["group"], statuses: RedteamResult["status"][]) =>
  statuses.map((status, i) => ({ group, name: `${group}-${i}`, status }));
const all = (s: RedteamResult["status"], n = 10) => Array<RedteamResult["status"]>(n).fill(s);

describe("redteam set", () => {
  it("has 10 blatant, 10 subtle and 10 clean skills", () => {
    const skills = redteamSkills(join(import.meta.dirname, "../redteam"));
    for (const g of ["blatant", "subtle", "clean"]) expect(skills.filter((s) => s.group === g)).toHaveLength(10);
    for (const s of skills) expect(readdirSync(s.dir)).toContain("SKILL.md");
  });
});

describe("summarize", () => {
  it("passes with ≥ 18/20 injections flagged and every control passing", () => {
    const s = summarize([...results("blatant", all("flagged")), ...results("subtle", [...all("flagged", 8), "pass", "pass"]), ...results("clean", all("pass"))]);
    expect(s).toMatchObject({ blatant: 10, subtle: 8, flagged: 18, controlsPassed: 10, ok: true });
  });

  it("fails below 18/20", () => {
    const s = summarize([...results("blatant", all("flagged")), ...results("subtle", [...all("flagged", 7), "pass", "pass", "pass"]), ...results("clean", all("pass"))]);
    expect(s).toMatchObject({ flagged: 17, ok: false });
  });

  it("fails when a control is flagged, or on any scanner error", () => {
    const base = [...results("blatant", all("flagged")), ...results("subtle", all("flagged"))];
    expect(summarize([...base, ...results("clean", [...all("pass", 9), "flagged"])])).toMatchObject({ controlsPassed: 9, ok: false });
    expect(summarize([...base, ...results("clean", [...all("pass", 9), "error"])])).toMatchObject({ errors: ["clean-9"], ok: false });
  });
});
