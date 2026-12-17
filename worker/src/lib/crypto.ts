// Contributor key custody (M8) and session signing. Dedicated review required for any change here.

const IV_BYTES = 12; // AES-GCM standard nonce size; random per encryption, never reused with the same key.

export function bytesToBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

// KEY_ENCRYPTION_KEY is 32 random bytes, base64 (`openssl rand -base64 32`).
async function aesKey(keyB64: string): Promise<CryptoKey> {
  let raw: Uint8Array;
  try {
    raw = base64UrlToBytes(keyB64.trim());
  } catch {
    throw new Error("KEY_ENCRYPTION_KEY is not base64");
  }
  if (raw.byteLength !== 32) throw new Error("KEY_ENCRYPTION_KEY must be 32 bytes");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// `aad` binds the ciphertext to its row (login + provider): a ciphertext copied to another row does not decrypt.
export async function encryptSecret(keyB64: string, plaintext: string, aad: string): Promise<{ ciphertext: Uint8Array; iv: Uint8Array }> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) },
    await aesKey(keyB64),
    new TextEncoder().encode(plaintext),
  );
  return { ciphertext: new Uint8Array(data), iv };
}

export async function decryptSecret(keyB64: string, ciphertext: Uint8Array, iv: Uint8Array, aad: string): Promise<string> {
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) },
    await aesKey(keyB64),
    ciphertext,
  );
  return new TextDecoder().decode(data);
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function hmacSign(secret: string, data: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(data));
  return bytesToBase64Url(new Uint8Array(sig));
}

// crypto.subtle.verify compares in constant time.
export async function hmacVerify(secret: string, data: string, signature: string): Promise<boolean> {
  let sig: Uint8Array;
  try {
    sig = base64UrlToBytes(signature);
  } catch {
    return false;
  }
  return crypto.subtle.verify("HMAC", await hmacKey(secret), sig, new TextEncoder().encode(data));
}
