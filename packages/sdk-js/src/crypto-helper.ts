import crypto from "crypto";

export function deriveKey(passphrase: string): Buffer {
  return crypto.createHash("sha256").update(passphrase).digest();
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
