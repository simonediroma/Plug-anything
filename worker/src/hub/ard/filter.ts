import { AppError } from "../../lib/errors";
import type { ArdEntry } from "./entries";

// ARD v1.0 §5.3.1 filters: AND across keys, OR within a key's values. A key is a core term, the derived `publisher`, or
// a JSONPath in the ARD Filter Path Profile (child segments only, one name or wildcard each). Anything else is a 400.
const TERMS = new Set(["identifier", "displayName", "type", "url", "capabilities", "description", "tags", "version", "updatedAt", "digest"]);
const MAX_KEYS = 10;
const MAX_VALUES = 50;
const MAX_KEY_CHARS = 200;
const WILDCARD = Symbol("*");
type Selector = string | typeof WILDCARD;
type Scalar = string | number | boolean | null;

const bad = (message: string) => new AppError("invalid_request", message, 400);
export const publisherOf = (e: ArdEntry) => e.identifier.split(":")[2]!;
export const isScalar = (v: unknown): v is Scalar => v === null || ["string", "number", "boolean"].includes(typeof v);

export function parsePath(key: string): Selector[] {
  const out: Selector[] = [];
  // .name | .* | [*] | ['name'] | ["name"]; quoted names without escapes, which no ARD term needs.
  const segment = /\s*(?:\.([A-Za-z_\u0080-\uFFFF][\w\u0080-\uFFFF]*|\*)|\[\s*(?:(\*)|'([^'\\]*)'|"([^"\\]*)")\s*\])/y;
  segment.lastIndex = 1;
  while (segment.lastIndex < key.length) {
    const m = segment.exec(key);
    if (!m) throw bad("Unsupported filter path: use child segments with one name or wildcard each");
    const [, dot, star, single, double] = m;
    out.push(dot === "*" || star ? WILDCARD : (dot ?? single ?? double)!);
  }
  if (out.length === 0) throw bad("A filter path needs at least one segment");
  return out;
}

function select(root: unknown, path: Selector[]): unknown[] {
  return path.reduce<unknown[]>(
    (nodes, sel) =>
      nodes.flatMap((n) => {
        if (typeof n !== "object" || n === null) return [];
        if (sel === WILDCARD) return Object.values(n);
        return !Array.isArray(n) && Object.hasOwn(n, sel) ? [(n as Record<string, unknown>)[sel]] : [];
      }),
    [root],
  );
}

export type Filter = (entry: ArdEntry) => boolean;

// The values a filter key or an Explore facet field (same syntax) selects in an entry.
export function termNodes(key: string): (e: ArdEntry) => unknown[] {
  if (key.length > MAX_KEY_CHARS) throw bad("Filter key too long");
  if (key.startsWith("$")) {
    const path = parsePath(key);
    return (e) => select(e, path);
  }
  if (key === "publisher") return (e) => [publisherOf(e)];
  if (TERMS.has(key)) return (e) => [e[key]].flat();
  throw bad("Unsupported filter term: use a core ARD term, publisher or a $ path");
}

export function parseFilter(filter: unknown): Filter {
  if (filter === undefined) return () => true;
  if (typeof filter !== "object" || filter === null || Array.isArray(filter)) throw bad("query.filter must be an object");
  const keys = Object.entries(filter);
  if (keys.length > MAX_KEYS) throw bad(`query.filter takes at most ${MAX_KEYS} keys`);
  const tests = keys.map(([key, raw]): Filter => {
    const values = Array.isArray(raw) ? raw : [raw];
    if (values.length > MAX_VALUES || !values.every(isScalar)) throw bad(`Filter values must be at most ${MAX_VALUES} strings, numbers, booleans or nulls`);
    const nodes = termNodes(key);
    return (e) => nodes(e).some((n) => values.includes(n as Scalar));
  });
  return (entry) => tests.every((t) => t(entry));
}
