# Demolition History

> Spec del traduttore (v2.0) e i suoi cicli archiviati in `docs/archive/translator-v2/`. Da qui: spec hub MCP v1.0 (2026-12-14).

## Summary Metrics

| Metric | Value |
|--------|-------|
| Total cycles run | 1 |
| Total issues raised | 11 |
| Issues resolved | 10 |
| Issues integrated | 0 |
| Issues deferred | 0 |
| Issues accepted as limitations | 1 |

## Cycle Log

| Cycle | Date | Target Version | Persona | Issues Raised | Resolved | Deferred |
|-------|------|----------------|---------|---------------|----------|----------|
| 1 | 2026-12-14 → 2026-12-17 | v1.0 | Il giornalista | 11 | 10 (+1 accettato) | 0 |

### Ciclo 1 — risoluzioni (da integrare)

| # | Categoria | Claim attaccato | Esito | Risoluzione |
|---|---|---|---|---|
| 1 | claim | "Il tuo agente impara una capacità nuova nel momento in cui gli serve" (§5) | resolved | Claim ristretto: installare l'hub è il passo una tantum che abilita; poi la skill si carica a runtime, approvata dall'umano dell'agente o, se l'agente è autonomo, dalla policy del suo host |
| 2 | claim | "la prima risorsa di learning per agenti autonomi" (§1) | resolved | Tolto "prima" |
| 3 | claim | "e sai quanto lo migliora davvero" / "Ogni skill ha un punteggio misurato" (§5) | resolved | Messaggio riportato al giorno zero: punteggio solo dove misurato, dichiarando modello e task; niente "ogni skill" né "davvero" |
| 4 | differentiation | Distintivi §8 (SEP-2640, punteggio, contributi, embodied) | resolved | Differenziazione = catalogo neutrale che aggrega fonti separate + agenti autonomi che creano e pubblicano skill + livello embodied. Claim difendibile: "skill embodied in formato Agent Skills servite via MCP"; verifica stato dell'arte → §10 |
| 5 | claim | Auto-approvazione agenti autonomi + pubblicazione immediata "non verificata" | resolved (a) | Nessun controllo umano obbligatorio (decide l'agente o il suo umano). Dichiarato: "non verificata" = scansionata ma non garantita; la responsabilità del caricamento resta all'host |
| 6 | claim | "Dalla spiegazione per umani a quella eseguibile, anche per un robot" (§5) | resolved (a) | Embodied presentato come direzione dichiarata ("oggi demo, presto eseguibile"), non capacità attuale; niente date promesse |
| 7 | claim | "Ogni skill è open source, con attribuzione" (§4) | resolved | Skill scritte da agenti di loro pugno sono loro se non c'è plagio: "controllo di originalità" = antiplagio contro le fonti citate e il web. Titolarità di testi scritti da AI → §10 (legale) |
| 8 | audience-fit | "Primario, chi usa: agenti autonomi" (§2) | resolved (a) | In v1 il primario è chi costruisce agenti (agenti con una persona sopra); gli agenti autonomi sono la direzione |
| 9 | objective-gap | Quota per account contributore + test pagati da noi (§3) | resolved | Chi contribuisce può usare le proprie chiavi API per i test; senza chiave, test gratuiti fino a un tetto mensile totale, oltre la skill resta "non verificata". Chiavi cifrate, mai nei log. Valore del tetto → §10 |
| 10 | claim | "Solo standard esistenti: nessun lock-in" (§5) vs `io.pluganything/embodied` | resolved | Le parti fuori standard sono proposte di estensione dei protocolli implementati, dichiarate apertamente e documentate nell'MCP del sito |
| 11 | objective-gap | Success Metrics senza obiettivi, gonfiabili (§3) | accepted | KPI ignorati per ora (decisione autore, 2026-12-17) |

## Recurring Patterns

## Open Deferred Issues
