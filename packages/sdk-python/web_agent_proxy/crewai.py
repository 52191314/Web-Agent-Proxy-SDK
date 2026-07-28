"""
CrewAI tool adapters for Web Agent Proxy.

Requires optional dependency: ``pip install web-agent-proxy[crewai]`` or ``pip install crewai``.
"""
from __future__ import annotations

from typing import Any, List, Optional, Type
from pydantic import BaseModel, Field, PrivateAttr

from web_agent_proxy.client import WebAgentProxyClient


class ScrapeInput(BaseModel):
    url: str = Field(description="Target URL to scrape via Web Agent Proxy")


class ScreenshotInput(BaseModel):
    url: str = Field(description="Target URL to capture as a PNG screenshot")


try:
    from crewai.tools import BaseTool

    class WAPCrewAIScrapeTool(BaseTool):
        """CrewAI BaseTool for scraping web pages via Web Agent Proxy."""

        name: str = "web_agent_proxy_scrape"
        description: str = (
            "Scrapes web page HTML through consent-based browser runners "
            "connected to Web Agent Proxy."
        )
        args_schema: Type[BaseModel] = ScrapeInput

        _client: WebAgentProxyClient = PrivateAttr()

        def __init__(
            self,
            bridge_url: str = "http://localhost:8080",
            api_key: Optional[str] = None,
            encryption_key: Optional[str] = None,
            **kwargs: Any,
        ):
            super().__init__(**kwargs)
            self._client = WebAgentProxyClient(
                bridge_url=bridge_url,
                api_key=api_key,
                encryption_key=encryption_key,
            )

        def _run(self, url: str) -> str:
            return self._client.scrape(url)

    class WAPCrewAIScreenshotTool(BaseTool):
        """CrewAI BaseTool for capturing screenshots via Web Agent Proxy."""

        name: str = "web_agent_proxy_screenshot"
        description: str = (
            "Captures a full-page PNG screenshot (data URI) through consent-based "
            "browser runners connected to Web Agent Proxy."
        )
        args_schema: Type[BaseModel] = ScreenshotInput

        _client: WebAgentProxyClient = PrivateAttr()

        def __init__(
            self,
            bridge_url: str = "http://localhost:8080",
            api_key: Optional[str] = None,
            encryption_key: Optional[str] = None,
            **kwargs: Any,
        ):
            super().__init__(**kwargs)
            self._client = WebAgentProxyClient(
                bridge_url=bridge_url,
                api_key=api_key,
                encryption_key=encryption_key,
            )

        def _run(self, url: str) -> str:
            return self._client.capture_screenshot(url)

except ImportError:  # pragma: no cover
    WAPCrewAIScrapeTool = None  # type: ignore[misc, assignment]
    WAPCrewAIScreenshotTool = None  # type: ignore[misc, assignment]


def get_wap_crewai_tools(
    bridge_url: str = "http://localhost:8080",
    api_key: Optional[str] = None,
    encryption_key: Optional[str] = None,
) -> List[Any]:
    """
    Return scrape + screenshot CrewAI tools ready for Agent assignment.
    """
    if WAPCrewAIScrapeTool is None or WAPCrewAIScreenshotTool is None:
        client = WebAgentProxyClient(
            bridge_url=bridge_url,
            api_key=api_key,
            encryption_key=encryption_key,
        )
        return [
            {
                "name": "web_agent_proxy_scrape",
                "fn": client.scrape,
                "description": "Scrape web page HTML via Web Agent Proxy.",
            },
            {
                "name": "web_agent_proxy_screenshot",
                "fn": client.capture_screenshot,
                "description": "Capture web page screenshot via Web Agent Proxy.",
            },
        ]

    opts = {
        "bridge_url": bridge_url,
        "api_key": api_key,
        "encryption_key": encryption_key,
    }
    return [WAPCrewAIScrapeTool(**opts), WAPCrewAIScreenshotTool(**opts)]
