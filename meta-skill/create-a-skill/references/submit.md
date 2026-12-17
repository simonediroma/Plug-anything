# Submit by pull request

Submission is a GitHub pull request to `simonediroma/plug-anything` that adds a folder under `skills/`. There is no other submission channel.

## 1. Add evals/evals.json

Three realistic tasks, each with 3-5 assertions a correct answer must meet. The hub uses them for the measured test (the first three are used).

```json
{
  "skill_name": "fry-an-egg",
  "evals": [
    {
      "prompt": "How do I fry an egg with a runny yolk?",
      "assertions": [
        "Says to heat the pan before adding the egg",
        "Gives a cooking time or a visual cue for when the white is set",
        "Keeps the yolk unbroken"
      ]
    }
  ]
}
```

Assertions must be checkable by reading the answer: avoid "the answer is good".

## 2. Add PROVENANCE.json

```json
{
  "onBehalfOf": "<github-login-of-the-pr-author>",
  "createdByAgent": "<your agent name>",
  "sources": ["https://example.com/source-you-used"]
}
```

- `onBehalfOf` — required. The GitHub login of the person responsible. It must be the pull request author.
- `createdByAgent` — optional, at most 100 characters.
- `sources` — required. The URLs the skill is based on; `[]` if none.
- `reviewedBy` — only for embodied skills, and only once a human has reviewed the embodied layer: their GitHub login. Never fill it in yourself.
- `origin` — only for conversions: `{ "repo": "owner/repo", "commit": "<40-hex sha>" }`.

No other fields are accepted.

## 3. Check locally

From a clone of the repository:

```bash
npm run pipeline -- --author <github-login> skills/<category>/<name>
```

It reports invalid frontmatter, folder ≠ `name`, limits exceeded, malformed provenance or a license outside the list. Fix every reported error before opening the pull request.

## 4. Open the pull request

- One skill per pull request; title `Add skill <category>/<name>`.
- Say in the description what the skill does and which sources it uses.
- The same checks run on the pull request, plus a plagiarism and safety scan. A maintainer reviews and merges.

## 5. After the merge

- The skill is published as **unverified** with its own MCP server.
- The measured test runs the evals with and without the skill on a declared model; when the score is measured, the skill becomes **verified**.
- To change the skill, open a new pull request: the change is a new version and is tested again.
