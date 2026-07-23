# web-agent-proxy (Python SDK)

Official Python SDK client for **Web Agent Proxy (WAP)** — routing AI agent web requests through consent-based browser runner sessions with end-to-end encryption, profile persistence, self-healing retries, LangChain, and LlamaIndex adapters.

---

## Installation

Install from PyPI:

```bash
pip install web-agent-proxy
```

Or install in editable mode for local monorepo development:

```bash
pip install -e packages/sdk-python
```

### Optional Dependency Extras

Customize installation with extras for cryptography or AI frameworks:

```bash
# E2EE Support (AES-256-GCM using cryptography package)
pip install web-agent-proxy[crypto]

# LangChain tool adapters
pip install web-agent-proxy[langchain]

# LlamaIndex tool adapters
pip install web-agent-proxy[llamaindex]

# Install all optional dependencies
pip install web-agent-proxy[all]
```

---

## Client Initialization & Parameters Reference

Import and instantiate `WebAgentProxyClient`. All parameters are optional and default to local development values.

```python
from web_agent_proxy import WebAgentProxyClient

proxy = WebAgentProxyClient(
    bridge_url="http://localhost:8080",  # Bridge server URL (default: http://localhost:8080)
    api_key="my-secret-api-key",         # Optional API key for authentication
    encryption_key="my-e2ee-secret",     # Optional AES-256-GCM encryption passphrase
    default_client_id="auto",            # Preferred runner client ID or "auto"
    default_session_key="my-session",    # Default sticky session key
    max_retries=2,                       # Self-healing retry count on retriable HTTP errors (502, 503, 504)
    retry_delay=0.2,                     # Delay between retries in seconds
)
```

### Constructor Parameters Reference Table

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `bridge_url` | `str` | `"http://localhost:8080"` | URL of the Web Agent Proxy bridge server |
| `api_key` | `Optional[str]` | `None` | Optional Bearer API key required by authenticated bridge servers |
| `encryption_key` | `Optional[str]` | `None` | Passphrase for zero-knowledge End-to-End Encryption (AES-256-GCM) |
| `default_client_id` | `Optional[str]` | `None` | Preferred browser runner client ID, or `"auto"` for automatic load balancing |
| `default_session_key` | `Optional[str]` | `None` | Default session key for sticky runner routing |
| `max_retries` | `int` | `0` | Self-healing automatic retries for retriable HTTP network/runner errors |
| `retry_delay` | `float` | `0.2` | Delay between retry attempts in seconds |

---

## Full API Reference

### 1. `proxy.scrape(url, **kwargs)`
Fetches and returns raw HTML content from the target URL.

- **`url`**: Target web page URL string.
- **`**kwargs`**: Optional request parameters (`headers`, `cookies`, `profile_id`, `persist_profile`, `session_key`, `failover_retries`, `idempotent`).
- **Returns**: `str` containing page HTML.

### 2. `proxy.capture_screenshot(url, **kwargs)`
Captures a full-page screenshot of the target URL.

- **`url`**: Target web page URL string.
- **`**kwargs`**: Optional request parameters.
- **Returns**: `str` containing Base64 Data URI (`"data:image/png;base64,..."`).

### 3. `proxy.scrape_markdown(url, **kwargs)`
Extracts page content and converts it to Markdown text.

- **`url`**: Target web page URL string.
- **`**kwargs`**: Optional request parameters.
- **Returns**: `str` containing Markdown text.

### 4. `proxy.request(url, action="scrape", **kwargs)`
Executes a low-level HTTP proxy request with complete control over headers, cookies, HTTP method, profile ID, session key, and retries.

- **`url`**: Target web page URL string.
- **`action`**: Request action (`"scrape"`, `"screenshot"`, `"markdown"`, or `"interact"`).
- **`**kwargs`**: `ProxyResponse` dataclass with fields `status`, `headers`, `content`, `final_url`, `encrypted`.

### 5. `proxy.interact(steps, profile_id=None, persist_profile=False, result=None, **kwargs)`
Executes multi-step browser automation sequences (navigating, clicking, typing, waiting) inside Playwright Chromium contexts.

- **`steps`**: List of step dicts (`goto`, `click`, `type`, `wait`, `select`, `press`).
- **`profile_id`**: Optional profile ID string.
- **`persist_profile`**: Boolean flag to save browser context storage state to disk.
- **`result`**: Specification dict (`{"type": "html"|"markdown"|"screenshot"}`).
- **Returns**: `dict` containing interaction results.

### 6. `proxy.close()`
Closes client connections and HTTP sessions.

---

## Runnable Code Examples

### 1. Basic HTML Scraping & Markdown Extraction

```python
from web_agent_proxy import WebAgentProxyClient

def main():
    proxy = WebAgentProxyClient(bridge_url="http://localhost:8080")

    try:
        html = proxy.scrape("https://example.com")
        print("Scraped HTML length:", len(html))

        markdown = proxy.scrape_markdown("https://example.com")
        print("Extracted Markdown:\n", markdown)
    except Exception as e:
        print("Scrape failed:", e)

if __name__ == "__main__":
    main()
```

### 2. Full-Page Screenshot & File Saver

```python
import base64
from web_agent_proxy import WebAgentProxyClient

def main():
    proxy = WebAgentProxyClient(bridge_url="http://localhost:8080")

    try:
        screenshot_data_uri = proxy.capture_screenshot("https://example.com")
        print("Data URI prefix:", screenshot_data_uri[:30])

        # Convert Base64 data URI to binary bytes and save to disk
        header, base64_str = screenshot_data_uri.split(",", 1)
        image_bytes = base64.b64decode(base64_str)
        with open("example_screenshot_py.png", "wb") as f:
            f.write(image_bytes)
        print("Saved screenshot to example_screenshot_py.png")
    except Exception as e:
        print("Screenshot capture failed:", e)

if __name__ == "__main__":
    main()
```

### 3. Detailed Request with Headers, Cookies & Retries

```python
from web_agent_proxy import WebAgentProxyClient

def main():
    proxy = WebAgentProxyClient(
        bridge_url="http://localhost:8080",
        max_retries=3,       # Self-healing retry configuration
        retry_delay=0.25,
    )

    try:
        response = proxy.request(
            url="https://httpbin.org/headers",
            action="scrape",
            method="GET",
            headers={
                "Accept-Language": "en-US,en;q=0.9",
                "X-Custom-Header": "Python-SDK-Agent",
            },
            cookies=[
                {"name": "session_token", "value": "abc123xyz", "domain": ".httpbin.org"}
            ],
            failover_retries=2,
            idempotent=True,
        )

        print("HTTP Status:", response.status)
        print("Response Body:", response.content)
    except Exception as e:
        print("Proxy request failed:", e)

if __name__ == "__main__":
    main()
```

### 4. Multi-Step Interaction (`interact`) & Profile Persistence

```python
from web_agent_proxy import WebAgentProxyClient

def main():
    proxy = WebAgentProxyClient(bridge_url="http://localhost:8080")

    try:
        result = proxy.interact(
            profile_id="search-session-py",
            persist_profile=True,  # Save browser storage state to disk on runner
            steps=[
                {"type": "goto", "url": "https://example.com"},
                {"type": "wait", "ms": 1000},
                {"type": "click", "selector": "a"}
            ],
            result={"type": "markdown"},
        )

        print("Final URL:", result.get("finalUrl"))
        print("Extracted Content:", result.get("content"))
    except Exception as e:
        print("Interaction failed:", e)

if __name__ == "__main__":
    main()
```

---

## End-to-End Encryption (E2EE) Usage

When `encryption_key` is passed to `WebAgentProxyClient`, request parameters (URLs, headers, cookies, steps) and response content are encrypted using **AES-256-GCM** via the Python `cryptography` package.

The Bridge Server acts as a **blind relay** and cannot inspect URLs or page content.

```python
from web_agent_proxy import WebAgentProxyClient

def main():
    # Requires: pip install web-agent-proxy[crypto]
    proxy = WebAgentProxyClient(
        bridge_url="http://localhost:8080",
        encryption_key="my-e2ee-secret-shared-key",
    )

    content = proxy.scrape("https://example.com/private-report")
    print("Decrypted HTML content length:", len(content))

if __name__ == "__main__":
    main()
```

---

## Custom Exception Hierarchy & Reference

All Python SDK exceptions inherit from `WAPError`, exposing `code`, `status_code`, and `troubleshooting_advice`.

### Exception Hierarchy & Codes

- `WAPError` (Base exception class)
  - `BridgeConnectionError` (Code: `BRIDGE_OFFLINE`) — Bridge server process is offline or unreachable.
  - `RunnerOfflineError` (Code: `RUNNER_UNAVAILABLE`, Status: 502/503) — No active browser runner available.
  - `RequestTimeoutError` (Code: `REQUEST_TIMEOUT`, Status: 504) — Request execution timed out.
  - `AuthenticationError` (Code: `AUTHENTICATION_ERROR`, Status: 401) — Missing or invalid API key.

### Handling Custom Exceptions in Code

```python
from web_agent_proxy import (
    WebAgentProxyClient,
    WAPError,
    BridgeConnectionError,
    RunnerOfflineError,
    RequestTimeoutError,
    AuthenticationError,
)

def main():
    proxy = WebAgentProxyClient(bridge_url="http://localhost:8080")

    try:
        html = proxy.scrape("https://example.com")
        print("Success:", len(html))
    except BridgeConnectionError as e:
        print("[BRIDGE_OFFLINE] Bridge server is unreachable.")
        print("Fix:", e.troubleshooting_advice)
    except RunnerOfflineError as e:
        print("[RUNNER_UNAVAILABLE] No browser runner connected.")
        print("Fix:", e.troubleshooting_advice)
    except RequestTimeoutError as e:
        print("[REQUEST_TIMEOUT] Request execution timed out.")
    except AuthenticationError as e:
        print("[AUTHENTICATION_ERROR] Invalid or missing API key.")
    except WAPError as e:
        print(f"[{e.code}] Status {e.status_code}: {e.message}")
        print("Advice:", e.troubleshooting_advice)

if __name__ == "__main__":
    main()
```

### Exception Reference Table

| Exception Class | Error Code | HTTP Status | Common Cause | Actionable Fix |
| --- | --- | --- | --- | --- |
| `BridgeConnectionError` | `BRIDGE_OFFLINE` | N/A | Bridge server process not running or incorrect `bridge_url` | Run `npm run start:all` or `npm run dev:server` |
| `RunnerOfflineError` | `RUNNER_UNAVAILABLE` | `502` / `503` | No browser runner clients connected to bridge | Run `npm run dev:simulator` to start browser runner |
| `RequestTimeoutError` | `REQUEST_TIMEOUT` | `504` | Target site slow, runner unresponsive, or timeout exceeded | Increase timeout settings or check target URL |
| `AuthenticationError` | `AUTHENTICATION_ERROR` | `401` | Missing or invalid Bearer API key | Pass matching `api_key` parameter matching bridge `WAP_API_KEY` |

---

## Framework Adapters (LangChain & LlamaIndex)

### LangChain Adapter

```python
# Requires: pip install web-agent-proxy[langchain]
from web_agent_proxy.langchain import WAPWebScraperTool, get_wap_langchain_tools

tool = WAPWebScraperTool(bridge_url="http://localhost:8080")
tools = get_wap_langchain_tools(bridge_url="http://localhost:8080")
```

### LlamaIndex Adapter

```python
# Requires: pip install web-agent-proxy[llamaindex]
from web_agent_proxy.llamaindex import get_wap_tools

tools = get_wap_tools(bridge_url="http://localhost:8080")
```

---

## Verification & Testing

Run unit tests for `web-agent-proxy`:

```bash
python -m unittest discover -s packages/sdk-python/tests
```

---

## License

MIT License. See repository root for details.
