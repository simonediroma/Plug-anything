// Usage: npm run --silent ard-key | npx wrangler secret put ARD_SIGNING_KEY
// Prints a new P-256 private key (JWK) for signing ARD trust manifests. Never commit or log it. Replacing the secret
// rotates the key: /.well-known/did.json then lists only the new one.
const { privateKey } = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", privateKey);
process.stdout.write(JSON.stringify({ kty, crv, x, y, d }));
export {};
