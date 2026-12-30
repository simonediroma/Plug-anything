// Every extension beyond existing standards, declared openly (spec §9) and documented in docs/site/extensions.md.
// Code that emits an `io.pluganything/*` key takes its id from here; a test keeps the docs page in sync.
export const EXTENSIONS = [
  { id: "io.pluganything/embodied" },
  { id: "io.pluganything/origin" },
  { id: "io.pluganything/scenario" },
  { id: "io.pluganything/model" },
  { id: "io.pluganything/format" },
  { id: "io.pluganything/evaluation" },
  { id: "io.pluganything/benchmark" },
] as const;

// M18: optional `search` and `fetch` arguments (spec §9 "Model and format in search/fetch").
export const MODEL_ARG = EXTENSIONS[3].id;
export const FORMAT_ARG = EXTENSIONS[4].id;

// CR-11: attestation type in ARD trust manifests, and the predicate type of the in-toto statement it points to. The
// predicate URI is a fixed name, the same on every deployment.
export const EVALUATION = EXTENSIONS[5].id;
export const EVALUATION_PREDICATE = "https://pluganything.com/docs/extensions#evaluation-v1";
