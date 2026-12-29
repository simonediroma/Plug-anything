# Topology format

The topology is **data produced by code** (for Azure, `waf.mjs topology`). The model may set `title`, choose `levels` and write short labels. It never writes coordinates: the layout is computed here, and any field that could carry geometry is refused as an unknown field. `diagram.mjs build` validates the whole file first; an invalid edge, a missing parent, a duplicate id or a cycle exits 1 and names the node or the edge.

## Shape

```json
{
  "schemaVersion": 1,
  "title": "Contoso Exemplo",
  "nodes": [
    { "id": "tenant", "kind": "tenant", "label": "Tenant", "parent": null },
    { "id": "sub-a", "kind": "subscription", "label": "sub-prod", "parent": "mg", "badges": [{ "kind": "severity", "severity": "High", "count": 2 }], "attributes": { "resources": "6" } },
    { "id": "st-1", "kind": "microsoft.storage/storageaccounts", "label": "stexample01", "parent": "rg-1", "attributes": { "armId": "/subscriptions/<id>/..." } }
  ],
  "edges": [{ "from": "vnet-hub", "to": "vnet-np", "kind": "peering", "label": "peering" }],
  "levels": [
    { "id": "L0", "title": "Landscape", "type": "tree", "kinds": ["tenant", "managementGroup", "subscription"] },
    { "id": "L1", "title": "Subscription", "type": "containers", "per": "subscription", "groupKind": "resourceGroup", "maxPages": 12 },
    { "id": "L2", "title": "Network", "type": "containers", "kinds": ["microsoft.network/virtualnetworks"], "groupKind": "subscription" }
  ],
  "notCovered": ["Resources that passed every check are not in the data."]
}
```

- **nodes**: `id` (unique, one line), `kind`, `label` (cut at 60 characters in the drawing), `parent` (a node id or `null`), optional `badges` and `attributes`. `badges`: `{kind: "severity", severity: Critical|High|Medium|Low|Info, count}` or `{kind: "info", text}` (at most 30 characters). Severity badges are drawn only when the severity source is valid (see SKILL.md); info badges are always drawn. `attributes`: short one-line texts; `armId` is written to a tooltip only with `--arm-ids`.
- **edges**: `from`, `to` (existing node ids), `kind`, optional `label`. They are drawn on a page only when both ends are drawn there. Hierarchy is the `parent` field, not an edge.
- **levels**: `L0` to `L3`, each once. `type: "tree"` draws the listed `kinds` as a hierarchy (rows by depth, children in a grid). `type: "containers"` draws leaves inside group containers: `groupKind` names the ancestor kind that groups them (a resource group, a subscription), `groupAttr` groups by an attribute value instead (L3, for example a workload name), `per` makes one page per node of that kind (the 12 largest plus one aggregate page), `kinds` limits the leaves.
- **notCovered**: plain sentences about what the data does not show. They become the last page, "Limits", and are never dropped.

## Caps and what happens beyond them

A page has at most 80 nodes and 120 edges. Groups and resources are chosen by findings first, then size, then label; the rest becomes a "+N more" node that carries the count (`omitted` attribute), and the full list stays in the topology file. Labels longer than 60 characters are cut with an ellipsis.

## Kinds and icons

A kind is compared in lower case. Azure resource types (`microsoft.storage/storageaccounts`) and the structural kinds `subscription` and `resourcegroup` have a built-in stencil when the closed icon map has one; any other kind is a labeled rounded box. See `design-system.md`.
