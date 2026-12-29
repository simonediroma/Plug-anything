// Portuguese check texts are sealed with the catalog. This module also supplies localized labels and report wording.
// Every text is a function of data the engine already derived from sealed files; nothing here reads the tenant.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOG_DIR } from "./catalog.mjs";
import { UsageError } from "./util.mjs";

export const LANGS = ["en", "pt-BR"];
export const checkLang = (value, what = "--lang") => {
  const v = value ?? "en";
  if (!LANGS.includes(v)) throw new UsageError(`${what} is one of ${LANGS.join(", ")} (got ${JSON.stringify(v)})`);
  return v;
};

let cache = null;
/** The Portuguese twins of the catalog texts: { checkId: { title, proves, doesNotProve } }. */
export function ptCatalog() {
  if (!cache) cache = JSON.parse(readFileSync(join(CATALOG_DIR, "pt-BR.json"), "utf8").replace(/^﻿/, "")).checks;
  return cache;
}
/** title, proves and doesNotProve of a check in a language (English from the catalog itself). */
export function checkTexts(check, lang) {
  if (lang === "en") return { title: check.title, proves: check.proves, doesNotProve: check.doesNotProve };
  const t = ptCatalog()[check.id];
  if (!t) throw new Error(`catalog/pt-BR.json has no twin for ${check.id}`);
  return t;
}

export const PILLAR_NAMES = {
  en: { security: "Security", reliability: "Reliability", cost: "Cost Optimization", operations: "Operational Excellence", performance: "Performance Efficiency" },
  "pt-BR": { security: "Segurança", reliability: "Confiabilidade", cost: "Otimização de custos", operations: "Excelência operacional", performance: "Eficiência de desempenho" },
};
export const REASON_NAMES = {
  en: { "no-permission": "no permission", "scope-incomplete": "scope incomplete", "no-api": "no API", timeout: "timeout", truncated: "truncated", error: "error", unanswered: "unanswered", "needs-questionnaire": "waiting for the questionnaire" },
  "pt-BR": { "no-permission": "sem permissão", "scope-incomplete": "escopo incompleto", "no-api": "sem API", timeout: "tempo esgotado", truncated: "truncado", error: "erro", unanswered: "sem resposta", "needs-questionnaire": "aguarda o questionário" },
};

export const TXT = {
  en: {
    finding: ({ id, violations, evaluated, qh, finished, parts, proves, doesNotProve, join, antiJoin, incomplete }) =>
      `Check ${id} found ${violations} offender(s) among ${evaluated} evaluated by the collector (query sha256 ${qh}, finished ${finished}); the first offenders are cited from ${parts}. ${proves} It does not prove: ${doesNotProve}${antiJoin ? " The collector paged both sides of the join separately. The right side still needs an independent count in Azure (M-3)." : join ? " The query joins another table and the size of the join's right side is not documented, so a truncated right side would show false offenders (the right side was not verified, manual test M-3)." : ""}${incomplete ? " The scope was incomplete (a subscription was not readable), so a clean result elsewhere would not count as a pass." : ""}`,
    coverage: {
      planned: (names) => `Planned pillars: ${names}`,
      collected: (names) => `Pillars with collector results: ${names || "none"}`,
      title: (run) => `# Coverage (run ${run})`, mcp: "Azure MCP: not used in this run.", stages: (s) => `Stages skipped before this run: ${s} (recorded at consent).`,
      note: "Checks in the catalog are a sample of each pillar's recommendations, not the framework. No numeric rating is given.",
      head: ["Pillar", "Checks in catalog", "Evaluated from sealed data", "Answered by MCP only", "Answered by questionnaire", "Needs questionnaire", "Not verified", "Not run", "WAF ids with a check"],
      of: (a, b) => `${a} of ${b}`, tail: "A pillar with no findings means no findings in what was evaluated, nothing more.",
      nv: "Not verified items", nvIntro: "Nothing was collected for these checks. A missing result is not a pass.", nvLine: (c, title, why) => `- ${c} (${JSON.stringify(title)}): ${why}`, question: (q) => `  - Question: ${JSON.stringify(q)}`, none: "None.",
    },
    summary: { head: ["Pillar", "Checks", "Evaluated (sealed data)", "Questionnaire", "Waiting", "Not verified (reasons)", "WAF ids with a check"] },
    scopeOut: (c, title, why) => `Not verified: ${c} (${title}): ${why}`,
    decision: (qid, c, q) => `Answer item ${qid} (${c}): ${q}`,
    topo: {
      title: (run) => `Azure tenant review: ${run}`, titleDeps: (run) => `Azure dependencies: ${run}`, titleIam: (run) => `Azure Governance & IAM: ${run}`,
      tenant: "Tenant", mg: "Management group", sub: (tail) => `Subscription …${tail}`, otherSubs: (n) => `Other subscriptions (${n})`, unread: (n) => `Not read (${n})`,
      identity: (kind, tag) => `${kind === "identity:user" ? "User" : kind === "identity:group" ? "Group" : kind === "identity:serviceprincipal" ? "SP" : "Principal"} ${tag}`,
      notRead: "not read", layers: { L0: "Landscape", L1: "Subscription", L2: "Network", iam: "Governance & IAM" }, noRg: "(no group)",
      invNone: "inventory not collected", invZero: "0 resources (inventory collected)", noDetail: (n) => `${n} resources, none drawn`,
      aggType: (n, type) => `${n} resources of type ${type}`, aggGroups: (g, n) => `${g} resource groups (${n} resources)`, aggUnlisted: (n) => `${n} resources in groups not listed`,
      notCovered: {
        offenders: "Only resources that failed at least one check are in the collected data; resources that passed every check, and checks that were not verified, do not appear.",
        inventory: "This run sealed no usable inventory: VNets, subnets, peerings, gateways, firewalls, Private Endpoints and Private DNS zones appear only when one of them failed a check.",
        relations: "Relations between resources (peerings, private endpoints, attachments, traffic) are not collected, so the diagram has no edges.",
        depsRelations: "Only dependency relationships present in collected check lines (such as sourceResourceId, targetResourceUri, targetResourceId, or scope) are drawn; uncollected peerings or traffic are absent.",
        iam: "Only RBAC assignments and Graph user attributes collected by SE-IAM-* checks appear; unflagged role assignments, PIM eligible roles, and Entra ID group memberships are absent.",
        counts: "Counts are of resources with a finding, not of the tenant.",
        invRead: "Inventory sealed (read-only, Resource Graph): resource counts per subscription, resource group and type, and the network resources (VNets, subnets, peerings, firewalls, gateways, Private Endpoints, Private DNS zones and their links, NICs, NSG-to-subnet). Other types appear only as counts.",
        invNot: "Not drawn: NSG rules, routes, traffic, VPN or ExpressRoute connections, Virtual WAN, load balancers, Application Gateways, Private Endpoints with manual approval, tags, and relations between non-network resources.",
        invMissing: "This run has no inventory (collected before it existed, or only with --check): subscriptions without a finding show no resource. Run collect again with the current engine.",
        invFailedAll: "Every inventory query failed: no inventory was drawn (see the queries listed below).",
        invNoEdges: "Relations (peerings, Private Endpoints, NIC and NSG to subnet, DNS links) are drawn only by --mode dependencies.",
        invFolded: (n, mode) => (mode === "dependencies" ? `${n} connected resources did not fit the page budget and were left out (their edges are not drawn).` : `${n} resources were folded into "N resources of type X" nodes to fit the page budget; the counts are real.`),
        invGroups: (g, n) => `${g} resource groups (${n} resources) did not fit the page budget and are one node.`,
        invUnlisted: (n, cap) => `${n} resources sit in groups the inventory did not list (the per-group count stops at ${cap} rows).`,
        invUnconnected: (n) => `${n} resources have no collected relation and are not drawn in this view.`,
        invEdges: (d, n) => `${d} relations drawn; ${n} more were not drawn (an end is outside the read scope, is not a resource this inventory lists, or is over the edge budget).`,
        invCut: (ids, cap) => `Inventory queries cut at ${cap} rows: ${ids}. What is below the cut is absent, not zero.`,
        invFailed: (list) => `Inventory queries without result: ${list}. What they cover is absent from the diagram, not absent from the tenant.`,
        invNoTotals: "The per-subscription totals (IV-CNT-002) are missing: an empty subscription is labeled as not collected, never as zero.",
        truncated: (drawn, omitted) => `Only the ${drawn} resources with the most failing checks are drawn; ${omitted} more are omitted and counted per resource group (attribute omitted).`,
        scope: (n) => `${n} subscription(s) under the scope were not read (scope incomplete): their resources are absent.`,
        notVerified: (n, why) => `${n} check(s) were not verified (${why}); nothing was collected for them.`,
        fixtures: "Data of a fixtures run (the synthetic tenant), not of a real tenant.",
        tags: "L3 (workload by tag) is not available: tag values are pseudonymized and not collected per resource.",
      },
    },
  },
  "pt-BR": {
    finding: ({ id, violations, evaluated, qh, finished, parts, proves, doesNotProve, join, antiJoin, incomplete }) =>
      `A verificação ${id} encontrou ${violations} item(ns) fora do esperado entre ${evaluated} avaliados pelo coletor (consulta sha256 ${qh}, concluída em ${finished}); os primeiros itens estão citados em ${parts}. ${proves} Não prova: ${doesNotProve}${antiJoin ? " O coletor paginou os dois lados da junção separadamente. Ainda falta comparar o lado direito com uma contagem independente no Azure (M-3)." : join ? " A consulta junta outra tabela e o tamanho do lado direito do join não é documentado, então um lado direito truncado mostraria itens falsos (o lado direito não foi verificado, teste manual M-3)." : ""}${incomplete ? " O escopo foi incompleto (uma assinatura não pôde ser lida), então um resultado limpo nas demais não contaria como aprovado." : ""}`,
    coverage: {
      planned: (names) => `Pilares planejados: ${names}`,
      collected: (names) => `Pilares com resultados do coletor: ${names || "nenhum"}`,
      title: (run) => `# Cobertura (execução ${run})`, mcp: "Azure MCP: não usado nesta execução.", stages: (s) => `Etapas puladas antes desta execução: ${s} (registrado no consentimento).`,
      note: "As verificações do catálogo são uma amostra das recomendações de cada pilar, não o framework. Nenhuma nota numérica é atribuída.",
      head: ["Pilar", "Verificações no catálogo", "Avaliadas com dados selados", "Respondidas só pelo MCP", "Respondidas por questionário", "Precisam de questionário", "Não verificadas", "Não executadas", "IDs WAF com verificação"],
      of: (a, b) => `${a} de ${b}`, tail: "Um pilar sem achados significa nenhum achado no que foi avaliado, nada além disso.",
      nv: "Itens não verificados", nvIntro: "Nada foi coletado para estas verificações. A falta de resultado não é uma aprovação.", nvLine: (c, title, why) => `- ${c} (${JSON.stringify(title)}): ${why}`, question: (q) => `  - Pergunta: ${JSON.stringify(q)}`, none: "Nenhum.",
    },
    summary: { head: ["Pilar", "Verificações", "Avaliadas (dados selados)", "Questionário", "Aguardando", "Não verificadas (motivos)", "IDs WAF com verificação"] },
    scopeOut: (c, title, why) => `Não verificado: ${c} (${title}): ${why}`,
    decision: (qid, c, q) => `Responder ao item ${qid} (${c}): ${q}`,
    topo: {
      title: (run) => `Revisão do tenant Azure: ${run}`, titleDeps: (run) => `Dependências Azure: ${run}`, titleIam: (run) => `Governança e IAM Azure: ${run}`,
      tenant: "Tenant", mg: "Grupo de gerenciamento", sub: (tail) => `Assinatura …${tail}`, otherSubs: (n) => `Outras assinaturas (${n})`, unread: (n) => `Não lidas (${n})`,
      identity: (kind, tag) => `${kind === "identity:user" ? "Usuário" : kind === "identity:group" ? "Grupo" : kind === "identity:serviceprincipal" ? "SP" : "Principal"} ${tag}`,
      notRead: "não lida", layers: { L0: "Panorama", L1: "Assinatura", L2: "Rede", iam: "Governança e IAM" }, noRg: "(sem grupo)",
      invNone: "inventário não coletado", invZero: "0 recursos (inventário coletado)", noDetail: (n) => `${n} recursos, nenhum desenhado`,
      aggType: (n, type) => `${n} recursos de tipo ${type}`, aggGroups: (g, n) => `${g} grupos de recursos (${n} recursos)`, aggUnlisted: (n) => `${n} recursos em grupos não listados`,
      notCovered: {
        offenders: "Só os recursos que falharam em ao menos uma verificação estão nos dados coletados; recursos que passaram em todas as verificações, e verificações que não foram verificadas, não aparecem.",
        inventory: "Esta execução não selou um inventário utilizável: VNets, sub-redes, peerings, gateways, firewalls, Private Endpoints e zonas Private DNS só aparecem quando algum deles falhou em uma verificação.",
        relations: "As relações entre recursos (peerings, private endpoints, anexos, tráfego) não são coletadas, então o diagrama não tem arestas.",
        depsRelations: "Só as relações de dependência presentes nas linhas coletadas (como sourceResourceId, targetResourceUri, targetResourceId ou scope) são desenhadas; peerings ou tráfego não coletados estão ausentes.",
        iam: "Só as atribuições RBAC e atributos do Graph coletados pelas verificações SE-IAM-* aparecem; atribuições sem achado, papéis elegíveis do PIM e membros de grupos do Entra ID estão ausentes.",
        counts: "As contagens são de recursos com achado, não do tenant.",
        invRead: "Inventário selado (somente leitura, Resource Graph): contagem de recursos por assinatura, grupo de recursos e tipo, e os recursos de rede (VNets, sub-redes, peerings, firewalls, gateways, Private Endpoints, zonas Private DNS e seus vínculos, NICs, NSG para sub-rede). Os demais tipos aparecem só como contagem.",
        invNot: "Não desenhado: regras de NSG, rotas, tráfego, conexões VPN ou ExpressRoute, Virtual WAN, load balancers, Application Gateways, Private Endpoints com aprovação manual, tags e relações entre recursos que não são de rede.",
        invMissing: "Esta execução não tem inventário (coletada antes dele existir, ou só com --check): assinaturas sem achado não mostram recurso. Rode o collect de novo com o engine atual.",
        invFailedAll: "Todas as consultas do inventário falharam: nenhum inventário foi desenhado (veja as consultas abaixo).",
        invNoEdges: "As relações (peerings, Private Endpoints, NIC e NSG para sub-rede, vínculos DNS) são desenhadas só por --mode dependencies.",
        invFolded: (n, mode) => (mode === "dependencies" ? `${n} recursos conectados não couberam no orçamento da página e ficaram de fora (as arestas deles não são desenhadas).` : `${n} recursos foram agrupados em nós "N recursos de tipo X" para caber no orçamento da página; as contagens são reais.`),
        invGroups: (g, n) => `${g} grupos de recursos (${n} recursos) não couberam no orçamento da página e viraram um nó.`,
        invUnlisted: (n, cap) => `${n} recursos estão em grupos que o inventário não listou (a contagem por grupo para em ${cap} linhas).`,
        invUnconnected: (n) => `${n} recursos não têm relação coletada e não são desenhados nesta visão.`,
        invEdges: (d, n) => `${d} relações desenhadas; outras ${n} não foram desenhadas (uma ponta está fora do escopo lido, não é um recurso que este inventário lista, ou passou do orçamento de arestas).`,
        invCut: (ids, cap) => `Consultas do inventário cortadas em ${cap} linhas: ${ids}. O que está abaixo do corte está ausente, não é zero.`,
        invFailed: (list) => `Consultas do inventário sem resultado: ${list}. O que elas cobrem está ausente do diagrama, não ausente do tenant.`,
        invNoTotals: "Os totais por assinatura (IV-CNT-002) não existem: uma assinatura vazia é rotulada como não coletada, nunca como zero.",
        truncated: (drawn, omitted) => `Só os ${drawn} recursos com mais verificações falhas são desenhados; outros ${omitted} foram omitidos e contados por grupo de recursos (atributo omitted).`,
        scope: (n) => `${n} assinatura(s) do escopo não foram lidas (escopo incompleto): os recursos delas estão ausentes.`,
        notVerified: (n, why) => `${n} verificação(ões) não foram verificadas (${why}); nada foi coletado para elas.`,
        fixtures: "Dados de uma execução com fixtures (o tenant sintético), não de um tenant real.",
        tags: "O L3 (carga de trabalho por tag) não está disponível: os valores de tag são pseudonimizados e não são coletados por recurso.",
      },
    },
  },
};
