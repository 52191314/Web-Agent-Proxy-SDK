/**
 * Web Crypto helper for End-to-End Encryption (AES-256-GCM) in the WAP Dashboard.
 * Compatible with @web-agent-proxy/sdk-js and @web-agent-proxy/simulator.
 */

export interface EncryptedPayload {
  iv: string;
  tag: string;
  data: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/** Identifier written into the envelope so receivers know how the key was derived. */
export const KDF_NAME = "pbkdf2-sha256";

/** OWASP-recommended iteration count for PBKDF2-HMAC-SHA256. */
export const PBKDF2_ITERATIONS = 600_000;

/** Salt length in bytes. */
export const SALT_BYTES = 16;

/** Generates a random salt, base64-encoded for the envelope. */
export function generateSaltBase64(): string {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));
}

/**
 * Derives a 256-bit AES-GCM CryptoKey from a passphrase using PBKDF2-HMAC-SHA256.
 *
 * Must match the derivation in @web-agent-proxy/sdk-js, the Python SDK, and the
 * simulator, or encrypted payloads will not round-trip between components.
 *
 * PBKDF2 at 600k iterations takes a noticeable moment in the browser, so callers
 * should derive once per salt and reuse the key rather than deriving per request.
 */
export async function deriveKey(
  passphrase: string,
  saltBase64: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: base64ToBytes(saltBase64) as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Encrypts a plaintext string using AES-256-GCM with a 12-byte IV.
 */
export async function encryptPayload(
  plaintext: string,
  key: CryptoKey
): Promise<EncryptedPayload> {
  const enc = new TextEncoder();
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes, tagLength: 128 },
    key,
    enc.encode(plaintext)
  );

  const encryptedArray = new Uint8Array(encryptedBuffer);
  // Web Crypto appends the 16-byte GCM authentication tag at the end
  const cipherBytes = encryptedArray.subarray(0, encryptedArray.length - 16);
  const tagBytes = encryptedArray.subarray(encryptedArray.length - 16);

  return {
    iv: bytesToBase64(ivBytes),
    tag: bytesToBase64(tagBytes),
    data: bytesToBase64(cipherBytes),
  };
}

/**
 * Decrypts an AES-256-GCM payload using key, IV base64, and authentication tag base64.
 */
export async function decryptPayload(
  ciphertextBase64: string,
  key: CryptoKey,
  ivBase64: string,
  tagBase64: string
): Promise<string> {
  const cipherBytes = base64ToBytes(ciphertextBase64);
  const tagBytes = base64ToBytes(tagBase64);
  const ivBytes = base64ToBytes(ivBase64);

  const combined = new Uint8Array(cipherBytes.length + tagBytes.length);
  combined.set(cipherBytes, 0);
  combined.set(tagBytes, cipherBytes.length);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBytes as BufferSource, tagLength: 128 },
    key,
    combined.buffer as ArrayBuffer
  );

  return new TextDecoder().decode(decryptedBuffer);
}
