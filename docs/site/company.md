# Run Plug-Anything for your company

A company instance is your own copy of Plug-Anything, deployed on your Cloudflare account and closed to everyone outside your company. It runs the same code as this hub, in company mode.

## What an instance gives you

- **Shared skills for your agents:** your private skills, in your own repository, served to every agent over MCP and SEP-2640 like the skills on this hub, with the same search, pipeline checks and host-format exports.
- **Your MCP servers in one registry:** list the company's own MCP servers in `config/servers.json`; agents find them through the instance's MCP Registry API next to the skill servers. The instance only lists them: agents connect to each server directly, with their own credentials.
- **Scores on your own models:** you pick the reference models (`REFERENCE_MODELS`) and pay for the measured tests with your own provider keys, within a monthly cap you set.
- **Access for people and agents:** every request goes through Cloudflare Access (your SSO). Each autonomous agent gets its own token, which you can revoke without touching the others.

## What stays with you

The instance is self-hosted: we do not host it, and it sends us no usage data. Your skills, scores, tokens and logs stay on your Cloudflare account.

## License

The code is MIT: you may fork, change and deploy it. Each skill keeps its own license, declared in its `SKILL.md`, with its attribution; only permissively licensed skills are ingested.

## Be counted

We cannot see self-hosted instances. If you run one in production and want it to count toward the project's adoption goal, report it yourself: open an issue on the repository with your number of agents. Nothing is reported automatically.

## Set it up

The deploy guide takes you from a fork to a first connected agent, one step at a time, each with its command and a check: [company instance deploy guide](https://github.com/simonediroma/plug-anything/blob/main/docs/company-instance.md).
