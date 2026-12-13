/**
 * AES-256-GCM sealing for cookie payloads (Web Crypto, runs on the edge).
 * Format: base64url(iv || ciphertext+tag). The cookie name is bound as
 * additional data so a sealed value can't be replayed under another cookie.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const keys = new Map<string, Promise<CryptoKey>>();

function key(hex: string): Promise<CryptoKey> {
  let k = keys.get(hex);
  if (!k) {
    const raw = new Uint8Array(
      hex.match(/../g)?.map((b) => Number.parseInt(b, 16)) ?? [],
    );
    k = crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    keys.set(hex, k);
  }
  return k;
}

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromB64url(text: string): Uint8Array {
  const s = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function seal(
  hexKey: string,
  name: string,
  value: unknown,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(name) },
      await key(hexKey),
      enc.encode(JSON.stringify(value)),
    ),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return b64url(out);
}

export async function unseal<T>(
  hexKey: string,
  name: string,
  sealed: string | undefined,
): Promise<T | null> {
  if (!sealed) return null;
  try {
    const raw = fromB64url(sealed);
    const pt = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: raw.slice(0, 12),
        additionalData: enc.encode(name),
      },
      await key(hexKey),
      raw.slice(12),
    );
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    return null;
  }
}

export async function sha256b64url(text: string): Promise<string> {
  return b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text))),
  );
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
