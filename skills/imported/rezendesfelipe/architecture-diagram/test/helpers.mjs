import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL = fileURLToPath(new URL("..", import.meta.url));
export const DIAGRAM = join(SKILL, "scripts", "diagram.mjs");
export const FIXTURE = join(SKILL, "test", "fixtures", "topology-small.json");
export const tmp = (p = "diagram-test-") => mkdtempSync(join(tmpdir(), p));
export const readText = (p) => readFileSync(p, "utf8").replace(/\r\n?/g, "\n");
export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
export const writeJson = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`); };

export function run(args, { cwd, env = {} } = {}) {
  const r = spawnSync(process.execPath, [DIAGRAM, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}

/** The repository root (a folder with plugins/azure-terraform-stacks), or null when the skill is used outside the repository. */
export function repoRoot() {
  let d = SKILL;
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(d, "plugins", "assessment-report"))) return d;
    d = dirname(d);
  }
  return null;
}

/** A copy of the small topology that a test may change. */
export const topology = () => readJson(FIXTURE);

/** A topology of `subs` subscriptions with `rgs` resource groups each and `perRg` resources per group (all storage accounts and a few network kinds). */
export function bigTopology({ subs = 25, rgs = 4, perRg = 20 } = {}) {
  const nodes = [{ id: "tenant", kind: "tenant", label: "Tenant", parent: null }, { id: "mg", kind: "managementGroup", label: "mg-big", parent: "tenant" }];
  const kinds = ["microsoft.storage/storageaccounts", "microsoft.network/virtualnetworks", "microsoft.compute/virtualmachines", "microsoft.keyvault/vaults"];
  const edges = [];
  for (let s = 1; s <= subs; s++) {
    const sid = `sub-${String(s).padStart(2, "0")}`;
    nodes.push({ id: sid, kind: "subscription", label: sid, parent: "mg" });
    for (let g = 1; g <= rgs; g++) {
      const gid = `${sid}-rg-${g}`;
      nodes.push({ id: gid, kind: "resourceGroup", label: `rg-${g}`, parent: sid });
      for (let r = 1; r <= perRg; r++) {
        const id = `${gid}-r-${r}`;
        nodes.push({ id, kind: kinds[(r + g) % kinds.length], label: `res-${s}-${g}-${r}`, parent: gid });
        if (r > 1 && r % 3 === 0) edges.push({ from: id, to: `${gid}-r-${r - 1}`, kind: "uses" });
      }
    }
  }
  return {
    schemaVersion: 1, title: "Big synthetic tenant", nodes, edges,
    levels: [
      { id: "L0", title: "Landscape", type: "tree", kinds: ["tenant", "managementGroup", "subscription"] },
      { id: "L1", title: "Subscription", type: "containers", per: "subscription", groupKind: "resourceGroup", maxPages: 12 },
      { id: "L2", title: "Network", type: "containers", kinds: ["microsoft.network/virtualnetworks"], groupKind: "subscription" },
    ],
  };
}
