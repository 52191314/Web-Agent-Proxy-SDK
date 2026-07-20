"""
LlamaIndex tool adapter for Web Agent Proxy.
"""
from typing import Optional, List, Dict, Any
from web_agent_proxy.client import WebAgentProxyClient

def get_wap_tools(
    bridge_url: str = "http://localhost:8080",
    api_key: Optional[str] = None,
    encryption_key: Optional[str] = None
) -> List[Any]:
    """
    Returns a list of LlamaIndex FunctionTool instances for Web Agent Proxy.
    """
    client = WebAgentProxyClient(
        bridge_url=bridge_url,
        api_key=api_key,
        encryption_key=encryption_key
    )

    def scrape_url(url: str) -> str:
        """Scrape HTML content of a URL using Web Agent Proxy browser runners."""
        return client.scrape(url)

    def capture_screenshot(url: str) -> str:
        """Capture a PNG screenshot data URI of a URL using Web Agent Proxy browser runners."""
        return client.capture_screenshot(url)

    try:
        from llama_index.core.tools import FunctionTool
        return [
            FunctionTool.from_defaults(fn=scrape_url, name="wap_scrape", description="Scrape web page HTML via Web Agent Proxy."),
            FunctionTool.from_defaults(fn=capture_screenshot, name="wap_screenshot", description="Capture web page screenshot via Web Agent Proxy.")
        ]
    except ImportError:
        # Fallback dictionary if llama_index isn't installed
        return [
            {"name": "wap_scrape", "fn": scrape_url, "description": "Scrape web page HTML via Web Agent Proxy."},
            {"name": "wap_screenshot", "fn": capture_screenshot, "description": "Capture web page screenshot via Web Agent Proxy."}
        ]
