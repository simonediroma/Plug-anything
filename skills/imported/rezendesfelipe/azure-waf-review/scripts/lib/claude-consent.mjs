// Local, opt-in Claude Code form adapter. The model can request a dialog,
// but neither the scope nor any answer comes from tool arguments.
import { PHRASES, runConsent, screenSafe, parseExpectedSubs } from "./consent.mjs";
import { isolatedProfileProblem } from "./platform.mjs";
import { checkRunId, GUID_RE } from "./util.mjs";

function selected(accounts, tenant, terms) {
  if (!Array.isArray(accounts) || !GUID_RE.test(tenant)) throw new Error("login");
  const ids = new Set();
  const other = new Set();
  for (const account of accounts) {
    if (typeof account.name !== "string") continue;
    const name = account.name.toLowerCase();
    if (!terms.some(term => name.includes(term))) continue;
    if (!GUID_RE.test(account.tenantId) || !GUID_RE.test(account.id)) throw new Error("scope");
    if (account.tenantId.toLowerCase() !== tenant) {
      other.add(account.tenantId.toLowerCase());
      continue;
    }
    if (account.state !== "Enabled") throw new Error("disabled");
    ids.add(account.id.toLowerCase());
  }
  if (!ids.size) throw new Error("empty");
  return { subscriptions: [...ids].sort().join(","), other: other.size };
}

const field = (title) => ({ type: "string", title });
export async function consentDialog(ctx, form) {
  if (ctx.platform !== "linux" || isolatedProfileProblem({ env: ctx.env, platform: ctx.platform })) throw new Error("profile");
  const { runId: inputId, stage, filter } = await form(
    "Auditoria Azure em modo estrito. Buscar assinaturas pelo nome no tenant ativo do perfil isolado? Use prod se houver produção. Não digite credenciais.",
    { runId: field("ID da execução (salvo em minúsculas)"), stage: { ...field("Etapa"), enum: ["nonprod", "prod"] }, filter: field("Partes do nome da assinatura (OU, separe por vírgulas)") });
  const runId = checkRunId(inputId, "runId").toLowerCase();
  if (!["nonprod", "prod"].includes(stage) || typeof filter !== "string" || !filter.trim() || filter.length > 100) throw new Error("scope");
  const terms = [...new Set(filter.split(",").map(term => term.trim().toLowerCase()))];
  if (terms.includes("")) throw new Error("scope");
  const { transport } = ctx;
  const show = await transport.azRead(["az", "account", "show", "--output", "json"]);
  const tenant = show.body?.tenantId?.toLowerCase();
  if (show.status !== 200 || !GUID_RE.test(tenant)) throw new Error("login");
  const list = await transport.azRead(["az", "account", "list", "--all", "--output", "json"]);
  if (list.status !== 200) throw new Error("login");
  const { subscriptions, other } = selected(list.body, tenant, terms);
  const count = subscriptions.split(",").length;
  const { expected } = await form(
    `Execução ${runId}. Tenant ativo …${tenant.slice(-4)}. Filtro (OU) "${screenSafe(terms.join(","))}". Encontradas ${count} assinaturas neste tenant. Outros tenants com correspondências no perfil: ${other}. Eles NÃO serão incluídos. Faça uma execução separada para cada tenant. Confira a quantidade no inventário da empresa antes de prosseguir.`,
    { expected: field("Quantidade esperada neste tenant") });
  if (parseExpectedSubs(expected) !== count) throw new Error("count");

  // Recheck discovery on the engine's own reads, before the scope goes to ARG.
  const pinned = { ...transport, async azRead(vector) {
    const r = await transport.azRead(vector);
    if (vector[1] === "account" && r.status === 200) {
      if (vector[2] === "show" && r.body?.tenantId?.toLowerCase() !== tenant) throw new Error("changed");
      if (vector[2] === "list" && selected(r.body, tenant, terms).subscriptions !== subscriptions) throw new Error("changed");
    }
    return r;
  } };
  let preview = "";
  const io = {
    print(message) { preview = message; },
    async ask(question, phrase) {
      if (phrase === PHRASES.groups) {
        const confirmed = "Sim, conferi pessoalmente";
        const message = [
          "O consentimento não verifica permissões de grupos ou herdadas. Confira os vínculos e as atribuições antes de confirmar.",
          preview,
        ].filter(Boolean).join("\n\n");
        const { answer } = await form(message, {
          answer: { ...field("Conferiu grupos e permissões herdadas?"), enum: ["Não, interromper", confirmed] },
        });
        preview = "";
        if (typeof answer !== "string") throw new Error("cancelled");
        if (answer !== confirmed) throw new Error("groups-not-seen");
        return PHRASES.groups;
      }
      const message = [preview, question, "Se não concordar, cancele."].filter(Boolean).join("\n\n");
      const { answer } = await form(message, { answer: field(`Digite exatamente: ${phrase}`) });
      preview = "";
      if (typeof answer !== "string") throw new Error("cancelled");
      return answer;
    },
  };
  const result = await runConsent({ ...ctx, transport: pinned, io, args: { runId, stage, expectedSubs: expected, subscriptions, redact: "strict" } });
  if (!result.ok) throw new Error(result.reason);
  return { runId, stage, count, otherTenants: other, redact: "strict" };
}
