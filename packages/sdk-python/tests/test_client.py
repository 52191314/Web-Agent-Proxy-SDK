import base64
import json
import os
import unittest
from unittest.mock import MagicMock, patch

import requests
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

from web_agent_proxy.client import (
    KDF_NAME,
    PBKDF2_ITERATIONS,
    ProxyResponse,
    WebAgentProxyClient,
)


def _derive(passphrase: str, salt_b64: str, iterations: int) -> bytes:
    """Independent PBKDF2 derivation, so tests verify the contract not the code."""
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=base64.b64decode(salt_b64),
        iterations=iterations,
    )
    return kdf.derive(passphrase.encode("utf-8"))
from web_agent_proxy.errors import (
    AuthenticationError,
    BridgeConnectionError,
    RequestTimeoutError,
    RunnerOfflineError,
    WAPError,
)


class ClientTests(unittest.TestCase):
    def test_get_browsers_sends_auth_header(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test/", api_key="secret")
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.raise_for_status = MagicMock()
        mock_response.json.return_value = [{"id": "br-1", "status": "idle"}]

        with patch("web_agent_proxy.client.requests.get", return_value=mock_response) as get:
            browsers = client.get_browsers()

        self.assertEqual(browsers[0]["id"], "br-1")
        get.assert_called_once()
        args, kwargs = get.call_args
        self.assertEqual(args[0], "http://bridge.test/api/browsers")
        self.assertEqual(kwargs["headers"]["Authorization"], "Bearer secret")

    def test_derive_key_matches_shared_cross_language_vector(self):
        """Pinned PBKDF2 vector, asserted identically in the JS SDK's test suite.

        If either implementation drifts, encrypted traffic between the Python and
        JS SDKs stops decrypting. This catches it here rather than at runtime.
        """
        client = WebAgentProxyClient(
            bridge_url="http://bridge.test", encryption_key="shared-secret"
        )
        key = client._derive_key("BwcHBwcHBwcHBwcHBwcHBw==", 1000)

        self.assertEqual(
            key.hex(),
            "1511478a7fbc0492495f282dfd79ed7b371d449fe5451017c065999d4d33dcaa",
        )

    def test_derive_key_is_cached_per_salt_and_iterations(self):
        client = WebAgentProxyClient(
            bridge_url="http://bridge.test", encryption_key="shared-secret"
        )
        salt = "BwcHBwcHBwcHBwcHBwcHBw=="

        first = client._derive_key(salt, 1000)
        second = client._derive_key(salt, 1000)
        self.assertIs(first, second)

        other = client._derive_key("AQEBAQEBAQEBAQEBAQEBAQ==", 1000)
        self.assertNotEqual(first, other)

    def test_kdf_constants_match_envelope_contract(self):
        self.assertEqual(KDF_NAME, "pbkdf2-sha256")
        self.assertEqual(PBKDF2_ITERATIONS, 600_000)

    def test_each_client_gets_a_distinct_salt(self):
        a = WebAgentProxyClient(bridge_url="http://bridge.test", encryption_key="s")
        b = WebAgentProxyClient(bridge_url="http://bridge.test", encryption_key="s")
        self.assertNotEqual(a._encryption_salt_b64, b._encryption_salt_b64)

        plain = WebAgentProxyClient(bridge_url="http://bridge.test")
        self.assertIsNone(plain._encryption_salt_b64)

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

        def fake_post(*_args, **kwargs):
            body = kwargs.get("json") or {}
            self.assertTrue(body["encrypted"])
            self.assertEqual(body["url"], "[Encrypted]")
            self.assertNotIn("https://example.com/private", str(body))

            # The client generates its own salt, so derive with what it sent.
            self.assertEqual(body["kdf"], KDF_NAME)
            self.assertEqual(body["iterations"], PBKDF2_ITERATIONS)
            self.assertTrue(body["salt"])
            key = _derive(secret, body["salt"], body["iterations"])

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
                "kdf": body["kdf"],
                "salt": body["salt"],
                "iterations": body["iterations"],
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
            with self.assertRaises(RequestTimeoutError) as ctx:
                client.request("https://example.com")

        self.assertEqual(ctx.exception.code, "REQUEST_TIMEOUT")
        self.assertEqual(ctx.exception.status_code, 504)
        self.assertIn("Queue Timeout 60s", str(ctx.exception))
        self.assertIn("timed out", ctx.exception.troubleshooting_advice)

    def test_scrape_helper_returns_content(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test")
        with patch.object(client, "request", return_value=ProxyResponse({"content": "<html/>"})) as req:
            html = client.scrape("https://example.com")
        self.assertEqual(html, "<html/>")
        req.assert_called_once()
        _args, kwargs = req.call_args
        self.assertEqual(kwargs.get("action", _args[1] if len(_args) > 1 else None), "scrape")

    def test_error_hierarchy_attributes(self):
        base_err = WAPError("base err", code="BASE", status_code=400, troubleshooting_advice="fix input")
        self.assertEqual(base_err.code, "BASE")
        self.assertEqual(base_err.status_code, 400)
        self.assertEqual(base_err.troubleshooting_advice, "fix input")

        conn_err = BridgeConnectionError()
        self.assertEqual(conn_err.code, "BRIDGE_OFFLINE")
        self.assertIn("npm run start:all", conn_err.troubleshooting_advice)

        runner_err = RunnerOfflineError()
        self.assertEqual(runner_err.code, "RUNNER_UNAVAILABLE")
        self.assertEqual(runner_err.status_code, 502)
        self.assertIn("dev:simulator", runner_err.troubleshooting_advice)

        timeout_err = RequestTimeoutError()
        self.assertEqual(timeout_err.code, "REQUEST_TIMEOUT")
        self.assertEqual(timeout_err.status_code, 504)
        self.assertIn("timed out", timeout_err.troubleshooting_advice)

        auth_err = AuthenticationError()
        self.assertEqual(auth_err.code, "AUTHENTICATION_ERROR")
        self.assertEqual(auth_err.status_code, 401)
        self.assertIn("API key", auth_err.troubleshooting_advice)

    def test_connection_error_raises_bridge_connection_error(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test")
        with patch("web_agent_proxy.client.requests.post", side_effect=requests.exceptions.ConnectionError("Connection refused")):
            with self.assertRaises(BridgeConnectionError) as ctx:
                client.request("https://example.com")

        self.assertEqual(ctx.exception.code, "BRIDGE_OFFLINE")
        self.assertIn("npm run start:all", ctx.exception.troubleshooting_advice)

    def test_http_401_raises_authentication_error(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test")
        mock_response = MagicMock()
        mock_response.status_code = 401
        mock_response.json.return_value = {"error": "Unauthorized key"}

        with patch("web_agent_proxy.client.requests.post", return_value=mock_response):
            with self.assertRaises(AuthenticationError) as ctx:
                client.request("https://example.com")

        self.assertEqual(ctx.exception.code, "AUTHENTICATION_ERROR")
        self.assertEqual(ctx.exception.status_code, 401)

    def test_http_502_503_raises_runner_offline_error(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test")
        mock_response = MagicMock()
        mock_response.status_code = 502
        mock_response.json.return_value = {"error": "No browser runner"}

        with patch("web_agent_proxy.client.requests.post", return_value=mock_response):
            with self.assertRaises(RunnerOfflineError) as ctx:
                client.request("https://example.com")

        self.assertEqual(ctx.exception.code, "RUNNER_UNAVAILABLE")
        self.assertEqual(ctx.exception.status_code, 502)

    def test_self_healing_retry_logic_succeeds(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test", max_retries=2, retry_delay=0.01)

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.json.return_value = {"status": 200, "content": "<html>ok after retry</html>"}

        with patch(
            "web_agent_proxy.client.requests.post",
            side_effect=[requests.exceptions.ConnectionError("temp fail"), ok_resp],
        ) as post_mock:
            res = client.request("https://example.com")

        self.assertEqual(res.content, "<html>ok after retry</html>")
        self.assertEqual(post_mock.call_count, 2)

    def test_self_healing_retry_logic_exhausts_retries(self):
        client = WebAgentProxyClient(bridge_url="http://bridge.test", max_retries=1, retry_delay=0.01)

        with patch(
            "web_agent_proxy.client.requests.post",
            side_effect=requests.exceptions.ConnectionError("fail"),
        ) as post_mock:
            with self.assertRaises(BridgeConnectionError):
                client.request("https://example.com")

        self.assertEqual(post_mock.call_count, 2)  # Initial + 1 retry

    def test_retries_preserve_e2ee_opacity(self):
        secret = "secret-key"
        client = WebAgentProxyClient(bridge_url="http://bridge.test", encryption_key=secret, max_retries=1, retry_delay=0.01)

        ok_resp = MagicMock()
        ok_resp.status_code = 200
        ok_resp.json.return_value = {"status": 200, "content": "<html>e2ee py ok</html>"}

        fail_resp = MagicMock()
        fail_resp.status_code = 503
        fail_resp.json.return_value = {"error": "Temporary runner unavailable"}

        with patch("web_agent_proxy.client.requests.post", side_effect=[fail_resp, ok_resp]) as post_mock:
            res = client.request("https://secret.example.com")

        self.assertEqual(res.content, "<html>e2ee py ok</html>")
        self.assertEqual(post_mock.call_count, 2)

        # Check payload in both calls was encrypted and didn't leak URL
        for call_item in post_mock.call_args_list:
            payload = call_item.kwargs["json"]
            self.assertTrue(payload["encrypted"])
            self.assertEqual(payload["url"], "[Encrypted]")
            self.assertNotIn("https://secret.example.com", str(payload))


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
