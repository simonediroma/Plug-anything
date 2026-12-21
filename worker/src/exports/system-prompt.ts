import type { Export, Prepared } from "./types";

// Plain text for any host that takes a system prompt: the note, then the skill body.
export function systemPrompt({ source, body, note, warnings }: Prepared): Export {
  return { path: `${source.name}.system-prompt.txt`, filename: `${source.name}.system-prompt.txt`, contentType: "text/plain; charset=utf-8", text: `${note}\n\n${body}`, warnings };
}
