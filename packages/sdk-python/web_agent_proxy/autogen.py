"""
AutoGen tool adapter for Web Agent Proxy.

Provides helper function to register WAP scraping and screenshot tools with Microsoft AutoGen agents.
"""
from __future__ import annotations

from typing import Any, Dict, Optional
from web_agent_proxy.client import WebAgentProxyClient


def register_wap_tools(
    assistant: Any,
    user_proxy: Any,
    bridge_url: str = "http://localhost:8080",
    api_key: Optional[str] = None,
    encryption_key: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Register WAP scrape and screenshot tools with AutoGen AssistantAgent and UserProxyAgent.

    :param assistant: The AutoGen AssistantAgent instance (caller)
    :param user_proxy: The AutoGen UserProxyAgent instance (executor)
    :param bridge_url: Bridge Server URL (default: http://localhost:8080)
    :param api_key: Optional Bearer API Key
    :param encryption_key: Optional AES-256-GCM E2EE Passphrase
    :return: Dictionary containing the registered callable tools
    """
    client = WebAgentProxyClient(
        bridge_url=bridge_url,
        api_key=api_key,
        encryption_key=encryption_key,
    )

    def wap_scrape(url: str) -> str:
        """Scrape web page HTML through Web Agent Proxy browser runners."""
        return client.scrape(url)

    def wap_screenshot(url: str) -> str:
        """Capture a full-page PNG screenshot (data URI) through Web Agent Proxy browser runners."""
        return client.capture_screenshot(url)

    # Try registering using autogen.register_function if available
    try:
        import autogen

        autogen.register_function(
            wap_scrape,
            caller=assistant,
            executor=user_proxy,
            name="wap_scrape",
            description="Scrape web page HTML through Web Agent Proxy browser runners.",
        )
        autogen.register_function(
            wap_screenshot,
            caller=assistant,
            executor=user_proxy,
            name="wap_screenshot",
            description="Capture web page PNG screenshot through Web Agent Proxy browser runners.",
        )
    except (ImportError, AttributeError):
        # Fallback to direct method registration on agent objects if autogen top-level isn't available
        if hasattr(user_proxy, "register_for_execution") and hasattr(assistant, "register_for_llm"):
            user_proxy.register_for_execution(name="wap_scrape")(wap_scrape)
            user_proxy.register_for_execution(name="wap_screenshot")(wap_screenshot)
            assistant.register_for_llm(
                name="wap_scrape",
                description="Scrape web page HTML through Web Agent Proxy browser runners.",
            )(wap_scrape)
            assistant.register_for_llm(
                name="wap_screenshot",
                description="Capture web page PNG screenshot through Web Agent Proxy browser runners.",
            )(wap_screenshot)
        else:
            import warnings
            warnings.warn(
                "Could not register WAP tools with AutoGen agents: "
                "unsupported agent interface. Tools are returned as plain "
                "callables in the result dict but are NOT bound to the agents.",
                stacklevel=2,
            )

    return {"wap_scrape": wap_scrape, "wap_screenshot": wap_screenshot}
