import assert from "node:assert/strict";
import test from "node:test";
import { decryptPayload, deriveKey, encryptPayload } from "../dist/crypto-helper.js";
import { WebAgentProxyClient } from "../dist/index.js";

const originalFetch = globalThis.fetch;

test.after(() => {
  globalThis.fetch = originalFetch;
});

test("getBrowsers sends API key auth and parses browser metadata", async () => {
  globalThis.fetch = async (input, init = {}) => {
    assert.equal(input, "http://bridge.test/api/browsers");
    assert.equal(init.headers.Authorization, "Bearer test-key");

    return {
      ok: true,
      statusText: "OK",
      json: async () => [
        {
          id: "br-a",
          metadata: { name: "Local", platform: "desktop" },
          status: "idle",
        },
      ],
    };
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test/",
    apiKey: "test-key",
  });

  const browsers = await client.getBrowsers();
  assert.equal(browsers[0].id, "br-a");
});

test("request sends the plain SDK contract", async () => {
  const cookies = [{ name: "session", value: "abc123", domain: ".example.com" }];

  globalThis.fetch = async (input, init = {}) => {
    assert.equal(input, "http://bridge.test/api/request");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer test-key");

    const body = JSON.parse(init.body);
    assert.deepEqual(body, {
      clientId: "br-default",
      url: "https://example.com",
      action: "scrape",
      method: "GET",
      headers: { "Accept-Language": "en-US" },
      cookies,
    });

    return {
      ok: true,
      statusText: "OK",
      json: async () => ({
        status: 200,
        headers: { "content-type": "text/html" },
        content: "<html>ok</html>",
        cookies: [],
      }),
    };
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test/",
    defaultClientId: "br-default",
    apiKey: "test-key",
  });

  const result = await client.request("https://example.com", {
    headers: { "Accept-Language": "en-US" },
    cookies,
  });

  assert.equal(result.status, 200);
  assert.equal(result.content, "<html>ok</html>");
});

test("request encrypts payloads and decrypts encrypted responses", async () => {
  const clearUrl = "https://example.com/private";
  const key = deriveKey("shared-secret");

  globalThis.fetch = async (_input, init = {}) => {
    const bodyText = init.body;
    const body = JSON.parse(bodyText);

    assert.equal(body.clientId, "auto");
    assert.equal(body.url, "[Encrypted]");
    assert.equal(body.encrypted, true);
    assert.equal(bodyText.includes(clearUrl), false);

    const decryptedRequest = JSON.parse(decryptPayload(body.data, key, body.iv, body.tag));
    assert.deepEqual(decryptedRequest, {
      url: clearUrl,
      action: "screenshot",
      method: "POST",
      headers: { "X-Test": "yes" },
      cookies: [],
    });

    const encryptedResponse = encryptPayload(
      JSON.stringify({
        status: 201,
        headers: {},
        screenshot: "data:image/png;base64,abc",
      }),
      key
    );

    return {
      ok: true,
      statusText: "OK",
      json: async () => ({
        encrypted: true,
        ...encryptedResponse,
      }),
    };
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test",
    encryptionKey: "shared-secret",
  });

  const result = await client.request(clearUrl, {
    action: "screenshot",
    method: "POST",
    headers: { "X-Test": "yes" },
  });

  assert.equal(result.status, 201);
  assert.equal(result.screenshot, "data:image/png;base64,abc");
});

test("request can send failover retry metadata outside the encrypted payload", async () => {
  const clearUrl = "https://example.com/private";
  const key = deriveKey("shared-secret");

  globalThis.fetch = async (_input, init = {}) => {
    const bodyText = init.body;
    const body = JSON.parse(bodyText);

    assert.equal(body.failoverRetries, 2);
    assert.equal(body.idempotent, true);
    assert.equal(bodyText.includes(clearUrl), false);

    const decryptedRequest = JSON.parse(decryptPayload(body.data, key, body.iv, body.tag));
    assert.equal(decryptedRequest.url, clearUrl);

    const encryptedResponse = encryptPayload(
      JSON.stringify({
        status: 200,
        headers: {},
        content: "<html>ok</html>",
      }),
      key
    );

    return {
      ok: true,
      statusText: "OK",
      json: async () => ({
        encrypted: true,
        ...encryptedResponse,
      }),
    };
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test",
    encryptionKey: "shared-secret",
  });

  const result = await client.request(clearUrl, {
    failoverRetries: 2,
    idempotent: true,
  });

  assert.equal(result.content, "<html>ok</html>");
});

test("request surfaces bridge error payloads", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    statusText: "Gateway Timeout",
    json: async () => ({ error: "Gateway Timeout (Queue Timeout 60s)" }),
  });

  const client = new WebAgentProxyClient({ bridgeUrl: "http://bridge.test" });

  await assert.rejects(
    () => client.request("https://example.com"),
    /Queue Timeout 60s/
  );
});
