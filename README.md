# Web Agent Proxy (WAP)

Browser infrastructure for AI agents that need consent-based access to web pages through real, user-controlled browser sessions.

WAP routes agent requests through registered browser runners, such as a local Playwright simulator or another browser client that you operate. The bridge coordinates traffic, the SDKs provide a small client API, and optional end-to-end encryption keeps request and response payloads opaque to the bridge.

### Architecture Flow

1. **AI Agent (JS / Python SDK)** sends HTTP API request to the Bridge Server.
2. **Bridge Server (Orchestration)** routes the request over WebSocket to an available **Browser Runner (Playwright Simulator / Browser)**.
3. **Browser Runner** executes the request against the **Target Website** and returns the resulting content or screenshot.


## Features

- Browser-runner routing: execute supported page requests from browser sessions you control.
- End-to-end encryption: AES-256-GCM encryption between SDK and browser runner. The bridge server is a blind relay and cannot read URLs, cookies, or page content when E2EE is enabled.
- Multi-device pool: connect multiple browser runners and distribute requests with round-robin, random, or least-connections policies.
- Request queue: when eligible browser runners are busy, requests queue automatically and dispatch as runners become available.
- SDK support: one-line integration for JavaScript/TypeScript and Python.
- Real-time dashboard: web UI with live traffic logs, stats, browser status, and a request playground.
- API key auth: optional bearer token authentication on HTTP and WebSocket endpoints.
- Screenshot capture: full-page PNG screenshots alongside HTML scraping.

## Responsible Use

WAP is intended for legitimate agent workflows on sites and accounts where you have authorization to automate access. Use it only with consent, respect site terms, rate limits, robots policies where applicable, and applicable law. Do not use WAP to evade access controls, automate CAPTCHA solving, harvest data from services that prohibit it, or access systems you do not own or have permission to test.

The examples are compatibility checks for your own deployments and approved test targets; they are not a guarantee that any third-party protection, policy, or challenge may be bypassed.

## Repository Structure

```
web-agent-proxy-sdk/
|-- packages/
|   |-- bridge-server/     # Orchestration server (Express + WebSocket)
|   |-- dashboard/         # React web dashboard (Vite)
|   |-- sdk-js/            # JavaScript/TypeScript SDK
|   |-- sdk-python/        # Python SDK
|   `-- simulator/         # Playwright browser runner
|-- examples/
|   `-- js-agent/          # Example scripts
`-- package.json           # npm workspaces root
```

## Getting Started

### Prerequisites

- Node.js >= 18
- npm >= 9

### 1. Install Dependencies

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK
npm install
```

### 2. Build All Packages

```bash
npm run build
```

### 3. Start the Bridge Server

```bash
npm run dev:server
```

The bridge server starts on `http://localhost:8080` with the dashboard accessible in your browser.

### 4. Start the Playwright Simulator

In a separate terminal:

```bash
npm run dev:simulator
```

The simulator connects to the bridge, registers as a browser runner, and begins accepting requests.

### 5. Run an Example

In a third terminal:

```bash
# Basic scrape
npm start --workspace=js-agent-example

# Multi-runner rotation and queueing
npm run start:rotation --workspace=js-agent-example

# End-to-end encrypted
npm run start:encrypted --workspace=js-agent-example

# Site compatibility evaluation
npm run compatibility-eval --workspace=js-agent-example
```

## SDK Usage

### JavaScript / TypeScript

```javascript
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
  apiKey: "your-secret-key",         // Optional
  encryptionKey: "my-e2ee-secret",   // Optional E2EE
});

const html = await proxy.scrape("https://example.com");

const result = await proxy.request("https://example.com", {
  action: "scrape",
  method: "GET",
  headers: { "Accept-Language": "en-US" },
  cookies: [{ name: "session", value: "abc123", domain: ".example.com" }],
});

console.log(result.status);
console.log(result.content);
console.log(result.cookies);

const screenshot = await proxy.captureScreenshot("https://example.com");
console.log(screenshot); // data:image/png;base64,...
```

### Python

```python
from web_agent_proxy import WebAgentProxyClient

proxy = WebAgentProxyClient(
    bridge_url="http://localhost:8080",
    api_key="your-secret-key",          # Optional
    encryption_key="my-e2ee-secret",    # Optional E2EE
)

html = proxy.scrape("https://example.com")

result = proxy.request(
    url="https://example.com",
    action="scrape",
    headers={"Accept-Language": "en-US"},
    cookies=[{"name": "session", "value": "abc123", "domain": ".example.com"}],
)

print(result.status)
print(result.content)
print(result.cookies)

screenshot = proxy.capture_screenshot("https://example.com")
```

## End-to-End Encryption

When `encryptionKey` is provided, request payloads (URLs, headers, cookies) and response data (HTML, cookies, screenshots) are encrypted with AES-256-GCM between the SDK and the browser runner. The bridge server only sees encrypted blobs and routing metadata.

```javascript
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
  encryptionKey: "super-secret-shared-key",
});

const html = await proxy.scrape("https://example.com/private-report");
```

E2EE is currently implemented in the JavaScript/TypeScript SDK, Python SDK, and Playwright simulator.

## API Key Authentication

Set the `WAP_API_KEY` environment variable on the bridge server to require authentication:

```bash
WAP_API_KEY=my-secret-api-key npm run dev:server
```

HTTP requests must include the key as a bearer token or `x-api-key` header. WebSocket connections must include `?apiKey=my-secret-api-key` in the connection URL.

```javascript
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
  apiKey: "my-secret-api-key",
});
```

## Multi-Device Load Balancing

Connect multiple browser runners and WAP distributes requests:

```bash
ROTATION_POLICY=round-robin npm run dev:server
ROTATION_POLICY=random npm run dev:server
ROTATION_POLICY=least-connections npm run dev:server
```

When all eligible runners are busy, requests enter a FIFO queue with a 60-second timeout and dispatch automatically as runners become available.

```javascript
const proxy = new WebAgentProxyClient({ bridgeUrl: "http://localhost:8080" });

const results = await Promise.all([
  proxy.scrape("https://site-a.example"),
  proxy.scrape("https://site-b.example"),
  proxy.scrape("https://site-c.example"),
]);
```

## Site Compatibility Evaluation

The JS example package includes an evaluation script for checking how your configured browser runners behave against approved diagnostics and test targets:

```bash
npm run compatibility-eval --workspace=js-agent-example
```

Use this only with your own sites, approved test environments, or public diagnostics where automation is allowed.

## Dashboard

The bridge server includes a web dashboard at `http://localhost:8080`:

- Live traffic log with latency, status codes, and encryption indicators.
- Active browser runner status and metadata.
- Stats overview for request count, success rate, and bytes transferred.
- Request playground for manually testing routes through registered runners.

## Roadmap

| Version | Status | Features |
|---------|--------|----------|
| v0.1 | Complete | Monorepo, bridge server, JS/Python SDKs, simulator, dashboard |
| v0.2 | Planned | Additional browser-runner integrations, including mobile clients |
| v0.3 | Complete | E2EE, multi-device rotation pool, request queueing, API key auth |
| v1.0 | In progress | Compatibility evaluation, npm/PyPI publishing, contributor docs, CI |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, testing, and pull request guidance.

## License

MIT. See [LICENSE](./LICENSE).
