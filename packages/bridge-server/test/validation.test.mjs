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
    iv: "aXYx",
  });

  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error, /tag|data/i);
  }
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
