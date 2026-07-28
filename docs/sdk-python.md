# Python SDK Reference

Package: **`web-agent-proxy`** — source at [`packages/sdk-python`](../packages/sdk-python).

---

## ⚠️ Version availability

The published PyPI release currently lags this repository. Check what you actually have before copying examples.

| API | PyPI `1.0.0` (published) | repo `1.1.0` |
| --- | :---: | :---: |
| `WebAgentProxyClient` | ✅ | ✅ |
| `ProxyResponse` | ✅ | ✅ |
| `scrape()` | ✅ | ✅ |
| `capture_screenshot()` | ✅ | ✅ |
| `get_browsers()` | ✅ | ✅ |
| `request()` | ✅ | ✅ |
| `scrape_markdown()` | ❌ | ✅ |
| `interact()` | ❌ | ✅ |
| `WAPError` + subclasses | ❌ | ✅ |
| `max_retries` / `retry_delay` | ❌ | ✅ |
| LangChain / LlamaIndex adapters | ❌ | ✅ |

The `1.0.0` sdist exports only `WebAgentProxyClient` and `ProxyResponse`, and its constructor accepts just `bridge_url`, `default_client_id`, `encryption_key`, and `api_key`. Passing `max_retries=` to `1.0.0` raises `TypeError`; importing `WAPError` from it raises `ImportError`.

**To use the `1.1.0` API before it is published**, install editable from a checkout:

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK
pip install -e packages/sdk-python
```

---

## Client construction

```python
from web_agent_proxy import WebAgentProxyClient

proxy = WebAgentProxyClient(
    bridge_url="http://localhost:8080",
    encryption_key="my-private-e2ee-passphrase",
    max_retries=3,
)
```

### Constructor arguments

| Argument | Type | Default | Description |
| --- | --- | --- | --- |
| `bridge_url` | `str` | `"http://localhost:8080"` | Bridge server base URL. A trailing slash is stripped. |
| `default_client_id` | `str \| None` | `None` | Pin requests to a specific browser runner by id. |
| `encryption_key` | `str \| None` | `None` | Passphrase enabling zero-knowledge AES-256-GCM E2EE. See the [E2EE Guide](./e2ee-guide.md). |

> **Reuse your client when using E2EE.** Setting `encryption_key` makes the constructor generate a salt, and the first request derives the key with PBKDF2 at 600,000 iterations — deliberately expensive, and cached for the client's lifetime. Constructing a fresh client per request would pay that cost every time. Build one client and reuse it.
| `api_key` | `str \| None` | `None` | Sent as `Authorization: Bearer <api_key>`. |
| `default_session_key` | `str \| None` | `None` | Default sticky-session key, routing requests to the same runner. |
| `max_retries` | `int` | `0` | Self-healing retry attempts for retriable network errors. *(1.1.0)* |
| `retry_delay` | `float` | `0.2` | Seconds between retry attempts. *(1.1.0)* |

---

## Methods

All page methods share the same optional keyword arguments: `method`, `headers`, `cookies`, `client_id`, `session_key`, `profile_id`, `persist_profile`, `failover_retries`, `idempotent`, `max_retries`.

### `scrape(url, **options) -> str`

Returns the raw HTML of the page.

```python
html = proxy.scrape("https://example.com")
```

### `capture_screenshot(url, **options) -> str`

Returns a full-page screenshot as a base64 data URI.

```python
data_uri = proxy.capture_screenshot("https://example.com")
```

### `scrape_markdown(url, **options) -> str`

*Requires 1.1.0.* Returns LLM-ready markdown.

```python
markdown = proxy.scrape_markdown("https://example.com")
```

### `interact(steps, ...) -> dict`

*Requires 1.1.0.* Executes a multi-step browser interaction in a single round trip.

```python
result = proxy.interact(
    steps=[
        {"type": "goto", "url": "https://example.com/login"},
        {"type": "fill", "selector": "#user", "value": "alice"},
        {"type": "click", "selector": "button[type=submit]"},
        {"type": "waitForURL", "urlGlob": "**/dashboard"},
    ],
    profile_id="default_user",
    persist_profile=True,
    result={"type": "markdown"},
)

if result.get("status") == "step_failed":
    print(f"Step {result.get('failedStep')} failed: {result.get('error')}")
```

Step `type` is one of `goto`, `click`, `fill`, `press`, `wait`, `waitForURL`. A request accepts at most 20 steps.

### `get_browsers() -> list[dict]`

Lists the browser runners connected to the bridge, including per-runner health and status.

### `request(url, action=..., **options) -> ProxyResponse`

The low-level primitive. `action` is one of `scrape`, `screenshot`, `markdown`, `interact`. Returns a `ProxyResponse` exposing `status`, `headers`, `content`, `screenshot`, `cookies`, and `interact_result`.

---

## Error handling

*Requires 1.1.0.* All errors extend `WAPError`, which carries `message`, `code`, `status_code`, and `troubleshooting_advice`.

| Class | `code` | Typical `status_code` |
| --- | --- | --- |
| `WAPError` | `WAP_ERROR` | — |
| `BridgeConnectionError` | `BRIDGE_OFFLINE` | — (network failure) |
| `RunnerOfflineError` | `RUNNER_UNAVAILABLE` | `502` / `503` |
| `RequestTimeoutError` | `REQUEST_TIMEOUT` | `504` |
| `AuthenticationError` | `AUTHENTICATION_ERROR` | `401` |

```python
from web_agent_proxy import WebAgentProxyClient, WAPError

try:
    html = proxy.scrape("https://example.com")
except WAPError as e:
    print(f"[{e.code}] {e.message}")
    print("Fix:", e.troubleshooting_advice)
```

`str(error)` renders as `[CODE] message Troubleshooting: advice`.

See the [Troubleshooting Guide](./troubleshooting.md) for resolution steps per code.

---

## Framework adapters

*Requires 1.1.0.*

### LlamaIndex

Adapters take connection options rather than an existing client instance, and construct their own client internally.

```python
from web_agent_proxy import get_wap_tools

# scrape_url + capture_screenshot FunctionTool instances
tools = get_wap_tools(
    bridge_url="http://localhost:8080",
    api_key=None,
    encryption_key=None,
)
```

### LangChain

Requires `langchain-core` to be installed; the import is optional and degrades to `None` if the dependency is absent.

```python
from web_agent_proxy import get_wap_langchain_tools

tools = get_wap_langchain_tools(
    bridge_url="http://localhost:8080",
    api_key=None,
    encryption_key=None,
)
```

`WAPWebScraperTool` and `WAPScreenshotTool` are also exported individually.

---

## Running the tests

```bash
python -m unittest discover -s packages/sdk-python/tests
```

---

## See also

- [Quickstart Guide](./quickstart.md)
- [Configuration Reference](./configuration.md)
- [E2EE Guide](./e2ee-guide.md)
- [JS SDK Reference](./sdk-js.md)
