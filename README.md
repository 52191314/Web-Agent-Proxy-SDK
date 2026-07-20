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

- Model Context Protocol (MCP): Open MCP server package (`@web-agent-proxy/mcp-server`) for Claude Desktop, Cursor, and OpenAI agent tools.
- Framework adapters: Drop-in tools for LangChain (`web_agent_proxy.langchain`, `WAPLangChainTool`) and LlamaIndex (`web_agent_proxy.llamaindex`).
- WAP Bench Evaluation: Open-source agent browser benchmark harness (`npm run wap-eval`).

## Responsible Use

WAP is intended for legitimate agent workflows on sites and accounts where you have authorization to automate access. Use it only with consent, respect site terms, rate limits, robots policies where applicable, and applicable law. Do not use WAP to evade access controls, automate CAPTCHA solving, harvest data from services that prohibit it, or access systems you do not own or have permission to test.

The examples are compatibility checks for your own deployments and approved test targets; they are not a guarantee that any third-party protection, policy, or challenge may be bypassed.

## Repository Structure

```
web-agent-proxy-sdk/
|-- packages/
|   |-- bridge-server/     # Orchestration server (Express + WebSocket)
|   |-- dashboard/         # React web dashboard (Vite)
|   |-- mcp-server/       # Model Context Protocol (MCP) server
|   |-- sdk-js/            # JavaScript/TypeScript SDK (+ LangChain tool)
|   |-- sdk-python/        # Python SDK (+ LangChain & LlamaIndex tools)
|   `-- simulator/         # Playwright browser runner
|-- examples/
|   `-- js-agent/          # Example scripts & WAP Bench eval harness
`-- package.json           # npm workspaces root
```

## Quick Start (Docker)

The fastest way to try WAP is with Docker Compose — it starts the bridge server and a Playwright browser runner with a single command.

### Prerequisites

- Docker & Docker Compose v2

### Run

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK

# Copy environment configuration (optional — defaults work out of the box)
cp .env.example .env

# Start bridge + simulator
docker compose up --build -d

# Check that both services are healthy
docker compose logs -f
```

Once the simulator registers with the bridge (visible in the logs), make a request:

```bash
# Scrape a page through the browser runner
curl http://localhost:8080/api/request \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","action":"scrape"}'
```

Or use the SDK:

```bash
npm run demo:scrape
```

The **dashboard** is available at `http://localhost:8080`.

To stop:

```bash
docker compose down
```

See `.env.example` for all configuration options.

---

## Manual Setup (for development)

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

### LangChain adapters

JS and Python adapters extend LangChain base tool classes for drop-in agent use.

```javascript
import { WAPLangChainTool, createWAPLangChainTools } from "@web-agent-proxy/sdk-js";

// Requires peer deps: @langchain/core and zod
const tool = new WAPLangChainTool({ bridgeUrl: "http://localhost:8080" });
// or both scrape + screenshot:
const tools = createWAPLangChainTools({ bridgeUrl: "http://localhost:8080" });
```

```python
# pip install web-agent-proxy[langchain]
from web_agent_proxy.langchain import WAPWebScraperTool, get_wap_langchain_tools

tool = WAPWebScraperTool(bridge_url="http://localhost:8080")
tools = get_wap_langchain_tools(bridge_url="http://localhost:8080")
```

### MCP server

```bash
# Claude Desktop / Cursor style stdio MCP server (official @modelcontextprotocol/sdk)
WAP_BRIDGE_URL=http://localhost:8080 npx @web-agent-proxy/mcp-server
# or from the monorepo:
npm start --workspace=@web-agent-proxy/mcp-server
```

## Authenticated Sessions (Persistent Profiles + Sticky Routing)

WAP supports keeping a browser session alive across multiple agent requests through two complementary features: **persistent profiles** (on the runner) and **sticky routing** (on the bridge).

### Persistent Browser Profiles

A `profileId` tells the browser runner to create (or reuse) a *persistent browser context* for that profile. Cookies, localStorage, and session state survive across requests, so you can log into a site once and have subsequent requests use the same session.

Set `persistProfile: true` to save the storage state (cookies, localStorage, sessionStorage) to disk after each request, so the session also survives a runner restart.

```javascript
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

// First request: log in and persist the session
const loginResult = await proxy.request("https://app.example.internal/login", {
  action: "interact",            // or "scrape" with form submission
  profileId: "my-app-session",
  persistProfile: true,
});

// Second request: uses the same profile — cookies are still there
const dashboard = await proxy.request("https://app.example.internal/dashboard", {
  action: "markdown",
  profileId: "my-app-session",   // same profile → same session
});
```

```python
# Python equivalent
from web_agent_proxy import WebAgentProxyClient

proxy = WebAgentProxyClient(bridge_url="http://localhost:8080")

dashboard = proxy.request(
    url="https://app.example.internal/dashboard",
    action="markdown",
    profile_id="my-app-session",
    persist_profile=True,
)
```

Profile storage lives on the runner's filesystem under the `WAP_PROFILES_DIR` directory (default `./.wap-profiles`). Each profile is stored as a JSON file containing the storage state. These files are gitignored and should be backed up if session continuity matters.

### Sticky Session Routing

A `sessionKey` tells the bridge to prefer routing consecutive requests to the **same browser runner**, so the in-memory profile context is reused directly (no disk load needed between requests). Combined with `profileId`, this gives you both fast routing and session continuity.

```javascript
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

// All requests with the same sessionKey will be routed to the same runner
const page1 = await proxy.request("https://example.com/page1", {
  sessionKey: "my-session",
  profileId: "my-profile",
  persistProfile: true,
});

const page2 = await proxy.request("https://example.com/page2", {
  sessionKey: "my-session",  // same session key → same runner
  profileId: "my-profile",   // same profile → same cookies
});
```

You can also set a default `sessionKey` on the client constructor:

```javascript
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
  encryptionKey: "secret",      // optional
  defaultSessionKey: "my-agent-session",  // all requests use this
});
```

> **Note:** Session stickiness is an in-memory mapping on the bridge with a configurable TTL (`WAP_SESSION_STICKY_TTL_MS`, default 30 minutes). If the mapped runner disconnects, the mapping is cleaned up and the next request will bind to an available runner.

### When to use each

| Scenario | Use |
| --- | --- |
| One-off scrape | No profile or session key needed |
| Reuse the same browser runner for a few requests | `sessionKey` |
| Keep cookies and login across requests | `profileId` |
| Both (fast routing + session survival) | `sessionKey` + `profileId` + `persistProfile` |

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

HTTP requests must include the key as a bearer token or `x-api-key` header. WebSocket connections should prefer an `Authorization: Bearer ...` or `x-api-key` header on the upgrade request; `?apiKey=` in the URL remains supported for clients that cannot set headers.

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

## Runner Health and Failover

The bridge tracks runner health from heartbeats and request outcomes. Consecutive failures degrade a runner and then open a temporary circuit breaker so new work routes to other eligible runners.

```bash
WAP_RUNNER_FAILURE_THRESHOLD=3 npm run dev:server
WAP_RUNNER_CIRCUIT_COOLDOWN_MS=30000 npm run dev:server
WAP_FAILOVER_RETRIES=1 npm run dev:server
```

Automatic failover is enabled for auto-selected idempotent requests. Plain `GET` scrape and screenshot requests are treated as idempotent by default; encrypted or custom-method requests can opt in explicitly:

```javascript
const result = await proxy.request("https://example.com/report", {
  action: "screenshot",
  idempotent: true,
  failoverRetries: 2,
});
```

Operational health is available from `GET /api/health` (unauthenticated probe) and in the dashboard, including queue depth, failover retry count, circuit breaker trips, and per-runner health.

## Production Hardening (Bridge)

| Setting | Default | Purpose |
|---------|---------|---------|
| `WAP_CORS_ORIGINS` | localhost / `127.0.0.1` only | Comma-separated origin allowlist, or `*` to allow all |
| `WAP_JSON_BODY_LIMIT` | `10mb` | Express JSON body size limit |
| `WAP_RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window for `POST /api/request` |
| `WAP_RATE_LIMIT_MAX` | `120` | Max requests per IP per window |
| `WAP_REQUEST_TIMEOUT_MS` | `45000` | Per-attempt execution timeout |
| `WAP_API_KEY` | unset | Optional HTTP/WebSocket authentication |

`POST /api/request` validates bodies with Zod (URL shape, action enum, encrypted field requirements, failover retry bounds). Request IDs use `crypto.randomBytes`. The bridge and simulator handle `SIGTERM`/`SIGINT` graceful shutdown.

## Binary Screenshot Transport

Runners that advertise `binaryScreenshots` stream screenshot bytes to the bridge over binary WebSocket frames. The SDK response remains the same data URI shape, but the runner-to-bridge path avoids putting large screenshot payloads inside JSON frames.

The Playwright simulator enables this by default. Disable it when debugging legacy WebSocket tooling:

```bash
BINARY_SCREENSHOTS=false npm run dev:simulator
```

## Runner Context Profiles

The simulator supports explicit, operator-controlled browser context profiles for authorized compatibility testing:

```bash
RUNNER_PLATFORM=mobile MOBILE_VIEWPORT=true VIEWPORT=390x844 npm run dev:simulator
USER_AGENT="Your approved test user agent" LOCALE=en-US TIMEZONE_ID=America/New_York npm run dev:simulator
```

These settings are for matching owned or approved test environments. WAP does not include CAPTCHA solving, access-control bypassing, or anti-detection evasion features.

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
| v0.2 | Complete | Multi-device rotation pool, request queueing, API key auth |
| v0.3 | Complete | End-to-End Encryption (AES-256-GCM) between SDK and runner |
| v1.0 | Complete | npm (`@web-agent-proxy/sdk-js`) and PyPI (`web-agent-proxy`) published, CI workflows, real-world target evaluation |
| v1.1 | Complete | Operator-controlled runner context profiles, binary WebSocket frame streaming for screenshots |
| v1.2 | Complete | Runner health circuit breakers, automatic failover retries, GET /api/health monitoring, dashboard health visibility |
| v1.3 | Complete | Real LangChain BaseTool/StructuredTool adapters, official MCP SDK server, input validation, CORS/rate limits, graceful shutdown, expanded tests |


## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, testing, and pull request guidance.

## License

MIT. See [LICENSE](./LICENSE).
