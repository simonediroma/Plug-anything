// Minimal JSON Schema check (draft-07 / OpenAPI 3.1 subset) for the vendored official schemas: covers every
// keyword they use for validation. Used by tests and by the pipeline (pipeline/servers.ts, M24); never bundled into the
// Worker. No validator dependency is installed.
type Schema = Record<string, unknown>;

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}

function resolve(root: Schema, ref: string): Schema {
  return ref
    .slice(2)
    .split("/")
    .reduce<unknown>((o, k) => (o as Schema)[k], root) as Schema;
}

// Returns the list of violations (empty = valid).
export function validate(root: Schema, schema: Schema, value: unknown, at = "$"): string[] {
  if (typeof schema.$ref === "string") return validate(root, resolve(root, schema.$ref), value, at);
  const errs: string[] = [];
  const t = typeOf(value);
  if (schema.type) {
    const types = ([] as unknown[]).concat(schema.type);
    if (!types.includes(t) && !(t === "integer" && types.includes("number"))) return [`${at}: expected ${String(schema.type)}, got ${t}`];
  }
  if ("const" in schema && value !== schema.const) errs.push(`${at}: expected const ${String(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errs.push(`${at}: not in enum`);
  if (t === "string") {
    const s = value as string;
    const len = [...s].length;
    if (typeof schema.minLength === "number" && len < schema.minLength) errs.push(`${at}: shorter than ${schema.minLength}`);
    if (typeof schema.maxLength === "number" && len > schema.maxLength) errs.push(`${at}: longer than ${schema.maxLength}`);
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern, "u").test(s)) errs.push(`${at}: does not match ${schema.pattern}`);
    if (schema.format === "uri" && !URL.canParse(s)) errs.push(`${at}: not a URI`);
    if (schema.format === "date-time" && Number.isNaN(Date.parse(s))) errs.push(`${at}: not a date-time`);
  }
  if (t === "object") {
    const obj = value as Schema;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const r of (schema.required ?? []) as string[]) if (!(r in obj)) errs.push(`${at}: missing ${r}`);
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) errs.push(...validate(root, props[k], v, `${at}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${at}: unexpected property ${k}`);
      else if (typeof schema.additionalProperties === "object") errs.push(...validate(root, schema.additionalProperties as Schema, v, `${at}.${k}`));
    }
  }
  if (t === "array" && schema.items) (value as unknown[]).forEach((v, i) => errs.push(...validate(root, schema.items as Schema, v, `${at}[${i}]`)));
  for (const s of (schema.allOf ?? []) as Schema[]) errs.push(...validate(root, s, value, at));
  if (Array.isArray(schema.anyOf) && !(schema.anyOf as Schema[]).some((s) => validate(root, s, value, at).length === 0)) errs.push(`${at}: matches no anyOf branch`);
  if (Array.isArray(schema.oneOf) && (schema.oneOf as Schema[]).filter((s) => validate(root, s, value, at).length === 0).length !== 1) errs.push(`${at}: matches not exactly one oneOf branch`);
  if (schema.not && validate(root, schema.not as Schema, value, at).length === 0) errs.push(`${at}: matches a "not" schema`);
  return errs;
}
