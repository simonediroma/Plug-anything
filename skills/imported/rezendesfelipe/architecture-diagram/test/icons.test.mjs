// Spec "Icons": a closed map ported from azure-terraform-stacks/diagram/icons.json, no external image URL, a parity test.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { repoRoot } from "./helpers.mjs";

const lib = () => import("../scripts/lib/icons.mjs");
const SOURCE = () => { const r = repoRoot(); return r ? join(r, "plugins", "azure-terraform-stacks", "skills", "azure-terraform-stacks", "diagram", "icons.json") : null; };

test("the map is closed: every path is a built-in img/lib/azure2 stencil, relative, and no URL is in it", async () => {
  const { ICONS, iconFor } = await lib();
  assert.ok(Object.keys(ICONS).length >= 10);
  for (const [kind, path] of Object.entries(ICONS)) {
    assert.match(path, /^img\/lib\/azure2\/[a-z_]+\/[A-Za-z0-9_]+\.svg$/, kind);
    assert.ok(!/https?:|data:|\.\./.test(path));
  }
  assert.equal(iconFor("microsoft.example/things"), null, "an unknown kind has no icon: it is drawn as a labeled box");
  assert.equal(iconFor("microsoft.storage/storageaccounts"), "img/lib/azure2/storage/Storage_Accounts.svg");
  assert.equal(iconFor("MICROSOFT.Storage/StorageAccounts"), "img/lib/azure2/storage/Storage_Accounts.svg", "kinds are compared in lower case");
  assert.equal(iconFor("subscription"), "img/lib/azure2/general/Subscriptions.svg");
});

test("parity: every path of the map is in the icon map of azure-terraform-stacks (skipped, with the reason, when that plugin is absent)", async (t) => {
  const f = SOURCE();
  if (!f || !existsSync(f)) return t.skip("azure-terraform-stacks is not in this checkout: the parity with its icon map was not checked");
  const { ICONS } = await lib();
  const source = new Set(Object.entries(JSON.parse(readFileSync(f, "utf8"))).filter(([k]) => k !== "$comment").map(([, v]) => v));
  for (const [kind, path] of Object.entries(ICONS)) assert.ok(source.has(path), `${kind}: ${path} is not in the stacks map`);
});

test("the parity test fails for a path that the source map does not have (the control)", async () => {
  const { missingFromSource } = await lib();
  assert.deepEqual(missingFromSource({ a: "img/lib/azure2/x/A.svg", b: "img/lib/azure2/x/B.svg" }, new Set(["img/lib/azure2/x/A.svg"])), ["b"]);
});

test("the secret scanner is a copy of the one of assessment-report (parity; skipped when that plugin is absent)", async (t) => {
  const r = repoRoot();
  const src = r && join(r, "plugins", "assessment-report", "skills", "assessment-report", "scripts", "lib", "secrets.mjs");
  if (!src || !existsSync(src)) return t.skip("assessment-report is not in this checkout: the parity of the scanner was not checked");
  const mine = readFileSync(new URL("../scripts/lib/secrets.mjs", import.meta.url), "utf8").replace(/\r\n?/g, "\n");
  const theirs = readFileSync(src, "utf8").replace(/\r\n?/g, "\n");
  const body = (s) => s.split("\n").filter((l) => !l.startsWith("//")).join("\n");
  assert.equal(body(mine), body(theirs));
});

test("the contrast function is the same as the one of the stacks generator (parity; skipped when that plugin is absent)", async (t) => {
  const r = repoRoot();
  const f = r && join(r, "plugins", "azure-terraform-stacks", "skills", "azure-terraform-stacks", "scripts", "lib", "diagram.mjs");
  if (!f || !existsSync(f)) return t.skip("azure-terraform-stacks is not in this checkout: the parity of the contrast function was not checked");
  const theirs = await import(new URL(`file://${f.replace(/\\/g, "/")}`).href).catch(() => null);
  if (!theirs) return t.skip("the stacks generator could not be imported here (its dependencies are not installed)");
  const { contrast } = await import("../scripts/lib/theme.mjs");
  for (const [a, b] of [["#dae2fd", "#0b1326"], ["#c6c6cd", "#171f33"], ["#2fd9f4", "#222a3d"], ["#000000", "#ffffff"]]) assert.equal(contrast(a, b), theirs.contrast(a, b));
});
