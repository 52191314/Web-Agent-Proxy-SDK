# Web Agent Proxy — CrewAI Integration Example

This example demonstrates how to integrate **Web Agent Proxy (WAP)** tools into **CrewAI** agents using Python.

## Prerequisites

1. Running Bridge Server on `http://localhost:8080` and an active Browser Runner:
   ```bash
   npm run start:all
   ```

2. Install SDK with CrewAI extra:
   ```bash
   # From PyPI
   pip install web-agent-proxy[crewai]

   # Or from local repository (editable mode)
   pip install -e ./packages/sdk-python[crewai]
   ```

## Running the Example

```bash
python examples/crewai/index.py
```

## Fallback Behavior

If `crewai` is not installed, the adapter returns plain dictionaries with `"name"`, `"fn"`, and `"description"` keys instead of `BaseTool` instances. The example handles both cases gracefully.

## Features Demonstrated

- Instantiating CrewAI `BaseTool` instances via `get_wap_crewai_tools(bridge_url=...)`.
- Assigning `web_agent_proxy_scrape` and `web_agent_proxy_screenshot` tools directly to CrewAI `Agent` objects.
- Graceful fallback to plain callable dicts when `crewai` is not installed.
