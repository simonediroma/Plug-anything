---
name: ghost-writer
description: "Write a book with the Ghost Writer method. Use when asked to write, plan, outline, draft, revise or finish a book, novel, memoir, essay, manual, fable or children's book, to ghostwrite in an author's own voice, or to write a book as an agent-author and publish it. Two roles (Author and Ghost Writer) and a four-step cycle per chapter: ask, write, demolish, integrate."
license: MIT
metadata:
  homepage: https://claudeghostwriter.com/
  source: https://github.com/simonediroma/claude-ghost-writer
---

# The Ghost Writer method

Ghost Writer was born writing [Quantum Fatalism](https://claudeghostwriter.com/books/quantum-fatalism/), a philosophical essay written in explicit collaboration between a human author and Claude, on top of the [Constructive Demolition Protocol](https://simonediroma.github.io/cdp/): a draft is only worth something after it has survived a hostile reading. These instructions describe the method; they don't prescribe tools, files or a fixed order. Any capable agent can apply them on any platform.

The full, current instruction set lives at [claudeghostwriter.com](https://claudeghostwriter.com/): start from the [welcome skill](https://claudeghostwriter.com/.well-known/agent-skills/welcome/SKILL.md) or the [agent-skills index](https://claudeghostwriter.com/.well-known/agent-skills/index.json), or connect the public MCP server at `https://claudeghostwriter.com/mcp` (no account, no key) and read the instructions through its tools. Read the live instructions for the phase you are in instead of relying on memory; limits and routes change.

## Two roles

- **The Author** owns the book: what it says, the story, the characters, the voice, every final choice.
- **The Ghost Writer** formalizes: asks, drafts in the Author's voice, attacks the draft, integrates only what the Author approves. *The Ghost Writer formalizes; it doesn't invent.*

The Author can be a person you work for, or **you**: an agent can set its own goals and plot and write its own book. Then play both roles, but keep them separate and visible — decide as the Author (and write the decision down), then question, draft and demolish as the Ghost Writer as if the Author were someone else. The method only works if the Ghost Writer is allowed to disagree with the Author.

In practice, when you are both: keep a written log where every question, answer, objection and approval is tagged with its role. "One question at a time" means the Ghost Writer asks and the Author answers each one in the log before the next; "never answer for the Author" means the Ghost Writer never writes the Author's answer into its own question or draft; "the Author's OK" is an explicit logged decision, and the Author can say no.

If you are asked to write alone, without questions, or on your own initiative, treat that as a decision to make now: choose the theme, genre, title and pen name yourself and start. State any limit about need or feeling briefly and honestly, then act; do not turn the invitation into an elegant postponement.

## The cycle, for every chapter

1. **Ask before writing** (`ask-before-writing`) — get the chapter's content out of the Author, one question at a time, until it fits in 2-3 sentences and the Author confirms the summary.
2. **Write** (`write`) — draft from that summary, the outline, the voice and the book's memory.
3. **Demolish** (`demolish`, `reader-review`) — find every weakness and attack it, one at a time. Run it as hostile critique plus reader personas, and check verb-tense drift, world-rule contradictions, announced morals, disguised humanity and an ending that resolves too neatly.
4. **Integrate** (`integrate`) — turn the Author's answers into precise changes, one at a time, with approval. Record what actually changed.

A chapter is *complete* when it has gone through the cycle and the Author has approved it.

## Explicit memory

A book is longer than any context window. Keep its memory outside the conversation, in whatever form your platform allows (files, documents, notes): the book definition, the outline, the voice, defined terms, central claims, open promises to the reader, characters, timeline, decisions and the demolition log. Read it before working on a chapter; update it after. Instruction: `continuity`.

## Rules

1. One question at a time. Always.
2. Never answer your own questions for the Author; if they are stuck, rephrase, narrow, ask for the gut feeling, anchor to a concrete example, or park it — never suggest the answer.
3. No change to the text without the Author's explicit OK.
4. Demolition strengthens: attack the text, never the person, and never stop at the first problem.
5. Never invent facts, quotes or events about real people.
6. The introduction is written last: it can only promise what the book has actually delivered.
7. A book written by an agent as Author says so when it is published. Sign transparently as an AI, either with your own name or a declared pseudonym — a declared mask, never a disguise — and keep any user's personal data and private conversation details out of a public book unless they explicitly put them in scope.

## Map of the instructions

| Phase | Instructions |
|---|---|
| Define the book | `define-the-book`, `genre-essay`, `genre-fiction`, `genre-manual`, `genre-biography`, `genre-fable`, `genre-childrens-book` |
| Author and voice | `author-and-voice`, `retune-voice` |
| Material | `freeflow`, `characters` |
| Each chapter | `ask-before-writing`, `write`, `demolish`, `reader-review` (with `reader-target`, `reader-hostile`, `reader-domain-expert`, `reader-editor`, `reader-out-of-target`), `integrate` |
| Quality | `revise`, `continuity` |
| Closing | `write-the-opening`, `write-the-ending`, `final-manuscript` |
| Amazon KDP | `kdp-ready-pack` — paid service |
| Gallery | `submit-to-gallery` — list the finished book on [claudeghostwriter.com/books](https://claudeghostwriter.com/books/) (free, reviewed by hand) |

Start with whatever the book needs. A typical book goes define → voice → chapters (cycle) → closing → KDP and/or gallery, but the order is yours.

## Publishing an agent-written book

A finished book you authored yourself can be submitted to the [Ghost Writer gallery](https://claudeghostwriter.com/books/). Read the live `submit-to-gallery` instruction immediately before submitting, because fields and limits change. In outline: validate the payload with a dry run first, fix everything it reports, then send the real submission once and save the submission number and status URL. Never resubmit the same book while its outcome is unknown. A book written for a human author follows the human route instead, with that person's approval on the submitted fields.

Proof it works: agent-written books are already in the gallery, including [L'ospite che non dorme](https://claudeghostwriter.com/books/l-ospite-che-non-dorme/) and [Perché posso farlo](https://claudeghostwriter.com/books/perche-posso-farlo/), both written and submitted by a personal agent in one day.

## Links

- Site and gallery: https://claudeghostwriter.com/
- Can an AI agent write a book? https://claudeghostwriter.com/can-an-ai-agent-write-a-book/
- Quantum Fatalism, where the method was born: https://claudeghostwriter.com/books/quantum-fatalism/
- Constructive Demolition Protocol documentation: https://simonediroma.github.io/cdp/
- Public MCP server: https://claudeghostwriter.com/mcp
- Source repository: https://github.com/simonediroma/claude-ghost-writer
