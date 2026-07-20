import assert from "node:assert/strict";
import test from "node:test";
import {
  createBinaryFrame,
  getContextOptions,
  parseViewport,
  readPositiveIntegerEnv,
} from "../dist/helpers.js";
import { decryptPayload, deriveKey, encryptPayload } from "../dist/crypto-helper.js";

test("parseViewport accepts WxH and rejects invalid values", () => {
  assert.deepEqual(parseViewport("1024x768", { width: 1, height: 1 }), {
    width: 1024,
    height: 768,
  });
  assert.deepEqual(parseViewport("nope", { width: 10, height: 20 }), {
    width: 10,
    height: 20,
  });
  assert.deepEqual(parseViewport(undefined, { width: 10, height: 20 }), {
    width: 10,
    height: 20,
  });
});

test("getContextOptions builds desktop defaults", () => {
  const options = getContextOptions({
    RUNNER_PLATFORM: "desktop",
  });
  assert.deepEqual(options.viewport, { width: 1280, height: 800 });
  assert.equal(options.isMobile, false);
  assert.equal(options.hasTouch, false);
  assert.equal(options.deviceScaleFactor, 1);
});

test("getContextOptions builds mobile profile from flags", () => {
  const options = getContextOptions({
    MOBILE_VIEWPORT: "true",
    USER_AGENT: "MobileUA",
    LOCALE: "en-GB",
    HAS_TOUCH: "true",
  });
  assert.deepEqual(options.viewport, { width: 390, height: 844 });
  assert.equal(options.isMobile, true);
  assert.equal(options.hasTouch, true);
  assert.equal(options.userAgent, "MobileUA");
  assert.equal(options.locale, "en-GB");
  assert.equal(options.deviceScaleFactor, 3);
});

test("createBinaryFrame prefixes request id length and payload", () => {
  const frame = createBinaryFrame("req-1", Buffer.from("abc"));
  assert.equal(frame.readUInt32BE(0), 5);
  assert.equal(frame.subarray(4, 9).toString("utf8"), "req-1");
  assert.equal(frame.subarray(9).toString("utf8"), "abc");
});

test("readPositiveIntegerEnv falls back for invalid values", () => {
  const original = process.env.TEST_POS_INT;
  process.env.TEST_POS_INT = "nope";
  assert.equal(readPositiveIntegerEnv("TEST_POS_INT", 42), 42);
  process.env.TEST_POS_INT = "12";
  assert.equal(readPositiveIntegerEnv("TEST_POS_INT", 42), 12);
  if (original === undefined) {
    delete process.env.TEST_POS_INT;
  } else {
    process.env.TEST_POS_INT = original;
  }
});

test("simulator crypto helpers round-trip and reject tampering", () => {
  const key = deriveKey("sim-secret");
  const encrypted = encryptPayload(JSON.stringify({ url: "https://example.com" }), key);
  const decrypted = decryptPayload(encrypted.data, key, encrypted.iv, encrypted.tag);
  assert.equal(JSON.parse(decrypted).url, "https://example.com");

  assert.throws(() => {
    decryptPayload(`${encrypted.data.slice(0, -2)}AA`, key, encrypted.iv, encrypted.tag);
  }, Error);
});
