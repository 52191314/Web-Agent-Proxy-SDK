# Architecture & Protocol Specification

This document provides a comprehensive technical breakdown of the **Web Agent Proxy (WAP)** monorepo architecture, protocol contracts, cryptographic security model, load balancing mechanisms, and failover designs.

---

## High-Level Architecture Overview

Web Agent Proxy operates as a consent-based web request routing platform consisting of four core components:

1. **SDK Clients (`@web-agent-proxy/sdk-js`, `web-agent-proxy` Python, MCP Server)**:
   - Initiated by AI agents or applications.
   - Converts user scraping, screenshotting, or interaction intents into standard WAP HTTP API requests.
   - Performs client-side encryption and decryption when E2EE is enabled.

2. **Bridge Server (`packages/bridge-server`)**:
   - Central Node.js (Express + WebSocket) orchestration server running on port `8080`.
   - Validates input payloads, enforces API key authentication and CORS rate limits.
   - Manages runner registration, heartbeats, and circuit breakers.
   - Routes requests to connected runners according to rotation policies and sticky session mappings.
   - Serves the real-time web dashboard.

3. **Browser Runner (`packages/simulator`)**:
   - Playwright-based runner executing inside user-controlled browser environments.
   - Connects to the bridge over WebSocket (`ws://localhost:8080/ws`), configurable via `BRIDGE_WS_URL`.
   - Executes request actions (`scrape`, `screenshot`, `markdown`, `interact`) within real Playwright Chromium contexts.
   - Manages profile state files (`.wap-profiles/*.json`) for authenticated session persistence.

4. **Target Website**:
   - External web page or service being automated.

---

## End-to-End Encryption (E2EE) Security Model

WAP supports zero-knowledge End-to-End Encryption (E2EE) using **AES-256-GCM** to ensure that intermediate nodes (such as the Bridge Server) cannot inspect request parameters (URLs, headers, cookies, steps) or response contents (HTML, screenshots).

### Cryptographic Scheme

- **Key Derivation**: The passphrase provided as `encryptionKey` is stretched with PBKDF2-HMAC-SHA256 (600,000 iterations, random 16-byte per-client salt) into a 256-bit symmetric key (`32 bytes`). The salt and iteration count travel in the envelope; see the [E2EE Guide](./e2ee-guide.md).
- **Initialization Vector (IV)**: A cryptographically secure random 96-bit (`12 bytes`) IV is generated for every single request.
- **Cipher**: AES-256 in Galois/Counter Mode (GCM), producing ciphertext data and a 128-bit (`16 bytes`) authentication tag.
- **Payload Shape**:
  - Request URL is masked to `"[Encrypted]"`.
  - Encrypted fields (`iv`, `tag`, `data`) are sent as Base64-encoded strings inside JSON payloads.
  - Derivation parameters (`kdf`, `salt`, `iterations`) travel alongside them in the clear, as PBKDF2 requires and its security model permits.

### E2EE Request & Response Flow

1. **Client Encryption**:
   - The SDK serializes the target URL, HTTP headers, cookies, action type, and interaction steps into a JSON string.
   - The SDK encrypts this JSON string using AES-256-GCM with a newly generated random IV.
   - The SDK sends a `POST /api/request` payload with `url: "[Encrypted]"` and `encrypted: true`.

2. **Bridge Blind Relay**:
   - The Bridge Server receives the encrypted JSON request.
   - The bridge validates structural metadata (`encrypted: true`, Base64 string formats) without decrypting the payload.
   - The bridge forwards the encrypted payload over WebSocket to an eligible runner.

3. **Runner Decryption & Execution**:
   - The runner uses the shared `encryptionKey` to decrypt the payload.
   - The runner executes the request against the target website in Playwright Chromium.
   - The runner encrypts the response object (HTML, screenshot, cookies) with a new random IV and returns it to the bridge over WebSocket.

4. **Client Decryption**:
   - The bridge forwards the encrypted response payload to the SDK client over HTTP.
   - The SDK decrypts the response using the shared key and returns the unpacked data to the agent.

---

## Load Balancing & Request Routing Policies

The Bridge Server distributes request jobs across connected browser runners based on the configured `ROTATION_POLICY`:

- **`round-robin` (Default)**: Requests cycle sequentially through the list of active, healthy runners.
- **`least-connections`**: Requests route to the runner currently handling the fewest inflight requests.
- **`random`**: Requests route to a randomly chosen healthy runner.

### Request Queueing

If all registered runners are currently `busy` (handling max concurrent jobs), incoming requests enter a FIFO queue. When a runner finishes a job and becomes `idle`, the bridge immediately dequeues and dispatches the next waiting request.

---

## Sticky Session Routing (`sessionKey`)

When an agent needs to perform multiple related requests on the same runner (for in-memory context reuse), the request includes a `sessionKey`.

- **Mapping**: The bridge maintains an in-memory map from `sessionKey` to `clientId`.
- **Precedence**: If a valid mapping exists and the target runner is healthy, the bridge bypasses rotation and routes directly to that runner.
- **TTL Expiration**: Sticky session mappings automatically expire after `WAP_SESSION_STICKY_TTL_MS` (default: 30 minutes) of inactivity.
- **Failover Cleanup**: If the mapped runner disconnects or trips its circuit breaker, the sticky mapping is cleared and subsequent requests re-bind to another healthy runner.

---

## Persistent Browser Profiles (`profileId` & `persistProfile`)

WAP allows sessions to survive runner restarts through persistent browser storage state:

- **`profileId`**: Instructs the Playwright runner to allocate or retrieve an isolated browser context mapped to that profile string.
- **`persistProfile`**: When enabled (`true`), Playwright saves the full storage state (cookies, `localStorage`, `sessionStorage`) to disk at `.wap-profiles/<profileId>.json` after request completion.
- **Session Survival**: Upon receiving a request with a saved `profileId`, the runner loads `.wap-profiles/<profileId>.json` into the Chromium context prior to navigation.

---

## Circuit Breaker & Health Failover Strategy

To protect agents from failing runners, the Bridge Server implements an automated circuit breaker mechanism:

1. **Heartbeat & Latency Tracking**: Runners send periodic heartbeats to update health status (`healthy`, `degraded`, `unhealthy`).
2. **Consecutive Failure Counter**: If a runner throws execution errors or drops WebSocket connections, its `consecutiveFailures` count increments.
3. **Circuit Trip**: When `consecutiveFailures` reaches `WAP_RUNNER_FAILURE_THRESHOLD` (default: 3), the runner's circuit breaker opens. The runner is temporarily excluded from request routing for `WAP_RUNNER_CIRCUIT_COOLDOWN_MS` (default: 30 seconds).
4. **Idempotent Automatic Retry**: If a request is marked `idempotent: true` (or is a standard unencrypted GET scrape/screenshot), the bridge automatically retries the request on a different healthy runner up to `WAP_FAILOVER_RETRIES` times before returning an error to the client.

---

## Binary WebSocket Screenshot Streaming

To prevent performance bottlenecks caused by Base64 JSON serialization of large PNG screenshot payloads:

1. Runners advertise `capabilities: { binaryScreenshots: true }` during registration.
2. When a screenshot is captured, the runner transmits a binary WebSocket frame laid out as a **4-byte big-endian `uint32`** holding the request-id length, followed by the **request-id bytes** (UTF-8), followed by the raw PNG chunk. The request id is required so the bridge can correlate the frame with its pending HTTP request.
3. The bridge buffers the binary frame and streams it cleanly to the HTTP response payload for the SDK client.
