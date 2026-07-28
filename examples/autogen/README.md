# Web Agent Proxy — Microsoft AutoGen Integration Example

This example demonstrates how to integrate **Web Agent Proxy (WAP)** tools into **Microsoft AutoGen** conversational agents using Python.

## Prerequisites

1. Running Bridge Server on `http://localhost:8080` and an active Browser Runner:
   ```bash
   npm run start:all
   ```

2. Install SDK with AutoGen extra:
   ```bash
   # From PyPI
   pip install web-agent-proxy[autogen]

   # Or from local repo (editable mode)
   pip install -e ./packages/sdk-python[autogen]
   ```

## Running the Example

```bash
python examples/autogen/index.py
```

> **Note:** This example uses mock agent objects to demonstrate the tool registration plumbing without requiring an LLM API key. The `wap_scrape` and `wap_screenshot` functions themselves make real HTTP requests to the bridge server.

## Real AutoGen Agent Usage

To use with real AutoGen agents, replace the mock objects:

```python
from autogen import AssistantAgent, UserProxyAgent
from web_agent_proxy.autogen import register_wap_tools

assistant = AssistantAgent("assistant", llm_config={"model": "gpt-4o"})
user_proxy = UserProxyAgent("user_proxy", human_input_mode="NEVER")

tools = register_wap_tools(
    assistant=assistant,
    user_proxy=user_proxy,
    bridge_url="http://localhost:8080",
)

user_proxy.initiate_chat(assistant, message="Scrape https://example.com and summarize the page.")
```

This requires `OPENAI_API_KEY` (or another LLM provider) to be set in your environment.

## Features Demonstrated

- Registering `wap_scrape` and `wap_screenshot` functions into AutoGen `AssistantAgent` (caller) and `UserProxyAgent` (executor) using `register_wap_tools(...)`.
- Fallback registration when `pyautogen` is not installed (tools returned as plain callables).
