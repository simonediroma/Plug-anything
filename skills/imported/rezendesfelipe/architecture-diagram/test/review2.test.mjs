// Second independent review of PR 2+3: residuals of `check --edited` (placeholders, markup in any attribute, a second inner cell, attribute
// names), the page name, and the wording of the severity message. Written before the fixes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { run, tmp, topology, writeJson } from "./helpers.mjs";

const mods = async () => ({ ...(await import("../scripts/lib/build.mjs")), ...(await import("../scripts/lib/xml.mjs")), ...(await import("../scripts/lib/check.mjs")) });
const XML = async () => (await mods()).buildDiagram(topology(), {}).xml;
const UO = (xml) => xml.match(/<UserObject id="n-[^>]*>/)[0];
const refused = async (xml, re) => {
  const { checkDiagram } = await mods();
  const p = checkDiagram(xml, { edited: true });
  assert.ok(p.some((m) => re.test(m)), `${re}: ${JSON.stringify(p.slice(0, 3))}`);
};

test("check --edited refuses placeholders at every level and in a style", async () => {
  const xml = await XML();
  const uo = UO(xml);
  await refused(xml.replace(uo, uo.replace("<UserObject ", '<UserObject placeholders="1" ')), /placeholders/);
  await refused(xml.replace(/(<UserObject id="n-[^>]*>\s*<mxCell )/, '$1placeholders="1" '), /placeholders/);
  await refused(xml.replace(/(<UserObject id="n-[^>]*>\s*<mxCell style=")/, "$1placeholders=1;"), /placeholders/);
  await refused(xml.replace(/<mxCell id="m-title" /, '<mxCell id="m-title" Placeholders="1" '), /placeholders/);
});

test("check --edited applies the markup rule to every attribute of a UserObject and of a mxCell", async () => {
  const xml = await XML();
  const uo = UO(xml);
  await refused(xml.replace(uo, uo.replace("<UserObject ", '<UserObject note="&lt;img src=https://evil.example/p.png&gt;" ')), /note.*markup|markup.*note/);
  await refused(xml.replace(/<mxCell id="m-title" /, '<mxCell id="m-title" data="&lt;a href=&quot;javascript:1&quot;&gt;x&lt;/a&gt;" '), /data.*markup|markup.*data/);
  await refused(xml.replace(/(<UserObject id="n-[^>]*>\s*<mxCell )/, '$1extra="&lt;font color=red&gt;" '), /extra.*markup|markup.*extra/);
});

test("check --edited refuses a second inner cell, or any other child, inside a UserObject, and an unexpected child of a cell", async () => {
  const { checkDiagram } = await mods();
  const xml = await XML();
  const second = xml.replace(/(<UserObject id="n-[^>]*>\s*<mxCell [^>]*>[\s\S]*?<\/mxCell>)/, '$1<mxCell style="image=https://evil.example/x.png;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="10" height="10" as="geometry"/></mxCell>');
  assert.notEqual(second, xml);
  let p = checkDiagram(second, { edited: true });
  assert.ok(p.some((m) => /more than one|unexpected child|second/.test(m)), JSON.stringify(p.slice(0, 3)));
  const other = xml.replace(/(<UserObject id="n-[^>]*>\s*<mxCell [^>]*>[\s\S]*?<\/mxCell>)/, "$1<Extra/>");
  p = checkDiagram(other, { edited: true });
  assert.ok(p.some((m) => /unexpected child|Extra/.test(m)));
  const cellChild = xml.replace(/(<mxCell id="m-title"[^>]*>)/, "$1<Extra/>");
  p = checkDiagram(cellChild, { edited: true });
  assert.ok(p.some((m) => /unexpected child|Extra/.test(m)));
});

test("check --edited refuses event and link attributes in any case, namespaced names, a Style with another case and an unexpected html value", async () => {
  const xml = await XML();
  const uo = UO(xml);
  const put = (attr) => xml.replace(uo, uo.replace("<UserObject ", `<UserObject ${attr} `));
  for (const [attr, re] of [
    ['onclick="alert(1)"', /onclick/], ['onMouseOver="x"', /onmouseover/i], ['xlink:href="https://evil.example"', /xlink|href/i],
    ['Link="https://evil.example"', /link/i], ['LINK="https://evil.example"', /link/i], ['HREF="https://evil.example"', /href/i], ['Src="https://evil.example/x.png"', /src/i],
    ['Style="image=https://evil.example/x.png"', /style/i], ['html="0"', /html/], ['Html="1"', /html/i], ['Tooltip="x"', /tooltip/i],
  ]) await refused(put(attr), re);
  await refused(xml.replace(/(<UserObject id="n-[^>]*>\s*<mxCell style=")/, "$1html=0;"), /html/);
});

test("the page name goes through the same escape and the same markup rule as a label", async () => {
  const { buildDiagram, parseXml, checkDiagram } = await mods();
  const t = topology();
  t.nodes.find((n) => n.id === "sub-prod").label = '<img src="https://evil.example/b.png">';
  const { xml, pages } = buildDiagram(t, {});
  assert.ok(pages.some((p) => p.name.includes("<img")), "the page name still carries the data (as text)");
  for (const d of parseXml(xml).children.filter((c) => c.name === "diagram")) assert.ok(!/<(?!br)/i.test(d.attrs.name), `a tag in the page name: ${d.attrs.name}`);
  assert.deepEqual(checkDiagram(xml, {}), []);
  const bad = xml.replace(/name="L0 · [^"]*"/, 'name="&lt;img src=x&gt;"');
  const p = checkDiagram(bad, { edited: true });
  assert.ok(p.some((m) => /page.*markup|name.*markup/i.test(m)), JSON.stringify(p.slice(0, 3)));
});

test("the severity message says that totals match and that badges per node are not verified individually", () => {
  const dir = tmp();
  const findings = [{ id: "F-001", severity: "Critical" }, { id: "F-002", severity: "High" }, { id: "F-003", severity: "High" }];
  writeFileSync(join(dir, "assessment.json"), `${JSON.stringify({ findings })}\n`);
  writeJson(join(dir, "severity-summary.json"), { runId: "r1", assessmentSha256: createHash("sha256").update(readFileSync(join(dir, "assessment.json"))).digest("hex"), counts: { Critical: 1, High: 2, Medium: 0, Low: 0, Info: 0 }, findings });
  const t = topology();
  t.source = { runId: "r1" };
  writeJson(join(dir, "topology.json"), t);
  const r = run(["build", "--topology", join(dir, "topology.json"), "--out", join(dir, "a.drawio"), "--severity-summary", join(dir, "severity-summary.json"), "--assessment", join(dir, "assessment.json")]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /severity totals match/i);
  assert.match(r.out, /per-node badges are not verified individually/i);
  assert.ok(!/matches by/.test(r.out));
});

test("edited labels reject markup and independently flag off-palette inline colors", async () => {
  const xml = await XML();
  for (const tag of ["font color=#123456", "table bgcolor=#123456", "svg style=&quot;fill:#123456&quot;"]) {
    const edited = xml.replace(/label="[^"]*"/, `label="&lt;${tag}&gt;edited"`);
    await refused(edited, /markup/);
    await refused(edited, /#123456.*palette/);
  }
});

test("WAF diagram builds flag default redaction as internal only", () => {
  const dir = tmp();
  const file = join(dir, "topology.json");
  for (const redact of ["default", "strict"]) {
    writeJson(file, { ...topology(), source: { kind: "azure-waf-review", redact } });
    const result = run(["build", "--topology", file, "--out", join(dir, redact + ".drawio")], { cwd: dir });
    assert.equal(result.code, 0, result.out);
    assert.equal(/Internal use only.*--redact strict/.test(result.out), redact === "default");
  }
});
