import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { consentDialog } from "../scripts/lib/claude-consent.mjs";
import { readConsent } from "../scripts/lib/consent.mjs";
import { ENGINE, run, tmp, readJson, writeJson } from "./helpers.mjs";
import { consentCtx, consentTransport, isolatedEnv, PHRASES, SUB1, SUB2, SUB3, sub, stubAzForFixture } from "./prod-helpers.mjs";
import { completeFixture } from "./ptbr-helpers.mjs";

const scope = { filter: "test", stage: "prod", runId: "audit01" };
const accounts = [sub(SUB1, "TEST a"), sub(SUB2, "b-Test"), sub(SUB3, "test c", "Enabled", SUB3)];

test("Claude forms isolate the active tenant and retain production acknowledgements", async () => {
  const ctx = consentCtx({ transport: consentTransport({ accounts, containers: accounts.slice(0, 2) }) });
  const queue = [scope, { expected: "2" }, ...["Sim, conferi pessoalmente", PHRASES.retention, PHRASES.acceptance, PHRASES.skip, PHRASES.yes].map((answer) => ({ answer }))];
  const messages = [];
  const result = await consentDialog(ctx, async (message) => { messages.push(message); return queue.shift(); });
  assert.equal(result.otherTenants, 1);
  assert.equal(queue.length, 0);
  assert.match(messages[2], /WAF REVIEW CONSENT/);
  assert.doesNotMatch(messages[2], /test c/);
  const rc = readConsent(join(ctx.cwd, "waf-review", scope.runId), scope.runId);
  assert.deepEqual(rc.problems, []);
  assert.deepEqual(rc.consent.scope.subscriptions, [SUB1, SUB2]);
  assert.equal(rc.consent.redact, "strict");
  assert.ok(rc.consent.acks.retention && rc.consent.acks.acceptance);
  assert.ok(!JSON.stringify(rc.consent).includes("TEST a"));
});

test("comma-separated terms use OR, count overlapping matches once and exclude other tenants", async () => {
  const list = [sub(SUB1, "North hub"), sub(SUB2, "South"), sub(SUB3, "North", "Enabled", SUB3)];
  const ctx = consentCtx({ transport: consentTransport({ accounts: list, containers: list.slice(0, 2) }) });
  const queue = [{ ...scope, filter: " NORTH, hub , south, north " }, { expected: "2" },
    ...["Sim, conferi pessoalmente", PHRASES.retention, PHRASES.acceptance, PHRASES.skip, PHRASES.yes].map(answer => ({ answer }))];
  const messages = [];
  const result = await consentDialog(ctx, async message => { messages.push(message); return queue.shift(); });
  assert.match(messages[1], /OU.*north,hub,south.*Encontradas 2 assinaturas/);
  assert.equal(result.otherTenants, 1);
  assert.deepEqual(readConsent(join(ctx.cwd, "waf-review", scope.runId), scope.runId).consent.scope.subscriptions, [SUB1, SUB2]);
});

test("only explicit group confirmation continues the MCP flow", async () => {
  for (const answer of ["Não, interromper", PHRASES.groups, "yes", ""]) {
    const ctx = consentCtx({ transport: consentTransport({ accounts, containers: accounts.slice(0, 2) }) });
    const queue = [scope, { expected: "2" }, { answer }];
    await assert.rejects(consentDialog(ctx, async () => queue.shift()), /groups-not-seen/);
    assert.ok(!existsSync(join(ctx.cwd, "waf-review", scope.runId, "consent.json")));
  }
});

test("empty OR terms cannot match all subscriptions", async () => {
  for (const filter of [",", "north,", ",south", "north,  ,south"]) {
    const ctx = consentCtx({ transport: consentTransport({ accounts }) });
    await assert.rejects(consentDialog(ctx, async () => ({ ...scope, filter })), /scope/);
    assert.equal(ctx.transport.calls.length, 0);
  }
});

test("a count mismatch, disabled subscription, tenant switch or cancellation cannot authorize a run", async () => {
  for (const reason of ["count", "disabled", "changed", "cancelled", "empty"]) {
    const list = structuredClone(accounts);
    if (reason === "disabled") list[0].state = "Disabled";
    const transport = consentTransport({ accounts: list });
    const ctx = consentCtx({ transport });
    const read = transport.azRead;
    let shows = 0;
    transport.azRead = async (args) => {
      const r = await read(args);
      if (reason === "changed" && args[2] === "show" && ++shows === 2) r.body.tenantId = SUB3;
      return r;
    };
    const queue = [{ ...scope, filter: reason === "empty" ? "missing" : "test" }, { expected: reason === "count" ? "1" : "2" }, {}];
    await assert.rejects(consentDialog(ctx, async () => queue.shift()), new RegExp(reason));
    assert.ok(!existsSync(join(ctx.cwd, "waf-review", scope.runId, "consent.json")));
    if (reason !== "cancelled") assert.ok(!transport.calls.some((c) => c.type === "arg"));
  }
});

test("MCP stdio accepts only interactive form replies and produces a plannable strict run", { skip: process.platform !== "linux", timeout: 60000 }, async (t) => {
  const az = await stubAzForFixture(completeFixture());
  const queries = join(az.dir, "queries.json");
  const subs = readJson(join(ENGINE, "catalog/consent.json")).checks.find((c) => c.id === "CONSENT-SUBS");
  writeJson(queries, { ...readJson(queries), [subs.query]: [{ rows: az.accounts.map((a) => ({ subscriptionId: a.id, displayName: a.name })) }] });
  const cwd = tmp("waf-forms-");
  const env = isolatedEnv({ PATH: az.dir });
  const child = spawn(process.execPath, [join(ENGINE, "scripts/claude-consent.mjs"), cwd], { cwd, env, stdio: ["pipe", "pipe", "inherit"] });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = (data) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  const receive = async () => JSON.parse((await lines.next()).value);
  send({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: { elicitation: { form: {} } } } });
  assert.ok((await receive()).result.capabilities.tools);
  const request = (id, args) => send({ id, method: "tools/call", params: { name: "request_consent", arguments: args } });
  request(2, { answer: "yes" });
  assert.ok((await receive()).result.isError);
  request(3, {});
  const cancelled = await receive();
  send({ id: cancelled.id, result: { action: "decline" } });
  assert.match((await receive()).result.content[0].text, /declined.*escopo/);
  for (const [id, reason, response] of [
    [10, "cancelled", { result: { action: "cancel" } }],
    [11, "form-error", { error: { code: -32603, message: "PRIVATE" } }],
    [12, "invalid-form", { result: { action: "accept", content: {} } }],
    [13, "client-cancelled", { method: "notifications/cancelled", params: { requestId: 13 } }],
  ]) {
    request(id, {});
    const prompt = await receive();
    send(response.method ? response : { id: prompt.id, ...response });
    const { result } = await receive();
    assert.ok(result.isError);
    assert.ok(result.content[0].text.includes(`(${reason}). Etapa de escopo`));
    assert.doesNotMatch(result.content[0].text, /PRIVATE/);
  }
  assert.equal(az.log().length, 0);
  request(14, {});
  for (const content of [{ runId: "R1", filter: "sub-", stage: "nonprod" }, { expected: "2" }, { answer: "R1" }]) {
    const prompt = await receive();
    send({ id: prompt.id, result: { action: "accept", content } });
  }
  const denied = await receive();
  assert.ok(denied.result.isError);
  assert.match(denied.result.content[0].text, /groups-not-seen.*permissões.*leitura/);
  assert.ok(!existsSync(join(cwd, "waf-review", "r1", "consent.json")));
  request(4, {});
  for (const content of [{ runId: "R1", filter: "sub-", stage: "nonprod" }, { expected: "2" }, { answer: "Sim, conferi pessoalmente" }, { answer: PHRASES.unverifiable }, { answer: "yes" }]) {
    const req = await receive();
    assert.equal(req.method, "elicitation/create", JSON.stringify(req));
    if (content.expected) assert.match(req.params.message, /Execução r1/);
    if (content.answer === "Sim, conferi pessoalmente") {
      assert.match(req.params.requestedSchema.properties.answer.title, /permissões herdadas/);
      const choice = req.params.requestedSchema.properties.answer;
      assert.deepEqual(choice.enum, ["Não, interromper", "Sim, conferi pessoalmente"]);
      assert.ok(!("default" in choice));
      assert.doesNotMatch(req.params.message, /Type exactly/);
    }
    send({ id: req.id, result: { action: "accept", content } });
  }
  const result = await receive();
  assert.equal(result.id, 4);
  assert.ok(!result.result.isError, result.result.content[0].text);
  assert.deepEqual(JSON.parse(result.result.content[0].text), { runId: "r1", stage: "nonprod", count: 2, otherTenants: 0, redact: "strict" });
  const plan = run(["plan", "--run-id", "R1"], { env, cwd });
  assert.equal(plan.code, 0, plan.out);
});
