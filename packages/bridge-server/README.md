# @web-agent-proxy/bridge-server

Central Express + WebSocket orchestration server for **Web Agent Proxy (WAP)** — managing client request routing, WebSocket browser runner connections, End-to-End Encryption (E2EE) blind relaying, load balancing, sticky session routing, and runner circuit breakers.

---

## Architecture Overview

The Bridge Server acts as the core traffic manager between SDK clients (JavaScript, Python, MCP server) and registered Browser Runners (Playwright Simulator or custom browser runners).

- **Express HTTP API Server**: Listens on port `8080` (or `PORT` environment variable). Serves API endpoints (`/api/request`, `/api/browsers`, `/api/health`) and static Web Dashboard UI assets.
- **WebSocket Runner Gateway**: Maintains persistent WebSocket connections (`/ws/runner`) with registered browser runner clients.
- **Load Balancing Engine**: Distributes request jobs across healthy runners using `round-robin`, `least-connections`, or `random` policies.
- **Request Queueing**: Queues requests automatically in a FIFO buffer when all active runners are handling maximum concurrent jobs.
- **Blind E2EE Relay**: Validates encrypted JSON envelopes (`encrypted: true`, `iv`, `tag`, `data`) and relays payloads without decrypting or inspecting target URLs, headers, or contents.
- **Circuit Breakers & Health Isolation**: Tracks consecutive runner failures, automatically isolating degraded runners for a cooldown period before probe retries.

---

## End-to-End Encryption (E2EE) Blind Relay Behavior

When client requests arrive with `encrypted: true`:

1. **Payload Structure**: The request payload contains `url: "[Encrypted]"`, `encrypted: true`, Base64-encoded `iv`, `tag`, and encrypted payload string `data`.
2. **Zero-Knowledge Isolation**: The Bridge Server **does not possess** the `encryptionKey` passphrase.
3. **Structural Validation**: The bridge verifies metadata formatting and routes the encrypted blob directly to an available browser runner.
4. **Response Forwarding**: The bridge receives the runner's encrypted response payload and streams it back to the SDK client without modification.

---

## Environment Configuration Reference

The bridge server is configured using environment variables:

| Environment Variable | Default Value | Description |
| --- | --- | --- |
| `PORT` | `8080` | HTTP and WebSocket server listening port |
| `WAP_API_KEY` | `""` (unset) | Optional Bearer API key required for HTTP headers and WebSocket upgrades |
| `ROTATION_POLICY` | `"round-robin"` | Runner load balancing algorithm (`"round-robin"`, `"least-connections"`, `"random"`) |
| `WAP_RUNNER_FAILURE_THRESHOLD` | `3` | Consecutive failure limit before opening a runner's circuit breaker |
| `WAP_RUNNER_CIRCUIT_COOLDOWN_MS` | `30000` | Cooldown duration (ms) for an isolated runner before probe retry |
| `WAP_FAILOVER_RETRIES` | `1` | Maximum automatic failover retry attempts for eligible idempotent requests |
| `WAP_SESSION_STICKY_TTL_MS` | `1800000` | Expiration time (30 min) for in-memory sticky session-to-runner mappings |
| `WAP_CORS_ORIGINS` | `"http://localhost:5173,..."` | Allowed CORS origins list |
| `WAP_RATE_LIMIT_WINDOW_MS` | `60000` | Rate limiting window size in milliseconds |
| `WAP_RATE_LIMIT_MAX` | `120` | Maximum allowed HTTP requests per client IP per window |
| `WAP_REQUEST_TIMEOUT_MS` | `45000` | Maximum execution timeout (ms) per request before returning HTTP 504 |
| `WAP_JSON_BODY_LIMIT` | `"10mb"` | Maximum allowed JSON HTTP request body size |

---

## REST & WebSocket API Specification

### REST API Endpoints

#### 1. `POST /api/request`
Routes a web automation action to a connected browser runner.

- **Headers**: `Content-Type: application/json`, `Authorization: Bearer <WAP_API_KEY>` (if configured)
- **Request Body (Standard Plaintext)**:
  ```json
  {
    "url": "https://example.com",
    "action": "scrape",
    "method": "GET",
    "headers": { "Accept": "text/html" },
    "cookies": [],
    "clientId": "auto",
    "sessionKey": "optional-sticky-session",
    "profileId": "optional-profile-id",
    "persistProfile": true,
    "failoverRetries": 1,
    "idempotent": true
  }
  ```
- **Request Body (Encrypted E2EE Envelope)**:
  ```json
  {
    "url": "[Encrypted]",
    "encrypted": true,
    "iv": "base64...",
    "tag": "base64...",
    "data": "base64...",
    "clientId": "auto"
  }
  ```

#### 2. `GET /api/browsers`
Returns an array of all currently registered browser runner clients, their metadata, operational capabilities, and health metrics.

#### 3. `GET /api/health`
Unauthenticated health probe endpoint returning active runner count, queue depth, processed request totals, circuit breaker statistics, and uptime.

### WebSocket Gateway Interface (`/ws/runner`)

Browser runner clients establish persistent outbound WebSocket connections to `ws://localhost:8080/ws/runner`.

- **Runner Registration Frame**:
  ```json
  {
    "type": "register",
    "clientId": "runner-1",
    "metadata": { "name": "Playwright Simulator", "platform": "desktop" },
    "capabilities": { "binaryScreenshots": true }
  }
  ```
- **Heartbeat & Latency Frames**: Runners periodically exchange ping/pong heartbeat frames to maintain registration status and measure round-trip latency.
- **Binary Screenshot Frame Transport**: When `binaryScreenshots` is enabled, runners send raw PNG screenshot bytes over binary WebSocket frames to avoid Base64 string encoding overhead.

---

## Development & Build Commands

Run commands from the monorepo root or workspace directory:

```bash
# Start Bridge Server in development mode
npm run dev --workspace=@web-agent-proxy/bridge-server

# Build TypeScript output to dist/
npm run build --workspace=@web-agent-proxy/bridge-server

# Run bridge server test suite
npm test --workspace=@web-agent-proxy/bridge-server
```

---

## License

MIT License. See repository root for details.
