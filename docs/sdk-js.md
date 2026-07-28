# JavaScript / TypeScript SDK Reference

Package: **`@web-agent-proxy/sdk-js`** — source at [`packages/sdk-js`](../packages/sdk-js).

---

## ⚠️ Version availability

The published npm release currently lags this repository. Check what you actually have before copying examples.

| API | npm `1.0.0` (published) | repo `1.1.0` |
| --- | :---: | :---: |
| `WebAgentProxyClient` | ✅ | ✅ |
| `scrape()` | ✅ | ✅ |
| `captureScreenshot()` | ✅ | ✅ |
| `getBrowsers()` | ✅ | ✅ |
| `request()` | ✅ | ✅ |
| `scrapeMarkdown()` | ❌ | ✅ |
| `interact()` | ❌ | ✅ |
| `WAPError` + subclasses | ❌ | ✅ |
| `maxRetries` / self-healing retries | ❌ | ✅ |
| LangChain adapters | ❌ | ✅ |

The `1.0.0` tarball contains only `dist/index.js` — there is no `errors.js` and no `langchain.js`.

**To use the `1.1.0` API before it is published**, install from a checkout:

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK && npm install && npm run build
npm install /path/to/Web-Agent-Proxy-SDK/packages/sdk-js
```

---

## Client construction

```typescript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
  encryptionKey: "my-private-e2ee-passphrase",
  maxRetries: 3,
});
```

### `WebAgentProxyClientOptions`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `bridgeUrl` | `string` | `"http://localhost:8080"` | Bridge server base URL. A trailing slash is stripped. |
| `defaultClientId` | `string` | — | Pin requests to a specific browser runner by id. |
| `encryptionKey` | `string` | — | Passphrase enabling zero-knowledge AES-256-GCM E2EE. When set, the request payload is encrypted before it leaves the SDK. See the [E2EE Guide](./e2ee-guide.md). |

> **Reuse your client when using E2EE.** Setting `encryptionKey` makes the constructor generate a salt, and the first request derives the key with PBKDF2 at 600,000 iterations — deliberately expensive, and cached for the client's lifetime. Constructing a fresh client per request would pay that cost every time. Build one client and reuse it.
| `apiKey` | `string` | — | Sent as `Authorization: Bearer <apiKey>`. |
| `maxRetries` | `number` | `0` | Self-healing retry attempts for retriable network errors. |
| `retryDelayMs` | `number` | `200` | Delay between retry attempts. |

---

## Methods

### `scrape(url, options?): Promise<string>`

Returns the raw HTML of the page.

```typescript
const html = await proxy.scrape("https://example.com");
```

### `captureScreenshot(url, options?): Promise<string>`

Returns a full-page screenshot as a base64 data URI.

```typescript
const dataUri = await proxy.captureScreenshot("https://example.com");
```

### `scrapeMarkdown(url, options?): Promise<string>`

*Requires 1.1.0.* Returns LLM-ready markdown. The runner prefers `<main>`, falls back to `<article>`, then `document.body`.

```typescript
const markdown = await proxy.scrapeMarkdown("https://example.com");
```

### `interact(options): Promise<InteractResult>`

*Requires 1.1.0.* Executes a multi-step browser interaction in a single round trip.

```typescript
const result = await proxy.interact({
  steps: [
    { type: "goto", url: "https://example.com/login" },
    { type: "fill", selector: "#user", value: "alice" },
    { type: "click", selector: "button[type=submit]" },
    { type: "waitForURL", urlGlob: "**/dashboard" },
  ],
  profileId: "default_user",
  persistProfile: true,
  result: { type: "markdown" },
});

if (result.status === "step_failed") {
  console.error(`Step ${result.failedStep} failed: ${result.error}`);
}
```

`InteractStep.type` is one of `goto`, `click`, `fill`, `press`, `wait`, `waitForURL`. A request accepts at most 20 steps.

`InteractResult` fields: `status` (`"ok" | "step_failed"`), `finalUrl`, `failedStep?`, `error?`, `content?`, `format?`.

### `getBrowsers(options?): Promise<BrowserClientInfo[]>`

Lists the browser runners connected to the bridge, including per-runner `health` (state, consecutive failures, in-flight requests, `circuitOpenedUntil`, average latency) and `status` (`idle` / `busy`).

### `request(url, options?): Promise<ProxyResponse>`

The low-level primitive the helpers above are built on. Accepts `action` (`scrape` / `screenshot` / `markdown` / `interact`), `method`, `headers`, `cookies`, `sessionKey`, `profileId`, `persistProfile`, `failoverRetries`, `idempotent`, and `maxRetries`.

---

## Error handling

*Requires 1.1.0.* All errors extend `WAPError`, which carries `code`, `statusCode`, and a human-readable `troubleshootingAdvice`.

| Class | `code` | Typical `statusCode` |
| --- | --- | --- |
| `WAPError` | `WAP_ERROR` | — |
| `BridgeConnectionError` | `BRIDGE_OFFLINE` | — (network failure) |
| `RunnerOfflineError` | `RUNNER_UNAVAILABLE` | `502` / `503` |
| `RequestTimeoutError` | `REQUEST_TIMEOUT` | `504` |
| `AuthenticationError` | `AUTHENTICATION_ERROR` | `401` |

```typescript
import { WAPError } from "@web-agent-proxy/sdk-js";

try {
  await proxy.scrape("https://example.com");
} catch (error) {
  if (error instanceof WAPError) {
    console.error(`[${error.code}] ${error.message}`);
    console.error("Fix:", error.troubleshootingAdvice);
  }
}
```

See the [Troubleshooting Guide](./troubleshooting.md) for resolution steps per code.

---

## LangChain integration

*Requires 1.1.0.*

```typescript
import { createWAPLangChainTools } from "@web-agent-proxy/sdk-js";

// Takes connection options (not a client instance) and returns scrape + screenshot tools.
const tools = createWAPLangChainTools({
  bridgeUrl: "http://localhost:8080",
  apiKey: process.env.WAP_API_KEY,
  encryptionKey: process.env.WAP_ENCRYPTION_KEY,
});
```

Individual tool classes `WAPLangChainTool` and `WAPLangChainScreenshotTool` extend LangChain's `StructuredTool` and are also exported.

---

## See also

- [Quickstart Guide](./quickstart.md)
- [Configuration Reference](./configuration.md)
- [E2EE Guide](./e2ee-guide.md)
- [Python SDK Reference](./sdk-python.md)
