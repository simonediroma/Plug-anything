import assert from "node:assert/strict";
import { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadCatalog } from "../scripts/lib/catalog.mjs";
import { collectCheck } from "../scripts/lib/collect.mjs";
import { FIX, planAndCollect, run, snapshot, tmp } from "./helpers.mjs";
import { writeJsonFile } from "../scripts/lib/util.mjs";

const links = { skip: process.platform === "win32" && "Link creation depends on Windows privileges and filesystem support" };

test("seal-check and resume refuse a part with another hard link even when the bytes match", links, () => {
  const { cwd, runDir } = planAndCollect({});
  const outside = tmp();
  const part = join(runDir, "collected", "SE-STG-001.001.jsonl");
  linkSync(part, join(outside, "copy"));
  const before = snapshot(outside);
  const seal = run(["seal-check", "--run", "r1"], { cwd });
  assert.equal(seal.code, 1, seal.out);
  assert.match(seal.out, /hard link/i);
  const collect = run(["collect", "--run", "r1", "--fixtures", FIX, "--resume"], { cwd });
  assert.notEqual(collect.code, 0, collect.out);
  assert.deepEqual(snapshot(outside), before);
});

for (const level of ["waf-review", "r1", "collected"]) {
  test("collect refuses a link at " + level + " after plan without changing the target", links, () => {
    const cwd = tmp();
    const dir = join(cwd, "waf-review", "r1");
    const plan = run(["plan", "--run-id", "r1", "--fixtures", FIX], { cwd });
    assert.equal(plan.code, 0, plan.out);
    const path = level === "collected" ? join(dir, level) : level === "r1" ? dir : dirname(dir);
    const target = join(tmp(), "target");
    if (level === "collected") mkdirSync(target);
    else renameSync(path, target);
    writeFileSync(join(target, "keep"), "original");
    symlinkSync(target, path, "dir");
    const before = snapshot(target);
    const names = readdirSync(target);
    const result = run(["collect", "--run", "r1", "--fixtures", FIX], { cwd });
    assert.notEqual(result.code, 0, result.out);
    assert.match(result.out, /symbolic link/i);
    assert.deepEqual(snapshot(target), before);
    assert.deepEqual(readdirSync(target), names);
  });
}

test("atomic writes reject a linked ancestor before creating missing subdirectories", links, () => {
  const parent = tmp(), target = tmp();
  symlinkSync(target, join(parent, "linked"), "dir");
  assert.throws(() => writeJsonFile(join(parent, "linked", "nested", "file.json"), {}), /symbolic link/);
  assert.deepEqual(readdirSync(target), []);
});

test("all engine filesystem mutations go through the guarded filesystem module", () => {
  const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));
  for (const file of readdirSync(scripts, { recursive: true })) {
    if (!file.endsWith(".mjs") || file === join("lib", "run-files.mjs")) continue;
    const source = readFileSync(join(scripts, file), "utf8");
    assert.doesNotMatch(source, /\b(?:writeFile|appendFile|mkdir|mkdtemp|rename|cp|copyFile|rm|unlink|chmod)Sync\b/, file);
  }
});

test("a collected directory replaced during a read is refused before any evidence writes", links, async () => {
  const root = tmp(), target = tmp();
  const collectedDir = join(root, "collected");
  const check = loadCatalog().checks.find((c) => c.id === "SE-STG-001");
  const transport = { async resourceGraph(req, { role }) {
    if (role === "evaluated") return { status: 200, body: { data: [{ n: 1 }] } };
    renameSync(collectedDir, join(root, "original"));
    symlinkSync(target, collectedDir, "dir");
    return { status: 200, body: { data: [] } };
  } };
  await assert.rejects(collectCheck({
    collectedDir, check, transport, scope: { kind: "subscriptions", subscriptions: [], complete: true },
    redact: { mode: "default", runId: "r1" }, now: () => new Date().toISOString(), budget: { remaining: 2 },
  }), /symbolic link/);
  assert.deepEqual(readdirSync(target), []);
});

test("a write refuses a file with multiple hard links and leaves both names intact", links, () => {
  const dir = tmp(), original = join(dir, "original"), alias = join(dir, "alias");
  writeFileSync(original, "untouched");
  linkSync(original, alias);
  assert.throws(() => writeJsonFile(alias, {}), /hard link/);
  for (const f of [original, alias]) assert.equal(readFileSync(f, "utf8"), "untouched");
  assert.deepEqual(readdirSync(dir).sort(), ["alias", "original"]);
});
