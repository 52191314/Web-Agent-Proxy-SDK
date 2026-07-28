import crypto from "crypto";

/** Identifier written into the envelope so receivers know how the key was derived. */
export const KDF_NAME = "pbkdf2-sha256";

/** OWASP-recommended iteration count for PBKDF2-HMAC-SHA256. */
export const PBKDF2_ITERATIONS = 600_000;

/** Salt length in bytes. */
export const SALT_BYTES = 16;

/** AES-256 key length in bytes. */
const KEY_BYTES = 32;

/** Generates a random salt for key derivation. */
export function generateSalt(): Buffer {
  return crypto.randomBytes(SALT_BYTES);
}

/**
 * Derives a 256-bit AES-GCM key from a passphrase using PBKDF2-HMAC-SHA256.
 *
 * Deriving is deliberately expensive, so callers should derive once per salt and
 * reuse the result rather than deriving per message. The salt is not a nonce and
 * is safe to reuse across messages; per-message uniqueness comes from the IV.
 */
export function deriveKey(
  passphrase: string,
  salt: Buffer | string,
  iterations: number = PBKDF2_ITERATIONS
): Buffer {
  const saltBuffer = typeof salt === "string" ? Buffer.from(salt, "base64") : salt;

  if (saltBuffer.length === 0) {
    throw new Error("deriveKey requires a non-empty salt");
  }
  if (!Number.isInteger(iterations) || iterations < 1) {
    throw new Error("deriveKey requires a positive integer iteration count");
  }

  return crypto.pbkdf2Sync(passphrase, saltBuffer, iterations, KEY_BYTES, "sha256");
}

export interface EncryptedPayload {
  iv: string;
  tag: string;
  data: string;
}

export function encryptPayload(plaintext: string, key: Buffer): EncryptedPayload {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  let encrypted = cipher.update(plaintext, "utf8", "base64");
  encrypted += cipher.final("base64");

  const tag = cipher.getAuthTag().toString("base64");

  return {
    iv: iv.toString("base64"),
    tag: tag,
    data: encrypted,
  };
}

export function decryptPayload(
  ciphertext: string,
  key: Buffer,
  ivBase64: string,
  tagBase64: string
): string {
  const iv = Buffer.from(ivBase64, "base64");
  const tag = Buffer.from(tagBase64, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  let decrypted = decipher.update(ciphertext, "base64", "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
}
