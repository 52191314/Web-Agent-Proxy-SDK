import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptPayload,
  deriveKey,
  encryptPayload,
  generateSalt,
  KDF_NAME,
  PBKDF2_ITERATIONS,
  SALT_BYTES,
} from "../dist/crypto-helper.js";

// Keep test runs fast: PBKDF2 at the production 600k iterations takes ~0.5s per
// derivation, which is the point of the setting but not something to pay per test.
const TEST_ITERATIONS = 1000;
const FIXED_SALT = Buffer.alloc(SALT_BYTES, 7);

test("deriveKey is deterministic for the same passphrase, salt, and iterations", () => {
  const keyA = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);
  const keyB = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);

  assert.equal(keyA.length, 32);
  assert.deepEqual(keyA, keyB);
});

test("deriveKey accepts a base64 salt equivalently to a Buffer salt", () => {
  const fromBuffer = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);
  const fromBase64 = deriveKey("shared-secret", FIXED_SALT.toString("base64"), TEST_ITERATIONS);

  assert.deepEqual(fromBuffer, fromBase64);
});

test("deriveKey produces different keys for different salts", () => {
  const saltA = Buffer.alloc(SALT_BYTES, 1);
  const saltB = Buffer.alloc(SALT_BYTES, 2);

  const keyA = deriveKey("shared-secret", saltA, TEST_ITERATIONS);
  const keyB = deriveKey("shared-secret", saltB, TEST_ITERATIONS);

  assert.notDeepEqual(keyA, keyB);
});

test("deriveKey produces different keys for different iteration counts", () => {
  const keyA = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);
  const keyB = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS + 1);

  assert.notDeepEqual(keyA, keyB);
});

test("deriveKey rejects an empty salt", () => {
  assert.throws(() => deriveKey("shared-secret", Buffer.alloc(0), TEST_ITERATIONS), /salt/i);
});

test("deriveKey rejects a non-positive iteration count", () => {
  assert.throws(() => deriveKey("shared-secret", FIXED_SALT, 0), /iteration/i);
});

test("generateSalt returns unique salts of the documented length", () => {
  const a = generateSalt();
  const b = generateSalt();

  assert.equal(a.length, SALT_BYTES);
  assert.notDeepEqual(a, b);
});

test("deriveKey matches the shared cross-language test vector", () => {
  // Pinned PBKDF2-HMAC-SHA256 vector, asserted identically in the Python SDK's
  // test suite. If either implementation drifts, encrypted traffic between the
  // JS and Python SDKs stops decrypting, and this vector catches it here rather
  // than at runtime.
  const key = deriveKey("shared-secret", "BwcHBwcHBwcHBwcHBwcHBw==", 1000);

  assert.equal(
    key.toString("hex"),
    "1511478a7fbc0492495f282dfd79ed7b371d449fe5451017c065999d4d33dcaa"
  );
});

test("KDF constants match the documented envelope contract", () => {
  assert.equal(KDF_NAME, "pbkdf2-sha256");
  assert.equal(PBKDF2_ITERATIONS, 600000);
  assert.equal(SALT_BYTES, 16);
});

test("encryptPayload and decryptPayload round-trip JSON payloads", () => {
  const key = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);
  const plaintext = JSON.stringify({
    url: "https://example.com/report",
    headers: { "Accept-Language": "en-US" },
    cookies: [{ name: "session", value: "abc123" }],
  });

  const encrypted = encryptPayload(plaintext, key);

  assert.notEqual(encrypted.data, plaintext);
  assert.equal(decryptPayload(encrypted.data, key, encrypted.iv, encrypted.tag), plaintext);
});

test("decryptPayload rejects tampered ciphertext", () => {
  const key = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);
  const encrypted = encryptPayload("sensitive payload", key);
  const tamperedData = `${encrypted.data.slice(0, -2)}AA`;

  assert.throws(() => {
    decryptPayload(tamperedData, key, encrypted.iv, encrypted.tag);
  }, Error);
});

test("a key derived with the wrong salt cannot decrypt the payload", () => {
  const key = deriveKey("shared-secret", FIXED_SALT, TEST_ITERATIONS);
  const wrongKey = deriveKey("shared-secret", Buffer.alloc(SALT_BYTES, 9), TEST_ITERATIONS);
  const encrypted = encryptPayload("sensitive payload", key);

  assert.throws(() => {
    decryptPayload(encrypted.data, wrongKey, encrypted.iv, encrypted.tag);
  }, Error);
});
