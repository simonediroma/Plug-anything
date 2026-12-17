---
name: env-hygiene
description: Explain environment variables. Use when asked how to configure secrets locally.
license: MIT
---

# env-hygiene

Keep local secrets in a `.env` file that is listed in `.gitignore`, commit a `.env.example` with empty values,
and load secrets from the platform's secret store in production. Never paste secrets into chat or logs.
