"""
Web Agent Proxy - LangChain Integration Example (Python)
"""
from web_agent_proxy.langchain import (
    WAPWebScraperTool,
    WAPScreenshotTool,
    get_wap_langchain_tools,
)


def run():
    print("=== Web Agent Proxy - LangChain Integration Example (Python) ===")

    # Initialize tools with bridge URL
    scrape_tool = WAPWebScraperTool(bridge_url="http://localhost:8080")
    screenshot_tool = WAPScreenshotTool(bridge_url="http://localhost:8080")

    print(f"Scrape Tool Name: {scrape_tool.name}")
    print(f"Screenshot Tool Name: {screenshot_tool.name}")

    # Invoke scrape tool directly
    print("\nExecuting scrape tool against example.com...")
    html = scrape_tool.invoke({"url": "https://example.com"})
    print(f"Scraped HTML length: {len(html)}")

    # Invoke screenshot tool
    print("\nExecuting screenshot tool against example.com...")
    screenshot_uri = screenshot_tool.invoke({"url": "https://example.com"})
    print(f"Screenshot data URI length: {len(screenshot_uri)}")

    # Factory helper example
    all_tools = get_wap_langchain_tools(bridge_url="http://localhost:8080")
    print(f"\nSuccessfully loaded {len(all_tools)} LangChain tools for Agent binding.")


if __name__ == "__main__":
    run()
