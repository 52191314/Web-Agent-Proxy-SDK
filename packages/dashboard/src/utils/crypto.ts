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

/**
 * Derives a 256-bit AES-GCM CryptoKey from a passphrase using SHA-256.
 */
export async function deriveKey(passphrase: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const passphraseBytes = enc.encode(passphrase);
  const hashBuffer = await crypto.subtle.digest("SHA-256", passphraseBytes);
  return crypto.subtle.importKey(
    "raw",
    hashBuffer,
    { name: "AES-GCM" },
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
