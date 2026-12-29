// Only the main session may request this local export. Never serialize the named
// topology or include any tenant text in diagnostics.
import { buildDiagram, untouched } from "../../../architecture-diagram/scripts/lib/build.mjs";
import { checkDiagram } from "../../../architecture-diagram/scripts/lib/check.mjs";
import { validateTopology } from "../../../architecture-diagram/scripts/lib/topology.mjs";
import { scanString } from "./secrets.mjs";
import { MAX_LABEL, shortenGuids } from "./topology.mjs";

export { untouched };

export function nameNodes(topology, aliases) {
  const names = new Map();
  for (const [kind, prefix] of [["resource", "res-"], ["resourceGroup", "rg-"]]) {
    for (const [raw, key] of Object.entries(aliases[kind] ?? {})) {
      if (typeof key !== "string" || !key.startsWith(prefix) || names.has(key)) throw new Error("Invalid alias map");
      const label = shortenGuids(raw.split("/").at(-1), true);
      if (!/^[a-z0-9._()…-]+$/i.test(label) || label === "…" || scanString(label).length) continue;
      names.set(key, label.length > MAX_LABEL ? label.slice(0, MAX_LABEL - 1) + "…" : label);
    }
  }
  let count = 0;
  for (const node of topology.nodes) {
    const group = node.kind === "resourceGroup";
    if (!group && !node.id.startsWith("res:")) continue;
    const key = group ? node.label : node.attributes?.armId?.split("/").at(-1);
    const label = group ? names.get(key) : names.get(node.label) ?? names.get(key);
    if (label) { node.label = label; count++; }
  }
  return count;
}

export function internalDiagram(topology, aliases, lang) {
  const count = nameNodes(topology, aliases);
  if (!count) throw new Error("No matching resource names");
  topology.source.redact = "default";
  topology.title = (lang === "pt-BR" ? "Uso interno | " : "Internal use | ") + topology.title;
  if (validateTopology(topology).length) throw new Error("Invalid internal topology");
  const { xml } = buildDiagram(topology, { lang, severity: false, armIds: false });
  if (checkDiagram(xml).length) throw new Error("Invalid internal diagram");
  return { xml, count };
}
