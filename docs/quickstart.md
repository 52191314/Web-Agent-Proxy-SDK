# Quickstart Guide

Get up and running with **Web Agent Proxy (WAP)** in under 5 minutes.

This guide walks you through launching the WAP infrastructure and executing your first web automation requests using both the JavaScript/TypeScript SDK and the Python SDK.

---

## Prerequisites

- **Node.js**: Version 18.0.0 or higher (`node -v`)
- **npm**: Version 9.0.0 or higher (`npm -v`)
- **Python**: Version 3.9+ (optional, if using the Python SDK)
- **Docker**: Docker Desktop or Engine with Docker Compose (optional, for containerized setup)

---

## Option 1: Native Single-Command Quickstart (`npm run start:all`)

The fastest way to launch the full WAP development stack on your local machine:

### Step 1: Clone Repository & Install Dependencies

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK

# Install monorepo workspace dependencies
npm install

# Build all TypeScript workspace packages
npm run build
```

### Step 2: Pre-Check Environment & Launch Services

Run the dev launcher script:

```bash
npm run start:all
```

`npm run start:all` executes `scripts/dev-launcher.js`, which automatically:
1. Validates your Node.js runtime version (>= v18).
2. Checks port availability for Bridge Server (`8080`) and Dashboard (`5173`).
3. Confirms workspace package integrity.
4. Launches the **Bridge Server**, **Playwright Simulator**, and **Web Dashboard** concurrently with color-coded prefix logs.

> **Tip**: If you only want to verify your system environment without starting background processes, run:
> ```bash
> node scripts/dev-launcher.js --check-only
> ```

### Step 3: Access Web Dashboard

Open `http://localhost:8080` in your web browser to view:
- Operational health metrics and active runner badges.
- Real-time HTTP request traffic logs.
- Interactive Test Request Generator.

---

## Option 2: Docker Compose Quickstart

If you prefer containerized deployment:

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK

# Build and launch Bridge + Playwright Simulator containers
docker compose up --build -d

# Stream container logs
docker compose logs -f
```

Access the dashboard at `http://localhost:8080`. To stop services:

```bash
docker compose down
```

---

## Running Your First SDK Request

### JavaScript / TypeScript SDK Quickstart (`@web-agent-proxy/sdk-js`)

Install the package in your project:

```bash
npm install @web-agent-proxy/sdk-js
```

> **⚠️ Version notice.** The latest release on npm is **`1.0.0`**, while this repository is at **`1.1.0`**. The published `1.0.0` package exposes only `scrape()` and `captureScreenshot()` — it does **not** include the structured error classes (`BridgeConnectionError`, `RunnerOfflineError`, `RequestTimeoutError`, `WAPError`), `scrapeMarkdown()`, `interact()`, or the LangChain adapters.
>
> The example below requires **1.1.0**. Until `1.1.0` is published, install the SDK from source instead:
>
> ```bash
> git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
> cd Web-Agent-Proxy-SDK && npm install && npm run build
> npm install /path/to/Web-Agent-Proxy-SDK/packages/sdk-js
> ```
>
> See the [JS SDK Reference](./sdk-js.md) for the per-version API availability table.

Create `test-agent.ts`:

```typescript
import {
  WebAgentProxyClient,
  BridgeConnectionError,
  RunnerOfflineError,
  RequestTimeoutError,
} from "@web-agent-proxy/sdk-js";

async function run() {
  // Initialize client pointing to local Bridge Server
  const proxy = new WebAgentProxyClient({
    bridgeUrl: "http://localhost:8080",
    maxRetries: 2, // Automatic self-healing retries
  });

  try {
    console.log("Scraping example.com via Web Agent Proxy...");
    const html = await proxy.scrape("https://example.com");
    console.log("Success! Scraped HTML length:", html.length);

    console.log("Capturing full-page screenshot...");
    const screenshotDataUri = await proxy.captureScreenshot("https://example.com");
    console.log("Screenshot data URI generated successfully!");

    console.log("Extracting markdown content...");
    const markdown = await proxy.scrapeMarkdown("https://example.com");
    console.log("Markdown snippet:\n", markdown.slice(0, 150));
  } catch (error) {
    if (error instanceof BridgeConnectionError) {
      console.error("[BRIDGE_OFFLINE] Bridge server is not running on port 8080.");
      console.error("Fix:", error.troubleshootingAdvice);
    } else if (error instanceof RunnerOfflineError) {
      console.error("[RUNNER_UNAVAILABLE] No browser runner connected to bridge.");
      console.error("Fix:", error.troubleshootingAdvice);
    } else if (error instanceof RequestTimeoutError) {
      console.error("[REQUEST_TIMEOUT] Request execution timed out.");
    } else {
      console.error("Scrape error:", error);
    }
  }
}

run();
```

---

### Python SDK Quickstart (`web-agent-proxy`)

Install the Python SDK from PyPI or checkout:

```bash
pip install web-agent-proxy
# Or editable mode: pip install -e packages/sdk-python
```

> **⚠️ Version notice.** The latest release on PyPI is **`1.0.0`**, while this repository is at **`1.1.0`**. The published `1.0.0` package exports only `WebAgentProxyClient` and `ProxyResponse` — it does **not** export the error classes (`WAPError`, `BridgeConnectionError`, `RunnerOfflineError`, `RequestTimeoutError`), and its constructor accepts no `max_retries` / `retry_delay` arguments. `scrape_markdown()` and `interact()` are also absent.
>
> The example below requires **1.1.0**. Until `1.1.0` is published, use the editable install from a repository checkout:
>
> ```bash
> git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
> cd Web-Agent-Proxy-SDK
> pip install -e packages/sdk-python
> ```
>
> See the [Python SDK Reference](./sdk-python.md) for the per-version API availability table.

Create `test_agent.py`:

```python
from web_agent_proxy import (
    WebAgentProxyClient,
    BridgeConnectionError,
    RunnerOfflineError,
    RequestTimeoutError,
)

def run():
    # Initialize client pointing to local Bridge Server
    proxy = WebAgentProxyClient(
        bridge_url="http://localhost:8080",
        max_retries=2, # Automatic self-healing retries
    )

    try:
        print("Scraping example.com via Web Agent Proxy...")
        html = proxy.scrape("https://example.com")
        print("Success! Scraped HTML length:", len(html))

        print("Capturing full-page screenshot...")
        screenshot_uri = proxy.capture_screenshot("https://example.com")
        print("Screenshot data URI generated successfully!")

        print("Extracting markdown content...")
        markdown = proxy.scrape_markdown("https://example.com")
        print("Markdown snippet:\n", markdown[:150])

    except BridgeConnectionError as e:
        print(f"[BRIDGE_OFFLINE] Bridge server is unreachable: {e.message}")
        print("Fix:", e.troubleshooting_advice)
    except RunnerOfflineError as e:
        print(f"[RUNNER_UNAVAILABLE] No browser runner connected: {e.message}")
        print("Fix:", e.troubleshooting_advice)
    except RequestTimeoutError as e:
        print(f"[REQUEST_TIMEOUT] Request execution timed out: {e.message}")
    except Exception as e:
        print("Scrape error:", e)

if __name__ == "__main__":
    run()
```

---

## Next Steps & Technical Guides

- **[End-to-End Encryption (E2EE) Guide](./e2ee-guide.md)**: Secure request parameters and response payloads with AES-256-GCM zero-knowledge relaying.
- **[Configuration Reference](./configuration.md)**: Full table of environment variables and SDK options.
- **[Troubleshooting & Error Codes](./troubleshooting.md)**: Detailed resolution steps for network errors, port conflicts, and runner disconnections.
