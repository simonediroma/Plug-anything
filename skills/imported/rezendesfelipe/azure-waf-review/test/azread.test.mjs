// The closed `az` argument list, the child environment, the URL allowlist and the production transport
// (tasks 1.4, 1.5, 1.8; spec "Query allowlist", "Platforms"). `az` is never run: a stub executable stands in for it.
import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { AZ_READ_VECTORS, ALLOWED_ENV, azArgs, childEnv, isAllowedAzVector, isAllowedGraphUrl, isAllowedMonitorUrl, isAllowedUrl } from "../scripts/lib/azread.mjs";
import { classifyAzPath, runBaseProblem } from "../scripts/lib/platform.mjs";
import { classifyAzError, createAzTransport } from "../scripts/lib/transport.mjs";
import { tmp } from "./helpers.mjs";

const providerKeyName = ["ANTHROPIC", "API", "KEY"].join("_"); // assembled at run time: no credential-shaped literal in the repository
const GUID = "00000000-0000-0000-0000-000000000001";

test("the closed list holds exactly the documented vectors", () => {
  assert.deepEqual(AZ_READ_VECTORS.map((v) => v.join(" ")).sort(), [
    "az --version",
    "az account list --all",
    "az account list --all --output json",
    "az account show",
    "az account show --output json",
    "az ad signed-in-user show --query id --output tsv",
    "az ad sp show --id {guid} --query id --output tsv",
  ].sort());
});

test("a vector outside the list is refused, whatever its verb", () => {
  for (const v of [
    ["az", "account", "get-access-token"], ["az", "keyvault", "secret", "show", "--name", "x"], ["az", "webapp", "config", "appsettings", "list"],
    ["az", "functionapp", "config", "appsettings", "list"], ["az", "storage", "account", "keys", "list"], ["az", "acr", "credential", "show"],
    ["az", "account", "list"], ["az", "account", "list", "--all", "--debug"], ["az", "account", "show", "--verbose"], ["az", "account", "show", "extra"],
    ["az", "Account", "show"], ["az", "account", "show;", "id"], ["az"], [], ["az", "ad", "sp", "show", "--id", "not-a-guid", "--query", "id", "--output", "tsv"],
    ["az", "ad", "sp", "show", "--id", `${GUID}; x`, "--query", "id", "--output", "tsv"], ["/usr/bin/az", "account", "show"],
  ]) assert.equal(isAllowedAzVector(v), false, v.join(" "));
  for (const v of AZ_READ_VECTORS.filter((x) => !x.includes("{guid}"))) assert.equal(isAllowedAzVector(v), true);
  assert.equal(isAllowedAzVector(["az", "ad", "sp", "show", "--id", GUID, "--query", "id", "--output", "tsv"]), true);
});

test("azArgs adds --only-show-errors and refuses an unlisted vector", () => {
  assert.deepEqual(azArgs(["az", "account", "show"]), ["account", "show", "--only-show-errors"]);
  assert.throws(() => azArgs(["az", "account", "get-access-token"]), /closed list/);
});

test("child environment is exactly the allowlist", () => {
  const parent = { PATH: "/bin", HOME: "/h", AZURE_CONFIG_DIR: "/c", LANG: "C", LC_ALL: "C", TERM: "xterm", TMPDIR: "/t", ANTHROPIC_API_KEY: "x", OPENAI_API_KEY: "y", AWS_SECRET_ACCESS_KEY: "z", GITHUB_TOKEN: "t", ARM_CLIENT_SECRET: "s", AZURE_CLIENT_SECRET: "s2", HTTPS_PROXY: "http://p", SSL_CERT_FILE: "/c.pem" };
  const env = childEnv(parent);
  for (const k of Object.keys(env)) assert.ok(ALLOWED_ENV.includes(k) || k === "AZURE_CORE_COLLECT_TELEMETRY", `unexpected ${k}`);
  assert.equal(env.AZURE_CORE_COLLECT_TELEMETRY, "false");
  assert.equal(env.HTTPS_PROXY, "http://p");
  assert.equal(env.SSL_CERT_FILE, "/c.pem");
  for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AWS_SECRET_ACCESS_KEY", "GITHUB_TOKEN", "ARM_CLIENT_SECRET", "AZURE_CLIENT_SECRET"]) assert.ok(!(k in env), k);
  assert.ok(!("HTTP_PROXY" in childEnv({ PATH: "/bin" })), "proxy variables only when already set");
});

test("URL allowlist: management.azure.com over https, nothing else", () => {
  const ok = "https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01";
  assert.equal(isAllowedUrl(ok, "POST"), true);
  assert.equal(isAllowedUrl("https://management.azure.com/subscriptions/x/providers/Microsoft.Authorization/locks?api-version=2016-09-01", "GET"), true);
  assert.equal(isAllowedUrl("https://management.azure.com/subscriptions/x/providers/Microsoft.Authorization/locks?api-version=2016-09-01", "POST"), false);
  assert.equal(isAllowedUrl("https://management.azure.com/subscriptions/x/resourceGroups/g?api-version=2021-04-01", "DELETE"), false);
  for (const u of ["http://management.azure.com/x?api-version=1", "https://management.azure.com.evil.test/x?api-version=1", "https://management.azure.com@evil.test/x?api-version=1", "https://evil.test/https://management.azure.com/x", "file:///etc/passwd", "management.azure.com/x"])
    assert.equal(isAllowedUrl(u, "GET"), false, u);
});

test("error class from stderr and exit state, never the body", () => {
  assert.deepEqual(classifyAzError("InvalidQuery secret-name"), { class: "invalid-query", status: 400 });
  assert.deepEqual(classifyAzError("ERROR: Too Many Requests (429)", {}), { class: "throttled", status: 429 });
  assert.deepEqual(classifyAzError("(AuthorizationFailed) The client does not have authorization 403", {}), { class: "no-permission", status: 403 });
  assert.deepEqual(classifyAzError("Please run 'az login' to setup account.", {}), { class: "not-logged-in", status: 401 });
  assert.deepEqual(classifyAzError("Bad Gateway 502", {}), { class: "http", status: 502 });
  assert.deepEqual(classifyAzError("", { timedOut: true }), { class: "timeout", status: null });
  assert.deepEqual(classifyAzError("something /subscriptions/x/resourceGroups/secret-name broke", {}), { class: "error", status: null });
});

test("platform: az path rules inside WSL and on Windows", () => {
  const wsl = { wsl: true, platform: "linux" };
  assert.equal(classifyAzPath("/usr/bin/az", wsl).ok, true);
  for (const p of ["/mnt/c/Program Files/Microsoft SDKs/Azure/CLI2/wbin/az.cmd", "/mnt/c/x/az.exe", "/usr/bin/az.cmd", "/opt/az.EXE"]) assert.equal(classifyAzPath(p, wsl).ok, false, p);
  assert.equal(classifyAzPath("/mnt/c/x/az.cmd", { wsl: false, platform: "linux" }).ok, false, "a .cmd is not a Linux launcher");
});

test("native Windows refuses every production launcher before starting a process", () => {
  for (const azPath of ["az", "az.exe", "az.bat", "C:\\Program Files\\Azure CLI\\az.cmd"]) {
    const platform = "win32";
    const result = classifyAzPath(azPath, { platform });
    assert.equal(result.ok, false, azPath);
    assert.match(result.reason, /WSL Ubuntu/);
    assert.throws(() => createAzTransport({ azPath, platform }), /native Windows/);
  }
});

test("WSL uses a Linux launcher without a shell and refuses Windows launchers", async () => {
  const options = { platform: "linux", wsl: true };
  for (const azPath of ["/mnt/c/az", "/opt/az.CMD", "/opt/az.exe", "/opt/az.bat"])
    assert.throws(() => createAzTransport({ ...options, azPath }), /Windows executable/);
  const calls = [];
  const transport = createAzTransport({ ...options, azPath: "/opt/azure cli/az", spawnFile(file, args, opts, done) {
    calls.push({ file, args, shell: opts.shell });
    done(null, '{"data":[]}', "");
  } });
  await transport.resourceGraph({ query: "resources | project id" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, "/opt/azure cli/az");
  assert.equal(calls[0].shell, false);
  assert.equal(calls[0].args[4], "https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01");
});

test("platform: waf-review/ under /mnt or a synced folder needs an acknowledgment", () => {
  assert.match(runBaseProblem("/mnt/c/Users/x/work/waf-review", { platform: "linux" }) ?? "", /mnt/);
  assert.match(runBaseProblem("/home/x/OneDrive/work/waf-review", { platform: "linux" }) ?? "", /OneDrive/);
  assert.match(runBaseProblem("C:\\Users\\x\\OneDrive - Contoso\\work\\waf-review", { platform: "win32" }) ?? "", /OneDrive/);
  assert.equal(runBaseProblem("/home/x/work/waf-review", { platform: "linux" }), null);
  assert.equal(runBaseProblem("C:\\Users\\x\\work\\waf-review", { platform: "win32" }), null);
});

// ---- the production transport against a stub executable (POSIX only: native Windows production is unsupported) ----
const posix = process.platform !== "win32";
function stub(script) {
  const dir = tmp("waf-az-");
  const f = join(dir, "az");
  writeFileSync(f, `#!${process.execPath}\n${script}\n`);
  chmodSync(f, 0o755);
  return { azPath: f, log: join(dir, "log.json"), dir };
}

test("transport: Resource Graph goes through az rest with constant arguments and a body file", { skip: !posix && "the stub is a POSIX executable" }, async () => {
  const dir = tmp("waf-az-");
  const logPath = join(dir, "log.json");
  const s = stub(`const fs=require("fs");const a=process.argv.slice(2);const body=a.find(x=>x.startsWith("@"));
fs.writeFileSync(${JSON.stringify(logPath)},JSON.stringify({a,env:Object.keys(process.env).sort(),body:JSON.parse(fs.readFileSync(body.slice(1),"utf8"))}));
process.stdout.write(JSON.stringify({data:[{id:"x"}],count:1,totalRecords:1,resultTruncated:"false"}));`);
  s.log = logPath;
  const t = createAzTransport({ azPath: s.azPath, parentEnv: { PATH: process.env.PATH, HOME: "/h", [providerKeyName]: "x", AZURE_CONFIG_DIR: "/c" }, timeoutSec: 20 });
  const r = await t.resourceGraph({ query: "resources | project id", subscriptions: [GUID], options: { $top: 1000 } }, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.data[0].id, "x");
  const log = JSON.parse(readFileSync(s.log, "utf8"));
  assert.deepEqual(log.a.slice(0, 6), ["rest", "--method", "post", "--url", "https://management.azure.com/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01", "--body"]);
  assert.ok(log.a[6].startsWith("@") && log.a.at(-1) === "--only-show-errors" && log.a.length === 8, log.a.join(" "));
  assert.ok(!log.a.includes("--debug") && !log.a.includes("--verbose"));
  assert.equal(log.body.query, "resources | project id");
  assert.ok(!log.env.includes(providerKeyName));
  assert.ok(log.env.includes("AZURE_CORE_COLLECT_TELEMETRY"));
});

test("transport: a failing az becomes a status and a class, with no output kept", { skip: !posix && "see above" }, async () => {
  const s = stub(`process.stderr.write("ERROR: Too Many Requests (429) for /subscriptions/leak-me");process.exit(1);`);
  const t = createAzTransport({ azPath: s.azPath, parentEnv: { PATH: process.env.PATH }, timeoutSec: 20 });
  const r = await t.resourceGraph({ query: "resources | project id", subscriptions: [GUID], options: {} }, {});
  assert.equal(r.status, 429);
  assert.equal(r.errorClass, "throttled");
  assert.ok(!JSON.stringify(r).includes("leak-me"));
  const bad = await t.azRead(["az", "account", "get-access-token"]).catch((e) => e);
  assert.ok(bad instanceof Error && /closed list/.test(bad.message));
  await assert.rejects(() => t.restGet("https://example.invalid/x?api-version=1", {}), /allowlist|host/i);
});

test("N-5: only the canonical form of https://management.azure.com/ is accepted (no dot segments, no empty segments, no explicit port, no mixed case)", () => {
  const ok = "https://management.azure.com/subscriptions/00000000-0000-0000-0000-000000000001/providers/Microsoft.Authorization/locks?api-version=2016-09-01";
  assert.equal(isAllowedUrl(ok, "GET"), true);
  for (const u of [
    "https://management.azure.com/subscriptions/../x?api-version=1", "https://management.azure.com/subscriptions/./x?api-version=1", "https://management.azure.com//subscriptions/x?api-version=1", "https://management.azure.com/subscriptions//x?api-version=1",
    "https://management.azure.com:443/subscriptions/x?api-version=1", "https://management.azure.com:8443/subscriptions/x?api-version=1", "HTTPS://management.azure.com/subscriptions/x?api-version=1", "https://Management.Azure.Com/subscriptions/x?api-version=1", "https://MANAGEMENT.AZURE.COM/subscriptions/x?api-version=1",
    "https://management.azure.com./subscriptions/x?api-version=1", "https://management.azure.com", "https://management.azure.com/subscriptions/x/..?api-version=1", "https://management.azure.com/subscriptions/x?api-version=1&&",
  ]) assert.equal(isAllowedUrl(u, "GET"), false, u);
});

test("Monitor metrics URL allowlist: only management.azure.com/.../microsoft.insights/metrics with a 90-day UTC window and P1D and allowlisted metrics", () => {
  const ok = `https://management.azure.com/subscriptions/${GUID}/resourceGroups/rg/providers/Microsoft.Compute/virtualMachines/vm1/providers/microsoft.insights/metrics?api-version=2023-10-01&timespan=2026-01-01T00:00:00.000Z/2026-04-01T00:00:00.000Z&interval=P1D&metricnames=Percentage+CPU&aggregation=Average,Maximum`;
  assert.equal(isAllowedMonitorUrl(ok), true);
  for (const bad of [
    ok.replace("Percentage+CPU", "SecretMetric"),
    ok.replace("2026-04-01", "2026-04-02"),
    ok.replace("interval=P1D", "interval=PT1D"),
    ok.replace(/timespan=[^&]+/, "timespan=P90D"),
    ok.replace("P1D", "PT5M"),
    ok.replace("Average,Maximum", "Total"),
    `https://management.azure.com/subscriptions/${GUID}/resourceGroups/rg/providers/Microsoft.Compute/virtualMachines/vm1?api-version=2023-10-01&timespan=2026-01-01T00:00:00.000Z/2026-04-01T00:00:00.000Z&interval=P1D&metricnames=Percentage+CPU&aggregation=Average,Maximum`,
    ok.replace("management.azure.com", "evil.test"),
  ]) assert.equal(isAllowedMonitorUrl(bad), false, bad);
});

test("Graph URL allowlist: only GET https://graph.microsoft.com/v1.0/users/{guid} or /memberOf/$count", () => {
  assert.equal(isAllowedGraphUrl(`https://graph.microsoft.com/v1.0/users/${GUID}?$select=id,signInActivity`, "GET"), true);
  assert.equal(isAllowedGraphUrl(`https://graph.microsoft.com/v1.0/users/${GUID}/memberOf/$count`, "GET"), true);
  assert.equal(isAllowedGraphUrl(`https://graph.microsoft.com/v1.0/users/${GUID}`, "POST"), false);
  for (const bad of [
    `http://graph.microsoft.com/v1.0/users/${GUID}`,
    `https://graph.microsoft.com.evil.test/v1.0/users/${GUID}`,
    `https://graph.microsoft.com/v1.0/users/../groups`,
    `https://graph.microsoft.com/v1.0/applications/${GUID}`,
    `https://graph.microsoft.com/v1.0/users/not-a-guid`,
    `https://graph.microsoft.com/v1.0/users/${GUID}@evil.test`,
  ]) assert.equal(isAllowedGraphUrl(bad, "GET"), false, bad);
});
