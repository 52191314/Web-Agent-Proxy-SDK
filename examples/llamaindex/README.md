# Web Agent Proxy — LlamaIndex Integration Example

This example demonstrates how to integrate **Web Agent Proxy (WAP)** tools into **LlamaIndex** agents using Python.

## Prerequisites

1. Running Bridge Server on `http://localhost:8080` and an active Browser Runner:
   ```bash
   npm run start:all
   ```

2. Install SDK with LlamaIndex extra:
   ```bash
   # From PyPI
   pip install web-agent-proxy[llamaindex]

   # Or from local repository (editable mode)
   pip install -e ./packages/sdk-python[llamaindex]
   ```

## Running the Example

```bash
python examples/llamaindex/index.py
```

## Fallback Behavior

If `llama-index-core` is not installed, the adapter returns plain dictionaries with `"name"`, `"fn"`, and `"description"` keys instead of `FunctionTool` objects. The example handles both cases gracefully.

## Features Demonstrated

- Instantiating LlamaIndex `FunctionTool` objects via `get_wap_tools(bridge_url=...)`.
- Scrape (`wap_scrape`) and Screenshot (`wap_screenshot`) tool integration for LlamaIndex query engines and agents.
- Graceful fallback to plain callable dicts when `llama-index-core` is not installed.
