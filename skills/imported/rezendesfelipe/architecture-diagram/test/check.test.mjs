// Spec "Structural validation" and "Edit detection": one failing fixture per rule. Written before the implementation.
// A good file is built from the small topology, then one rule at a time is broken by editing the text of the file.
import assert from "node:assert/strict";
import { test } from "node:test";
import { topology } from "./helpers.mjs";

const mods = async () => ({ ...(await import("../scripts/lib/build.mjs")), ...(await import("../scripts/lib/check.mjs")), ...(await import("../scripts/lib/xml.mjs")) });
// an edited file keeps no valid generator hash, so the other rules are checked with `edited: true`
const good = async (o = {}) => (await mods()).buildDiagram(topology(), o).xml;
const problems = async (xml, o = {}) => (await mods()).checkDiagram(xml, { edited: true, ...o });
const expectProblem = async (xml, re, o = {}) => {
  const p = await problems(xml, o);
  assert.ok(p.some((m) => re.test(m)), `expected ${re}, got ${JSON.stringify(p)}`);
};
const firstPageRootEnd = (xml) => xml.indexOf("</root>");
const cell = (id, extra = "", geo = 'x="0" y="0" width="10" height="10"') => `<mxCell id="${id}" value="a" style="rounded=1;html=1;" vertex="1" parent="1" ${extra}><mxGeometry ${geo} as="geometry" /></mxCell>`;
const insert = (xml, text) => xml.slice(0, firstPageRootEnd(xml)) + text + xml.slice(firstPageRootEnd(xml));

test("a freshly built file passes every rule, with the hash intact and not edited", async () => {
  const { checkDiagram } = await mods();
  assert.deepEqual(checkDiagram(await good(), {}), []);
  assert.deepEqual(checkDiagram(await good({ lang: "pt-BR" }), {}), []);
});

test("well-formedness: an unclosed tag, a bad entity, an attribute without quotes and trailing text are refused", async () => {
  const xml = await good();
  await expectProblem(xml.replace("</root>", ""), /not well-formed/);
  await expectProblem(xml.replace('name="L0', 'name="L0 &bogus; '), /not well-formed|entity/);
  await expectProblem(xml.replace('adaptiveColors="none"', "adaptiveColors=none"), /not well-formed/);
  await expectProblem(`${xml}\n<extra/>`, /not well-formed/);
  await expectProblem("", /not well-formed/);
});

test("no XML comment and no DOCTYPE or CDATA", async () => {
  const xml = await good();
  await expectProblem(insert(xml, "<!-- hello -->"), /comment/);
  await expectProblem(xml.replace("<mxfile", "<!DOCTYPE x><mxfile"), /doctype|not well-formed/i);
});

test("ids are unique within a page", async () => {
  const xml = await good();
  await expectProblem(insert(insert(xml, cell("dup1")), cell("dup1")), /duplicate id dup1/);
});

test("an edge needs the expanded geometry child, and source and target that exist", async () => {
  const xml = await good();
  const e = `<mxCell id="ee1" value="" style="endArrow=block;html=1;" edge="1" parent="1" source="m-title" target="m-title"/>`;
  await expectProblem(insert(xml, e), /ee1.*(expanded|geometry)/);
  const e2 = `<mxCell id="ee2" value="" style="endArrow=block;html=1;" edge="1" parent="1" source="nope" target="m-title"><mxGeometry relative="1" as="geometry" /></mxCell>`;
  await expectProblem(insert(xml, e2), /ee2.*source.*nope.*does not exist|source nope/);
  const e3 = `<mxCell id="ee3" value="" style="endArrow=block;html=1;" edge="1" parent="1" source="m-title" target="nope2"><mxGeometry relative="1" as="geometry" /></mxCell>`;
  await expectProblem(insert(xml, e3), /ee3.*target/);
});

test("a vertex without geometry is refused", async () => {
  const xml = await good();
  await expectProblem(insert(xml, `<mxCell id="vg1" value="a" style="rounded=1;" vertex="1" parent="1" />`), /vg1.*geometry/);
});

test("caps: more than 80 nodes or more than 120 edges on a page are refused", async () => {
  let xml = await good();
  let cells = "";
  for (let i = 0; i < 81; i++) cells += `<UserObject id="n-cap${String(i).padStart(4, "0")}" label="a" kind="x"><mxCell style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="${(i % 20) * 20}" y="${Math.floor(i / 20) * 20 + 4000}" width="10" height="10" as="geometry" /></mxCell></UserObject>`;
  await expectProblem(insert(xml, cells), /more than 80 nodes/);
  xml = await good();
  let edges = "";
  for (let i = 0; i < 121; i++) edges += `<mxCell id="e-cap${i}" value="" style="endArrow=block;html=1;" edge="1" parent="1" source="m-title" target="m-title"><mxGeometry relative="1" as="geometry" /></mxCell>`;
  await expectProblem(insert(xml, edges), /more than 120 edges/);
});

test("a label of more than 60 characters is refused", async () => {
  const xml = await good();
  await expectProblem(insert(xml, `<mxCell id="lb1" value="${"x".repeat(61)}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /lb1.*60/);
  // the fixed markup of the generator (a line break) does not count, the visible text does
  const ok = insert(xml, `<mxCell id="lb2" value="${`${"x".repeat(60)}&lt;br&gt;${"y".repeat(60)}`}" style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`);
  assert.ok(!(await problems(ok)).some((m) => /lb2/.test(m)));
});

test("a string that matches the secret scanner is refused, in a label and in an attribute", async () => {
  const xml = await good();
  const fake = ["AKIA", "IOSFODNN7", "EXAMPLE"].join("");
  await expectProblem(insert(xml, `<mxCell id="sc1" value="${fake}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /secret/i);
  await expectProblem(insert(xml, `<UserObject id="sc2" label="a" note="${fake}"><mxCell style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell></UserObject>`), /secret/i);
});

test("ARM ids and GUIDs are refused unless armIds is on, and then only outside labels", async () => {
  const xml = await good();
  const arm = "/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/rg/providers/Microsoft.Storage/storageAccounts/x";
  const inLabel = insert(xml, `<mxCell id="ar1" value="${arm}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`);
  await expectProblem(inLabel, /ARM id|resource id/i);
  await expectProblem(inLabel, /ARM id|resource id/i, { armIds: true });
  const inTip = insert(xml, `<UserObject id="ar2" label="a" tooltip="${arm}"><mxCell style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell></UserObject>`);
  await expectProblem(inTip, /ARM id|resource id/i);
  assert.ok(!(await problems(inTip, { armIds: true })).some((m) => /ARM id|resource id/i.test(m)));
  await expectProblem(insert(xml, `<UserObject id="ar3" label="a" tooltip="id 11111111-2222-3333-4444-555555555555"><mxCell style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell></UserObject>`), /GUID/);
});

test("palette: a fill, stroke or font color outside the design system is refused, and badge colors only on badges", async () => {
  const xml = await good();
  await expectProblem(xml.replace("fillColor=#171f33", "fillColor=#ff0000"), /color #ff0000/i);
  await expectProblem(xml.replace(/strokeColor=#45464d/, "strokeColor=#abcdef"), /color #abcdef/i);
  await expectProblem(xml.replace(/fontColor=#dae2fd/, "fontColor=#123"), /color #123/i);
  const badge = "#ff6b6b";
  await expectProblem(insert(xml, `<mxCell id="pc1" value="a" style="rounded=1;fillColor=${badge};" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /badge color|color #ff6b6b/i);
});

test("fonts: only Space Grotesk, Manrope and Geist Sans", async () => {
  const xml = await good();
  await expectProblem(xml.replace("fontFamily=Manrope", "fontFamily=Comic Sans MS"), /font .*Comic Sans MS/i);
});

test("images: no external URL, no data URI, and only icons of the closed map", async () => {
  const xml = await good();
  await expectProblem(insert(xml, `<mxCell id="im1" value="a" style="image;image=https://example.org/x.svg;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /external image/i);
  await expectProblem(insert(xml, `<mxCell id="im2" value="a" style="image;image=data:image/png,AAAA;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /external image|data/i);
  await expectProblem(insert(xml, `<mxCell id="im3" value="a" style="image;image=img/lib/azure2/compute/Guessed.svg;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /icon .*not in the (closed )?map/i);
});

test("contrast: a text color that does not reach 4.5:1 on its fill is refused", async () => {
  const xml = await good();
  await expectProblem(insert(xml, `<mxCell id="ct1" value="a" style="rounded=1;fillColor=#171f33;fontColor=#45464d;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`), /ct1.*contrast/);
});

test("coordinates off the 10 px grid and overlapping siblings are refused", async () => {
  const xml = await good();
  await expectProblem(insert(xml, cell("gr1", "", 'x="5" y="5000" width="10" height="10"')), /gr1.*10 px grid/);
  await expectProblem(insert(insert(xml, cell("ov1", "", 'x="0" y="7000" width="100" height="100"')), cell("ov2", "", 'x="50" y="7050" width="100" height="100"')), /ov1 and ov2 overlap|ov2 and ov1 overlap/);
});

test("the content hash: a file edited after generation is refused unless the caller says it was edited", async () => {
  const { checkDiagram } = await mods();
  const xml = await good();
  assert.deepEqual(checkDiagram(xml, {}), []);
  const touched = xml.replace("Tenant", "Tenant ");
  const p = checkDiagram(touched, {});
  assert.ok(p.some((m) => /edited|hash/i.test(m)), JSON.stringify(p));
  assert.deepEqual(checkDiagram(touched, { edited: true }), []);
  const noHash = xml.replace(/ generatorHash="[0-9a-f]+"/, "");
  assert.ok(checkDiagram(noHash, {}).some((m) => /hash/i.test(m)));
});
