# @web-agent-proxy/simulator

Playwright-based **Browser Runner** client for **Web Agent Proxy (WAP)** — executing web requests (scraping, screenshot capture, markdown extraction, and multi-step interactions) inside real Chromium browser contexts.

---

## Simulator Architecture & Flow

The Simulator connects to the Bridge Server via an outbound WebSocket (`BRIDGE_WS_URL`), advertises its capabilities, and processes incoming web automation job assignments:

1. **Outbound Connection**: Connects to the Bridge Server runner gateway (`ws://localhost:8080/ws/runner?clientId=<runnerId>`).
2. **Registration & Capability Exchange**: Transmits a `register` frame with runner ID, platform metadata, and capabilities (`binaryScreenshots: true`).
3. **Heartbeat Protocol**: Sends periodic heartbeat ping frames to report active memory, queue status (`idle` / `busy`), and latency metrics.
4. **Execution & Context Isolation**: Upon receiving a job request, opens or reuses a Playwright Chromium browser context, applies browser context options (User-Agent, Viewport, Locale, Timezone, Cookies), and executes target actions (`scrape`, `screenshot`, `markdown`, or `interact`).
5. **Profile Persistence**: Saves browser context storage state (cookies, localStorage) to `.wap-profiles/<profileId>.json` when `persistProfile: true` is requested.
6. **Binary Screenshot Transport**: Streams raw PNG bytes over binary WebSocket frames to avoid Base64 string encoding overhead when `BINARY_SCREENSHOTS=true`.

---

## Environment Configuration & Context Options

Configure the simulator using environment variables:

| Environment Variable | Default Value | Description |
| --- | --- | --- |
| `BRIDGE_WS_URL` | `"ws://localhost:8080/ws/runner"` | WebSocket URL of the bridge server runner gateway |
| `WAP_API_KEY` | `""` (unset) | Optional API key matching bridge `WAP_API_KEY` for WebSocket upgrade auth |
| `RUNNER_NAME` | `"Playwright Simulator"` | Human-readable identifier for this runner instance |
| `RUNNER_PLATFORM` | `"desktop"` | Platform tag (`"desktop"` or `"mobile"`) |
| `HEADLESS` | `"true"` | Run Chromium in headless mode (`"true"`) or headed UI mode (`"false"`) |
| `VIEWPORT` | `"1280x800"` | Browser window resolution (`WIDTHxHEIGHT`) |
| `MOBILE_VIEWPORT` | `"false"` | Simulate mobile viewport device emulation when `"true"` |
| `USER_AGENT` | `""` (default Playwright UA) | Custom HTTP User-Agent string |
| `LOCALE` | `"en-US"` | Browser context locale setting (e.g., `"en-US"`, `"de-DE"`) |
| `TIMEZONE_ID` | `"America/New_York"` | Browser context timezone ID override |
| `BINARY_SCREENSHOTS` | `"true"` | Stream binary WebSocket frames for PNG screenshot transport |
| `WAP_PROFILES_DIR` | `"./.wap-profiles"` | Directory where persistent profile storage states (JSON) are saved |

---

## Profile Persistence & Session Storage

When an agent request specifies `profileId` and `persistProfile: true`:

1. The runner initializes or retrieves an isolated Playwright Chromium context associated with `profileId`.
2. All session state (cookies, `localStorage`, `sessionStorage`) is preserved during page navigation.
3. Upon request completion, Playwright exports the storage state to disk at `WAP_PROFILES_DIR/<profileId>.json`.
4. Subsequent agent calls specifying the same `profileId` restore the saved storage state from disk, allowing login sessions to persist across runner restarts.

---

## Headed Mode for Manual Authentication Setup

To manually authenticate on a website once and reuse the login session across automated agent tasks:

1. Start the simulator in **headed** mode:
   ```bash
   HEADLESS=false npm run dev --workspace=@web-agent-proxy/simulator
   ```
2. Send an agent request with `profileId="my-user-session"` and `persistProfile=true`.
3. Complete the interactive login or security check inside the open Chromium browser window.
4. Future requests specifying `profileId="my-user-session"` will load the saved authenticated session automatically.

---

## Development & Build Commands

Run commands from the monorepo root or workspace directory:

```bash
# Start Simulator in development mode
npm run dev --workspace=@web-agent-proxy/simulator

# Build TypeScript output to dist/
npm run build --workspace=@web-agent-proxy/simulator

# Run simulator test suite
npm test --workspace=@web-agent-proxy/simulator
```

---

## License

MIT License. See repository root for details.
