# Risk Register — Plug-Anything

## Verdict

| Artifact | Verdict | Date |
|---|---|---|
| project-spec.md | proceed | 2026-12-09 |

## The principal risk

Dopo il ciclo 1 la promessa centrale poggia interamente su uno strato di test automatico che ancora non esiste: deve far girare davvero ogni skill su LLM diversi, con un costo per conversione sostenibile e un backend che gestisca account, quote e pagamenti. Se quei test risultano troppo costosi o poco affidabili, il prodotto torna a essere una stima statica e la promessa non regge.

## Risks

| # | Artifact | Category | Risk | Sev | Prob | Basis | Triage proposed | Triage confirmed | Cheapest test | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| R1 | project-spec.md | claim | Un test sbagliato per colpa nostra (conversione difettosa) pubblica un punteggio basso accanto al nome di un autore che non ha chiesto nulla | M | M | Gallery alimentata dal crawler senza consenso; test non ancora esistenti | ACCEPT | ACCEPT | Rifare a mano 3 conversioni di repo noti e confrontare il punteggio con l'esito reale | accepted · 2026-12-09 |
| R2 | project-spec.md | hierarchy | Dopo le modifiche del ciclo (test, pagamento, analizzatore + convertitore, solo LLM non nativi) la gerarchia dei messaggi §5 non corrisponde più al prodotto | L | H | [not yet attacked] | MONITOR | MONITOR | Rileggere §5 dopo /cdp:integrate e verificare che ogni messaggio di supporto abbia una funzione corrispondente | open · cycle 1 |
| R3 | project-spec.md | channel | Il crawler ordina per stelle + fork, ma l'obiettivo dichiarato era i repo "più scaricati": il proxy potrebbe scegliere repo popolari ma poco usati | L | M | [not yet attacked] | MONITOR | MONITOR | Confrontare le prime 15 posizioni con un ordinamento per attività recente (commit/issue) | open · cycle 1 |

## Act now

Nessuno.

## Monitor

- **R2** — segnale: un messaggio di §5 senza funzione corrispondente in §3 dopo l'integrazione.
- **R3** — segnale: più di un terzo dei repo in gallery senza commit negli ultimi 60 giorni.

## Accepted

- **R1** — motivo: "sono repo pubblici" (autore, 2026-12-09). Mitigazione parziale: la gallery mostra solo risultati di test reali.

## Declassamenti

## Retired
