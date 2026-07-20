import requests
import hashlib
import json
import base64
import os
from typing import Dict, List, Any, Optional

try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
except ImportError:
    AESGCM = None

class ProxyResponse:
    def __init__(self, data: Dict[str, Any]):
        self.status: int = data.get("status", 200)
        self.headers: Dict[str, str] = data.get("headers", {})
        self.content: Optional[str] = data.get("content")
        self.screenshot: Optional[str] = data.get("screenshot")
        self.cookies: Optional[List[Dict[str, Any]]] = data.get("cookies")

    def __repr__(self) -> str:
        return f"<ProxyResponse status={self.status} content_len={len(self.content or '')} screenshot={bool(self.screenshot)}>"


class WebAgentProxyClient:
    def __init__(
        self,
        bridge_url: str = "http://localhost:8080",
        default_client_id: Optional[str] = None,
        encryption_key: Optional[str] = None,
        api_key: Optional[str] = None
    ):
        self.bridge_url = bridge_url.rstrip("/")
        self.default_client_id = default_client_id
        self.encryption_key = encryption_key
        self.api_key = api_key

    def _get_auth_headers(self) -> Dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def get_browsers(self) -> List[Dict[str, Any]]:
        """Retrieves a list of all active browser clients connected to the bridge."""
        response = requests.get(f"{self.bridge_url}/api/browsers", headers=self._get_auth_headers())
        response.raise_for_status()
        return response.json()

    def request(
        self,
        url: str,
        action: str = "scrape",
        method: str = "GET",
        headers: Optional[Dict[str, str]] = None,
        cookies: Optional[List[Dict[str, Any]]] = None,
        client_id: Optional[str] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
    ) -> ProxyResponse:
        """Routes a web request through a registered browser client."""
        target_client_id = client_id or self.default_client_id or "auto"

        payload = {
            "clientId": target_client_id,
        }
        if failover_retries is not None:
            payload["failoverRetries"] = failover_retries
        if idempotent is not None:
            payload["idempotent"] = idempotent

        req_headers = headers or {}
        req_cookies = cookies or []

        if self.encryption_key:
            if not AESGCM:
                raise ImportError(
                    "The 'cryptography' package is required for E2EE support. "
                    "Please install it using 'pip install cryptography'."
                )
            
            # Derive key
            key_bytes = hashlib.sha256(self.encryption_key.encode("utf-8")).digest()
            aesgcm = AESGCM(key_bytes)
            iv = os.urandom(12)
            
            # Encrypt payload parameters
            plaintext = json.dumps({
                "url": url,
                "action": action,
                "method": method,
                "headers": req_headers,
                "cookies": req_cookies
            })
            
            # AESGCM.encrypt returns ciphertext + 16-byte GCM tag
            encrypted_bytes = aesgcm.encrypt(iv, plaintext.encode("utf-8"), None)
            tag_bytes = encrypted_bytes[-16:]
            data_bytes = encrypted_bytes[:-16]

            payload["url"] = "[Encrypted]"
            payload["encrypted"] = True
            payload["iv"] = base64.b64encode(iv).decode("utf-8")
            payload["tag"] = base64.b64encode(tag_bytes).decode("utf-8")
            payload["data"] = base64.b64encode(data_bytes).decode("utf-8")
        else:
            payload["url"] = url
            payload["action"] = action
            payload["method"] = method
            payload["headers"] = req_headers
            payload["cookies"] = req_cookies

        response = requests.post(
            f"{self.bridge_url}/api/request",
            json=payload,
            headers=self._get_auth_headers()
        )

        if response.status_code != 200:
            try:
                err_msg = response.json().get("error", response.text)
            except Exception:
                err_msg = response.text
            raise RuntimeError(f"Proxy request failed (Status {response.status_code}): {err_msg}")

        response_data = response.json()

        if response_data.get("encrypted"):
            if not self.encryption_key:
                raise RuntimeError("Received encrypted response, but no encryption_key is configured.")
            if not AESGCM:
                raise ImportError(
                    "The 'cryptography' package is required to decrypt E2EE responses. "
                    "Please install it using 'pip install cryptography'."
                )
            
            key_bytes = hashlib.sha256(self.encryption_key.encode("utf-8")).digest()
            aesgcm = AESGCM(key_bytes)
            
            iv_bytes = base64.b64decode(response_data["iv"])
            tag_bytes = base64.b64decode(response_data["tag"])
            data_bytes = base64.b64decode(response_data["data"])
            
            # Combine GCM payload
            full_ciphertext = data_bytes + tag_bytes
            decrypted_bytes = aesgcm.decrypt(iv_bytes, full_ciphertext, None)
            
            decrypted_data = json.loads(decrypted_bytes.decode("utf-8"))
            return ProxyResponse(decrypted_data)

        return ProxyResponse(response_data)

    def scrape(
        self,
        url: str,
        method: str = "GET",
        headers: Optional[Dict[str, str]] = None,
        cookies: Optional[List[Dict[str, Any]]] = None,
        client_id: Optional[str] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
    ) -> str:
        """Helper method to scrape the raw HTML of a web page."""
        res = self.request(
            url,
            action="scrape",
            method=method,
            headers=headers,
            cookies=cookies,
            client_id=client_id,
            failover_retries=failover_retries,
            idempotent=idempotent,
        )
        return res.content or ""

    def capture_screenshot(
        self,
        url: str,
        method: str = "GET",
        headers: Optional[Dict[str, str]] = None,
        cookies: Optional[List[Dict[str, Any]]] = None,
        client_id: Optional[str] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
    ) -> str:
        """Helper method to capture a screenshot of a web page (returns base64 data URI)."""
        res = self.request(
            url,
            action="screenshot",
            method=method,
            headers=headers,
            cookies=cookies,
            client_id=client_id,
            failover_retries=failover_retries,
            idempotent=idempotent,
        )
        return res.screenshot or ""
