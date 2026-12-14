# Demolition History

## Summary Metrics

| Metric | Value |
|--------|-------|
| Total cycles run | 1 |
| Total issues raised | 7 |
| Issues resolved | 6 |
| Issues integrated | 6 |
| Issues deferred | 0 |
| Issues accepted as limitations | 1 |

## Cycle Log

| Cycle | Date | Target Version | Persona | Issues Raised | Resolved | Deferred |
|-------|------|----------------|---------|---------------|----------|----------|
| 1 | 2026-12-09 | v1.0 | Il giornalista | 7 | 6 (+1 accettato) | 0 |

### Ciclo 1 — risoluzioni (integrate in v2.0, 2026-12-09)

| # | Categoria | Claim attaccato | Esito | Risoluzione |
|---|---|---|---|---|
| 1 | claim | "…e sai già in anticipo quanto funzionerà" | integrated | Il punteggio sarà verificato da uno **strato di test automatico** su ogni skill, non solo stimato |
| 2 | objective-gap | "Budget zero" + fedeltà misurata in fase 2 | integrated | Cade "budget zero": **costo stimato per ogni conversione**. In locale paga l'utente (sue chiavi API); sul sito 4-5 conversioni testate gratuite, le più costose a pagamento |
| 3 | differentiation | "Nessuno dei concorrenti offre (b)" / SKILL.md nativo nei tool principali | integrated | Prodotto **analizzatore + convertitore**; aggiunti i modelli **open-weight**. Ricerca concorrenza superficiale → §10 |
| 4 | claim | "Ogni punch card supera i due test CDP" | integrated | Perimetro ridotto: **prendere un artefatto, passarlo a un LLM e renderlo capace di farlo, solo per gli LLM/ambienti senza un modo nativo**. Frase assoluta ritirata |
| 5 | objective-gap | "Nessun backend" vs gratuito/pagamento | integrated | Cade il vincolo: **il sito ha un backend** (account, conteggio, pagamenti, custodia chiavi). Scelta del backend, costi e GDPR → §10 / architettura |
| 6 | claim | Gallery con punteggi su repo di terzi via crawler | integrated + accepted | Gallery mostra **solo risultati di test reali**. Inclusi **solo repo pubblici, senza consenso** dell'autore (limite accettato) |
| 7 | audience-fit | Pubblico secondario (marketer) senza percorso | integrated | Aggiungere alla spec il **percorso del marketer** passo per passo per ChatGPT, Muse, Dots |

Fuori ciclo, integrati in v2.0: nuovi target **Muse (Meta), Dots (OpenAI), Duet (Anthropic)** (vedi cdp-memory.md, Open Promises).

## Recurring Patterns

[No patterns identified yet.]

## Open Deferred Issues

| Issue | Cycle | Context | Reason for Deferral |
|-------|-------|---------|---------------------|
| | | | |

## Accepted Limitations

| Limitation | Cycle | Rationale |
|------------|-------|-----------|
| La gallery include repo pubblici trovati dal crawler senza consenso dell'autore | 1 | "Sono repo pubblici" (autore) |
