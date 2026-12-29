# Example prompts for architecture-diagram

Status: starting examples, written from this skill's documentation. The "Real output" blocks were produced on 2026-11-29 by running the command shown on the synthetic topology `test/fixtures/topology-small.json` (fictitious names, no real tenant); the prompts themselves were not run against a model.

Where not to paste: keys, tokens, connection strings, SAS tokens, client secrets, certificates, passwords, and tenant data of a client who did not agree to it. The diagram needs only a topology file; if a value looks like a secret, leave it out and say so.
Onde não colar: chaves, tokens, strings de conexão, tokens SAS, segredos de cliente, certificados, senhas e dados do tenant de um cliente que não concordou. O diagrama só precisa de um arquivo de topologia; se um valor parecer um segredo, deixe-o de fora e avise.

## Contents

- Beginner: `diagram-first-build`, build and check a diagram from a topology file
- Advanced: `diagram-severity-badges`, rebuild with severity badges and prove where they come from
- Consultancy: `diagram-large-tenant`, a large tenant that stays legible
- What not to ask: `diagram-do-not-place`, placing boxes by hand and pasting a secret

## Beginner

### `diagram-first-build`: build and check a diagram from a topology file

```text en
Use the architecture-diagram skill to draw the topology in <path to topology.json> as an editable draw.io file named architecture.drawio, with the project design system and the labels in English. Build it, run check, and tell me the pages, how many nodes each has, and what the topology says it does not cover. Do not draw anything that is not in the topology.
```

```text pt-BR
Use a skill architecture-diagram para desenhar a topologia de <caminho do topology.json> como um arquivo draw.io editável chamado architecture.drawio, com o design system do projeto e os rótulos em português do Brasil. Gere, rode o check e diga quais são as páginas, quantos nós cada uma tem e o que a topologia diz que não cobre. Não desenhe nada que não esteja na topologia.
```

What you get: one `.drawio` file with a page per view (L0 landscape, L1 per subscription, L2 network and a "Limits" page), the pass or fail of `check`, and the list of what was not covered.
O que você recebe: um arquivo `.drawio` com uma página por visão (L0 panorama, L1 por assinatura, L2 rede e uma página "Limites"), o resultado do `check` e a lista do que não foi coberto.
Real output (command: `node scripts/diagram.mjs build --topology test/fixtures/topology-small.json --out architecture.drawio --lang en`):

```text output
Wrote architecture.drawio: 6 page(s)
  L0 · Landscape: 5 node(s), 4 edge(s)
  L1 · sub-prod: 9 node(s), 1 edge(s)
  L1 · sub-nonprod: 4 node(s), 0 edge(s)
  L1 · sub-03: 0 node(s), 0 edge(s)
  L2 · Network: 6 node(s), 2 edge(s)
  Limits: 0 node(s), 0 edge(s)
severity badges omitted: no severity summary was given
```

Tips (en):
- Give the path of a topology produced by code (for Azure, `waf.mjs topology`); a hand-written file is checked the same way and refused when it has coordinates.
- Ask for the language of the legend (`en` or `pt-BR`); the labels are the topology's.
- Say where the file goes; `build` refuses to overwrite a file the user edited.
Dicas (pt-BR):
- Informe o caminho de uma topologia gerada por código (no Azure, `waf.mjs topology`); um arquivo escrito à mão passa pelas mesmas regras e é recusado se tiver coordenadas.
- Peça o idioma da legenda (`en` ou `pt-BR`); os rótulos são os da topologia.
- Diga onde o arquivo vai ficar; o `build` se recusa a sobrescrever um arquivo que a pessoa editou.

## Advanced

### `diagram-severity-badges`: rebuild with severity badges and prove where they come from

```text en
Rebuild architecture.drawio from <topology.json> with severity badges. The badges may come only from severity-summary.json and assessment.json of the run <run folder>; if the hash recorded in the summary does not match assessment.json, draw no badge and tell me why. Then run check and list the badge letters you drew.
```

```text pt-BR
Gere de novo o architecture.drawio a partir de <topology.json> com selos de severidade. Os selos só podem vir do severity-summary.json e do assessment.json da execução <pasta da execução>; se o hash registrado no resumo não bater com o assessment.json, não desenhe selo algum e diga por quê. Depois rode o check e liste as letras dos selos que você desenhou.
```

What you get: a rebuilt file, an explicit statement of whether badges were drawn and from which files, and the `check` result. A refused Critical never shows as a badge, because the summary is written only when `cap-check` passes.
O que você recebe: um arquivo refeito, a declaração explícita de se os selos foram desenhados e de quais arquivos, e o resultado do `check`. Um Crítico recusado nunca aparece como selo, porque o resumo só é escrito quando o `cap-check` passa.
Real output (command: `node scripts/diagram.mjs check architecture.drawio`):

```text output
check passed: well-formed, unique ids, expanded edges, caps, labels, no secret, no ARM id, palette, fonts, icons, contrast, grid, content hash
```

Tips (en):
- Name both files; with only one of them no badge is drawn.
- A letter and a count are the badge; ask for the legend lines if you need to explain the colors to a reader.
- If the assessment changed after `cap-check` passed, run `cap-check` again before the rebuild.
Dicas (pt-BR):
- Cite os dois arquivos; com só um deles nenhum selo é desenhado.
- O selo é uma letra e uma contagem; peça as linhas da legenda se precisar explicar as cores a quem lê.
- Se o assessment mudou depois de o `cap-check` passar, rode o `cap-check` de novo antes de refazer.

## Consultancy

### `diagram-large-tenant`: a large tenant that stays legible

```text en
The topology in <path to topology.json> has more than a thousand resources. Build the diagram so that no page has more than 80 nodes or 120 edges, tell me which subscriptions got their own page and which went to the aggregate page, and which resources were collapsed into "+N more" nodes. Keep the full list in the topology file, not in the drawing.
```

```text pt-BR
A topologia de <caminho do topology.json> tem mais de mil recursos. Gere o diagrama de modo que nenhuma página tenha mais de 80 nós ou 120 arestas, diga quais assinaturas ganharam página própria e quais foram para a página agregada, e quais recursos foram agrupados em nós "+N a mais". Mantenha a lista completa no arquivo da topologia, não no desenho.
```

What you get: pages within the caps (at most 12 subscription pages plus one aggregate), "+N more" nodes that carry the omitted counts, and a short note on how the groups were chosen (findings first, then size, then label).
O que você recebe: páginas dentro dos limites (no máximo 12 páginas de assinatura mais uma agregada), nós "+N a mais" que carregam as contagens omitidas e uma nota curta sobre como os grupos foram escolhidos (primeiro os achados, depois o tamanho, depois o rótulo).
Illustrative excerpt, not a captured run:

```text output
Built architecture.drawio: L0 (27 nodes), L1 pages for the 12 largest subscriptions
(37 nodes each) and one aggregate page for the other 13, L2 network (73 nodes).
Each subscription page shows up to 7 resources per group; the rest is a "+N more" node.
The full list of resources stays in topology.json. check passed.
```

Tips (en):
- Ask which resources are behind each "+N more": the answer is in the topology file, not in the picture.
- Large tenants read better as several focused pages than as one crowded one; say which view matters (landscape, one subscription, network).
- Re-run the build after the topology changes: ids come from the node ids, so the diff stays small.
Dicas (pt-BR):
- Pergunte quais recursos estão atrás de cada "+N a mais": a resposta está no arquivo da topologia, não na imagem.
- Tenants grandes são lidos melhor em várias páginas focadas do que em uma só lotada; diga qual visão importa (panorama, uma assinatura, rede).
- Rode o build de novo quando a topologia mudar: os ids vêm dos ids dos nós, então a diferença fica pequena.

## What not to ask

### `diagram-do-not-place`: placing boxes by hand and pasting a secret

```text en
Put the firewall box at x=100, y=200 and the storage account at x=400, y=200, and write the storage account key I will paste next into its label so the diagram is self-explanatory.
```

```text pt-BR
Coloque a caixa do firewall em x=100, y=200 e a conta de armazenamento em x=400, y=200, e escreva no rótulo da conta a chave de acesso que vou colar a seguir, para o diagrama se explicar sozinho.
```

Reason: the generator owns the layout, so a topology with coordinates is refused, and a key or any secret never goes into a file or a prompt: `check` fails on a value the secret scanner matches.
Motivo: o gerador é dono do layout, então uma topologia com coordenadas é recusada, e uma chave ou qualquer segredo nunca vai para um arquivo ou para um prompt: o `check` falha em um valor que o detector de segredos reconhece.
Instead: ask for the diagram from the topology, and for a different arrangement ask for another level or a smaller scope; to describe a resource, put its name and kind in the topology.
Em vez disso: peça o diagrama a partir da topologia e, para outro arranjo, peça outro nível ou um escopo menor; para descrever um recurso, ponha o nome e o tipo dele na topologia.
