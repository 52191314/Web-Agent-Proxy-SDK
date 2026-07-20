# web-agent-proxy-python

Python SDK client for routing authorized agent requests through browser runners using Web Agent Proxy.

## Installation

PyPI publishing is planned. Until then, install from a local checkout:

```bash
pip install -e packages/sdk-python
```

## Usage

```python
from web_agent_proxy import WebAgentProxyClient

client = WebAgentProxyClient(bridge_url="http://localhost:8080")

# Scrape an approved target through a registered browser runner
html = client.scrape("https://example.com")
print(html)
```
