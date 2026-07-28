import assert from "node:assert/strict";
import test from "node:test";
import { validateProxyRequestBody } from "../dist/validation.js";

test("accepts a valid plain scrape request", () => {
  const result = validateProxyRequestBody({
    url: "https://example.com/page",
    action: "scrape",
    method: "GET",
    headers: { "Accept-Language": "en-US" },
    cookies: [{ name: "session", value: "abc" }],
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.url, "https://example.com/page");
    assert.equal(result.data.action, "scrape");
  }
});

test("rejects missing url", () => {
  const result = validateProxyRequestBody({ action: "scrape" });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error, /url/i);
  }
});

test("rejects non-http plain urls", () => {
  const result = validateProxyRequestBody({ url: "ftp://example.com/file" });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error, /http/i);
  }
});

test("rejects relative plain urls", () => {
  const result = validateProxyRequestBody({ url: "/relative" });
  assert.equal(result.success, false);
});

test("accepts encrypted payloads without validating the placeholder url shape", () => {
  const result = validateProxyRequestBody({
    url: "[Encrypted]",
    encrypted: true,
    kdf: "pbkdf2-sha256",
    salt: "c2FsdHNhbHRzYWx0c2E=",
    iterations: 600000,
    iv: "aXYx",
    tag: "dGFn",
    data: "ZGF0YQ==",
  });

  assert.equal(result.success, true);
});

test("rejects encrypted payloads missing crypto fields", () => {
  const result = validateProxyRequestBody({
    url: "[Encrypted]",
    encrypted: true,
    kdf: "pbkdf2-sha256",
    salt: "c2FsdHNhbHRzYWx0c2E=",
    iterations: 600000,
    iv: "aXYx",
  });

  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error, /tag|data/i);
  }
});

test("rejects encrypted payloads missing key derivation metadata", () => {
  for (const omitted of ["kdf", "salt", "iterations"]) {
    const body = {
      url: "[Encrypted]",
      encrypted: true,
      kdf: "pbkdf2-sha256",
      salt: "c2FsdHNhbHRzYWx0c2E=",
      iterations: 600000,
      iv: "aXYx",
      tag: "dGFn",
      data: "ZGF0YQ==",
    };
    delete body[omitted];

    const result = validateProxyRequestBody(body);
    assert.equal(result.success, false, `expected omitting ${omitted} to fail validation`);
    if (!result.success) {
      assert.match(result.error, new RegExp(omitted, "i"));
    }
  }
});

test("rejects an unrecognised kdf identifier", () => {
  const result = validateProxyRequestBody({
    url: "[Encrypted]",
    encrypted: true,
    kdf: "sha256",
    salt: "c2FsdHNhbHRzYWx0c2E=",
    iterations: 600000,
    iv: "aXYx",
    tag: "dGFn",
    data: "ZGF0YQ==",
  });

  assert.equal(result.success, false);
});

test("rejects invalid action values", () => {
  const result = validateProxyRequestBody({
    url: "https://example.com",
    action: "delete-everything",
  });

  assert.equal(result.success, false);
});

test("rejects failoverRetries above the hard cap", () => {
  const result = validateProxyRequestBody({
    url: "https://example.com",
    failoverRetries: 99,
  });

  assert.equal(result.success, false);
});

test("accepts sessionKey in plain request", () => {
  const result = validateProxyRequestBody({
    url: "https://example.com",
    sessionKey: "my-session-1",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.sessionKey, "my-session-1");
  }
});

test("accepts profileId and persistProfile in plain request", () => {
  const result = validateProxyRequestBody({
    url: "https://example.com",
    profileId: "qa-user-1",
    persistProfile: true,
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.profileId, "qa-user-1");
    assert.equal(result.data.persistProfile, true);
  }
});

test("accepts markdown action", () => {
  const result = validateProxyRequestBody({
    url: "https://example.com",
    action: "markdown",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.action, "markdown");
  }
});

test("accepts interact action with valid steps", () => {
  const result = validateProxyRequestBody({
    action: "interact",
    steps: [
      { type: "goto", url: "https://example.com/login" },
      { type: "fill", selector: "#email", value: "user@test.com" },
      { type: "click", selector: "button[type=submit]" },
    ],
    profileId: "test-profile",
    result: { type: "markdown" },
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.action, "interact");
    assert.equal(result.data.steps?.length, 3);
    assert.equal(result.data.profileId, "test-profile");
  }
});

test("rejects interact action without steps", () => {
  const result = validateProxyRequestBody({
    action: "interact",
    url: "https://example.com",
  });

  assert.equal(result.success, false);
});

test("rejects interact with invalid step type", () => {
  const result = validateProxyRequestBody({
    action: "interact",
    steps: [{ type: "fly", url: "https://example.com" }],
  });

  assert.equal(result.success, false);
});

test("rejects interact with empty steps", () => {
  const result = validateProxyRequestBody({
    action: "interact",
    steps: [],
  });

  assert.equal(result.success, false);
});

test("rejects interact steps exceeding max limit", () => {
  const steps = Array.from({ length: 21 }, (_, i) => ({
    type: "wait",
    ms: 100,
  }));
  const result = validateProxyRequestBody({
    action: "interact",
    steps,
  });

  assert.equal(result.success, false);
});

test("rejects interact with invalid result type", () => {
  const result = validateProxyRequestBody({
    action: "interact",
    steps: [{ type: "goto", url: "https://example.com" }],
    result: { type: "invalid" },
  });

  assert.equal(result.success, false);
});
