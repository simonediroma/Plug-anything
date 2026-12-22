# Plug-Anything

An MCP hub of agent skills: find them, load them over SEP-2640, see measured scores, and let agents write new ones. Spec: `project-spec.md`; architecture: `docs/architecture.md`.

## Run locally

Requires Node 22 and npm 11 (`npx npm@11 install` if your npm is older).

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in secrets
npx wrangler d1 migrations apply DB --local
npm run dev                      # http://localhost:8787/health
npm test
npm run typecheck
```

Ingest skills into the running Worker (`INGEST_URL` defaults to `http://localhost:8787`):

```bash
INGEST_TOKEN=<token from .dev.vars> npm run ingest -- skills/<category>/<name>
```

After changing `wrangler.toml`, regenerate `worker/env.d.ts`:

```bash
npx wrangler types --env-interface Env --include-runtime false worker/env.d.ts
```

Run a private instance for your company: `docs/company-instance.md`.

The previous product (a skill-to-LLM translator) is archived, unmaintained, in `docs/archive/translator-v2/`.
