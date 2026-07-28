import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptPayload,
  deriveKey,
  encryptPayload,
  KDF_NAME,
  PBKDF2_ITERATIONS,
} from "../dist/crypto-helper.js";
import {
  WebAgentProxyClient,
  WAPError,
  BridgeConnectionError,
  RunnerOfflineError,
  RequestTimeoutError,
  AuthenticationError,
} from "../dist/index.js";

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

  globalThis.fetch = async (_input, init = {}) => {
    const bodyText = init.body;
    const body = JSON.parse(bodyText);

    assert.equal(body.clientId, "auto");
    assert.equal(body.url, "[Encrypted]");
    assert.equal(body.encrypted, true);
    assert.equal(bodyText.includes(clearUrl), false);

    // The client generates its own salt, so derive with what it actually sent.
    assert.equal(body.kdf, KDF_NAME);
    assert.equal(body.iterations, PBKDF2_ITERATIONS);
    assert.ok(body.salt, "encrypted request must carry a salt");
    const key = deriveKey("shared-secret", body.salt, body.iterations);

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
        kdf: body.kdf,
        salt: body.salt,
        iterations: body.iterations,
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

  globalThis.fetch = async (_input, init = {}) => {
    const bodyText = init.body;
    const body = JSON.parse(bodyText);

    assert.equal(body.failoverRetries, 2);
    assert.equal(body.idempotent, true);
    assert.equal(bodyText.includes(clearUrl), false);

    // Key derivation metadata travels outside the ciphertext, like the retry hints.
    assert.equal(body.kdf, KDF_NAME);
    const key = deriveKey("shared-secret", body.salt, body.iterations);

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
        kdf: body.kdf,
        salt: body.salt,
        iterations: body.iterations,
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
    status: 504,
    statusText: "Gateway Timeout",
    json: async () => ({ error: "Gateway Timeout (Queue Timeout 60s)" }),
  });

  const client = new WebAgentProxyClient({ bridgeUrl: "http://bridge.test" });

  await assert.rejects(
    () => client.request("https://example.com"),
    /Queue Timeout 60s/
  );
});

test("structured error classes contain code, statusCode, and troubleshootingAdvice", () => {
  const baseErr = new WAPError("Base message", "CUSTOM_CODE", 400, "Fix your request");
  assert.equal(baseErr.code, "CUSTOM_CODE");
  assert.equal(baseErr.statusCode, 400);
  assert.equal(baseErr.troubleshootingAdvice, "Fix your request");
  assert.ok(baseErr instanceof Error);
  assert.ok(baseErr instanceof WAPError);

  const connErr = new BridgeConnectionError();
  assert.equal(connErr.code, "BRIDGE_OFFLINE");
  assert.ok(connErr.troubleshootingAdvice.includes("npm run start:all"));
  assert.ok(connErr instanceof WAPError);
  assert.ok(connErr instanceof BridgeConnectionError);

  const runnerErr = new RunnerOfflineError();
  assert.equal(runnerErr.code, "RUNNER_UNAVAILABLE");
  assert.equal(runnerErr.statusCode, 502);
  assert.ok(runnerErr.troubleshootingAdvice.includes("dev:simulator"));
  assert.ok(runnerErr instanceof WAPError);
  assert.ok(runnerErr instanceof RunnerOfflineError);

  const timeoutErr = new RequestTimeoutError();
  assert.equal(timeoutErr.code, "REQUEST_TIMEOUT");
  assert.equal(timeoutErr.statusCode, 504);
  assert.ok(timeoutErr.troubleshootingAdvice.includes("timed out"));
  assert.ok(timeoutErr instanceof WAPError);
  assert.ok(timeoutErr instanceof RequestTimeoutError);

  const authErr = new AuthenticationError();
  assert.equal(authErr.code, "AUTHENTICATION_ERROR");
  assert.equal(authErr.statusCode, 401);
  assert.ok(authErr.troubleshootingAdvice.includes("API key"));
  assert.ok(authErr instanceof WAPError);
  assert.ok(authErr instanceof AuthenticationError);
});

test("raw fetch network failures throw BridgeConnectionError", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };

  const client = new WebAgentProxyClient({ bridgeUrl: "http://bridge.test" });

  await assert.rejects(
    async () => client.request("https://example.com"),
    (err) => {
      assert.ok(err instanceof BridgeConnectionError);
      assert.equal(err.code, "BRIDGE_OFFLINE");
      assert.ok(err.troubleshootingAdvice.includes("npm run start:all"));
      return true;
    }
  );
});

test("maps HTTP 401 to AuthenticationError", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    statusText: "Unauthorized",
    json: async () => ({ error: "Invalid API key" }),
  });

  const client = new WebAgentProxyClient({ bridgeUrl: "http://bridge.test" });

  await assert.rejects(
    async () => client.request("https://example.com"),
    (err) => {
      assert.ok(err instanceof AuthenticationError);
      assert.equal(err.code, "AUTHENTICATION_ERROR");
      assert.equal(err.statusCode, 401);
      assert.ok(err.troubleshootingAdvice.includes("API key"));
      return true;
    }
  );
});

test("maps HTTP 502/503 to RunnerOfflineError", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 502,
    statusText: "Bad Gateway",
    json: async () => ({ error: "No browser runner available" }),
  });

  const client = new WebAgentProxyClient({ bridgeUrl: "http://bridge.test" });

  await assert.rejects(
    async () => client.request("https://example.com"),
    (err) => {
      assert.ok(err instanceof RunnerOfflineError);
      assert.equal(err.code, "RUNNER_UNAVAILABLE");
      assert.equal(err.statusCode, 502);
      assert.ok(err.troubleshootingAdvice.includes("dev:simulator"));
      return true;
    }
  );
});

test("maps HTTP 504 to RequestTimeoutError", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 504,
    statusText: "Gateway Timeout",
    json: async () => ({ error: "Queue timeout after 60s" }),
  });

  const client = new WebAgentProxyClient({ bridgeUrl: "http://bridge.test" });

  await assert.rejects(
    async () => client.request("https://example.com"),
    (err) => {
      assert.ok(err instanceof RequestTimeoutError);
      assert.equal(err.code, "REQUEST_TIMEOUT");
      assert.equal(err.statusCode, 504);
      assert.ok(err.troubleshootingAdvice.includes("timed out"));
      return true;
    }
  );
});

test("performs self-healing retries for retriable network errors and succeeds", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    if (attempts < 3) {
      throw new TypeError("fetch failed");
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: 200, content: "<html>retry ok</html>" }),
    };
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test",
    maxRetries: 3,
    retryDelayMs: 10,
  });

  const res = await client.request("https://example.com");
  assert.equal(attempts, 3);
  assert.equal(res.content, "<html>retry ok</html>");
});

test("exhausts retries and throws BridgeConnectionError on repeated connection failures", async () => {
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts++;
    throw new TypeError("fetch failed");
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test",
    maxRetries: 2,
    retryDelayMs: 10,
  });

  await assert.rejects(
    async () => client.request("https://example.com"),
    (err) => {
      assert.ok(err instanceof BridgeConnectionError);
      assert.equal(err.code, "BRIDGE_OFFLINE");
      return true;
    }
  );
  assert.equal(attempts, 3);
});

test("retries preserve E2EE encryption opacity across attempts", async () => {
  const clearUrl = "https://example.com/sensitive";
  let attempts = 0;
  let firstSalt = null;

  globalThis.fetch = async (_input, init = {}) => {
    attempts++;
    const body = JSON.parse(init.body);

    assert.equal(body.url, "[Encrypted]");
    assert.equal(body.encrypted, true);
    assert.equal(init.body.includes(clearUrl), false);
    assert.ok(body.salt, "every attempt must carry a salt");

    // The salt is stable across retries, so the client derives only once.
    if (firstSalt === null) {
      firstSalt = body.salt;
    } else {
      assert.equal(body.salt, firstSalt);
    }

    if (attempts === 1) {
      return { ok: false, status: 503, json: async () => ({ error: "Runner offline" }) };
    }

    const key = deriveKey("secret-pass", body.salt, body.iterations);
    const encryptedResponse = encryptPayload(
      JSON.stringify({ status: 200, content: "<html>e2ee success</html>" }),
      key
    );

    return {
      ok: true,
      json: async () => ({
        encrypted: true,
        kdf: body.kdf,
        salt: body.salt,
        iterations: body.iterations,
        ...encryptedResponse,
      }),
    };
  };

  const client = new WebAgentProxyClient({
    bridgeUrl: "http://bridge.test",
    encryptionKey: "secret-pass",
    maxRetries: 1,
    retryDelayMs: 10,
  });

  const result = await client.request(clearUrl);
  assert.equal(attempts, 2);
  assert.equal(result.content, "<html>e2ee success</html>");
});
