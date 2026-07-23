# @web-agent-proxy/sdk-js

Official JavaScript and TypeScript SDK client for **Web Agent Proxy (WAP)** — routing AI agent web requests through consent-based browser runner sessions with end-to-end encryption, profile persistence, self-healing retries, and LangChain integration.

---

## Installation

Install via `npm`, `yarn`, or `pnpm`:

```bash
npm install @web-agent-proxy/sdk-js
```

---

## Client Initialization & Options Reference

Import and instantiate `WebAgentProxyClient`. All options are optional and default to sensible values for local development.

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080", // Bridge server URL (default: http://localhost:8080)
  apiKey: "my-secret-api-key",        // Optional Bearer API key for authentication
  encryptionKey: "my-e2ee-secret",    // Optional AES-256-GCM encryption passphrase
  defaultClientId: "auto",            // Preferred runner client ID, or "auto" for load balancing
  maxRetries: 2,                      // Self-healing automatic retry count on HTTP 502, 503, 504 errors
  retryDelayMs: 200,                  // Delay between retries in milliseconds
});
```

### Constructor Options Reference Table

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `bridgeUrl` | `string` | `"http://localhost:8080"` | URL of the Web Agent Proxy bridge server |
| `apiKey` | `string` | `undefined` | Optional Bearer API key required by authenticated bridge servers |
| `encryptionKey` | `string` | `undefined` | Passphrase for zero-knowledge End-to-End Encryption (AES-256-GCM) |
| `defaultClientId` | `string` | `"auto"` | Preferred browser runner client ID, or `"auto"` for automatic load balancing |
| `maxRetries` | `number` | `0` | Self-healing automatic retries for retriable HTTP network/runner errors |
| `retryDelayMs` | `number` | `200` | Delay between retry attempts in milliseconds |

---

## Full API Reference

### 1. `proxy.scrape(url, options?)`
Fetches and returns raw HTML content from the specified URL.

- **`url`**: Target web page URL.
- **`options`**: Optional `ProxyRequestOptions` (headers, cookies, profileId, persistProfile, sessionKey, failoverRetries, idempotent).
- **Returns**: `Promise<string>` containing page HTML.

### 2. `proxy.captureScreenshot(url, options?)`
Captures full-page screenshot of the target URL.

- **`url`**: Target web page URL.
- **`options`**: Optional `ProxyRequestOptions`.
- **Returns**: `Promise<string>` containing Base64 Data URI (`"data:image/png;base64,..."`).

### 3. `proxy.scrapeMarkdown(url, options?)`
Extracts page content and converts it into Markdown text.

- **`url`**: Target web page URL.
- **`options`**: Optional `ProxyRequestOptions`.
- **Returns**: `Promise<string>` containing extracted Markdown text.

### 4. `proxy.request(url, options?)`
Executes a low-level HTTP proxy request with full control over headers, cookies, method, profile ID, session key, and retries.

- **`url`**: Target web page URL.
- **`options`**: `ProxyRequestOptions` object.
- **Returns**: `Promise<ProxyResponse>` containing `{ status, headers, content, finalUrl, encrypted }`.

### 5. `proxy.interact(options)`
Executes multi-step browser automation sequences (navigating, clicking, typing, waiting) inside a Playwright Chromium context.

- **`options`**: Object containing `steps` array (`goto`, `click`, `type`, `wait`, `select`, `press`), `profileId`, `persistProfile`, and `result` specification (`html`, `markdown`, or `screenshot`).
- **Returns**: `Promise<InteractResponse>`.

### 6. `proxy.close()`
Closes client connections and releases resources.

---

## Runnable Code Examples

### 1. Basic HTML Scraping & Markdown Extraction

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

async function main() {
  const proxy = new WebAgentProxyClient({ bridgeUrl: "http://localhost:8080" });

  try {
    const html = await proxy.scrape("https://example.com");
    console.log("Scraped HTML length:", html.length);

    const markdown = await proxy.scrapeMarkdown("https://example.com");
    console.log("Extracted Markdown:\n", markdown);
  } catch (error) {
    console.error("Scrape failed:", error);
  }
}

main();
```

### 2. Full-Page Screenshot & File Saver

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";
import fs from "node:fs";

async function main() {
  const proxy = new WebAgentProxyClient({ bridgeUrl: "http://localhost:8080" });

  try {
    const screenshotDataUri = await proxy.captureScreenshot("https://example.com");
    console.log("Received data URI prefix:", screenshotDataUri.slice(0, 30));

    // Convert Base64 data URI to binary buffer and write to disk
    const base64Data = screenshotDataUri.replace(/^data:image\/png;base64,/, "");
    fs.writeFileSync("example_screenshot.png", Buffer.from(base64Data, "base64"));
    console.log("Saved image to example_screenshot.png");
  } catch (error) {
    console.error("Screenshot capture failed:", error);
  }
}

main();
```

### 3. Detailed Request with Headers, Cookies & Self-Healing Retries

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

async function main() {
  const proxy = new WebAgentProxyClient({
    bridgeUrl: "http://localhost:8080",
    maxRetries: 3,        // Self-healing: automatically retry retriable network errors
    retryDelayMs: 250,
  });

  try {
    const response = await proxy.request("https://httpbin.org/headers", {
      action: "scrape",
      method: "GET",
      headers: {
        "Accept-Language": "en-US,en;q=0.9",
        "X-Custom-Header": "JS-SDK-Agent",
      },
      cookies: [
        { name: "session_token", value: "abc123xyz", domain: ".httpbin.org" }
      ],
      failoverRetries: 2,
      idempotent: true,
    });

    console.log("Status Code:", response.status);
    console.log("Response Body:", response.content);
  } catch (error) {
    console.error("Proxy request failed:", error);
  }
}

main();
```

### 4. Multi-Step Interaction (`interact`) & Profile Persistence

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

async function main() {
  const proxy = new WebAgentProxyClient({ bridgeUrl: "http://localhost:8080" });

  try {
    const result = await proxy.interact({
      profileId: "search-session-js",
      persistProfile: true, // Save browser cookies/localStorage state to disk
      steps: [
        { type: "goto", url: "https://example.com" },
        { type: "wait", ms: 1000 },
        { type: "click", selector: "a" }
      ],
      result: { type: "markdown" },
    });

    console.log("Final URL:", result.finalUrl);
    console.log("Extracted Content:", result.content);
  } catch (error) {
    console.error("Interaction failed:", error);
  }
}

main();
```

---

## End-to-End Encryption (E2EE) Usage

When `encryptionKey` is configured on `WebAgentProxyClient`, request parameters (URLs, headers, cookies, steps) and response data (HTML, screenshots) are encrypted using **AES-256-GCM**.

The Bridge Server operates as a **blind relay** and cannot read or inspect requested URLs or page contents.

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

async function main() {
  const proxy = new WebAgentProxyClient({
    bridgeUrl: "http://localhost:8080",
    encryptionKey: "my-e2ee-secret-shared-key",
  });

  // URL and payload are encrypted client-side before transmission
  const html = await proxy.scrape("https://example.com/private-data");
  console.log("Decrypted HTML content length:", html.length);
}

main();
```

---

## Error Handling & Error Classes Reference

All SDK errors inherit from `WAPError`, which exposes `code`, `statusCode`, and actionable `troubleshootingAdvice`.

### Error Class Hierarchy & Codes

- `WAPError` (Base error class)
  - `BridgeConnectionError` (Code: `BRIDGE_OFFLINE`) — Bridge server unreachable on configured URL/port.
  - `RunnerOfflineError` (Code: `RUNNER_UNAVAILABLE`, Status: 502/503) — No browser runner client connected to bridge.
  - `RequestTimeoutError` (Code: `REQUEST_TIMEOUT`, Status: 504) — Execution timed out waiting for target site or runner.
  - `AuthenticationError` (Code: `AUTHENTICATION_ERROR`, Status: 401) — Missing or invalid Bearer API key.

### Handling Error Classes in Code

```typescript
import {
  WebAgentProxyClient,
  WAPError,
  BridgeConnectionError,
  RunnerOfflineError,
  RequestTimeoutError,
  AuthenticationError,
} from "@web-agent-proxy/sdk-js";

async function main() {
  const proxy = new WebAgentProxyClient({ bridgeUrl: "http://localhost:8080" });

  try {
    const html = await proxy.scrape("https://example.com");
    console.log("Success:", html.length);
  } catch (error) {
    if (error instanceof BridgeConnectionError) {
      console.error("[BRIDGE_OFFLINE] Bridge server is offline.");
      console.error("Fix:", error.troubleshootingAdvice);
    } else if (error instanceof RunnerOfflineError) {
      console.error("[RUNNER_UNAVAILABLE] No browser runner connected.");
      console.error("Fix:", error.troubleshootingAdvice);
    } else if (error instanceof RequestTimeoutError) {
      console.error("[REQUEST_TIMEOUT] Request timed out.");
    } else if (error instanceof AuthenticationError) {
      console.error("[AUTHENTICATION_ERROR] Invalid or missing API key.");
    } else if (error instanceof WAPError) {
      console.error(`[${error.code}] Status ${error.statusCode}: ${error.message}`);
    } else {
      console.error("Unknown error:", error);
    }
  }
}

main();
```

### Error Reference Table

| Error Class | Error Code | HTTP Status | Common Cause | Actionable Fix |
| --- | --- | --- | --- | --- |
| `BridgeConnectionError` | `BRIDGE_OFFLINE` | N/A | Bridge server process not running or incorrect `bridgeUrl` | Run `npm run start:all` or `npm run dev:server` |
| `RunnerOfflineError` | `RUNNER_UNAVAILABLE` | `502` / `503` | No browser runner clients connected to bridge | Run `npm run dev:simulator` to launch Playwright runner |
| `RequestTimeoutError` | `REQUEST_TIMEOUT` | `504` | Target site slow, runner unresponsive, or timeout exceeded | Increase timeout settings or check target URL |
| `AuthenticationError` | `AUTHENTICATION_ERROR` | `401` | Missing or invalid Bearer API key | Pass matching `apiKey` parameter matching bridge `WAP_API_KEY` |

---

## LangChain Integration

The JS SDK provides drop-in tool adapters for **LangChain** (`@langchain/core`):

```typescript
import { createWAPLangChainTools, WAPLangChainTool } from "@web-agent-proxy/sdk-js";

// Create both Web Scraper and Screenshot tools for LangChain agents
const tools = createWAPLangChainTools({
  bridgeUrl: "http://localhost:8080",
});
```

---

## Verification & Testing

Run unit tests for `@web-agent-proxy/sdk-js`:

```bash
npm test --workspace=@web-agent-proxy/sdk-js
```

---

## License

MIT License. See repository root for details.
