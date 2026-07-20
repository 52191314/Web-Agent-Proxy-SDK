import base64
import hashlib
import json
import os
import unittest
from unittest.mock import MagicMock, patch

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from web_agent_proxy.client import ProxyResponse, WebAgentProxyClient


class ClientTests(unittest.TestCase):
    def test_get_browsers_sends_auth_header(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test/", api_key="secret")
        mock_response = MagicMock()
        mock_response.raise_for_status = MagicMock()
        mock_response.json.return_value = [{"id": "br-1", "status": "idle"}]

        with patch("web_agent_proxy.client.requests.get", return_value=mock_response) as get:
            browsers = client.get_browsers()

        self.assertEqual(browsers[0]["id"], "br-1")
        get.assert_called_once()
        args, kwargs = get.call_args
        self.assertEqual(args[0], "http://bridge.test/api/browsers")
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer secret")

    def test_request_sends_plain_contract(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test", default_client_id="br-default")
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.json.return_value = {
            "status": 200,
            "headers": {"content-type": "text/html"},
            "content": "<html>ok</html>",
            "cookies": [],
        }

        with patch("web_agent_proxy.client.requests.post", return_value=mock_response) as post:
            result = client.request(
                "https://example.com",
                headers={"Accept-Language": "en-US"},
                cookies=[{"name": "session", "value": "abc"}],
            )

        self.assertIsInstance(result, ProxyResponse)
        self.assertEqual(result.content, "<html>ok</html>")
        payload = post.call_args.kwargs["json"]
        self.assertEqual(payload["clientId"], "br-default")
        self.assertEqual(payload["url"], "https://example.com")
        self.assertEqual(payload["action"], "scrape")
        self.assertEqual(payload["headers"]["Accept-Language"], "en-US")

    def test_request_encrypts_payload_and_decrypts_response(self):
        secret = "shared-secret"
        client = WebAgentProxyClient(bridge_url="http://bridge.test", encryption_key=secret)
        key = hashlib.sha256(secret.encode("utf-8")).digest()

        def fake_post(*_args, **kwargs):
            body = kwargs.get("json") or {}
            self.assertTrue(body["encrypted"])
            self.assertEqual(body["url"], "[Encrypted]")
            self.assertNotIn("https://example.com/private", str(body))

            iv = base64.b64decode(body["iv"])
            tag = base64.b64decode(body["tag"])
            data = base64.b64decode(body["data"])
            plain = AESGCM(key).decrypt(iv, data + tag, None)
            request_payload = json.loads(plain.decode("utf-8"))
            self.assertEqual(request_payload["url"], "https://example.com/private")
            self.assertEqual(request_payload["action"], "screenshot")

            response_iv = os.urandom(12)
            response_plain = json.dumps(
                {
                    "status": 201,
                    "headers": {},
                    "screenshot": "data:image/png;base64,abc",
                }
            ).encode("utf-8")
            encrypted = AESGCM(key).encrypt(response_iv, response_plain, None)
            response = MagicMock()
            response.status_code = 200
            response.json.return_value = {
                "encrypted": True,
                "iv": base64.b64encode(response_iv).decode("utf-8"),
                "tag": base64.b64encode(encrypted[-16:]).decode("utf-8"),
                "data": base64.b64encode(encrypted[:-16]).decode("utf-8"),
            }
            return response

        with patch("web_agent_proxy.client.requests.post", side_effect=fake_post):
            result = client.request(
                "https://example.com/private",
                action="screenshot",
                method="POST",
                headers={"X-Test": "yes"},
            )

        self.assertEqual(result.status, 201)
        self.assertEqual(result.screenshot, "data:image/png;base64,abc")

    def test_request_surfaces_bridge_errors(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test")
        mock_response = MagicMock()
        mock_response.status_code = 504
        mock_response.json.return_value = {"error": "Gateway Timeout (Queue Timeout 60s)"}
        mock_response.text = "Gateway Timeout"

        with patch("web_agent_proxy.client.requests.post", return_value=mock_response):
            with self.assertRaises(RuntimeError) as ctx:
                client.request("https://example.com")

        self.assertIn("Queue Timeout 60s", str(ctx.exception))

    def test_scrape_helper_returns_content(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test")
        with patch.object(client, "request", return_value=ProxyResponse({"content": "<html/>"})) as req:
            html = client.scrape("https://example.com")
        self.assertEqual(html, "<html/>")
        req.assert_called_once()
        _args, kwargs = req.call_args
        self.assertEqual(kwargs.get("action", _args[1] if len(_args) > 1 else None), "scrape")


class LangChainAdapterTests(unittest.TestCase):
    def test_tool_extends_base_tool(self):
        try:
            from langchain_core.tools import BaseTool
            from web_agent_proxy.langchain import WAPWebScraperTool, get_wap_langchain_tools
        except ImportError:
            self.skipTest("langchain-core is not installed")

        tool = WAPWebScraperTool(bridge_url="http://bridge.test")
        self.assertIsInstance(tool, BaseTool)
        self.assertEqual(tool.name, "web_agent_proxy_scrape")

        with patch.object(tool._client, "scrape", return_value="<html>lc</html>") as scrape:
            result = tool._run(url="https://example.com")
        self.assertEqual(result, "<html>lc</html>")
        scrape.assert_called_once_with("https://example.com")

        tools = get_wap_langchain_tools(bridge_url="http://bridge.test")
        self.assertEqual(len(tools), 2)
        self.assertTrue(all(isinstance(t, BaseTool) for t in tools))


if __name__ == "__main__":
    unittest.main()
