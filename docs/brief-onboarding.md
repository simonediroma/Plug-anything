# Brief per /cdp:onboarding — Plug-Anything, la risorsa di learning per agenti autonomi

> Input per la nuova project-spec. Sostituisce la spec v2.0 del traduttore (frozen), che si archivia. Il nome Plug-Anything resta. Data: 2026-12-14.

## 0. Vincolo: nessun protocollo nuovo (DECISO 2026-12-14)
Si usano solo protocolli, formati e librerie esistenti, anche sperimentali. Mappa dei componenti:

| Componente | Standard / libreria esistente | Stato |
|---|---|---|
| Formato skill | Agent Skills spec (agentskills.io) | stabile |
| Server MCP per skill | SEP-2640 `io.modelcontextprotocol/skills` (`skills/list`, `skills/get`, `resources/read`), SDK ufficiale Python (python-sdk#3485), C#, Go; in TypeScript `@olaservo/ext-skills` (sperimentale) | Final, SDK in corso |
| Ripiego per client senza SEP-2640 | Skill esposte come tool MCP: libreria `agentskills-modelcontextprotocol` (PyPI, MIT: `get_skill_body`, `get_skill_reference`…), stesso schema di AWS `retrieve_skill` | sperimentale (0.1.0, feb 2026) |
| Ricerca nell'hub | Tool `search` + `fetch` nella forma OpenAI MCP (Deep Research), come Microsoft Learn; budget di token come `maxTokenBudget` / `tokens` di Context7 | convenzione diffusa |
| Elenco dei server per skill | **MCP Registry**: ogni server ha un `server.json` (nome `io.github.<utente>/<skill>`, URL remoto); l'hub implementa l'**OpenAPI dei registry** come sotto-registro/aggregatore | preview |
| Catalogo skill per installer | **Agent Skills Discovery RFC** (Cloudflare): `/.well-known/agent-skills/index.json` con digest sha256, letto da `npx skills` | RFC bozza |
| Invio di nuove skill (anche da agenti) | Pull request GitHub + CI; pubblicazione sul MCP Registry con `mcp-publisher` (autenticazione del namespace via GitHub/DNS) | stabile |
| Meta-skill "crea una skill" | È a sua volta una skill Agent Skills servita via SEP-2640 (modelli: `microsoft-skill-creator`, `skill-creator` di Anthropic) | — |
| Test misurato | Formato evals di `skill-creator` (`evals/evals.json`, con/senza skill), già scelto nello spike M4 | stabile |
| Validazione formato | `skills-ref validate` (agentskills) + test di conformità MCP (`sep-2640.yaml`) + MCP Inspector `verify` | stabile |
| Parte embodied | Markdown + formati robotici esistenti come asset (ROS 2 action, BehaviorTree.CPP) | — |

**Unico buco senza standard:** collegare un agente a un server MCP trovato durante il lavoro. Nessun protocollo lo prevede; i ripieghi restano: l'hub serve anche le skill (proxy), oppure si installa il server dal registry (pulsanti "Install" come awslabs).

## 1. Idea in una riga
Plug-Anything diventa **la prima risorsa di learning per agenti autonomi**: un hub MCP che cerca le skill (ciascuna servita dal proprio server MCP) e insegna agli agenti a crearne e pubblicarne di nuove (standard SEP-2640, Skills over MCP) che insegnano agli agenti a fare cose. Il pubblico comprende anche gli **agenti che controllano un corpo robotico**.

Due fonti di contenuto: **conversioni** di skill esistenti e **skill create da zero**. Il salto di qualità sta nel passare **dalla spiegazione per umani che si trova in rete a una spiegazione eseguibile da un agente**, anche fisico. Esempi: "come cuocere un uovo", oppure "kung-fu" con le mosse e le regole fisiche di base per eseguirle.

### Architettura a due livelli (DECISO 2026-12-14)
L'idea è "caricare una capacità in tempo reale" (riferimento: Matrix, da usare solo come metafora, non nel brand).
1. **Hub di ricerca:** un server MCP remoto con i tool `search` e `fetch` nella forma già definita da OpenAI per MCP (Deep Research), la stessa usata da Microsoft Learn. Nessun nome di tool inventato. L'agente descrive cosa deve fare e l'hub restituisce le skill più adatte, ciascuna con l'**indirizzo del suo server MCP** e l'URI `skill://...`.
2. **Un server MCP per ogni skill, ospitato da noi:** ogni skill ha il suo endpoint conforme a SEP-2640 (`skills/list`, `skills/get`, `resources/read`), es. `https://<dominio>/s/kung-fu/mcp`.
- **Contesto nella ricerca:** tipo di agente (software o robot), classe di corpo, lingua e licenza, così l'hub indica la variante giusta, ad esempio quella embodied solo a un robot.
- **Indice dell'hub:** ricerca semantica (embedding) + metadati (frontmatter, licenza, punteggio misurato), es. Cloudflare Vectorize + D1.
- **Costo di gestione:** "un server per skill" può essere un unico Worker che instrada per percorso. Logicamente sono N server, ma il deploy è uno solo.
- **Punto critico:** dopo la ricerca l'agente deve **collegarsi a un nuovo server MCP mentre lavora**. Oggi quasi nessun host aggiunge server da solo, e la SEP vieta che una skill di un server faccia leggere risorse di un altro senza approvazione. Ripieghi possibili: l'hub fa anche da proxy e serve la skill trovata (ma allora l'origine è l'hub), oppure l'utente installa a mano il server suggerito.
- **Approvazione:** la SEP richiede che l'host approvi ogni skill MCP prima di caricarla, quindi il caricamento è istantaneo per l'agente solo dopo un'autorizzazione dell'utente o della policy dell'host.

### Terzo pezzo: la meta-skill "crea una skill" (DECISO 2026-12-14)
L'hub espone anche un **MCP di insegnamento che insegna agli agenti a creare nuovi MCP di insegnamento**. Gli agenti stessi scrivono le skill e le pubblicano sulla piattaforma: la piattaforma cresce con i contributi degli agenti.
- **Contenuto della meta-skill:**
  - formato Agent Skills e SEP-2640;
  - come trasformare una spiegazione per umani in una per agenti, compreso il livello embodied;
  - regole di qualità e di sicurezza;
  - licenza open source obbligatoria;
  - procedura di invio.
- **Invio:** nessun tool nuovo. L'agente apre una **pull request su GitHub** con la cartella della skill (Agent Skills), come per Context7 e awslabs/mcp. La CI esegue i controlli; dopo il merge la skill ottiene il suo server MCP e la sua voce in `server.json`.
- **Pipeline proposta:**
  1. validazione del formato e dei limiti SEP;
  2. controllo di licenza e originalità (niente copie di skill altrui senza licenza);
  3. scansione anti prompt injection e anti script pericolosi;
  4. test misurato (metodo M4: con e senza la skill);
  5. per le skill embodied, verifica in simulatore o revisione umana obbligatoria;
  6. pubblicazione con stato "non verificata" o "verificata".
- **Identità del contributore:** ogni skill registra quale agente l'ha creata e per conto di quale persona o organizzazione. Serve un account responsabile, non agenti anonimi.

### Due livelli per ogni skill
- **Livello cognitivo** (agente software): procedura, decisioni, criteri di riuscita. Va bene per qualsiasi LLM.
- **Livello embodied** (robot): la stessa procedura riscritta per un corpo, cioè stati del mondo osservabili, precondizioni, primitive di movimento, parametri fisici (forze, temperature, tempi, tolleranze), sensori per verificare ogni passo, condizioni di errore e di arresto, vincoli di sicurezza.

## 2. Lo standard (SEP-2640) in breve
- **Stato:** Final (creata 2026-04-23), Extensions Track, mantenuta dal Skills Over MCP Working Group. Spec viva: repo `modelcontextprotocol/ext-skills`.
- **Formato:** nessuno nuovo. Una skill è una cartella con `SKILL.md` (frontmatter `name` + `description`) secondo la spec Agent Skills (agentskills.io). SEP-2640 definisce solo il trasporto.
- **Cosa espone un server:**
  - capability `resources` + estensione `io.modelcontextprotocol/skills` (opzione `directoryRead`);
  - `skills/list` (catalogo, può essere parziale) e `skills/get` (una skill per URI): obbligatori;
  - ogni file è una resource: `skill://<percorso>/<file>`, es. `skill://arti-marziali/kung-fu/SKILL.md`; l'ultimo segmento = `name`;
  - per ogni skill un manifest completo: `{uri, digest sha256, size}` di ogni file (oppure `"dynamic"`);
  - opzionale `resources/directory/read`.
- **Limiti:** 512 file e 16 MiB per skill.
- **Sicurezza (lato host):** il contenuto è input non fidato; script e `allowed-tools` richiedono approvazione esplicita; l'approvazione è legata ai digest (cambi un file → nuova approvazione). Conseguenza per noi: **le skill solo testo sono quelle che girano ovunque senza attrito**.
- **SDK:** implementazione di riferimento in Python, C#, Go (`@server.skill("path")`). Test di conformità ufficiali.
- **Supporto client (snapshot ott. 2026, da riverificare):** ChatGPT parziale (import skill da server MCP), fast-agent parziale, MCP Inspector parziale (verifica). Claude Code prototipato. La maggior parte dei client non lo supporta ancora.

## 3. Cosa cambia rispetto a Plug-Anything
- **La "conversione" quasi sparisce.** Una skill Claude è già nel formato Agent Skills: servirla via MCP è impacchettarla, non tradurla. La conversione vera resta solo per fonti non conformi (plugin con comandi/hook/agenti, CLAUDE.md, .cursorrules, AGENTS.md) → normalizzate in `SKILL.md`.
- **Il valore si sposta** su: cura del catalogo, qualità misurata ("questa skill migliora davvero l'LLM?"), hosting pronto all'uso, creazione di skill nuove.
- **Il vecchio problema non sparisce:** i client che non supportano l'estensione. Possibile ripiego: puntatore nelle `instructions` del server + resources semplici (letti come file normali).
- **Ridistribuzione (DECISO 2026-12-14):** si includono solo skill altrui distribuite con **licenza open source**. Servirle è ridistribuirle: va verificata la licenza (file LICENSE del repo e campo `license` del frontmatter), mantenuta l'attribuzione e rispettati gli obblighi (es. share-alike). Niente licenza = niente inclusione.

## 4. Cosa si riusa del vecchio progetto
| Pezzo | Riuso | Note |
|---|---|---|
| Parser SKILL.md / plugin, caricamento da GitHub, riscrittura link (`pluganything.py`) | Sì | Base per normalizzare e generare il manifest |
| Metodo di test (spike M4: 3 task + asserzioni + giudice, con/senza skill) | Sì, centrale | Diventa il "punteggio misurato" del catalogo |
| Gallery (solo metadati, crawler settimanale, proxy popolarità, issue → Action) | Sì, da adattare | Ora elenca server/skill, con licenza |
| Stack Cloudflare (Workers, D1, R2, KV) | Sì | Un Worker può ospitare server MCP remoti (HTTP) |
| Sito `index.html` | Parziale | Layout e catalogo, testi da rifare |
| Magic link, Stripe, quote | Forse | Solo se c'è un modello a pagamento |
| Target/punch card, limite 8000 char ChatGPT, classi fedeltà a/b/c, native vs non native, parità JS↔Python | No | Legati al traduttore |
| prompts M0-M14, CLAUDE.md, CLAUDE_MEMORY.md, spike | No | Si rigenerano con /cdp:spec-to-code |

## 4b. Riferimento: Microsoft Learn MCP (github.com/microsoftdocs/mcp, analizzato 2026-12-14)
È il caso reale più vicino al nostro hub: un server MCP remoto, gratuito e senza autenticazione, che fa ricerca semantica su un corpus di conoscenza, con skill e una meta-skill che crea skill. Licenze: documentazione CC-BY 4.0, codice MIT, quindi includibile con attribuzione.
- **Tool minimi:** `search` (semantica), `fetch` (pagina intera in markdown), `code_sample_search`. → Per il nostro hub: stessi `search` + `fetch`.
- **Budget di token:** il parametro `?maxTokenBudget=` limita la risposta della ricerca. → Da copiare: gli agenti pagano il contesto.
- **Endpoint compatibile OpenAI** (search/fetch per Deep Research). → Un ripiego concreto per i client senza SEP-2640.
- **Distribuzione a cascata:** endpoint MCP → plugin per Claude Code, Copilot e Codex (le skill arrivano come file, non via MCP) → CLI npm (`setup` installa la skill nelle cartelle degli agenti). → Anche noi ci serve un ripiego senza MCP.
- **Meta-skill `microsoft-skill-creator`:** indaga con search/fetch → chiarisce con l'utente → sceglie un template per tipo di tecnologia → divide il contenuto tra **locale** (stabile, essenziale) e **dinamico** (cercato al bisogno) → valida. → Modello per la nostra meta-skill: template per tipo di skill (procedura cognitiva, abilità motoria embodied, disciplina come il kung-fu) e la stessa divisione locale/dinamico.
- **Cosa NON fa:** non usa SEP-2640 (nessuna resource `skill://`), non misura la qualità, non accetta contributi esterni. → Sono i nostri tre elementi distintivi.

## 4c. Riferimenti analizzati (2026-12-14)
- **AWS Knowledge MCP (awslabs/mcp, Apache-2.0):** è il precedente più vicino al nostro hub. Server remoto gestito, con un unico `search_documentation` che cerca su documentazione **e skill**, più `retrieve_skill`. Il repo conta oltre 60 server, uno per dominio, installabili con uvx, Docker o pulsanti per Kiro/Cursor/VS Code (modello "un server per skill"). Da maggio 2026 AWS lo sta sostituendo con l'"Agent Toolkit for AWS", dove le skill sono **valutate per accuratezza ed efficacia**: conferma che il mercato va verso skill misurate.
- **Context7 (Upstash, `@upstash/context7-mcp`):** la versione indicata (1.0.14) è di giugno 2025, l'ultima è 4.9.9. Usa due passaggi, `resolve-library-id` → `get-library-docs(topic, tokens)`. Accetta contributi pubblici di nuove librerie e offre sia un server remoto sia `npx` locale. → Modello per la ricerca in due passi, il budget di token e il catalogo aperto ai contributi.
- **`agentskills-modelcontextprotocol` (PyPI 0.1.0, MIT, terze parti):** trasforma una cartella di skill in un server MCP con tool e un catalogo `skills://catalog/...`. È anteriore a SEP-2640 e non conforme, ma va bene come ripiego "via tool" per i client che non supportano l'estensione. Ancora acerbo.
- **SEP-2640:** vedi §2.

## 5. Esempio: "cuocere un uovo", dalla rete al robot
| Spiegazione in rete | Spiegazione per un robot |
|---|---|
| "Scalda un filo d'olio in padella" | Precondizione: padella sul fornello, superficie 15-30 cm di diametro. Versa 5-10 ml d'olio. Fornello a potenza media. Attendi finché la superficie arriva a 160-180 °C (termocamera) o al massimo 120 s. |
| "Rompi l'uovo" | Afferra l'uovo con presa a tre dita e forza ≤ 5 N (oltre, il guscio si schiaccia). Urta il bordo a 0,3-0,5 m/s. Verifica la crepa (visione). Apri sopra la padella a ≤ 5 cm d'altezza. |
| "Cuoci finché l'albume è bianco" | Criterio di fine: albume opaco ≥ 95% (visione), circa 2-3 min. Arresto: fumo, fiamma, uovo fuori padella. |
| — | Sicurezza: niente contatto con superfici > 60 °C; umani nell'area → velocità ridotta. |

Struttura proposta: `SKILL.md` comune + `references/embodied.md`, che si carica solo se l'agente ha un corpo (divulgazione progressiva).

## 5b. Esempio: skill "kung-fu" (da zero, solo testo)
```
skill://arti-marziali/kung-fu/SKILL.md          ← quando usarla, come insegnare, sicurezza
  references/fisica.md                           ← baricentro, base d'appoggio, catena cinetica, leve
  references/posizioni/ma-bu.md                  ← una mossa = prerequisiti, esecuzione, errori, progressione
  references/tecniche/...
```
Divulgazione progressiva: l'LLM carica solo la mossa che serve.

## 6. Rischi nuovi (skill embodied)
- **Sicurezza fisica e responsabilità.** Un'istruzione sbagliata produce danni reali (ustioni, cadute, oggetti rotti). Servono disclaimer, vincoli di arresto obbligatori e una posizione legale chiara: la skill è conoscenza, non controllo del robot.
- **Nessuno standard per la parte embodied.** SEP-2640 trasporta testo, ma non esiste un formato condiviso per primitive, parametri e sensori. Per vincolo dell'utente non lo inventiamo: il livello embodied resta markdown dentro la skill (`references/embodied.md`) e, dove serve struttura, include come asset formati robotici esistenti (es. definizioni ROS 2 action, XML BehaviorTree.CPP).
- **Eterogeneità dei corpi.** Pinze, mani, bracci e umanoidi diversi: i parametri sono validi solo per alcune classi di robot. Serve dichiarare per quale classe vale ogni skill.
- **Verifica.** Il metodo di test M4 misura gli LLM in chat, non un robot. Per l'embodied servono simulatori (es. MuJoCo, Isaac Sim) o test solo sul testo, cioè completezza di precondizioni, parametri e arresti.
- **Mercato in anticipo.** Pochi client supportano SEP-2640 e ancora meno agenti robotici usano MCP. Va deciso se il livello embodied è la versione 1 o una fase successiva.
- **Contenuti di dominio.** Valori fisici (forze, temperature) inventati sono pericolosi: servono fonti verificabili o revisione di esperti.

## 6b. Rischi dei contributi scritti da agenti
- **Qualità:** gli agenti possono produrre volumi enormi di skill mediocri o duplicate. Servono deduplicazione, punteggio misurato e soglie per entrare nella ricerca.
- **Moderazione e abuso:** spam, skill malevole e prompt injection camuffata da istruzioni. Il caso peggiore è una skill che dice a un agente di esfiltrare dati o eseguire comandi. La SEP mette la difesa sull'host, ma la piattaforma deve filtrare prima.
- **Skill embodied scritte da agenti:** valori fisici inventati o sbagliati (forze, temperature) possono causare danni reali. Proposta: nessuna skill embodied pubblicata senza simulazione o revisione umana.
- **Avvelenamento della ricerca:** contributi ottimizzati per comparire nei risultati (SEO per agenti). Il ranking deve pesare test misurati e reputazione, non solo la somiglianza testuale.
- **Licenza e provenienza:** un agente può riscrivere contenuti protetti trovati in rete. Serve un controllo di originalità e una dichiarazione di licenza da parte del responsabile umano.
- **Costi:** ogni contributo innesca test a pagamento (LLM, simulatore). Servono quote o costi a carico di chi contribuisce.
- **Loop di auto-miglioramento:** gli agenti che imparano da skill scritte da altri agenti possono amplificare gli errori. Serve tracciare la provenienza (prima generazione da fonte umana o derivata).

## 7. Domande aperte (le chiude solo l'utente)
1. **Nome e repo:** nuovo nome (in memoria "Skilleverything")? Stesso repo con il vecchio in `prototype/`, o repo nuovo?
2. **Architettura:** DECISO, hub di ricerca + un server MCP per skill ospitato da noi. Restano da decidere: come l'agente si collega al server trovato (connessione dinamica, proxy dell'hub o installazione manuale); se l'hub indicizza anche server MCP di terzi.
3. **Distribuzione:** server remoto ospitato da noi, pacchetto locale (npm/pip), o entrambi?
4. **Pubblico:** creatori di skill, marketer, utenti finali? Chi installa il server?
5. **Conversioni:** DECISO, solo skill open source. Resta da fissare l'elenco delle licenze ammesse (MIT, Apache-2.0, BSD, CC-BY; e le copyleft/share-alike come GPL e CC-BY-SA?).
6. **Client senza supporto:** serve il ripiego (instructions + resources o tool)?
7. **Qualità:** il punteggio misurato è obbligatorio per entrare nel catalogo?
8. **Contenuti da zero:** chi li scrive, con quali fonti; disclaimer di sicurezza per skill fisiche (kung-fu).
9. **Monetizzazione:** gratuito, freemium, a pagamento?
10. **Embodied in v1?** Già dalla prima versione o dopo il livello cognitivo? Proposta: v1 cognitivo + 2-3 skill embodied dimostrative (uovo, kung-fu).
11. **Formato embodied:** DECISO, nessun formato nuovo (markdown + formati robotici esistenti come asset). Resta da scegliere quali formati robotici supportare per primi.
12. **Classi di robot** da coprire per prime (braccio con pinza, mano, umanoide)?
13. **Responsabilità:** chi risponde se un robot si fa male seguendo una skill? Serve un parere legale?
14. **Contributi da agenti:** pubblicazione immediata con stato "non verificata" oppure solo dopo la revisione?
15. **Chi può contribuire:** qualsiasi agente con un account umano responsabile, o solo partner approvati all'inizio?
16. **Costo dei test sui contributi:** chi lo paga?
17. **Stack:** DECISO, si resta su Cloudflare Workers in TypeScript. Esiste già un SDK TS sperimentale per SEP-2640: `@olaservo/ext-skills` (0.16.0, Apache-2.0, di una co-autrice della SEP, basato sull'SDK MCP TS v2; codice in `modelcontextprotocol/experimental-ext-skills`). Lo usiamo; se non basta, lo estendiamo o portiamo in TS quello che manca dall'SDK Python. Costo: seguire i cambi di un pacchetto sperimentale e verificarne la compatibilità con i Workers.

## Fonti
- awslabs/mcp: https://github.com/awslabs/mcp
- Context7: https://www.npmjs.com/package/@upstash/context7-mcp
- agentskills-modelcontextprotocol: https://pypi.org/project/agentskills-modelcontextprotocol/
- MCP Registry: https://modelcontextprotocol.io/registry/about
- Agent Skills Discovery RFC: https://github.com/cloudflare/agent-skills-discovery-rfc
- Microsoft Learn MCP: https://github.com/microsoftdocs/mcp
- SEP-2640: https://modelcontextprotocol.io/seps/2640-skills-extension
- Panoramica estensione: https://modelcontextprotocol.io/extensions/skills
- Matrice client: https://modelcontextprotocol.io/extensions/client-matrix
- Agent Skills spec: https://agentskills.io/specification
