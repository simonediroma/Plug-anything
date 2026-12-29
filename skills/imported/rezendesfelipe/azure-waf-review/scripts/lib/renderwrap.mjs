// The render wrapper, the only render the guard of PR 4 allows. It runs seal-check, then cap-check, then assess.mjs render --unreviewed
// with CONSTANT arguments from a trusted location, then seal-check again, and installs the report only if nothing changed meanwhile.
// TOCTOU: the gates and the renderer see the same bytes. assessment.json is read once into memory; both gates judge that snapshot; the
// renderer runs in a private staging folder (mode 0700, outside the run folder) on a copy of that snapshot, so a file replaced after
// the gates cannot change what is rendered. After the renderer, the run folder is checked again (seal-check, the hash of assessment.json
// and of the manifest equal to the snapshot's) and only then are the report and the new assess state moved into the run folder.
// A change in the window is refused and nothing is installed. A change that is undone before the second check cannot affect the report
// (it came from the snapshot) and is not detected; that is by design.
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { copyReport, makeDirectory, makeTempDirectory, moveFile, moveReportEntry, removeEntry, setPermissions, writeNew } from "./run-files.mjs";
import { spawnSync } from "node:child_process";
import { tmpdir, userInfo } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { capCheckAndWrite } from "./capcheck.mjs";
import { sealCheck } from "./seal.mjs";
import { sha256, writeFileAtomic } from "./util.mjs";

// Same user skill roots as the guard. Resolve the OS account, never HOME or
// a renderer override supplied in the process environment. Reject redirected paths.
export function userRenderer(home, cwd) {
  const root = realpathSync(home);
  const work = realpathSync(cwd);
  for (const tool of [".claude", ".agents", ".gemini", ".cursor", ".copilot"]) {
    const candidate = join(root, tool, "skills", "assessment-report", "scripts", "assess.mjs");
    if (candidate.startsWith(work + sep)) continue;
    try {
      const st = lstatSync(candidate);
      if (st.isFile() && st.nlink === 1 && realpathSync(candidate) === candidate) return candidate;
    } catch { /* missing or inaccessible installation */ }
  }
  return null;
}

// Prefer the sibling plugin, then the user's installed skills.
export function locateAssess(from = dirname(fileURLToPath(import.meta.url))) {
  // Claude stores each plugin under its own version directory. Only pair
  // matching versions in the same marketplace, never choose a random version.
  const plugin = join(from, "../../../..");
  const marketplace = dirname(dirname(plugin));
  const version = basename(plugin);
  if (basename(dirname(plugin)) === "azure-waf-review" && basename(dirname(marketplace)) === "cache" &&
      /^\d+\.\d+\.\d+$/.test(version)) {
    const f = join(marketplace, "assessment-report", version, "skills", "assessment-report", "scripts", "assess.mjs");
    if (existsSync(f) && lstatSync(f).isFile() && realpathSync(f) === f) return f;
  }
  let d = from;
  for (let i = 0; i < 10; i++) {
    for (const rel of [["plugins", "assessment-report", "skills", "assessment-report", "scripts", "assess.mjs"], ["assessment-report", "skills", "assessment-report", "scripts", "assess.mjs"]]) {
      const f = join(d, ...rel);
      if (existsSync(f)) return f;
    }
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  try { return userRenderer(userInfo().homedir, process.cwd()); } catch { return null; }
}

const keep = (env, names) => Object.fromEntries(names.filter((n) => env[n] !== undefined).map((n) => [n, env[n]]));
/** lstat: a symbolic link is never followed, for a read or for a rewrite. null when absent. */
const kind = (f) => { try { const st = lstatSync(f); return st.isSymbolicLink() ? "link" : st.isDirectory() ? "dir" : st.isFile() ? "file" : "other"; } catch { return null; } };
const fileSha = (f) => { try { return sha256(readFileSync(f)); } catch { return null; } };

/** @returns {Promise<{ok: boolean, code: number, problems: string[], output: string, trace: string[]}>} */
export async function runRender({ runDir, catalog, hooks = {}, now = () => new Date().toISOString() }) {
  const trace = [];
  const mark = (s) => { trace.push(s); hooks.trace?.(s); };
  const fail = (...problems) => ({ ok: false, code: 1, problems, output: "", trace });
  const apath = join(runDir, "assessment.json");
  if (!existsSync(apath)) return fail("assessment.json is required: render needs the assessment the model wrote and the assess.mjs flow up to the summary. Nothing was rendered.");
  const assess = locateAssess();
  if (!assess) return fail("assessment-report not found in the sibling plugin or trusted user skills. Install assessment-report at user scope and retry waf.mjs render from the audit root.");
  const statePath = join(runDir, ".state", "run.json");
  for (const [f, want] of [[join(runDir, ".state"), "dir"], [statePath, "file"], [join(runDir, "inventory.json"), "file"], [apath, "file"]]) {
    const k = kind(f);
    if (k === "link") return fail(`${f} is a symbolic link: the render never reads or rewrites through one. Nothing was rendered.`);
    if (k !== null && k !== want) return fail(`${f} is not a regular ${want === "dir" ? "folder" : "file"}. Nothing was rendered.`);
  }
  if (!existsSync(statePath)) return fail("the assess.mjs flow has no state in this run folder (.state/run.json): run init, verify, classify, check and write the summary first");

  const snapshot = readFileSync(apath);
  const stateBytes = readFileSync(statePath);
  const invPath = join(runDir, "inventory.json");
  const invBytes = existsSync(invPath) ? readFileSync(invPath) : null;
  const h0 = sha256(snapshot);
  const manifestPath = join(runDir, "collected", "manifest.json");
  const m0 = fileSha(manifestPath);

  mark("seal-check");
  const s1 = sealCheck({ runDir, catalog, requireAssessment: true, assessmentText: snapshot });
  if (!s1.ok) return fail("seal-check failed (assess.mjs render was not called):", ...s1.problems.map((p) => `  - ${p}`));
  hooks.afterSeal?.();
  mark("cap-check");
  const c = capCheckAndWrite({ runDir, catalog, assessmentText: snapshot, now });
  if (!c.ok) return fail("cap-check failed (assess.mjs render was not called):", ...c.problems.map((p) => `  - ${p}`));
  hooks.afterCap?.();

  const staging = makeTempDirectory(join(tmpdir(), "waf-render-"));
  try {
    try { setPermissions(staging, 0o700); } catch { /* not supported on this platform */ }
    writeNew(join(staging, "assessment.json"), snapshot, { mode: 0o600 });
    makeDirectory(join(staging, ".state"), { recursive: true, mode: 0o700 });
    writeNew(join(staging, ".state", "run.json"), stateBytes, { mode: 0o600 });
    if (invBytes) writeNew(join(staging, "inventory.json"), invBytes, { mode: 0o600 });
    const args = [assess, "render", "--unreviewed", "--out", staging];
    hooks.onSpawn?.(args);
    mark("assess-render");
    const r = spawnSync(process.execPath, args, { cwd: staging, encoding: "utf8", env: keep(process.env, ["PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL"]), shell: false, windowsHide: true });
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
    if (r.status !== 0) return { ok: false, code: 1, problems: ["assess.mjs render refused:", ...output.split("\n").map((l) => `  ${l}`)], output, trace };
    hooks.afterAssess?.();

    mark("seal-check");
    const s2 = sealCheck({ runDir, catalog, requireAssessment: true });
    const problems = s2.ok ? [] : ["seal-check failed after the render:", ...s2.problems.map((p) => `  - ${p}`)];
    if (fileSha(apath) !== h0) problems.push("assessment.json changed while the gates and the renderer ran: it is not what was gated. Nothing was installed.");
    if (fileSha(manifestPath) !== m0) problems.push("collected/manifest.json changed while the render ran. Nothing was installed.");
    if (!existsSync(statePath) || sha256(readFileSync(statePath)) !== sha256(stateBytes)) problems.push(".state/run.json changed while the render ran. Nothing was installed.");
    if (!existsSync(join(staging, "report", "report.md"))) problems.push("assess.mjs render did not produce report/report.md");
    if (problems.length) return { ok: false, code: 1, problems, output, trace };

    // Keep both reports on the same filesystem until the atomic state rename commits.
    const report = join(runDir, "report");
    const swap = makeTempDirectory(join(runDir, ".report-new-"));
    const next = join(swap, "report");
    const backup = join(swap, "previous");
    let saved = false, installed = false, preserve = false;
    try {
      const nextState = readFileSync(join(staging, ".state", "run.json"));
      copyReport(join(staging, "report"), next);
      if (kind(report) !== null) {
        moveReportEntry(report, backup);
        saved = true;
      }
      moveFile(next, report);
      installed = true;
      if (kind(statePath) !== "file" || fileSha(statePath) !== sha256(stateBytes))
        throw new Error(".state/run.json changed during installation");
      writeFileAtomic(statePath, nextState);
    } catch (error) {
      try {
        if (installed) moveFile(report, next);
        if (saved) moveReportEntry(backup, report);
      } catch (rollbackError) {
        preserve = true;
        return fail(`Report installation failed: ${error.message}`,
          `Rollback failed: ${rollbackError.message}. Recovery files retained in ${swap}.`);
      }
      return fail(`Report installation failed: ${error.message}. No new report was kept.`);
    } finally {
      if (!preserve) removeEntry(swap, { recursive: true, force: true });
    }
    return { ok: true, code: 0, problems: [], output, trace };
  } finally {
    removeEntry(staging, { recursive: true, force: true });
  }
}
