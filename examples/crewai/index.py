"""
Web Agent Proxy - CrewAI Integration Example (Python)
"""
from web_agent_proxy.crewai import get_wap_crewai_tools


def run():
    print("=== Web Agent Proxy - CrewAI Integration Example ===")

    # Get CrewAI compatible tool list
    tools = get_wap_crewai_tools(bridge_url="http://localhost:8080")
    print(f"Loaded {len(tools)} CrewAI tools:")

    for t in tools:
        name = t.name if hasattr(t, "name") else t.get("name")
        desc = t.description if hasattr(t, "description") else t.get("description")
        print(f" - Tool: {name} | {desc}")

    if not tools:
        print("No tools returned.")
        return

    # Invoke scrape tool
    scrape_tool = tools[0]

    # Handle both real CrewAI BaseTool instances and fallback dicts
    if hasattr(scrape_tool, "run"):
        # Real CrewAI BaseTool — use the public .run() method
        print("\nExecuting web_agent_proxy_scrape tool via BaseTool.run()...")
        html = scrape_tool.run(url="https://example.com")
    elif isinstance(scrape_tool, dict) and "fn" in scrape_tool:
        # Fallback dict mode (crewai not installed)
        print("\nExecuting web_agent_proxy_scrape tool via fallback callable...")
        html = scrape_tool["fn"]("https://example.com")
    else:
        print("Unexpected tool format.")
        return

    print(f"Scraped HTML content length: {len(html)}")


if __name__ == "__main__":
    run()
