"""
Web Agent Proxy - LlamaIndex Integration Example (Python)
"""
from web_agent_proxy.llamaindex import get_wap_tools


def run():
    print("=== Web Agent Proxy - LlamaIndex Integration Example ===")

    # Retrieve list of FunctionTool instances for LlamaIndex
    tools = get_wap_tools(bridge_url="http://localhost:8080")
    print(f"Loaded {len(tools)} LlamaIndex tools:")

    for t in tools:
        name = t.name if hasattr(t, "name") else t.get("name")
        desc = t.description if hasattr(t, "description") else t.get("description")
        print(f" - Tool: {name} | {desc}")

    if not tools:
        print("No tools returned. Check bridge connection.")
        return

    # Invoke scrape tool directly
    scrape_tool = tools[0]

    # Handle both FunctionTool objects and fallback dicts
    if hasattr(scrape_tool, "call"):
        # Real LlamaIndex FunctionTool — use the public .call() method
        print("\nExecuting wap_scrape tool via FunctionTool.call()...")
        result = scrape_tool.call(url="https://example.com")
        html = str(result)
    elif isinstance(scrape_tool, dict) and "fn" in scrape_tool:
        # Fallback dict mode (llama-index-core not installed)
        print("\nExecuting wap_scrape tool via fallback callable...")
        html = scrape_tool["fn"]("https://example.com")
    else:
        print("Unexpected tool format.")
        return

    print(f"Scraped HTML length: {len(html)}")


if __name__ == "__main__":
    run()
