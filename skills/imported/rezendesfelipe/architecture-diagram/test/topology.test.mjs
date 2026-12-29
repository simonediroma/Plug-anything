// Spec "Topology input": the topology is data, validated before anything is drawn. Written before the implementation (red first).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { FIXTURE, readJson, run, tmp, topology, writeJson } from "./helpers.mjs";

const lib = () => import("../scripts/lib/topology.mjs");

test("the synthetic topology is valid", async () => {
  const { validateTopology } = await lib();
  assert.deepEqual(validateTopology(readJson(FIXTURE)), []);
});

test("an edge to a node that does not exist exits 1 and names the edge", () => {
  const t = topology();
  t.edges.push({ from: "vnet-hub", to: "no-such-node", kind: "peering" });
  const f = join(tmp(), "t.json");
  writeJson(f, t);
  const r = run(["build", "--topology", f, "--out", join(tmp(), "o.drawio")]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /edge/i);
  assert.match(r.out, /vnet-hub/);
  assert.match(r.out, /no-such-node/);
});

test("a missing parent and a duplicate id each exit 1 and name the node", () => {
  for (const [mutate, re] of [
    [(t) => t.nodes.push({ id: "orphan", kind: "microsoft.storage/storageaccounts", label: "x", parent: "gone" }), /orphan.*gone|gone.*orphan/s],
    [(t) => t.nodes.push({ id: "st-prod", kind: "microsoft.storage/storageaccounts", label: "dup", parent: "rg-data" }), /duplicate.*st-prod|st-prod.*duplicate/s],
  ]) {
    const t = topology();
    mutate(t);
    const f = join(tmp(), "t.json");
    writeJson(f, t);
    const r = run(["build", "--topology", f, "--out", join(tmp(), "o.drawio")]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, re);
  }
});

test("other invalid shapes are refused with a reason: schema version, a cycle, an unknown level type, a non-string label, a duplicate edge endpoint kind", async () => {
  const { validateTopology } = await lib();
  const cases = [
    [(t) => { t.schemaVersion = 2; }, /schemaVersion/],
    [(t) => { t.nodes.find((n) => n.id === "tenant").parent = "sub-prod"; }, /cycle|parent/i],
    [(t) => { t.levels[0].type = "radial"; }, /level.*type|type.*level/i],
    [(t) => { t.nodes[3].label = 5; }, /label/],
    [(t) => { t.edges[0].kind = ""; }, /edge.*kind|kind.*edge/i],
    [(t) => { t.nodes[3].coordinates = { x: 1, y: 2 }; }, /coordinates|unknown (field|key)/i],
    [(t) => { t.nodes[3].x = 40; }, /unknown (field|key)|x/i],
  ];
  for (const [mutate, re] of cases) {
    const t = topology();
    mutate(t);
    const p = validateTopology(t);
    assert.ok(p.length > 0 && p.some((m) => re.test(m)), `${re}: ${JSON.stringify(p)}`);
  }
});

test("the model cannot place nodes: coordinates in the input are refused (the generator owns the layout)", async () => {
  const { validateTopology } = await lib();
  const t = topology();
  t.nodes[2].geometry = { x: 10, y: 10 };
  assert.ok(validateTopology(t).some((m) => /geometry|coordinates|unknown/i.test(m)));
});

test("a topology with an unknown level kind reference is refused", async () => {
  const { validateTopology } = await lib();
  const t = topology();
  t.levels[1].per = 5;
  assert.ok(validateTopology(t).length > 0);
});
