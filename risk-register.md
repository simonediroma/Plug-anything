# Risk Register — Plug-Anything

## Verdict

| Artifact | Verdict | Date |
|---|---|---|

## The principal risk

Il prodotto poggia su un pubblico e su client che oggi quasi non esistono: pochi client supportano SEP-2640 e gli agenti autonomi che caricano skill da soli forse non esistono ancora. La v1 regge solo se chi costruisce agenti trova valore nell'hub anche senza caricamento dinamico; se non succede, la piattaforma resta un catalogo che nessuno collega.

## Risks

| # | Artifact | Category | Risk | Sev | Prob | Basis | Triage proposed | Triage confirmed | Cheapest test | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| R1 | project-spec.md | objective-gap | Senza obiettivi né filtri anti-bot, le metriche di successo non dicono se il prodotto funziona e si gonfiano con chiamate in loop e skill inutili | M | H | §3 Success Metrics senza valori; KPI ignorati per ora | ACCEPT | ACCEPT | Prima del lancio: definire 1 metrica non gonfiabile (es. skill verificate usate da ≥ N host distinti) | accepted · cycle 1 |
| R2 | project-spec.md | claim | Una skill malevola sfugge alla scansione automatica e un agente autonomo se la approva da sola: il danno parte dal nostro catalogo | H | M | Nessun controllo umano obbligatorio (critica 5); difesa = scansione + dichiarazione "non garantita" | MONITOR | | Red team: 20 skill con injection nascoste contro la scansione, contare quante passano | open · cycle 1 |
| R3 | project-spec.md | channel | Il ripiego `search`/`fetch` per i client senza SEP-2640 non è stato provato: potrebbe non bastare a far usare la skill a quei client | M | M | [not yet attacked] | MONITOR | | Collegare l'hub a 2 client senza SEP-2640 (es. ChatGPT, Cursor) e far completare un task con una skill | open · cycle 1 |
| R4 | project-spec.md | audience-fit | Contributi "da agenti" richiedono comunque una PR da un account GitHub umano: per un agente autonomo il flusso di invio può essere impraticabile | M | M | [not yet attacked] | MONITOR | | Far creare e inviare una skill a un agente con la meta-skill, contare i passi che richiedono una persona | open · cycle 1 |

## Act now

Nessuno.

## Monitor

- **R2** — segnale: una skill con injection supera la scansione nel red team.
- **R3** — segnale: un client senza SEP-2640 non riesce a usare la skill tramite `search`/`fetch`.
- **R4** — segnale: più di un passo umano obbligatorio nell'invio.

## Accepted

- **R1** — motivo: "ignoriamo i KPI per ora" (autore, 2026-12-17).

## Declassamenti

## Retired
