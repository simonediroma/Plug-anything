import { b64url } from "./jcs";

// Who we are in ARD (CR-10): the publisher domain is APP_URL's host, never a request value. Identifiers follow
// `urn:air:<publisher>:<name>[:<kind>]` (ARD v1.0 Appendix C); a skill's <name> is its catalog id.
export const publisherDomain = (env: Env): string => new URL(env.APP_URL).hostname.toLowerCase();
export const did = (env: Env): string => `did:web:${publisherDomain(env)}`;
export const urn = (env: Env, name: string, kind: string): string => `urn:air:${publisherDomain(env)}:${name}:${kind}`;

type PublicJwk = { kty: "EC"; crv: "P-256"; x: string; y: string };
export type Signer = { did: string; kid: string; publicJwk: PublicJwk; key: CryptoKey };

// Optional secret ARD_SIGNING_KEY: a P-256 private key as JWK (npm run ard-key). Missing = manifests are published
// unsigned. Unusable = the same, logged without the value: a broken key must not take the catalog down.
export async function signer(env: Env): Promise<Signer | null> {
  const secret = (env as Env & { ARD_SIGNING_KEY?: string }).ARD_SIGNING_KEY;
  if (!secret) return null;
  try {
    const { kty, crv, x, y, d } = JSON.parse(secret) as Record<string, string>;
    if (kty !== "EC" || crv !== "P-256" || !x || !y || !d) throw new Error("not a P-256 private JWK");
    const key = await crypto.subtle.importKey("jwk", { kty, crv, x, y, d }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    // Key id = RFC 7638 thumbprint, so a rotated key always gets a new id.
    const thumbprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ crv, kty, x, y })));
    return { did: did(env), kid: `${did(env)}#${b64url(new Uint8Array(thumbprint))}`, publicJwk: { kty, crv, x, y }, key };
  } catch {
    console.error("ARD_SIGNING_KEY is unusable: manifests are published unsigned");
    return null;
  }
}

// The DID document that authorizes the key (AI Catalog `did-web-v1` profile: publicKeyJwk, assertionMethod, controller).
export function didDocument(s: Signer): object {
  return {
    "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/suites/jws-2020/v1"],
    id: s.did,
    verificationMethod: [{ id: s.kid, type: "JsonWebKey2020", controller: s.did, publicKeyJwk: { ...s.publicJwk, alg: "ES256", use: "sig" } }],
    assertionMethod: [s.kid],
  };
}

