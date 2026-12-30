import type { DatedScore } from "../../catalog/scores";
import { EVALUATION, EVALUATION_PREDICATE } from "../../site/extensions";
import { publisherDomain, type Signer } from "./identity";
import { b64url, jcs, sha256Hex } from "./jcs";

export const SKILL_TYPE = "application/agent-skills+md";

// An evaluation document (CR-11): an in-toto Statement v1 whose predicate is our declared extension. It binds the scores
// to the artifact by digest, so they cannot be reattached to a modified skill. Deterministic (no build time): the
// catalog's digest of it and the served document are the same bytes.
export type Evaluated = {
  subject: { name: string; sha256: string }[];
  skill: Record<string, unknown>;
  scores: DatedScore[];
};

export function evaluationBody({ subject, skill, scores }: Evaluated): string {
  return JSON.stringify({
    _type: "https://in-toto.io/Statement/v1",
    subject: subject.map((s) => ({ name: s.name, digest: { sha256: s.sha256 } })),
    predicateType: EVALUATION_PREDICATE,
    predicate: {
      skill,
      scale: "0-100, share of assertions passed, with and without the skill",
      results: scores.map((s) => ({
        model: s.model,
        kind: s.kind,
        scoreWith: s.with,
        scoreWithout: s.without,
        tasks: s.tasks,
        taskOrigin: s.taskOrigin,
        skillUse: s.skillUse,
        tokensWith: s.tokensWith,
        tokensWithout: s.tokensWithout,
        measuredAt: s.measuredAt,
        ...(s.note ? { note: s.note } : {}),
        // M17: a benchmark-suite score also carries its runs, intervals and pass^k.
        ...(s.suite ? { suite: s.suite } : {}),
      })),
    },
  });
}

export async function evaluationAttestation(uri: string, body: string): Promise<object> {
  return {
    type: EVALUATION,
    uri,
    digest: `sha256:${await sha256Hex(body)}`,
    size: new TextEncoder().encode(body).length,
    description: "Measured scores with and without the skill, per model; not a safety claim",
  };
}

export type Subject = { identifier: string; type: string; digest: string };
type Claims = { attestations?: object[]; provenance?: object[] };

// Our trust manifest for one entry (AI Catalog 0.9 / ARD v1.0 §4.5), signed with `did-web-v1` when a key is configured.
// Without a key the contributor is our https origin (a DID that does not resolve would be worse) and a manifest with no
// claim is omitted, as the spec requires.
export async function trustManifests(env: Env, s: Signer | null, subject: Subject, claims: Claims): Promise<object[] | undefined> {
  const content = {
    contributor: s ? s.did : `https://${publisherDomain(env)}`,
    subject,
    ...(claims.attestations?.length ? { attestations: claims.attestations } : {}),
    ...(claims.provenance?.length ? { provenance: claims.provenance } : {}),
  };
  if (!s) return claims.attestations?.length || claims.provenance?.length ? [content] : undefined;
  const signature = { signer: s.did, profile: "did-web-v1", issuedAt: new Date().toISOString() };
  const enc = new TextEncoder();
  const header = b64url(enc.encode(JSON.stringify({ alg: "ES256", kid: s.kid, typ: "ai-catalog-trust-manifest+jws" })));
  const payload = b64url(enc.encode(jcs({ ...content, signature })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, s.key, enc.encode(`${header}.${payload}`));
  return [{ ...content, signature: { ...signature, jws: `${header}..${b64url(new Uint8Array(sig))}` } }];
}
