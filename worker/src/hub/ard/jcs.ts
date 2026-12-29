// JSON Canonicalization Scheme (RFC 8785): keys sorted by UTF-16 code units, primitives as ECMAScript serializes them.
// Members set to undefined are left out, as JSON.stringify does.
export function jcs(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(jcs).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${jcs(obj[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// JCS input must be valid Unicode: a lone surrogate (possible in a YAML escape) becomes U+FFFD.
export const wellFormed = (s: string): string => new TextDecoder().decode(new TextEncoder().encode(s));

export function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
