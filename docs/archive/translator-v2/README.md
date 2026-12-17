# Plug-Anything

**Sito:** https://simonediroma.github.io/plug-anything/ (dopo aver rinominato il repo in `plug-anything` e attivato Pages)

*Plug any skill into any LLM.* Come rust-anything porta qualsiasi app in Rust, Plug-Anything riscrive qualsiasi skill nel formato di qualsiasi LLM: un adattatore con una presa per ogni calcolatore.

Converte una skill di Claude (`SKILL.md` + file di supporto) in regole per altri tool AI.

> La skill è la scheda perforata, l'LLM è il calcolatore. Plug-Anything perfora una **punch card per ogni LLM**. Vedi [MANIFESTO.md](MANIFESTO.md).

## Uso (CLI Python, nessuna dipendenza obbligatoria)
```bash
python pluganything.py ./mia-skill -o ./progetto            # tutti i target
python pluganything.py ./skills/ -t cursor,copilot --zip   # più skill, solo alcuni target
python pluganything.py gh:simonediroma/cdp                  # da repo GitHub pubblico
python pluganything.py gh:owner/repo@main/skills -t cursor  # branch + sottocartella
python pluganything.py gh:owner/repo --analyze                # solo analisi di compatibilità
python pluganything.py --list                               # elenco target
```
Input: cartella con SKILL.md, file SKILL.md, `.zip`/`.skill`, cartella con più skill, o repo GitHub pubblico (`gh:owner/repo` o URL).

## Target
| Target | Output | Note |
|---|---|---|
| skills | `.agents/skills/<nome>/` | Standard Agent Skills: Codex, Gemini CLI, Cursor, OpenCode, Antigravity leggono SKILL.md nativo |
| copilot-skill | `.github/skills/<nome>/` | Copilot (VS Code / coding agent) |
| cursor | `.cursor/rules/<nome>.mdc` | Agent Requested (`alwaysApply: false`, decide dalla description) |
| copilot | `.github/instructions/<nome>.instructions.md` | |
| windsurf | `.windsurf/rules/<nome>.md` | `trigger: model_decision` |
| cline | `.clinerules/<nome>.md` | |
| agents-md | `AGENTS.md` | indice che punta alla skill |
| gemini | `GEMINI.md` + `.gemini/skills/` | import `@file` |
| chatgpt | `chatgpt/<nome>.instructions.txt` | Custom GPT/Gem/Project; limite 8000 car., il resto va in Knowledge |
| system-prompt | `system-prompts/<nome>.md` | per API (tutti i file testo inclusi) |

I percorsi ai file di supporto (es. `references/x.md`, `scripts/y.py`) vengono riscritti verso la cartella copiata.
Avvisi se una regola supera 6000 caratteri (Cursor/Windsurf) o 8000 (ChatGPT).

## Classe di fedeltà (a/b/c)
Ogni skill viene classificata (heuristica sul testo, regole dalla matrice CDP) e il risultato finisce in `PUNCHCARDS.md`:
- **a** si trasferisce pulita come testo statico
- **b** funziona ma perde fedeltà: script, comandi, dati live, richiami ad altre skill
- **c** serve supporto dinamico: dialogo interattivo, subagent, connettori. Meglio il formato nativo SKILL.md

## Analisi di compatibilità per LLM
Prima di convertire, ogni skill riceve un punteggio 0-100 di funzionamento atteso su ogni LLM/tool (Claude Code, Codex CLI, Gemini CLI, Cursor, Copilot, Windsurf, Cline, ChatGPT, API generica), con confidenza **alta** (≥ 85), **media** (60-84) o **bassa** (< 60), più la media del repo.
È una stima statica: i requisiti rilevati nella skill (dialogo, subagent, MCP, web, comandi, script, richiami ad altre skill, lunghezza) vengono confrontati con una tabella di capacità dei tool (`LLMS` nel codice, da aggiornare quando i tool cambiano). Tabella completa in `PUNCHCARDS.md`.

## Gallery
Ogni repo analizzato finisce nella gallery del sito, in una scheda con stelle, licenza, numero di skill e punteggio del **plugin intero** per ogni LLM (70% media delle skill + 30% skill più debole). Da lì si scaricano le punch card per tutti gli LLM: vengono generate al momento dal repo originale, la gallery conserva solo l'analisi.

Come entra un repo:
- **Dal sito:** dopo aver caricato un repo, "Aggiungi alla gallery" apre una issue già compilata. L'Action `gallery-add` la analizza, aggiorna `gallery/index.json` e chiude la issue.
- **Dal crawler:** l'Action `gallery-crawl` gira ogni lunedì (o a mano), cerca su GitHub i repo di skill/plugin Claude più attivi (stelle + 2×fork, push negli ultimi 120 giorni) e li aggiunge o aggiorna.
- **In locale:** chi clona il repo fa tutto sul proprio computer con `pluganything.py`; `python scripts/gallery.py add owner/repo` aggiorna la gallery a mano.

`index.html` è la stessa logica in versione web (zero dipendenze): carica skill da repo GitHub pubblico, cartella o testo incollato. Il caricamento da GitHub funziona sul sito pubblicato, non nell'anteprima dentro Claude.
