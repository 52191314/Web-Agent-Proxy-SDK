import test from "node:test";
import assert from "node:assert/strict";
import { deriveKey, encryptPayload, decryptPayload } from "../src/utils/crypto.ts";

test("Dashboard Web Crypto E2EE Helper", async (t) => {
  await t.test("deriveKey returns a valid AES-GCM key", async () => {
    const key = await deriveKey("test-passphrase");
    assert.ok(key);
    assert.equal(key.algorithm.name, "AES-GCM");
  });

  await t.test("encryptPayload and decryptPayload round-trip plaintext", async () => {
    const passphrase = "secret-passphrase-123";
    const key = await deriveKey(passphrase);
    const originalText = JSON.stringify({ url: "https://example.com", action: "scrape" });

    const encrypted = await encryptPayload(originalText, key);
    assert.ok(encrypted.iv);
    assert.ok(encrypted.tag);
    assert.ok(encrypted.data);

    const decrypted = await decryptPayload(encrypted.data, key, encrypted.iv, encrypted.tag);
    assert.equal(decrypted, originalText);
  });

  await t.test("decryptPayload throws error on invalid tag/ciphertext", async () => {
    const key = await deriveKey("secret-passphrase");
    const encrypted = await encryptPayload("hello world", key);

    await assert.rejects(
      async () => {
        await decryptPayload("invaliddata", key, encrypted.iv, encrypted.tag);
      }
    );
  });
});
