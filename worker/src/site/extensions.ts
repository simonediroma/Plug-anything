// Every extension beyond existing standards, declared openly (spec §9) and documented in docs/site/extensions.md.
// Code that emits an `io.pluganything/*` key takes its id from here; a test keeps the docs page in sync.
export const EXTENSIONS = [
  { id: "io.pluganything/embodied" },
  { id: "io.pluganything/origin" },
  { id: "io.pluganything/scenario" },
  { id: "io.pluganything/model" },
  { id: "io.pluganything/format" },
] as const;

// M18: optional `search` and `fetch` arguments (spec §9 "Model and format in search/fetch").
export const MODEL_ARG = EXTENSIONS[3].id;
export const FORMAT_ARG = EXTENSIONS[4].id;
