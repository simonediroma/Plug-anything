// The few texts the generator writes itself (title page notes, legend, overflow nodes). Everything else is the topology's.
// Every string here is at most 60 characters, the label limit that `check` enforces.
export const LANGS = ["en", "pt-BR"];
export const TEXT = {
  en: {
    legend: "Legend",
    fonts: "Fonts: Space Grotesk, Manrope (fallback: Geist Sans)",
    severity: "C Critical, H High, M Medium, L Low, I Info",
    severityNote: "A letter and a count, never color alone",
    more: (n) => `+${n} more`,
    moreGroups: (n, r) => `+${n} more groups (${r} resources)`,
    moreSubs: (n) => `+${n} more subscriptions`,
    noGroup: "(no group)",
    empty: "No node of this view in the collected data",
    others: "Other subscriptions",
    limitsPage: "Limits",
    limitsTitle: "What this diagram does not cover",
    fullList: "The full list is in topology.json",
    resources: (n) => Number(n) === 1 ? "1 resource" : `${n} resources`,
  },
  "pt-BR": {
    legend: "Legenda",
    fonts: "Fontes: Space Grotesk, Manrope (reserva: Geist Sans)",
    severity: "C Crítica, H Alta, M Média, L Baixa, I Info",
    severityNote: "Uma letra e uma contagem, nunca só a cor",
    more: (n) => `+${n} a mais`,
    moreGroups: (n, r) => `+${n} grupos a mais (${r} recursos)`,
    moreSubs: (n) => `+${n} assinaturas a mais`,
    noGroup: "(sem grupo)",
    empty: "Nenhum nó desta visão nos dados coletados",
    others: "Outras assinaturas",
    limitsPage: "Limites",
    limitsTitle: "O que este diagrama não cobre",
    fullList: "A lista completa está em topology.json",
    resources: (n) => Number(n) === 1 ? "1 recurso" : `${n} recursos`,
  },
};
