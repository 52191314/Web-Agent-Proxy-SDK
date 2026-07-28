import unittest
from unittest.mock import MagicMock, patch

from web_agent_proxy.autogen import register_wap_tools
from web_agent_proxy.crewai import get_wap_crewai_tools
from web_agent_proxy.llamaindex import get_wap_tools as get_llamaindex_tools


class LlamaIndexAdapterTests(unittest.TestCase):
    def test_llamaindex_adapter_returns_tools(self):
        tools = get_llamaindex_tools(bridge_url="http://localhost:8080")
        self.assertEqual(len(tools), 2)
        # Verify names/keys exist
        names = [t.name if hasattr(t, "name") else t["name"] for t in tools]
        self.assertIn("wap_scrape", names)
        self.assertIn("wap_screenshot", names)

    def test_llamaindex_fallback_returns_dicts_with_fn_key(self):
        """Verify fallback dicts use 'fn' key consistently."""
        tools = get_llamaindex_tools(bridge_url="http://localhost:8080")
        for t in tools:
            if isinstance(t, dict):
                self.assertIn("fn", t, "Fallback dict must use 'fn' key")
                self.assertIn("name", t)
                self.assertIn("description", t)
                self.assertTrue(callable(t["fn"]))

    @patch("web_agent_proxy.client.WebAgentProxyClient.scrape", return_value="<html>test</html>")
    def test_llamaindex_scrape_delegates_to_client(self, mock_scrape):
        tools = get_llamaindex_tools(bridge_url="http://localhost:8080")
        scrape_tool = tools[0]
        # Use the fn callable from the tool (works for both FunctionTool and dict fallback)
        if isinstance(scrape_tool, dict):
            result = scrape_tool["fn"]("https://example.com")
        else:
            result = scrape_tool.call(url="https://example.com")
        mock_scrape.assert_called_once_with("https://example.com")


class AutoGenAdapterTests(unittest.TestCase):
    def test_autogen_adapter_registers_tools(self):
        mock_assistant = MagicMock()
        mock_user_proxy = MagicMock()
        registered = register_wap_tools(
            assistant=mock_assistant,
            user_proxy=mock_user_proxy,
            bridge_url="http://localhost:8080",
        )
        self.assertIn("wap_scrape", registered)
        self.assertIn("wap_screenshot", registered)
        self.assertTrue(callable(registered["wap_scrape"]))
        self.assertTrue(callable(registered["wap_screenshot"]))

    @patch("web_agent_proxy.client.WebAgentProxyClient.scrape", return_value="<html>scraped</html>")
    def test_autogen_scrape_delegates_to_client(self, mock_scrape):
        mock_assistant = MagicMock()
        mock_user_proxy = MagicMock()
        registered = register_wap_tools(
            assistant=mock_assistant,
            user_proxy=mock_user_proxy,
            bridge_url="http://localhost:8080",
        )
        result = registered["wap_scrape"]("https://example.com")
        mock_scrape.assert_called_once_with("https://example.com")
        self.assertEqual(result, "<html>scraped</html>")

    @patch("web_agent_proxy.client.WebAgentProxyClient.capture_screenshot", return_value="data:image/png;base64,abc")
    def test_autogen_screenshot_delegates_to_client(self, mock_screenshot):
        mock_assistant = MagicMock()
        mock_user_proxy = MagicMock()
        registered = register_wap_tools(
            assistant=mock_assistant,
            user_proxy=mock_user_proxy,
            bridge_url="http://localhost:8080",
        )
        result = registered["wap_screenshot"]("https://example.com")
        mock_screenshot.assert_called_once_with("https://example.com")
        self.assertEqual(result, "data:image/png;base64,abc")


class CrewAIAdapterTests(unittest.TestCase):
    def test_crewai_adapter_returns_tools(self):
        tools = get_wap_crewai_tools(bridge_url="http://localhost:8080")
        self.assertEqual(len(tools), 2)
        names = [t.name if hasattr(t, "name") else t["name"] for t in tools]
        self.assertIn("web_agent_proxy_scrape", names)
        self.assertIn("web_agent_proxy_screenshot", names)

    def test_crewai_fallback_returns_dicts_with_fn_key(self):
        """Verify fallback dicts use 'fn' key consistently (not 'func')."""
        tools = get_wap_crewai_tools(bridge_url="http://localhost:8080")
        for t in tools:
            if isinstance(t, dict):
                self.assertIn("fn", t, "Fallback dict must use 'fn' key, not 'func'")
                self.assertNotIn("func", t, "Should not use old 'func' key")
                self.assertTrue(callable(t["fn"]))

    @patch("web_agent_proxy.client.WebAgentProxyClient.scrape", return_value="<html>crewai</html>")
    def test_crewai_scrape_delegates_to_client(self, mock_scrape):
        tools = get_wap_crewai_tools(bridge_url="http://localhost:8080")
        scrape_tool = tools[0]
        if isinstance(scrape_tool, dict):
            result = scrape_tool["fn"]("https://example.com")
        else:
            result = scrape_tool._run(url="https://example.com")
        mock_scrape.assert_called_once_with("https://example.com")


class LangChainAdapterTests(unittest.TestCase):
    """Tests for the LangChain adapter (requires langchain-core)."""

    def test_langchain_import_or_graceful_error(self):
        """Verify langchain adapter either imports or raises helpful ImportError."""
        try:
            from web_agent_proxy.langchain import (
                WAPWebScraperTool,
                WAPScreenshotTool,
                get_wap_langchain_tools,
            )
            # If import succeeds, verify the tools are classes
            self.assertTrue(callable(WAPWebScraperTool))
            self.assertTrue(callable(WAPScreenshotTool))
            self.assertTrue(callable(get_wap_langchain_tools))
        except ImportError as e:
            # Expected if langchain-core is not installed
            self.assertIn("langchain-core", str(e))

    def test_langchain_tools_when_available(self):
        """If langchain-core is installed, verify tool instantiation and metadata."""
        try:
            from web_agent_proxy.langchain import (
                WAPWebScraperTool,
                WAPScreenshotTool,
                get_wap_langchain_tools,
            )
        except ImportError:
            self.skipTest("langchain-core not installed")

        scrape_tool = WAPWebScraperTool(bridge_url="http://localhost:8080")
        screenshot_tool = WAPScreenshotTool(bridge_url="http://localhost:8080")

        self.assertEqual(scrape_tool.name, "web_agent_proxy_scrape")
        self.assertEqual(screenshot_tool.name, "web_agent_proxy_screenshot")
        self.assertIn("scrape", scrape_tool.description.lower())
        self.assertIn("screenshot", screenshot_tool.description.lower())

        # Factory function
        all_tools = get_wap_langchain_tools(bridge_url="http://localhost:8080")
        self.assertEqual(len(all_tools), 2)

    @patch("web_agent_proxy.client.WebAgentProxyClient.scrape", return_value="<html>langchain</html>")
    def test_langchain_scrape_delegates_to_client(self, mock_scrape):
        try:
            from web_agent_proxy.langchain import WAPWebScraperTool
        except ImportError:
            self.skipTest("langchain-core not installed")

        tool = WAPWebScraperTool(bridge_url="http://localhost:8080")
        result = tool._run(url="https://example.com")
        mock_scrape.assert_called_once_with("https://example.com")
        self.assertEqual(result, "<html>langchain</html>")


class AdapterConsistencyTests(unittest.TestCase):
    """Cross-adapter consistency checks."""

    def test_all_adapters_return_two_tools(self):
        """Every adapter factory function should return exactly 2 tools."""
        mock_a = MagicMock()
        mock_u = MagicMock()

        llamaindex_tools = get_llamaindex_tools(bridge_url="http://localhost:8080")
        crewai_tools = get_wap_crewai_tools(bridge_url="http://localhost:8080")
        autogen_tools = register_wap_tools(
            assistant=mock_a, user_proxy=mock_u, bridge_url="http://localhost:8080"
        )

        self.assertEqual(len(llamaindex_tools), 2)
        self.assertEqual(len(crewai_tools), 2)
        self.assertEqual(len(autogen_tools), 2)  # dict with 2 keys

    def test_fallback_dicts_use_consistent_keys(self):
        """All fallback dicts across adapters must use the same key schema."""
        required_keys = {"name", "fn", "description"}

        llamaindex_tools = get_llamaindex_tools(bridge_url="http://localhost:8080")
        crewai_tools = get_wap_crewai_tools(bridge_url="http://localhost:8080")

        for t in llamaindex_tools:
            if isinstance(t, dict):
                self.assertTrue(
                    required_keys.issubset(t.keys()),
                    f"LlamaIndex fallback dict missing keys: {required_keys - t.keys()}"
                )
        for t in crewai_tools:
            if isinstance(t, dict):
                self.assertTrue(
                    required_keys.issubset(t.keys()),
                    f"CrewAI fallback dict missing keys: {required_keys - t.keys()}"
                )


if __name__ == "__main__":
    unittest.main()
