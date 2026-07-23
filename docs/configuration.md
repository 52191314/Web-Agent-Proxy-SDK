# Configuration Reference

This document provides a consolidated reference for all environment variables, client options, and configuration parameters across Web Agent Proxy (WAP) monorepo packages.

---

## Bridge Server Configuration (`packages/bridge-server`)

The Bridge Server is configured via environment variables set in `.env` or passed at process runtime:

| Environment Variable | Default Value | Data Type | Description |
| --- | --- | --- | --- |
| `PORT` | `8080` | `number` | HTTP API and WebSocket server listening port |
| `WAP_API_KEY` | `""` (unset) | `string` | Optional Bearer API key required for HTTP API headers and WebSocket upgrade auth |
| `ROTATION_POLICY` | `"round-robin"` | `string` | Runner load-balancing algorithm (`"round-robin"`, `"least-connections"`, `"random"`) |
| `WAP_RUNNER_FAILURE_THRESHOLD` | `3` | `number` | Consecutive failure count before opening a runner's circuit breaker |
| `WAP_RUNNER_CIRCUIT_COOLDOWN_MS` | `30000` | `number` | Duration (ms) a runner remains isolated by circuit breaker before probe retry |
| `WAP_FAILOVER_RETRIES` | `1` | `number` | Automatic failover retry attempts for eligible idempotent requests |
| `WAP_SESSION_STICKY_TTL_MS` | `1800000` | `number` | In-memory sticky session TTL in milliseconds (default: 30 minutes) |
| `WAP_CORS_ORIGINS` | `"http://localhost:5173,..."` | `string` | Comma-separated list of allowed CORS origins, or `*` to allow all origins |
| `WAP_RATE_LIMIT_WINDOW_MS` | `60000` | `number` | Rate limiting window size in milliseconds |
| `WAP_RATE_LIMIT_MAX` | `120` | `number` | Maximum allowed HTTP requests per client IP per rate limit window |
| `WAP_REQUEST_TIMEOUT_MS` | `45000` | `number` | Maximum execution time (ms) allowed per request attempt before timing out |
| `WAP_JSON_BODY_LIMIT` | `"10mb"` | `string` | Maximum allowed JSON HTTP request body size |

---

## Playwright Browser Runner Configuration (`packages/simulator`)

The Simulator runner client is configured via environment variables passed when launching the process:

| Environment Variable | Default Value | Data Type | Description |
| --- | --- | --- | --- |
| `BRIDGE_WS_URL` | `"ws://localhost:8080/ws/runner"` | `string` | Outbound WebSocket URL of the bridge server runner gateway |
| `WAP_API_KEY` | `""` (unset) | `string` | API key matching bridge `WAP_API_KEY` for WebSocket upgrade auth |
| `RUNNER_NAME` | `"Playwright Simulator"` | `string` | Human-readable identifier reported in bridge runner registry |
| `RUNNER_PLATFORM` | `"desktop"` | `string` | Platform classification tag (`"desktop"` or `"mobile"`) |
| `HEADLESS` | `"true"` | `boolean` | Run Chromium in headless background mode (`"true"`) or headed UI mode (`"false"`) |
| `VIEWPORT` | `"1280x800"` | `string` | Default browser viewport resolution formatted as `WIDTHxHEIGHT` |
| `MOBILE_VIEWPORT` | `"false"` | `boolean` | Simulate mobile viewport device emulation when set to `"true"` |
| `USER_AGENT` | `""` (default) | `string` | Custom HTTP User-Agent header string |
| `LOCALE` | `"en-US"` | `string` | Browser context locale setting (e.g. `"en-US"`, `"de-DE"`) |
| `TIMEZONE_ID` | `"America/New_York"` | `string` | Browser context timezone ID override |
| `BINARY_SCREENSHOTS` | `"true"` | `boolean` | Use binary WebSocket frames for streaming PNG screenshot bytes |
| `WAP_PROFILES_DIR` | `"./.wap-profiles"` | `string` | Path to directory where persistent profile JSON storage states are saved |

---

## JavaScript / TypeScript SDK Client Options (`WebAgentProxyClientOptions`)

Passed to `new WebAgentProxyClient(options)`:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `bridgeUrl` | `string` | `"http://localhost:8080"` | URL of the Web Agent Proxy bridge server |
| `apiKey` | `string` | `undefined` | Optional Bearer API key required by authenticated bridge servers |
| `encryptionKey` | `string` | `undefined` | Passphrase for zero-knowledge End-to-End Encryption (AES-256-GCM) |
| `defaultClientId` | `string` | `"auto"` | Preferred browser runner client ID, or `"auto"` for automatic load balancing |
| `maxRetries` | `number` | `0` | Self-healing automatic retries on retriable HTTP errors (502, 503, 504) |
| `retryDelayMs` | `number` | `200` | Delay between retry attempts in milliseconds |

---

## Python SDK Client Parameters (`WebAgentProxyClient`)

Passed to `WebAgentProxyClient(...)`:

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `bridge_url` | `str` | `"http://localhost:8080"` | URL of the Web Agent Proxy bridge server |
| `api_key` | `Optional[str]` | `None` | Optional Bearer API key required by authenticated bridge servers |
| `encryption_key` | `Optional[str]` | `None` | Passphrase for zero-knowledge End-to-End Encryption (AES-256-GCM) |
| `default_client_id` | `Optional[str]` | `None` | Preferred browser runner client ID, or `"auto"` for automatic load balancing |
| `default_session_key` | `Optional[str]` | `None` | Default session key for sticky runner routing |
| `max_retries` | `int` | `0` | Self-healing automatic retries on retriable HTTP errors (502, 503, 504) |
| `retry_delay` | `float` | `0.2` | Delay between retry attempts in seconds |

---

## Sample `.env` Configuration Files

### 1. Production Deployment `.env`

```env
# Bridge Server Configuration
PORT=8080
WAP_API_KEY=prod-secret-api-key-9988
ROTATION_POLICY=least-connections
WAP_RUNNER_FAILURE_THRESHOLD=3
WAP_RUNNER_CIRCUIT_COOLDOWN_MS=30000
WAP_FAILOVER_RETRIES=2
WAP_SESSION_STICKY_TTL_MS=1800000
WAP_CORS_ORIGINS=http://localhost:5173,http://localhost:8080

# Browser Runner Configuration
BRIDGE_WS_URL=ws://localhost:8080/ws/runner
HEADLESS=true
VIEWPORT=1920x1080
BINARY_SCREENSHOTS=true
WAP_PROFILES_DIR=./.wap-profiles
```

### 2. Development Setup `.env`

```env
# Bridge Server Configuration
PORT=8080
ROTATION_POLICY=round-robin
WAP_FAILOVER_RETRIES=1

# Browser Runner Configuration
BRIDGE_WS_URL=ws://localhost:8080/ws/runner
HEADLESS=true
VIEWPORT=1280x800
BINARY_SCREENSHOTS=true
WAP_PROFILES_DIR=./.wap-profiles
```
