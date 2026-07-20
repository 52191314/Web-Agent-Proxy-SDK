import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import WebSocket from "ws";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const bridgeEntry = path.join(packageRoot, "../dist/index.js");

async function getFreePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

async function waitForHealth(baseUrl, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return res.json();
      }
    } catch {
      // retry
    }
    await delay(100);
  }
  throw new Error("Bridge health endpoint did not become ready");
}

async function startBridge(env = {}) {
  const port = await getFreePort();
  const child = spawn(process.execPath, [bridgeEntry], {
    env: {
      ...process.env,
      PORT: String(port),
      WAP_CORS_ORIGINS: "*",
      WAP_RATE_LIMIT_MAX: "1000",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHealth(baseUrl);
  } catch (error) {
    child.kill("SIGTERM");
    throw new Error(`${error.message}\nstderr: ${stderr}`);
  }

  return {
    port,
    baseUrl,
    child,
    async stop() {
      if (child.exitCode !== null) {
        return;
      }
      child.kill("SIGTERM");
      await Promise.race([
        once(child, "exit"),
        delay(3000).then(() => child.kill("SIGKILL")),
      ]);
    },
  };
}

function connectMockBrowser(port, { clientId = "mock-browser", failOnce = false } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  let remainingFailures = failOnce ? 1 : 0;
  let requestCount = 0;

  const ready = new Promise((resolve, reject) => {
    ws.once("open", () => {
      ws.send(
        JSON.stringify({
          type: "REGISTER",
          role: "BROWSER",
          clientId,
          metadata: { name: "Mock Browser", platform: "test" },
          capabilities: { binaryScreenshots: false },
        })
      );
    });

    ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === "REGISTER_ACK") {
        resolve(message.clientId);
        return;
      }

      if (message.type === "REQUEST") {
        requestCount += 1;
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          ws.send(
            JSON.stringify({
              type: "ERROR",
              requestId: message.requestId,
              error: "Simulated navigation timeout",
            })
          );
          return;
        }

        const url = message.payload?.url || "[encrypted]";
        ws.send(
          JSON.stringify({
            type: "RESPONSE",
            requestId: message.requestId,
            payload: {
              status: 200,
              headers: { "content-type": "text/html" },
              content: `<html><body>ok:${url}</body></html>`,
              cookies: [],
            },
          })
        );
      }
    });

    ws.once("error", reject);
  });

  return {
    ws,
    ready,
    get requestCount() {
      return requestCount;
    },
    close() {
      ws.close();
    },
  };
}

test("integration: HTTP request is routed to a mock browser runner", async () => {
  const bridge = await startBridge();
  const browser = connectMockBrowser(bridge.port, { clientId: "mock-1" });

  try {
    await browser.ready;
    await delay(50);

    const response = await fetch(`${bridge.baseUrl}/api/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://example.com/integration",
        action: "scrape",
      }),
    });

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.status, 200);
    assert.match(body.content, /ok:https:\/\/example.com\/integration/);
    assert.equal(browser.requestCount, 1);

    const health = await fetch(`${bridge.baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.status, "ok");
    assert.equal(health.stats.successfulRequests >= 1, true);
  } finally {
    browser.close();
    await bridge.stop();
  }
});

test("integration: rejects invalid request bodies with 400", async () => {
  const bridge = await startBridge();
  try {
    const response = await fetch(`${bridge.baseUrl}/api/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "not-a-url", action: "scrape" }),
    });

    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error, /url/i);
  } finally {
    await bridge.stop();
  }
});

test("integration: enforces API key auth on HTTP endpoints", async () => {
  const bridge = await startBridge({ WAP_API_KEY: "secret-key" });
  try {
    const unauthorized = await fetch(`${bridge.baseUrl}/api/browsers`);
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${bridge.baseUrl}/api/browsers`, {
      headers: { Authorization: "Bearer secret-key" },
    });
    assert.equal(authorized.status, 200);
  } finally {
    await bridge.stop();
  }
});
