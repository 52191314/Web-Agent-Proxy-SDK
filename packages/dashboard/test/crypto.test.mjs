import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveKey,
  encryptPayload,
  decryptPayload,
  generateSaltBase64,
  KDF_NAME,
  PBKDF2_ITERATIONS,
  SALT_BYTES,
  base64ToBytes,
} from "../src/utils/crypto.ts";

// Keep test runs fast: PBKDF2 at the production 600k iterations is deliberately
// slow, which is the point of the setting but not something to pay per test.
const TEST_ITERATIONS = 1000;
const TEST_SALT = generateSaltBase64();

test("Dashboard Web Crypto E2EE Helper", async (t) => {
  await t.test("deriveKey returns a valid AES-GCM key", async () => {
    const key = await deriveKey("test-passphrase", TEST_SALT, TEST_ITERATIONS);
    assert.ok(key);
    assert.equal(key.algorithm.name, "AES-GCM");
    assert.equal(key.algorithm.length, 256);
  });

  await t.test("generateSaltBase64 returns unique salts of the documented length", () => {
    const a = generateSaltBase64();
    const b = generateSaltBase64();

    assert.equal(base64ToBytes(a).length, SALT_BYTES);
    assert.notEqual(a, b);
  });

  await t.test("KDF constants match the documented envelope contract", () => {
    assert.equal(KDF_NAME, "pbkdf2-sha256");
    assert.equal(PBKDF2_ITERATIONS, 600000);
    assert.equal(SALT_BYTES, 16);
  });

  await t.test("encryptPayload and decryptPayload round-trip plaintext", async () => {
    const passphrase = "secret-passphrase-123";
    const key = await deriveKey(passphrase, TEST_SALT, TEST_ITERATIONS);
    const originalText = JSON.stringify({ url: "https://example.com", action: "scrape" });

    const encrypted = await encryptPayload(originalText, key);
    assert.ok(encrypted.iv);
    assert.ok(encrypted.tag);
    assert.ok(encrypted.data);

    const decrypted = await decryptPayload(encrypted.data, key, encrypted.iv, encrypted.tag);
    assert.equal(decrypted, originalText);
  });

  await t.test("decryptPayload throws error on invalid tag/ciphertext", async () => {
    const key = await deriveKey("secret-passphrase", TEST_SALT, TEST_ITERATIONS);
    const encrypted = await encryptPayload("hello world", key);

    await assert.rejects(
      async () => {
        await decryptPayload("invaliddata", key, encrypted.iv, encrypted.tag);
      }
    );
  });

  await t.test("a key derived with a different salt cannot decrypt", async () => {
    const key = await deriveKey("secret-passphrase", TEST_SALT, TEST_ITERATIONS);
    const wrongKey = await deriveKey("secret-passphrase", generateSaltBase64(), TEST_ITERATIONS);
    const encrypted = await encryptPayload("hello world", key);

    await assert.rejects(async () => {
      await decryptPayload(encrypted.data, wrongKey, encrypted.iv, encrypted.tag);
    });
  });

  await t.test("dashboard ciphertext decrypts with an SDK-derived key", async () => {
    // Cross-component agreement is what keeps E2EE working end to end. The
    // dashboard derives via Web Crypto and the SDK via Node crypto; encrypting
    // with one and decrypting with the other proves they agree, without making
    // the production key extractable just to compare bytes.
    const sdk = await import("../../sdk-js/dist/crypto-helper.js");
    const plaintext = JSON.stringify({ url: "https://example.com", action: "scrape" });

    const dashboardKey = await deriveKey("shared-secret", TEST_SALT, TEST_ITERATIONS);
    const encrypted = await encryptPayload(plaintext, dashboardKey);

    const sdkKey = sdk.deriveKey("shared-secret", TEST_SALT, TEST_ITERATIONS);
    const decrypted = sdk.decryptPayload(encrypted.data, sdkKey, encrypted.iv, encrypted.tag);

    assert.equal(decrypted, plaintext);
  });
});
