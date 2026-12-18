// Every extension beyond existing standards, declared openly (spec §9) and documented in docs/site/extensions.md.
// Code that emits an `io.pluganything/*` key takes its id from here; a test keeps the docs page in sync.
export const EXTENSIONS = [{ id: "io.pluganything/embodied" }, { id: "io.pluganything/origin" }, { id: "io.pluganything/scenario" }] as const;
