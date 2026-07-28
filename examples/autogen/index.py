"""
Web Agent Proxy - Microsoft AutoGen Integration Example (Python)

NOTE: This example demonstrates tool registration plumbing using mock agent
objects. To run a full end-to-end AutoGen multi-agent chat loop, replace the
MagicMock objects with real AutoGen AssistantAgent and UserProxyAgent instances
and configure an LLM API key (e.g. OPENAI_API_KEY).

The wap_scrape / wap_screenshot functions themselves ARE real — they make
live HTTP requests to the bridge server when called.
"""
from unittest.mock import MagicMock
from web_agent_proxy.autogen import register_wap_tools


def run():
    print("=== Web Agent Proxy - AutoGen Integration Example ===")
    print("(Using mock agents for registration demo; see README for real-agent usage)\n")

    # Mock AutoGen Agent objects for illustration.
    # Replace with real AutoGen agents for production usage:
    #   from autogen import AssistantAgent, UserProxyAgent
    #   assistant = AssistantAgent("assistant", llm_config={...})
    #   user_proxy = UserProxyAgent("user_proxy", ...)
    mock_assistant = MagicMock()
    mock_user_proxy = MagicMock()

    # Register WAP tools with AutoGen assistant and user proxy
    tools = register_wap_tools(
        assistant=mock_assistant,
        user_proxy=mock_user_proxy,
        bridge_url="http://localhost:8080",
    )

    print("Registered AutoGen tool functions:")
    for name, fn in tools.items():
        doc = getattr(fn, "__doc__", None) or "(no docstring)"
        print(f" - Registered function: {name} ({doc.strip()})")

    # Test executing registered scrape tool (makes a real HTTP request)
    print("\nExecuting wap_scrape tool against example.com...")
    html = tools["wap_scrape"]("https://example.com")
    print(f"Scraped HTML content length: {len(html)}")


if __name__ == "__main__":
    run()
