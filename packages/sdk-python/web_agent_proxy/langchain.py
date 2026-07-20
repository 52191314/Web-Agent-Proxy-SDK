"""
LangChain tool adapters for Web Agent Proxy.

Requires optional dependency: ``pip install web-agent-proxy[langchain]``
(or ``pip install langchain-core``).
"""
from __future__ import annotations

from typing import Any, Optional, Type

from pydantic import BaseModel, Field, PrivateAttr

from web_agent_proxy.client import WebAgentProxyClient

try:
    from langchain_core.tools import BaseTool
except ImportError as exc:  # pragma: no cover - import path exercised by callers
    raise ImportError(
        "LangChain adapters require langchain-core. "
        "Install with: pip install web-agent-proxy[langchain]"
    ) from exc


class ScrapeInput(BaseModel):
    url: str = Field(description="Target URL to scrape via Web Agent Proxy")


class ScreenshotInput(BaseModel):
    url: str = Field(description="Target URL to capture as a PNG screenshot")


class WAPWebScraperTool(BaseTool):
    """LangChain BaseTool for scraping web pages via Web Agent Proxy."""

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

    def _run(self, url: str, run_manager: Any = None) -> str:
        return self._client.scrape(url)

    async def _arun(self, url: str, run_manager: Any = None) -> str:
        return self._run(url, run_manager=run_manager)


class WAPScreenshotTool(BaseTool):
    """LangChain BaseTool for capturing screenshots via Web Agent Proxy."""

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

    def _run(self, url: str, run_manager: Any = None) -> str:
        return self._client.capture_screenshot(url)

    async def _arun(self, url: str, run_manager: Any = None) -> str:
        return self._run(url, run_manager=run_manager)


def get_wap_langchain_tools(
    bridge_url: str = "http://localhost:8080",
    api_key: Optional[str] = None,
    encryption_key: Optional[str] = None,
) -> list[BaseTool]:
    """Return scrape + screenshot LangChain tools ready for agent use."""
    opts = {
        "bridge_url": bridge_url,
        "api_key": api_key,
        "encryption_key": encryption_key,
    }
    return [WAPWebScraperTool(**opts), WAPScreenshotTool(**opts)]
