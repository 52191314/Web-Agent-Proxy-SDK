# Troubleshooting & Diagnostics Guide

This guide helps operators and developers identify, diagnose, and resolve common issues encountered when operating **Web Agent Proxy (WAP)**.

---

## Quick Operational Diagnostic Probes

Run these commands to quickly verify component status and network connectivity:

### 1. Check Environment Validation Pre-Checks

Run the built-in dev launcher validator:

```bash
node scripts/dev-launcher.js --check-only
```

This verifies Node.js version, network port availability (ports `8080` and `5173`), and required monorepo package directories.

### 2. Check Bridge Server Operational Health Probe

```bash
curl -i http://localhost:8080/api/health
```

**Expected Response**: HTTP `200 OK` with JSON health metrics:

```json
{
  "status": "ok",
  "activeRunners": 1,
  "queueDepth": 0,
  "totalProcessed": 42
}
```

### 3. Inspect Connected Browser Runner Registry

```bash
curl -i http://localhost:8080/api/browsers
```

**Expected Response**: JSON array listing registered browser runner clients, active statuses, capabilities, and health metrics.

---

## Comprehensive Error Code Reference & Solutions

### 1. `BRIDGE_OFFLINE` (`BridgeConnectionError`)

- **Error Code**: `BRIDGE_OFFLINE`
- **Symptom**: SDK throws `BridgeConnectionError: Failed to connect to Web Agent Proxy bridge server at http://localhost:8080`.
- **Probable Causes**:
  1. The Bridge Server process is not running.
  2. The `bridgeUrl` parameter passed to `WebAgentProxyClient` is misconfigured.
  3. Network port `8080` is blocked by a firewall or occupied by another process.
- **Resolution Steps**:
  1. Launch the bridge server using `npm run start:all` or `npm run dev:server`.
  2. Confirm `bridgeUrl` matches your bridge server address (default: `http://localhost:8080`).
  3. Check if port 8080 is occupied by another application:
     - On Windows: `netstat -ano | findstr 8080`
     - On Linux/macOS: `lsof -i :8080`
     - Kill the conflicting PID or configure `PORT=8081` in `.env`.

---

### 2. `RUNNER_UNAVAILABLE` (`RunnerOfflineError`)

- **Error Code**: `RUNNER_UNAVAILABLE`
- **HTTP Status Code**: `502 Bad Gateway` / `503 Service Unavailable`
- **Symptom**: SDK throws `RunnerOfflineError: No active browser runner is available to handle the request`.
- **Probable Causes**:
  1. No Playwright simulator or browser runner instance is connected to the bridge server.
  2. Connected runners have tripped their circuit breakers due to consecutive execution failures (`WAP_RUNNER_FAILURE_THRESHOLD`).
- **Resolution Steps**:
  1. Start a browser runner by running `npm run dev:simulator` in a separate terminal window.
  2. Inspect runner terminal output to confirm it successfully established an outbound WebSocket connection to `ws://localhost:8080/ws/runner`.
  3. Open the web dashboard at `http://localhost:8080` to inspect runner status pills and circuit breaker cooldown trip timers.

---

### 3. `REQUEST_TIMEOUT` (`RequestTimeoutError`)

- **Error Code**: `REQUEST_TIMEOUT`
- **HTTP Status Code**: `504 Gateway Timeout`
- **Symptom**: SDK throws `RequestTimeoutError: Request timed out waiting for browser runner or execution`.
- **Probable Causes**:
  1. The target web page is slow to load or taking longer than `WAP_REQUEST_TIMEOUT_MS` (default: 45,000 ms).
  2. Playwright selector wait condition timed out during an `interact` step.
- **Resolution Steps**:
  1. Verify target website responsiveness by accessing it directly in a browser.
  2. Increase request timeout settings in bridge configuration (`WAP_REQUEST_TIMEOUT_MS`).
  3. Ensure the runner host machine has sufficient CPU/memory resources for Playwright Chromium.

---

### 4. `AUTHENTICATION_ERROR` (`AuthenticationError`)

- **Error Code**: `AUTHENTICATION_ERROR`
- **HTTP Status Code**: `401 Unauthorized`
- **Symptom**: SDK throws `AuthenticationError: Authentication failed with the bridge server`.
- **Probable Causes**:
  1. Bridge Server has `WAP_API_KEY` enabled, but the SDK client provided no `apiKey` or an invalid key.
- **Resolution Steps**:
  1. Ensure the SDK client includes matching `apiKey` / `api_key`:
     - JS SDK: `new WebAgentProxyClient({ bridgeUrl: "http://localhost:8080", apiKey: "my-secret-key" })`
     - Python SDK: `WebAgentProxyClient(bridge_url="http://localhost:8080", api_key="my-secret-key")`
  2. Check `WAP_API_KEY` setting in the bridge server `.env` configuration.

### 5. `WAP_ERROR` (`WAPError`)

- **Error Code**: `WAP_ERROR`
- **Symptom**: An error surfaces with the generic code `WAP_ERROR` rather than one of the four specific codes above.
- **Meaning**: `WAPError` is the base class every other SDK error extends, and `WAP_ERROR` is its default code. You see it when the bridge returned an error payload that does not map to a known condition.
- **Resolution Steps**:
  1. Read `error.troubleshootingAdvice` / `e.troubleshooting_advice` — the bridge's own advice is passed through verbatim.
  2. Check `error.statusCode` / `e.status_code` for the underlying HTTP status.
  3. Inspect the bridge server logs for the matching request id.

> **Tip**: catching `WAPError` catches every SDK error, since all four specific classes inherit from it. Catch the specific classes first if you need per-condition handling.

---

## Network Port Conflict Resolution

If `npm run start:all` or `node scripts/dev-launcher.js --check-only` reports port conflicts:

### Diagnosing Port Conflicts

Run the pre-check validator:

```bash
node scripts/dev-launcher.js --check-only
```

If port `8080` (Bridge Server) or port `5173` (Dashboard Vite Dev Server) is marked `[FAIL] Port Availability: unavailable`:

- **Windows**:
  ```cmd
  netstat -ano | findstr :8080
  taskkill /PID <PID_NUMBER> /F
  ```
- **Linux / macOS**:
  ```bash
  lsof -i :8080
  kill -9 <PID_NUMBER>
  ```

### Overriding Default Ports via Environment Variables

To run the Bridge Server on an alternative port (e.g., `8081`):

```bash
PORT=8081 npm run dev:server
```

When updating the bridge port, ensure browser runner and SDK clients update their connection URLs accordingly (`ws://localhost:8081/ws/runner` and `http://localhost:8081`).

---

## End-to-End Encryption (E2EE) Troubleshooting

### Issue: Encryption Key Mismatch

- **Symptom**: Decryption fails with `CipherError: Bad auth tag` or `WAPError: Failed to decrypt payload`.
- **Cause**: SDK client and Browser Runner are using different passphrase strings.
- **Fix**: Verify that both client and runner are configured with the **exact same** `encryptionKey` string. The runner reads its copy from the `ENCRYPTION_KEY` environment variable; if it is unset, the runner rejects encrypted requests with `Decryption failed: ENCRYPTION_KEY not configured on simulator`.

### Issue: Missing `cryptography` Package in Python

- **Symptom**: Python SDK raises `ImportError: The 'cryptography' package is required for End-to-End Encryption (E2EE)`.
- **Fix**: Install `cryptography` directly: `pip install cryptography`. It is already a hard dependency of `web-agent-proxy`, so this error normally means the install was partial or the wrong interpreter/virtualenv is active — confirm with `python -c "import cryptography; print(cryptography.__version__)"`. There is no `[crypto]` extra.

---

## Session Persistence Troubleshooting

### Issue: Session Cookies Not Persisting Across Restarts

- **Symptom**: Subsequent requests specifying `profileId` do not retain cookies or authenticated session state.
- **Probable Causes**:
  1. `persistProfile: true` was omitted from the initial request.
  2. The runner process lacks disk write permissions to `WAP_PROFILES_DIR` (`./.wap-profiles`).
- **Fix**:
  1. Pass `persistProfile: true` / `persist_profile=True` in request options.
  2. Ensure `./.wap-profiles` directory exists and has write permissions on the runner host.
