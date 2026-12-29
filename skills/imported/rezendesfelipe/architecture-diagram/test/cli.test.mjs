// The command line: build and check, the refusal to overwrite an edited file, the severity source, the optional export.
// Written before the implementation (red first).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { FIXTURE, bigTopology, readText, run, tmp, topology, writeJson } from "./helpers.mjs";

const build = (extra = [], dir = tmp()) => {
  const out = join(dir, "architecture.drawio");
  const r = run(["build", "--topology", FIXTURE, "--out", out, ...extra]);
  return { ...r, file: out, dir };
};

test("--help names build and check, and --version prints a version", () => {
  const h = run(["--help"]);
  assert.equal(h.code, 0);
  assert.match(h.out, /build/);
  assert.match(h.out, /check/);
  assert.match(run(["--version"]).out, /\d+\.\d+\.\d+/);
});

test("usage errors exit 2: no command, unknown command, unknown flag, missing --out", () => {
  assert.equal(run([]).code, 0, "no command prints the help");
  assert.equal(run(["frobnicate"]).code, 2);
  assert.equal(run(["build", "--topology", FIXTURE]).code, 2);
  assert.equal(run(["build", "--topology", FIXTURE, "--out", join(tmp(), "x.drawio"), "--coordinates", "1"]).code, 2);
  assert.equal(run(["check"]).code, 2);
});

test("build writes the file and check passes on it; the run is deterministic on disk", () => {
  const a = build();
  assert.equal(a.code, 0, a.out);
  const c = run(["check", a.file]);
  assert.equal(c.code, 0, c.out);
  const b = build();
  assert.equal(readFileSync(a.file, "utf8"), readFileSync(b.file, "utf8"));
  assert.ok(!readFileSync(a.file, "utf8").includes("\r"), "LF only");
});

test("build refuses to overwrite a file that was edited after generation, unless --force; check says it was edited", () => {
  const a = build();
  assert.equal(a.code, 0, a.out);
  writeFileSync(a.file, readFileSync(a.file, "utf8").replace("Tenant", "Tenant (editado)"));
  const again = run(["build", "--topology", FIXTURE, "--out", a.file]);
  assert.equal(again.code, 1, again.out);
  assert.match(again.out, /edited/i);
  assert.match(again.out, /--force/);
  assert.match(readFileSync(a.file, "utf8"), /editado/, "the edited file is untouched");
  const c = run(["check", a.file]);
  assert.equal(c.code, 1);
  assert.match(c.out, /edited/i);
  assert.equal(run(["check", a.file, "--edited"]).code, 0);
  const forced = run(["build", "--topology", FIXTURE, "--out", a.file, "--force"]);
  assert.equal(forced.code, 0, forced.out);
  assert.ok(!/editado/.test(readFileSync(a.file, "utf8")));
});

test("build refuses to overwrite a file that is not a generated diagram, unless --force", () => {
  const dir = tmp();
  const f = join(dir, "mine.drawio");
  writeFileSync(f, "<mxfile><diagram/></mxfile>");
  const r = run(["build", "--topology", FIXTURE, "--out", f]);
  assert.equal(r.code, 1, r.out);
  assert.equal(readFileSync(f, "utf8"), "<mxfile><diagram/></mxfile>");
});

test("severity badges: omitted without a severity summary, omitted when its recorded hash differs from assessment.json, drawn when it matches", () => {
  const dir = tmp();
  const assessment = join(dir, "assessment.json");
  const findings = [{ id: "F-001", severity: "Critical" }, { id: "F-002", severity: "High" }, { id: "F-003", severity: "High" }];
  writeFileSync(assessment, `${JSON.stringify({ findings })}\n`);
  const sha = createHash("sha256").update(readFileSync(assessment)).digest("hex");
  const sum = join(dir, "severity-summary.json");
  const badges = (f) => (readFileSync(f, "utf8").match(/role="severity-badge"/g) ?? []).length;

  const none = build([], dir);
  assert.equal(none.code, 0, none.out);
  assert.equal(badges(none.file), 0);
  assert.match(none.out.toString(), /severity badges omitted/i);

  writeJson(sum, { schema: "waf-severity-summary/1", assessmentSha256: "0".repeat(64), counts: { Critical: 1, High: 2, Medium: 0, Low: 0, Info: 0 }, findings }); // everything right but the hash
  const stale = build(["--severity-summary", sum, "--assessment", assessment, "--force"], dir);
  assert.equal(stale.code, 0, stale.out);
  assert.equal(badges(stale.file), 0);
  assert.match(stale.out, /severity badges omitted/i);

  const missing = build(["--severity-summary", join(dir, "absent.json"), "--assessment", assessment, "--force"], dir);
  assert.equal(missing.code, 0, missing.out);
  assert.equal(badges(missing.file), 0);

  writeJson(sum, { schema: "waf-severity-summary/1", assessmentSha256: sha, counts: { Critical: 1, High: 2, Medium: 0, Low: 0, Info: 0 }, findings });
  const ok = build(["--severity-summary", sum, "--assessment", assessment, "--force"], dir);
  assert.equal(ok.code, 0, ok.out);
  assert.ok(badges(ok.file) >= 2);
  assert.equal(run(["check", ok.file]).code, 0);
});

test("a severity summary given without the assessment, or an unreadable one, draws no badge and says why", () => {
  const dir = tmp();
  const sum = join(dir, "severity-summary.json");
  writeFileSync(sum, "{ not json");
  const r = build(["--severity-summary", sum, "--assessment", join(dir, "assessment.json")], dir);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /severity badges omitted/i);
  const r2 = build(["--severity-summary", sum, "--force"], dir);
  assert.equal(r2.code, 0, r2.out);
  assert.match(r2.out, /severity badges omitted/i);
});

test("--arm-ids puts ARM ids in tooltips; without it none is written; check needs the same flag", () => {
  const plain = build();
  assert.ok(!readFileSync(plain.file, "utf8").includes("/subscriptions/"));
  const withIds = build(["--arm-ids"]);
  assert.equal(withIds.code, 0, withIds.out);
  assert.match(readFileSync(withIds.file, "utf8"), /tooltip="\/subscriptions\//);
  assert.equal(run(["check", withIds.file]).code, 1, "an ARM id is refused unless the check is told");
  assert.equal(run(["check", withIds.file, "--arm-ids"]).code, 0);
});

test("--lang pt-BR writes the legend in Portuguese", () => {
  const r = build(["--lang", "pt-BR"]);
  assert.equal(r.code, 0, r.out);
  assert.match(readFileSync(r.file, "utf8"), /Legenda/);
  assert.equal(build(["--lang", "xx"]).code, 2);
});

test("export is optional: without the draw.io CLI it is reported as skipped and the exit code is 0", () => {
  const empty = tmp("no-drawio-");
  const r = build(["--export", "svg"], tmp());
  void r;
  const out = join(tmp(), "a.drawio");
  const x = run(["build", "--topology", FIXTURE, "--out", out, "--export", "svg"], { env: { PATH: empty, DRAWIO_BIN: "" } });
  assert.equal(x.code, 0, x.out);
  assert.match(x.out, /export skipped/i);
  assert.ok(existsSync(out));
  assert.equal(run(["build", "--topology", FIXTURE, "--out", join(tmp(), "b.drawio"), "--export", "gif"]).code, 2);
});

test("a topology of 2,000 resources builds from the command line and check passes", () => {
  const dir = tmp();
  const f = join(dir, "big.json");
  writeJson(f, bigTopology({ subs: 25, rgs: 4, perRg: 20 }));
  const out = join(dir, "big.drawio");
  const b = run(["build", "--topology", f, "--out", out]);
  assert.equal(b.code, 0, b.out);
  const c = run(["check", out]);
  assert.equal(c.code, 0, c.out);
});

test("the golden file: the small topology builds to exactly the committed bytes", () => {
  const golden = fileURLToPath(new URL("./golden/small.en.drawio", import.meta.url));
  const dir = tmp();
  const out = join(dir, "a.drawio");
  assert.equal(run(["build", "--topology", FIXTURE, "--out", out, "--lang", "en"]).code, 0);
  assert.ok(existsSync(golden), "test/golden/small.en.drawio is committed");
  assert.equal(readText(out), readText(golden));
});

test("the topology is never modified by build", () => {
  const dir = tmp();
  const f = join(dir, "t.json");
  writeJson(f, topology());
  const before = readFileSync(f, "utf8");
  run(["build", "--topology", f, "--out", join(dir, "o.drawio")]);
  assert.equal(readFileSync(f, "utf8"), before);
  void mkdirSync;
});
