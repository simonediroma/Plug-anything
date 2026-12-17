# Manifesto di Plug-Anything

*Plug any skill into any LLM.*

## Il nome

**Plug**: un adattatore con una presa per ogni calcolatore. La stessa scheda si inserisce in Claude, GPT, Gemini o in un modello locale. "Plug" richiama anche *plugin*: il perimetro sono le skill e, più in generale, i plugin di Claude.

**-Anything**: segue la famiglia "verbo + Anything" (Understand-Anything, CLI-Anything, rust-anything). Sono strumenti che **trasformano** qualsiasi cosa in un altro formato, non raccolte che accumulano. Plug-Anything riscrive qualsiasi skill nella punch card di qualsiasi LLM.

## Origine

Il concetto nasce nel [Constructive Demolition Protocol](https://github.com/simonediroma/cdp) (CDP), in `cdp-foundations.md` §F6 e nella lezione 06 del minicorso: **il manifesto come punch card**. Il manifesto CDP è un set di istruzioni autosufficiente. Se lo dai a un LLM abbastanza capace, quell'LLM esegue il protocollo, come una scheda perforata faceva girare lo stesso programma su qualsiasi macchina compatibile.

Plug-Anything prende quell'idea, nata per un solo documento, e la applica a **ogni skill**.

## La skill è una scheda perforata

| Ieri | Oggi |
|---|---|
| Scheda perforata | **Skill** (SKILL.md + file di supporto) |
| Calcolatore | **LLM** (Claude, GPT, Gemini, Llama, modelli locali…) |
| Lettore di schede | **Tool** che carica le istruzioni (Cursor, Copilot, Windsurf, ChatGPT…) |

La skill è il programma e l'LLM è il calcolatore che lo esegue. Come nel CDP, il plugin è una **scorciatoia e non una dipendenza**: se togli un LLM e ne metti un altro, cambi fornitore, non il programma.

## Perché serve

Il CDP individua due dipendenze di cui un metodo non ha bisogno:

- **Vendor lock-in**: il metodo muore se il fornitore cambia condizioni.
- **Stack drift**: il metodo non gira più quando il prodotto evolve.

Una skill scritta solo per Claude ha entrambi i rischi. In più ogni lettore di schede vuole il suo formato: Cursor `.mdc`, Copilot `.instructions.md`, Windsurf `trigger` e ChatGPT meno di 8000 caratteri. Così la stessa competenza viene riscritta a mano cinque volte, e le copie si allontanano tra loro.

## I due test della punch card

Ogni scheda che Plug-Anything genera deve superare i due test operativi del CDP (Phase 0):

1. **Autoesplicativa.** L'LLM non può dare per scontato nulla che non sia scritto nella scheda. Per questo la conversione porta con sé la descrizione "quando usarla" e i file di supporto, e riscrive i percorsi perché puntino a file che esistono davvero.
2. **Avvio da zero.** Una sessione nuova, la scheda e una cartella vuota devono bastare per lavorare. Se un formato non regge il contenuto, per esempio per il limite di caratteri, la scheda lo segnala. Non lo taglia in silenzio.

## Fedeltà: non tutto si perfora

Dall'analisi CDP sulle skill di Osmani (`osmani-skills-boilerplate-matrix.md`): una skill caricata dinamicamente non sempre sopravvive alla traduzione in testo statico. Ogni punch card cade in una di tre classi:

- **(a) Si trasferisce pulita.** È solo testo: regole, procedure, convenzioni.
- **(b) Funziona ma perde fedeltà.** Il principio si scrive, ma una parte del meccanismo no: una misura dal vivo, un controllo di aggiornamento.
- **(c) Serve supporto dinamico.** Isolamento di contesto, tool esterni, dialogo interattivo, routing semantico a runtime.

Il formato nativo viene prima di tutto. Codex, Gemini CLI, Cursor e Copilot leggono SKILL.md così com'è, quindi lì la scheda arriva intatta e mantiene il caricamento dinamico. La conversione in regole statiche serve solo dove questo standard manca, e deve dichiarare la propria classe.

## Principi

1. **Il programma si scrive una volta sola.** La skill è la fonte di verità. Le punch card si generano da lì e non si modificano a mano.
2. **La scheda non perde buchi.** Istruzioni, trigger e file passano tutti. I limiti di lunghezza vengono segnalati, mai superati di nascosto.
3. **Il formato nativo viene prima.** Quando possibile si copia, non si converte.
4. **Il calcolatore si cambia.** Cambiare modello o tool significa reinserire la scheda, non riscrivere il lavoro.
5. **Prima l'operatività, poi la filosofia.** Questo manifesto spiega il perché. Lo script e la pagina fanno il come.

## In pratica

```bash
python pluganything.py ./mia-skill -o ./progetto
```

Entra una skill ed esce un mazzo di punch card: `.agents/skills/`, `.github/skills/`, `.cursor/rules/`, `.github/instructions/`, `.windsurf/rules/`, `.clinerules/`, `AGENTS.md`, `GEMINI.md`, `chatgpt/` e `system-prompts/`.
