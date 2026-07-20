import assert from "node:assert/strict";
import test from "node:test";
import { decryptPayload, deriveKey, encryptPayload } from "../dist/crypto-helper.js";

test("deriveKey returns a deterministic AES-256 key", () => {
  const keyA = deriveKey("shared-secret");
  const keyB = deriveKey("shared-secret");

  assert.equal(keyA.length, 32);
  assert.deepEqual(keyA, keyB);
});

test("encryptPayload and decryptPayload round-trip JSON payloads", () => {
  const key = deriveKey("shared-secret");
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
  const key = deriveKey("shared-secret");
  const encrypted = encryptPayload("sensitive payload", key);
  const tamperedData = `${encrypted.data.slice(0, -2)}AA`;

  assert.throws(() => {
    decryptPayload(tamperedData, key, encrypted.iv, encrypted.tag);
  }, Error);
});
