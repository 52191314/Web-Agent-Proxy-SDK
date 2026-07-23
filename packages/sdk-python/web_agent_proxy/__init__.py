from .client import WebAgentProxyClient, ProxyResponse
from .errors import (
    WAPError,
    BridgeConnectionError,
    RunnerOfflineError,
    RequestTimeoutError,
    AuthenticationError,
)
from .llamaindex import get_wap_tools

# LangChain adapters are optional (require langchain-core). Import lazily-safe.
try:
    from .langchain import (
        WAPWebScraperTool,
        WAPScreenshotTool,
        get_wap_langchain_tools,
    )
except ImportError:  # pragma: no cover
    WAPWebScraperTool = None  # type: ignore[misc, assignment]
    WAPScreenshotTool = None  # type: ignore[misc, assignment]
    get_wap_langchain_tools = None  # type: ignore[misc, assignment]

__all__ = [
    "WebAgentProxyClient",
    "ProxyResponse",
    "WAPError",
    "BridgeConnectionError",
    "RunnerOfflineError",
    "RequestTimeoutError",
    "AuthenticationError",
    "WAPWebScraperTool",
    "WAPScreenshotTool",
    "get_wap_langchain_tools",
    "get_wap_tools",
]
