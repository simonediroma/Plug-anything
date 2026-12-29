// Layout for Azure inventory. Keep all geometry and styling out of tenant data.
import { FAMILIES, PAPER } from "./theme.mjs";

const typeNames = new Map(Object.entries({
  virtualmachines: "VM", disks: "Disk", snapshots: "Snapshot", managedclusters: "AKS",
  virtualnetworks: "VNet", networksecuritygroups: "NSG", azurefirewalls: "Azure Firewall",
  publicipaddresses: "Public IP", networkinterfaces: "NIC", loadbalancers: "Load Balancer",
  privateendpoints: "Private Endpoint", subnets: "Subnet", storageaccounts: "Storage",
  servers: "SQL Server", databases: "SQL Database", workspaces: "Log Analytics",
  autoscalesettings: "Autoscale", serverfarms: "App Service Plan", sites: "App Service",
  factories: "Data Factory", registries: "Container Registry", replicationprotecteditems: "ASR",
  schedules: "Schedule", virtualnetworkgateways: "VNet Gateway", privatednszones: "Private DNS",
}));
function service(n) {
  const kind = n.kind.toLowerCase();
  if (kind === "microsoft.keyvault/vaults") return "Key Vault";
  if (kind === "microsoft.recoveryservices/vaults") return "Recovery Services";
  const name = kind.split("/").at(-1);
  return typeNames.get(name) ?? name;
}
function family(n) {
  const k = n.kind.toLowerCase();
  if (/keyvault|security|firewall|authorization/.test(k)) return "security";
  if (/^microsoft\.network\//.test(k)) return "network";
  if (/storage|sql|database|datafactory|disks|snapshots|cosmos|postgres/.test(k)) return "data";
  if (/compute|container|web\//.test(k)) return "compute";
  if (/insights|recovery|operational|automation|devtestlab/.test(k)) return "operations";
  return "other";
}
const font = (size, bold = false) => `html=1;whiteSpace=wrap;align=left;verticalAlign=middle;fontFamily=${PAPER.fontBody};fontSize=${size};fontColor=${PAPER.text};${bold ? "fontStyle=1;" : ""}`;
const lane = (stroke, fill) => `swimlane;startSize=40;spacingLeft=12;fillColor=#ffffff;swimlaneFillColor=${fill};strokeColor=${stroke};${font(15, true)}`;
const tile = ([fill, stroke]) => `rounded=1;arcSize=10;fillColor=${fill};strokeColor=${stroke};spacingLeft=12;${font(14, true)}`;
const text = (size, bold) => `text;strokeColor=none;fillColor=none;${font(size, bold)}`;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function summary(items, field) {
  const counts = new Map();
  for (const item of items) {
    const key = field(item);
    const weight = item.attributes?.aggregate === "true" ? Number(item.attributes.count) : 1;
    counts.set(key, (counts.get(key) ?? 0) + (Number.isSafeInteger(weight) && weight > 0 ? weight : 1));
  }
  return [...counts].sort(([a, x], [b, y]) => y - x || compare(a, b));
}

export function architectureLayout(ctx, page, { cut, nodeCell, edgeCells, moreCell }) {
  const pt = ctx.opts.lang === "pt-BR";
  const tr = (p, e) => pt ? p : e;
  let sequence = 0;
  const add = (parent, x, y, w, h, label, style) => page.add({
    id: `a-${++sequence}`, parent, x, y, w, h, label: cut(label), style,
  });
  const node = (n, parent, x, y, w, h, style) => {
    const c = nodeCell(ctx, page, n, { parent, x, y, w, h });
    c.style = style;
    return c;
  };
  function heading(title, caption) {
    page.architecture = true;
    add("1", 20, 10, 1580, 40, title, text(23, true));
    add("1", 20, 50, 880, 30, caption, text(14));
    const source = ctx.t.source;
    const notice = source.fixtures ? tr("Ambiente simulado", "Synthetic environment") :
      source.redact === "strict" ? tr("Nomes protegidos", "Redacted names") : tr("Uso interno", "Internal use");
    add("1", 930, 50, 670, 30, notice + "   /   " + cut(ctx.t.title, 36), text(13, true));
  }
  function legend(y) {
    Object.values(FAMILIES).forEach((colors, i) => {
      add("1", 20 + i * 270, y, 250, 40, colors[pt ? 2 : 3], tile(colors));
    });
    if (ctx.badgesDrawn) add("1", 20, y + 50, 1100, 30, ctx.tx.severity, text(13));
  }

  function overview(subs) {
    const mg = ctx.t.nodes.find((n) => n.kind === "managementGroup");
    heading(tr("Azure   |   Visão geral da arquitetura", "Azure   |   Architecture overview"),
      tr("Linhas indicam escopo administrativo, sem inferir tráfego.", "Lines show administrative scope, not inferred traffic."));
    const sidebar = add("1", 20, 100, 330, 100, cut(mg?.label ?? tr("Assinaturas", "Subscriptions"), 32), lane(PAPER.border, PAPER.surface2));
    const body = add("1", 440, 100, 1160, 100, tr("Azure   |   Grupos de recursos por assinatura", "Azure   |   Resource groups by subscription"), lane(PAPER.accent, PAPER.surface));
    let y = 60;
    const links = [];
    for (const sub of subs) {
      const groups = ctx.P.kids.get(sub.id).filter((n) => n.kind === "resourceGroup");
      const unread = sub.badges?.some((b) => b.kind === "info");
      const height = groups.length ? 60 + 120 * Math.ceil(groups.length / 2) : 120;
      const marker = node(sub, sidebar.id, 20, y + Math.floor((height - 80) / 20) * 10, 290, 80, tile(FAMILIES.network));
      const count = sub.attributes?.resources;
      const title = count == null || unread ? sub.label : `${cut(sub.label, 34)}   |   ${ctx.tx.resources(count)}`;
      const band = add(body.id, 20, y, 1120, height, title, lane("#9db8f2", "#ffffff"));
      links.push({ from: sub.id, to: band.id, sourceCell: marker.id, targetCell: band.id, kind: "scope" });
      if (!groups.length) add(band.id, 20, 50, 1060, 50, unread ? tr("Sem acesso de leitura", "No read access") : ctx.tx.empty, text(14));
      groups.forEach((group, i) => {
        const items = ctx.P.kids.get(group.id);
        const colors = FAMILIES[summary(items, family)[0]?.[0] ?? "other"];
        const card = node(group, band.id, 20 + (i % 2) * 550, 60 + Math.floor(i / 2) * 120, 530, 100,
          tile(colors).replace("verticalAlign=middle", "verticalAlign=top;spacingTop=8"));
        const kinds = summary(items, service);
        if (group.attributes?.resources != null) card.label = cut(`${cut(group.label, 32)}    |    ${ctx.tx.resources(group.attributes.resources)}`);
        const named = [];
        for (const [kind, count] of kinds.slice(0, 3)) {
          const part = `${count} × ${cut(kind, 24)}`;
          if ([...named, part].join("  ·  ").length > 48) break;
          named.push(part);
        }
        const names = named.join("  ·  ");
        add(card.id, 10, 30, 510, 30, names + (kinds.length > named.length ? `   +${kinds.length - named.length}` : ""), text(13));
        add(card.id, 10, 60, 510, 30, items.slice(0, 3).map((n) => cut(n.label, 16)).join("   /   "), text(12));
      });
      y += height + 20;
    }
    sidebar.h = body.h = y;
    edgeCells(ctx, page, links, true);
    legend(120 + y);
  }

  function details(groups, parent, x, y, width) {
    // Give a dominant group both columns instead of leaving half the page empty.
    const wide = groups[0].shown.length > 2 * groups.slice(1).reduce((sum, g) => sum + g.shown.length, 0);
    const cols = groups.length === 1 || wide ? 1 : 2;
    const w = cols === 1 ? width : Math.floor((width - 20) / 20) * 10;
    const bottoms = Array(cols).fill(0);
    for (const g of groups) {
      const col = bottoms.indexOf(Math.min(...bottoms));
      const across = cols === 1 && g.shown.length > 1 ? 2 : 1;
      const rowWidth = across === 1 ? w - 40 : (w - 60) / 2;
      const h = 60 + 60 * (Math.ceil(g.shown.length / across) + Number(g.more > 0));
      const args = [parent, x + col * (w + 20), y + bottoms[col], w, h];
      const panel = lane("#9db8f2", PAPER.surface);
      const box = g.node ? node(g.node, ...args, panel) : add(...args, g.label, panel);
      const sorted = [...g.shown].sort((a, b) => compare(service(a), service(b)) || compare(a.label, b.label));
      sorted.forEach((n, i) => {
        const c = node(n, box.id, 20 + (i % across) * (rowWidth + 20), 50 + Math.floor(i / across) * 60, rowWidth, 50, tile(FAMILIES[family(n)]) + "spacingRight=190;");
        add(c.id, rowWidth - 180, 0, 170, 50, cut(service(n), 36), text(12));
        ctx.cellOfNode.set(n.id, c.id);
      });
      if (g.more) moreCell(ctx, page, g.key, g.more, "resources", ctx.tx.more(g.more), { parent: box.id, x: 20, y: 50 + Math.ceil(sorted.length / across) * 60, w: w - 40, h: 50 });
      bottoms[col] += h + 20;
    }
    return { w: width, h: Math.max(...bottoms) };
  }
  return { overview, details, heading, legend };
}
