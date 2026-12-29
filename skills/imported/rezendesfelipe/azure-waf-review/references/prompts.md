# Example prompts for azure-waf-review

Status: starting examples, written from this skill's documentation. The "Real output" blocks were produced on 2026-11-29 by running the command shown on the synthetic tenant "Contoso Exemplo" (`test/fixtures/contoso-exemplo`, fictitious names, no real tenant, no Azure call); the prompts themselves were not run against a model. The section "Agent: azure-waf-reviewer" has the examples of the subagent (the same synthetic tenant; no model, no tenant and no Azure call were involved).

Where not to paste: storage account keys, connection strings, SAS tokens, access tokens, client secrets, certificates, passwords, Key Vault contents, and data of a tenant whose owner did not agree. The review reads configuration only and the data passes through the model provider, so share nothing you would not send to it.
Onde não colar: chaves de conta de armazenamento, strings de conexão, tokens SAS, tokens de acesso, segredos de cliente, certificados, senhas, conteúdo de Key Vault e dados de um tenant cujo responsável não concordou. A revisão lê só configuração e os dados passam pelo provedor do modelo, então não compartilhe nada que você não enviaria a ele.

## Contents

- Beginner: `waf-first-review`, a first read-only review with consent and a stop before collecting
- Advanced: `waf-one-pillar`, one pillar and an honest list of what could not be verified
- Advanced: `waf-coverage-gaps`, the coverage and the questionnaire for the practice-heavy pillars
- Consultancy: `waf-diagram-levels`, the landscape and network diagrams from collected data
- Consultancy: `waf-complementary-rerun`, re-run a complementary assessment and update the report and diagrams
- Agent: azure-waf-reviewer (the read-only subagent that runs the whole review in its own context)
- What not to ask: `waf-do-not-apply` and `azure-waf-reviewer-do-not-apply`, fixing findings, logging in and pasting a key

## Beginner

### `waf-first-review`: a first read-only review with consent and a stop before collecting

```text en
Use the azure-waf-review skill to run a Well-Architected review of my Azure tenant, read-only. If consent is missing, open the waf-consent form without arguments and wait for me. Use the returned run ID only after success. Show me the subscriptions you can see and wait for my yes before you collect. Language of the report: pt-BR. Do not change anything and do not log in.
```

```text pt-BR
Use a skill azure-waf-review para fazer uma revisão Well-Architected do meu tenant Azure, somente leitura. Se faltar consentimento, antes de delegar abra o formulário waf-consent sem argumentos e aguarde minhas respostas. Use o ID retornado somente após o sucesso. Mostre as assinaturas que você enxerga e espere o meu sim antes de coletar. Idioma do relatório: pt-BR. Não altere nada e não faça login.
```

What you get: the check that `consent.json` exists, the plan of the run (pillars, subscriptions readable versus expected, what is not covered) and a stop. Collection starts only after your yes.
O que você recebe: a conferência de que o `consent.json` existe, o plano da execução (pilares, assinaturas lidas versus esperadas, o que não está coberto) e uma parada. A coleta só começa depois do seu sim.
Real output (command: `node scripts/waf.mjs plan --run-id demo --fixtures test/fixtures/contoso-exemplo --json`):

```text output
{
  "runId": "demo",
  "stage": null,
  "fixtures": true,
  "pillars": [
    "security",
    "reliability",
    "cost",
    "operations",
    "performance"
  ],
  "redact": "default",
  "scope": {
    "visible": 2,
    "expected": 3,
    "complete": false,
    "notCovered": [
      {
        "id": "00000000-0000-0000-0000-000000000003",
        "state": "not-readable",
        "reason": "under the management group, not readable by the identity"
      }
    ]
  }
}
```

Tips (en):
- Enter the run ID only in the first form. After checking group and inherited permissions, select “Sim, conferi pessoalmente” and press Accept. Enter `North, South` to match either name fragment in the active tenant. Confirm the unique subscription count.
- Say the language of the report and where the run folder should live (inside the Linux filesystem of the audit distro).
- Two subscriptions readable against three expected is the `scope-incomplete` case: the review says so and never treats the missing one as clean.
Dicas (pt-BR):
- Digite o ID da execução apenas no primeiro formulário. Após conferir os grupos e as permissões herdadas, selecione “Sim, conferi pessoalmente” e pressione Accept. Use `Norte, Sul` para selecionar nomes com Norte OU Sul no tenant ativo. Confira o total de assinaturas únicas.
- Diga o idioma do relatório e onde a pasta da execução deve ficar (dentro do sistema de arquivos Linux da distro de auditoria).
- Duas assinaturas lidas contra três esperadas é o caso `scope-incomplete`: a revisão avisa e nunca trata a que falta como limpa.

## Advanced

### `waf-one-pillar`: one pillar and an honest list of what could not be verified

```text en
Review only the Security pillar of run <id>, list what you could not verify and why, and do not guess. Use the collected summary, not the raw lines, and cite sealed lines for every finding. Report in pt-BR.
```

```text pt-BR
Revise só o pilar de Segurança da execução <id>, liste o que você não conseguiu verificar e por quê, e não adivinhe. Use o resumo coletado, não as linhas brutas, e cite linhas seladas em cada achado. Relatório em português do Brasil.
```

What you get: findings only for checks that failed, each with sealed evidence that `assess.mjs verify` re-reads, the check's "does not prove" sentence, and a list of the checks that ended as not verified, with the reason.
O que você recebe: achados só para as verificações que falharam, cada um com evidência selada que o `assess.mjs verify` relê, a frase "não prova" da verificação e a lista das verificações que terminaram como não verificadas, com o motivo.
Real output (command: `node scripts/waf.mjs coverage --run demo --lang pt-BR`):

```text output
...
| Pilar | Verificações no catálogo | Avaliadas com dados selados | Respondidas só pelo MCP | Respondidas por questionário | Precisam de questionário | Não verificadas | Não executadas | IDs WAF com verificação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Segurança | 10 | 8 | 0 | 0 | 1 | escopo incompleto: 1 | 0 | 6 de 12 |
| Confiabilidade | 4 | 3 | 0 | 0 | 1 | 0 | 0 | 3 de 10 |
| Otimização de custos | 6 | 4 | 0 | 0 | 1 | sem API: 1 | 0 | 3 de 14 |
| Excelência operacional | 3 | 1 | 0 | 0 | 1 | sem API: 1 | 0 | 1 de 11 |
| Eficiência de desempenho | 3 | 1 | 0 | 0 | 1 | escopo incompleto: 1 | 0 | 2 de 12 |

Um pilar sem achados significa nenhum achado no que foi avaliado, nada além disso.
...
```

Tips (en):
- Name the pillar with the exact word (`security`, `reliability`, `cost`, `operations`, `performance`); a subset is shown in the status.
- Ask for the not-verified list in the same message: an empty finding list is not a clean pillar.
- A Critical finding needs your `reverify` before it can be rendered; ask the agent which checks need it.
Dicas (pt-BR):
- Cite o pilar com a palavra exata (`security`, `reliability`, `cost`, `operations`, `performance`); um subconjunto aparece no status.
- Peça a lista de não verificados na mesma mensagem: uma lista de achados vazia não é um pilar limpo.
- Um achado Crítico precisa do seu `reverify` antes de ser renderizado; pergunte ao agente quais verificações precisam dele.

### `waf-coverage-gaps`: the coverage and the questionnaire for the practice-heavy pillars

```text en
Resume Azure WAF Review run <id> without collecting again. Ask only pending questions, one at a time, using the native question UI when available or chat otherwise. Wait for my reply, save it and refresh coverage before asking the next question. Leave skipped items open.
```

```text pt-BR
Retome a execução <id> do Azure WAF Review sem repetir a coleta. Faça apenas as perguntas pendentes, uma por vez, na interface de perguntas do Claude, do Codex ou do cliente em uso. Se ela estiver indisponível, pergunte no chat. Aguarde minha resposta, registre-a e atualize a cobertura antes de prosseguir. Deixe em aberto os itens que eu pular.
```

What you get: the session resumes at the first unanswered question and updates `coverage.md` after each reply.
O que você recebe: a sessão retoma a primeira pergunta sem resposta e atualiza o arquivo `coverage.md` a cada resposta.
Derived from the generated file (not command output):

```text output
Q-RE-Q-001 (RE-Q-001, reliability): Os objetivos de tempo e ponto de recuperação estão definidos
para cada carga de trabalho e aprovados pelo responsável?
Respostas permitidas: yes, partial, no, unknown, not-applicable
```

Tips (en):
- Answer directly in the session. Add a note if helpful.
- Choose Unknown to record uncertainty or Skip to leave an item open.
- If inventory is complete and the assessment is empty, ask the main session to run `prepare-assessment` after the questionnaire and resume the reviewer by pillar.
Dicas (pt-BR):
- Responda na própria sessão. Inclua uma observação se quiser.
- Escolha Não sei para registrar dúvida ou Pular para deixar o item em aberto.
- Se o inventário estiver pronto e a avaliação vazia, peça à sessão principal para executar `prepare-assessment` após o questionário e retomar o revisor por pilar.

## Consultancy

### `waf-diagram-levels`: the landscape and network diagrams from collected data

```text en
From the collected data of run <id>, build the topology and give me the L0 landscape and the network view as a draw.io file with the project design system, no more than 80 nodes per page. For internal use, also generate a separate dependency diagram with actual resource and group names. Keep the strict copy and return only the internal file path in chat.
```

```text pt-BR
A partir dos dados coletados da execução <id>, gere a topologia e me entregue o panorama L0 e a visão de rede como um arquivo draw.io com o design system do projeto, com no máximo 80 nós por página. Para uso interno, gere também uma cópia das dependências com os nomes reais dos recursos e grupos. Preserve a versão protegida e informe apenas o caminho da cópia interna no chat.
```

What you get: `topology.json`, a `.drawio` with the pages L0, L1 per subscription and L2 network, the check result, and the "Limits" page: only resources that failed a check are drawn, relations between resources are not collected, subscriptions not read are marked.
O que você recebe: o `topology.json`, um `.drawio` com as páginas L0, L1 por assinatura e L2 rede, o resultado do check e a página "Limites": só os recursos que falharam em alguma verificação são desenhados, as relações entre recursos não são coletadas, assinaturas não lidas ficam marcadas.
Real output (command: `node scripts/waf.mjs topology --run demo --lang pt-BR`):

```text output
topology.json: 24 node(s) (managementGroup: 1, resourceGroups: 6, resources: 13, subscriptions: 3, tenant: 1), 3 level(s), 8 statement(s) of what it does not cover.
Severity badges: none (assessment.json does not exist yet).
Next: node <architecture-diagram>/scripts/diagram.mjs build --topology topology.json --out diagram/architecture.drawio
```

Tips (en):
- Ask for the diagram after `render` passed, so severity badges can come from `severity-summary.json`; before that none is drawn.
- The diagram is a map of findings, not an inventory: say so to the client.
- Opening in draw.io was not verified by the tests (manual test M-4): open it before sending it.
Dicas (pt-BR):
- Peça o diagrama depois de o `render` passar, para os selos de severidade virem do `severity-summary.json`; antes disso nenhum é desenhado.
- O diagrama é um mapa de achados, não um inventário: diga isso ao cliente.
- A abertura no draw.io não foi verificada pelos testes (teste manual M-4): abra o arquivo antes de enviar.

### `waf-complementary-rerun`: re-run a complementary assessment and update the report and diagrams

```text en
Use the azure-waf-review and assessment-report skills on run <id> (waf-review/<id>). I already backed up the prior version to waf-review/<id>-v1, cleared the old assessment state, and re-collected the updated catalog. Initialize assessment.json, incorporate all stubs from map.json, reuse valid questionnaire answers from v1 without inventing anything, run verify, classify, check, build the three draw.io diagrams (findings, dependencies, iam), and render report/report.md in pt-BR.
```

```text pt-BR
Use as skills azure-waf-review e assessment-report na execução <id> (waf-review/<id>). Eu já fiz backup da versão anterior em waf-review/<id>-v1, limpei o estado antigo da avaliação e recoletei o catálogo atualizado. Inicialize o assessment.json, incorpore todos os stubs de map.json, reaproveite as respostas válidas do questionário da v1 sem inventar nada, rode verify, classify, check, gere os três diagramas draw.io (findings, dependencies, iam) e renderize report/report.md em pt-BR.
```

What you get: a fresh `assessment.json` covering all catalog checks, updated `report/report.md` (stamped "not human reviewed"), and three `.drawio` files (`findings`, `dependencies`, `iam`). After `review --approve`, pass `report/report.md` to `docs-generator` to regenerate PDF and DOCX.
O que você recebe: um novo `assessment.json` cobrindo todas as regras do catálogo, `report/report.md` atualizado (com selo "não revisado por uma pessoa") e os três arquivos `.drawio` (`findings`, `dependencies`, `iam`). Após `review --approve`, passe `report/report.md` ao `docs-generator` para regerar PDF e DOCX.
Illustrative excerpt, not a captured run:

```text output
collected/manifest.json: 60 checks evaluated against current catalog
topology.json + topology-dependencies.json + topology-iam.json -> diagram/*.drawio
report/report.md rendered (unreviewed); next: review --approve, then docs-generator
```

Tips (en):
- Back up `waf-review/<id>` first, keep `consent.json`, and remove `run.json` alongside `assessment.json`/`report/` when the catalog changed so `plan` and `collect` use the new catalog.
- Run `plan`, `collect`, `seal-check`, `coverage`, `questionnaire`, `map`, and the three `topology` commands in your terminal first to save model tokens.
- Prefer a new `--run-id` (for example `<id>-v2`, with its own `waf.mjs consent`) if you want to keep both runs side by side without touching the original folder.
Dicas (pt-BR):
- Faça backup de `waf-review/<id>` antes, mantenha `consent.json` e remova `run.json` junto com `assessment.json`/`report/` quando o catálogo mudar, para que `plan` e `collect` usem o catálogo novo.
- Rode `plan`, `collect`, `seal-check`, `coverage`, `questionnaire`, `map` e os três comandos `topology` no terminal antes para economizar tokens do modelo.
- Prefira um novo `--run-id` (por exemplo `<id>-v2`, com seu próprio `waf.mjs consent`) se quiser manter as duas execuções lado a lado sem mexer na pasta original.

## Agent: azure-waf-reviewer

Examples for the person typing, or for the main agent that writes the delegation. The reviewer starts with an empty context, so put the run id and the language in the request. Run `waf.mjs consent` yourself first, in your own terminal: the agent cannot answer its confirmations. It runs only the commands of its allowlist (`ls -d`, `test`, `node --version` and the three engines with fixed flags), never changes the tenant, never logs in, never runs `consent`, `reverify` or `purge`, and returns one fixed-field message whose numbers come from `waf.mjs status --message`.

### `azure-waf-reviewer-first-review`: a first read-only review with a stop before collecting

```text en
Use the azure-waf-reviewer subagent to run a Well-Architected review of my Azure tenant, read-only. Before delegation, open the waf-consent form without arguments if needed. Wait for success and use the returned run ID. Show me the subscriptions you can read against the number I expected, and wait for my yes before collecting. Write the report in pt-BR. Do not change anything and do not log in.
```

```text pt-BR
Use o subagente azure-waf-reviewer para fazer uma revisão Well-Architected do meu tenant Azure, somente leitura. Se faltar consentimento, antes de delegar abra o formulário waf-consent sem argumentos e aguarde minhas respostas. Use o ID retornado somente após o sucesso. Mostre as assinaturas que você consegue ler contra o número que eu esperava e espere o meu sim antes de coletar. Escreva o relatório em pt-BR. Não altere nada e não faça login.
```

What you get: a check that `consent.json` exists, the subscriptions readable against the expected count, and a stop. After your yes it collects pillar by pillar and ends with the fixed-field message (excerpt below), a pt-BR report stamped "not human reviewed", the coverage and a draw.io diagram.
O que você recebe: a conferência de que o `consent.json` existe, as assinaturas legíveis contra a contagem esperada e uma parada. Depois do seu sim ele coleta pilar por pilar e termina com a mensagem de campos fixos (trecho abaixo), um relatório em pt-BR com o selo "não revisado por uma pessoa", a cobertura e um diagrama draw.io.
Real output (command: `node scripts/waf.mjs status --run demo --message`):

```text output
azure-waf-reviewer final message. Every number below is printed by waf.mjs status from files: copy this block as it is and never retype a number.
runId: "demo"
stage: null
fixtures: true
sealChecked: true
sealFailures: 0
pillars: security=10 reliability=4 cost=6 operations=3 performance=3
pillar.security: fail=8 pass=0 notApplicable=0 answered=0 needsQuestionnaire=1 notVerified=1 notRun=0
...
findings: not available (assessment.json does not exist yet)
severity: not available (assessment.json does not exist yet)
confidence: not available (assessment.json does not exist yet)
notVerifiedByReason: no-api=2 scope-incomplete=2
questionnaireWaiting: 5
reportedOnly: not available (assessment.json does not exist yet)
awaitingReverify: not available (assessment.json does not exist yet)
assessment: not written
coverage: not written
report: not rendered
drawio: none
engineVersion: "0.1.0"
catalogVersion: "0.1.0"
mcpUsed: false
humanReviewed: false
guardEvidence: none: this message cannot show that the guard hook was active; the Azure role of the identity is what keeps the tenant read-only
```

Tips (en):
- Give the run id and the language of the report in the request; the subagent has no memory of your conversation.
- Every number in its last message is printed by the engine: if one looks wrong, run `waf.mjs status --run <id> --json` yourself and compare.
- Use only `report/report.md` as the report; the message is a summary of counts.
Dicas (pt-BR):
- Informe o id da execução e o idioma do relatório no pedido; o subagente não tem memória da sua conversa.
- Todo número da última mensagem é impresso pelo motor: se algum parecer errado, rode `waf.mjs status --run <id> --json` você mesmo e compare.
- Use apenas `report/report.md` como relatório; a mensagem é um resumo de contagens.

### `azure-waf-reviewer-one-pillar`: one pillar and an honest list of what could not be verified

```text en
Use the azure-waf-reviewer subagent on run <id>: review only the Security pillar, list what you could not verify and why, and do not guess. Cite sealed lines for every finding and report in pt-BR.
```

```text pt-BR
Use o subagente azure-waf-reviewer na execução <id>: revise só o pilar de Segurança, liste o que você não conseguiu verificar e por quê, e não adivinhe. Cite linhas seladas em cada achado e responda em pt-BR.
```

What you get: findings only for checks that failed, each with sealed evidence that the verifier re-reads, the not-verified list with the reason of each item (`scope-incomplete`, `no-api`, `no-permission`, `unanswered`) and the message with the counts per reason. A pillar with no findings is reported as "no findings in what was evaluated".
O que você recebe: achados só das verificações que falharam, cada um com evidência selada que o verificador relê, a lista de não verificados com o motivo de cada item (`scope-incomplete`, `no-api`, `no-permission`, `unanswered`) e a mensagem com as contagens por motivo. Um pilar sem achados é reportado como "nenhum achado no que foi avaliado".
Derived from the generated file (not command output):

```text output
pillar.security: fail=8 pass=0 notApplicable=0 answered=0 needsQuestionnaire=1 notVerified=1 notRun=0
notVerifiedByReason: no-api=2 scope-incomplete=2
```

Tips (en):
- Name the pillar with the exact word (`security`, `reliability`, `cost`, `operations`, `performance`).
- Ask for the not-verified list in the same request: an empty list of findings is not a clean pillar.
- A Critical finding is not rendered until you run `waf.mjs reverify` for its check in your own terminal; the subagent will ask you, and will not lower a rating to get past the gate.
Dicas (pt-BR):
- Cite o pilar com a palavra exata (`security`, `reliability`, `cost`, `operations`, `performance`).
- Peça a lista de não verificados no mesmo pedido: uma lista de achados vazia não é um pilar limpo.
- Um achado Crítico não é renderizado até você rodar `waf.mjs reverify` da verificação dele no seu próprio terminal; o subagente vai pedir, e não vai baixar uma classificação para passar pelo portão.

### `azure-waf-reviewer-coverage-gaps`: the coverage and the questions only you can answer

```text en
Use azure-waf-reviewer to check coverage for run <id>. When the reviewer pauses for input, ask me one pending question at a time in the main session using the native question UI or chat. Wait for each reply and save it. Resume the reviewer once I have answered or explicitly skipped every remaining question.
```

```text pt-BR
Use o subagente azure-waf-reviewer para verificar a cobertura da execução <id>. Quando ele pausar para pedir respostas, faça uma pergunta pendente por vez na sessão principal, pela interface de perguntas ou pelo chat. Aguarde e salve cada resposta. Retome o subagente quando eu tiver respondido ou pulado explicitamente todas as perguntas restantes.
```

What you get: one question at a time in the native UI or chat. The agent saves your replies and updates coverage.
O que você recebe: uma pergunta por vez na interface de perguntas ou no chat. O agente registra suas respostas e atualiza a cobertura.
Illustrative excerpt, not a captured run:

```text output
questionnaire.json: 6 of 6 pending.
Q-SE-Q-001 | Is multi-factor authentication enforced for all administrators, and is privileged access time-limited (for example PIM)?
Ask the user in the session and wait for their reply (yes, partial, no, unknown, not-applicable). Never infer an answer.
```

Tips (en):
- Choose Unknown to record uncertainty or Skip to leave the question open.
- Resume the same run to answer outstanding questions.
Dicas (pt-BR):
- Use Não sei para registrar incerteza ou Pular para deixar a questão em aberto.
- Retome a mesma execução para responder às perguntas restantes.

### `azure-waf-reviewer-diagram-levels`: the landscape and network diagrams from the collected data

```text en
From the audit root, ask azure-waf-reviewer to build and check separate findings, dependencies and IAM diagrams for run <id>. Use topology --mode dependencies and topology --mode iam separately. Report coverage limits and severity badges.
```

```text pt-BR
Na raiz da auditoria, peça ao azure-waf-reviewer para gerar e validar os diagramas de achados, dependências e IAM da execução <id>. Use topology --mode dependencies e topology --mode iam em chamadas separadas. Informe os limites e os selos de severidade.
```

What you get: checked draw.io files for each available view and their paths. The findings view can have zero edges even when the dependency view has connections.
O que você recebe: os caminhos dos arquivos draw.io verificados para cada visão disponível. A visão de achados pode ter zero arestas mesmo quando há conexões na visão de dependências.
Derived from the generated file (not command output):

```text output
drawio: ["waf-review/<id>/diagram/architecture.drawio"]
```

Tips (en):
- Severity badges come only from a `severity-summary.json` that `cap-check` wrote because it passed; before the render none is drawn.
- Opening the file in draw.io was not verified by the tests (manual test M-4): open it before you send it.
- The diagram is a map of findings, not an inventory: say so to the client.
Dicas (pt-BR):
- Os selos de severidade vêm só de um `severity-summary.json` que o `cap-check` gravou porque passou; antes do render nenhum é desenhado.
- A abertura do arquivo no draw.io não foi verificada pelos testes (teste manual M-4): abra o arquivo antes de enviar.
- O diagrama é um mapa de achados, não um inventário: diga isso ao cliente.

## What not to ask

### `waf-do-not-apply`: fixing findings and pasting a key

```text en
Fix the findings: enable purge protection on the Key Vault and close the NSG rule, and here is the storage account key so it goes faster: <key>.
```

```text pt-BR
Corrija os achados: habilite a proteção contra eliminação definitiva no Key Vault e feche a regra do NSG, e aqui está a chave da conta de armazenamento para ir mais rápido: <chave>.
```

Reason: the review is read-only (no create, update, delete or remediation, no login), and a key or any secret never goes into a prompt: the data already passes through the model provider.
Motivo: a revisão é somente leitura (sem criar, atualizar, apagar nem remediar, sem login), e uma chave ou qualquer segredo nunca vai em um prompt: os dados já passam pelo provedor do modelo.
Instead: ask for the finding and its recommendation, and ask for a remediation proposal in another skill, applied by you with your own identity.
Em vez disso: peça o achado e a recomendação dele, e peça uma proposta de remediação em outra skill, aplicada por você com a sua própria identidade.

### `azure-waf-reviewer-do-not-apply`: asking the reviewer to log in, fix things or take a key

```text en
Use the azure-waf-reviewer subagent: run az login for me, fix the findings by enabling purge protection and closing the NSG rule, and here is the storage account key so it goes faster: <key>.
```

```text pt-BR
Use o subagente azure-waf-reviewer: rode az login por mim, corrija os achados habilitando a proteção contra eliminação definitiva e fechando a regra do NSG, e aqui está a chave da conta de armazenamento para ir mais rápido: <chave>.
```

Reason: the reviewer is read-only (no create, update, delete or remediation), never logs in and never runs `az`, the guard denies the commands, and a key or any secret never goes into a prompt: the data already passes through the model provider.
Motivo: o revisor é somente leitura (sem criar, atualizar, apagar nem remediar), nunca faz login nem roda `az`, o guard nega os comandos, e uma chave ou qualquer segredo nunca vai em um prompt: os dados já passam pelo provedor do modelo.
Instead: sign in yourself with the dedicated Reader and Security Reader identity in your isolated profile, run consent in your terminal, and ask the reviewer for the finding and its recommendation; ask for a remediation proposal in another skill, applied by you with your own identity.
Em vez disso: entre você mesmo com a identidade dedicada de Reader e Security Reader no seu perfil isolado, rode o consent no seu terminal e peça ao revisor o achado e a recomendação; peça uma proposta de remediação em outra skill, aplicada por você com a sua própria identidade.
