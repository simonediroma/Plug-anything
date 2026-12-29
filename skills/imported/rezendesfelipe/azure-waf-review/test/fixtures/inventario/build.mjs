// The synthetic inventory answers (OpenSpec change add-waf-inventory-collection) laid over the "Contoso Exemplo" tenant: arg/IV-*.json.
// Invented data only (zeros plus a counter, no credential-shaped literal). `node build.mjs` rewrites the files next to this script; a test
// rebuilds them in memory and compares bytes. The answers are what Resource Graph looks like by the documentation, not captured from a service.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const Z = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
export const S1 = Z(1);
export const S2 = Z(2);
export const S3 = Z(3); // exists, the identity cannot read it
const arm = (s, rg, type, name) => `/subscriptions/${s}/resourceGroups/${rg}/providers/${type}/${name}`;
const N = "Microsoft.Network";
const vnet = (s, rg, n) => arm(s, rg, `${N}/virtualNetworks`, n);
const snet = (s, rg, v, n) => `${vnet(s, rg, v)}/subnets/${n}`;
const base = (id) => { const m = /^\/subscriptions\/([^/]+)\/resourceGroups\/([^/]+)\//.exec(id); return { id, subscriptionId: m[1], resourceGroup: m[2] }; };

const HUB = vnet(S1, "rg-hub", "vnet-hub");
const SP1 = vnet(S1, "rg-spoke1", "vnet-spoke1");
const SP2 = vnet(S2, "rg-spoke2", "vnet-spoke2");
const NSG = arm(S1, "rg-hub", `${N}/networkSecurityGroups`, "nsg-hub");
const FW = arm(S1, "rg-hub", `${N}/azureFirewalls`, "azfw-hub");
const VGW = arm(S1, "rg-hub", `${N}/virtualNetworkGateways`, "vgw-hub");
const ZONE = arm(S1, "rg-hub", `${N}/privateDnsZones`, "privatelink.database.windows.net");
const PE = arm(S1, "rg-data", `${N}/privateEndpoints`, "pe-sql");
const SQL = arm(S1, "rg-data", "Microsoft.Sql/servers", "sql-contoso");
const SN = { fw: snet(S1, "rg-hub", "vnet-hub", "AzureFirewallSubnet"), gw: snet(S1, "rg-hub", "vnet-hub", "GatewaySubnet"), pe: snet(S1, "rg-hub", "vnet-hub", "snet-pe"), app: snet(S1, "rg-spoke1", "vnet-spoke1", "snet-app"), np: snet(S2, "rg-spoke2", "vnet-spoke2", "snet-np") };
const nicS1 = (i) => arm(S1, "rg-app", `${N}/networkInterfaces`, `nic-app-${String(i).padStart(2, "0")}`);
const nicS2 = (i) => arm(S2, "rg-np", `${N}/networkInterfaces`, `nic-np-${String(i).padStart(3, "0")}`);

const name = (id) => id.split("/").at(-1);
const row = (id, rtype) => ({ ...base(id), name: name(id), rtype });
const counts = [
  [S1, "rg-hub", "microsoft.network/virtualnetworks", 1], [S1, "rg-hub", "microsoft.network/networksecuritygroups", 1], [S1, "rg-hub", "microsoft.network/azurefirewalls", 1],
  [S1, "rg-hub", "microsoft.network/virtualnetworkgateways", 1], [S1, "rg-hub", "microsoft.network/privatednszones", 1],
  [S1, "rg-spoke1", "microsoft.network/virtualnetworks", 1], [S1, "rg-data", "microsoft.network/privateendpoints", 1], [S1, "rg-data", "microsoft.sql/servers", 1],
  [S1, "rg-app", "microsoft.compute/virtualmachines", 6], [S1, "rg-app", "microsoft.network/networkinterfaces", 6], [S1, "rg-app", "microsoft.compute/disks", 6],
  [S2, "rg-spoke2", "microsoft.network/virtualnetworks", 1],
  [S2, "rg-np", "microsoft.compute/virtualmachines", 100], [S2, "rg-np", "microsoft.network/networkinterfaces", 100], [S2, "rg-np", "microsoft.compute/disks", 90],
];
const cnt1 = [...counts].sort((a, b) => b[3] - a[3]).map(([s, rg, type, n]) => ({ subscriptionId: s, resourceGroup: rg, type, n }));
const tot = new Map();
for (const [s, , type, n] of counts) tot.set(`${s}|${type}`, (tot.get(`${s}|${type}`) ?? 0) + n);
const cnt2 = [...tot].map(([k, n]) => ({ subscriptionId: k.split("|")[0], type: k.split("|")[1], n }));
const nics1 = Array.from({ length: 6 }, (_, i) => ({ ...base(nicS1(i + 1)), rtype: "microsoft.network/networkinterfaces", subnetId: SN.app, vmId: arm(S1, "rg-app", "Microsoft.Compute/virtualMachines", `vm-app-0${i + 1}`) }));
const nics2 = Array.from({ length: 100 }, (_, i) => ({ ...base(nicS2(i + 1)), rtype: "microsoft.network/networkinterfaces", subnetId: SN.np, vmId: "" }));

const answers = {
  "IV-CNT-001": cnt1,
  "IV-CNT-002": cnt2,
  "IV-NET-001": [HUB, SP1, SP2, NSG, FW, VGW, ZONE, PE].map((id) => row(id, id.split("/providers/")[1].split("/").slice(0, 2).join("/").toLowerCase())),
  "IV-NET-002": [[HUB, SN.fw, ""], [HUB, SN.gw, ""], [HUB, SN.pe, NSG], [SP1, SN.app, ""], [SP2, SN.np, ""]].map(([v, s, nsgId]) => ({ ...base(v), subnetId: s, nsgId })),
  "IV-NET-003": [[HUB, SP1, "Connected"], [SP1, HUB, "Connected"], [HUB, SP2, "Connected"], [SP2, HUB, "Connected"], [SP1, vnet(S3, "rg-ext", "vnet-ext"), "Connected"]].map(([v, r, st]) => ({ ...base(v), remoteVnetId: r, peeringState: st })),
  "IV-NET-004": [{ ...base(PE), subnetId: SN.pe }],
  "IV-NET-005": [{ ...base(PE), targetId: SQL }],
  "IV-NET-006": [{ ...base(FW), rtype: "microsoft.network/azurefirewalls", subnetId: SN.fw, vmId: "" }, { ...base(VGW), rtype: "microsoft.network/virtualnetworkgateways", subnetId: SN.gw, vmId: "" }, ...nics1, ...nics2],
  "IV-NET-007": [{ ...base(`${ZONE}/virtualNetworkLinks/link-hub`), vnetId: HUB }],
};

export function files() {
  const out = {};
  for (const [id, rows] of Object.entries(answers)) out[`arg/${id}.json`] = `${JSON.stringify({ note: "Synthetic Resource Graph answer of the inventory query.", violations: { pages: [{ rows }] } }, null, 2)}\n`;
  return out;
}

const isMain = (() => { const a = process.argv[1]; if (!a) return false; try { return realpathSync(a) === realpathSync(fileURLToPath(import.meta.url)); } catch { return true; } })();
if (isMain) {
  const dir = dirname(fileURLToPath(import.meta.url));
  for (const [rel, text] of Object.entries(files())) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); }
}
