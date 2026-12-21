import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM sealing for secrets stored in the database (platform OAuth
// tokens). The key comes from PLATFORM_TOKEN_KEY (base64 or hex of 32 random
// bytes) and lives only in the server environment. Each value gets a fresh
// random nonce, and `context` (e.g. "instagram:<profileId>") is bound in as
// authenticated data, so a sealed token copied onto another row fails to open.
//
// Format: "v1." + base64url(nonce[12] | tag[16] | ciphertext).

const VERSION = "v1";

export class SecretBoxUnavailableError extends Error {
  constructor() {
    super("PLATFORM_TOKEN_KEY is not set or is not 32 bytes");
    this.name = "SecretBoxUnavailableError";
  }
}

export function parseKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const text = raw.trim();
  const buf = /^[0-9a-fA-F]{64}$/.test(text)
    ? Buffer.from(text, "hex")
    : Buffer.from(text, "base64");
  return buf.length === 32 ? buf : null;
}

function key(): Buffer {
  const k = parseKey(process.env.PLATFORM_TOKEN_KEY);
  if (!k) throw new SecretBoxUnavailableError();
  return k;
}

export function secretBoxConfigured(): boolean {
  return parseKey(process.env.PLATFORM_TOKEN_KEY) !== null;
}

export function seal(plaintext: string, context: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const packed = Buffer.concat([nonce, cipher.getAuthTag(), ct]);
  return `${VERSION}.${packed.toString("base64url")}`;
}

/** Returns null when the value is malformed, tampered with, or for another context. */
export function open(sealed: string, context: string): string | null {
  try {
    const [version, body] = sealed.split(".");
    if (version !== VERSION || !body) return null;
    const packed = Buffer.from(body, "base64url");
    if (packed.length < 12 + 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), packed.subarray(0, 12));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(packed.subarray(12, 28));
    return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString("utf8");
  } catch (e) {
    if (e instanceof SecretBoxUnavailableError) throw e;
    return null;
  }
}
