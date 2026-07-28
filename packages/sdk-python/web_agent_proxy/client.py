import base64
import json
import os
import time
from typing import Any, Dict, List, Optional

import requests

from .errors import (
    AuthenticationError,
    BridgeConnectionError,
    RequestTimeoutError,
    RunnerOfflineError,
    WAPError,
)

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
except ImportError:
    AESGCM = None
    PBKDF2HMAC = None
    hashes = None

#: Identifier written into the envelope so receivers know how the key was derived.
KDF_NAME = "pbkdf2-sha256"

#: OWASP-recommended iteration count for PBKDF2-HMAC-SHA256.
PBKDF2_ITERATIONS = 600_000

#: Salt length in bytes.
SALT_BYTES = 16


class ProxyResponse:
    def __init__(self, data: Dict[str, Any]):
        self.status: int = data.get("status", 200)
        self.headers: Dict[str, str] = data.get("headers", {})
        self.content: Optional[str] = data.get("content")
        self.screenshot: Optional[str] = data.get("screenshot")
        self.cookies: Optional[List[Dict[str, Any]]] = data.get("cookies")
        self.intervention_required: bool = data.get("interventionRequired", False)
        self.intervention_type: Optional[str] = data.get("interventionType")
        self._raw: Dict[str, Any] = data

    @property
    def interact_result(self) -> Dict[str, Any]:
        """Returns the interact result dict if this response came from an interact action."""
        return self._raw.get("interactResult", {})

    def get(self, key: str, default=None):
        return self._raw.get(key, default)

    def __repr__(self) -> str:
        return f"<ProxyResponse status={self.status} content_len={len(self.content or '')} screenshot={bool(self.screenshot)}>"


class WebAgentProxyClient:
    def __init__(
        self,
        bridge_url: str = "http://localhost:8080",
        default_client_id: Optional[str] = None,
        encryption_key: Optional[str] = None,
        api_key: Optional[str] = None,
        default_session_key: Optional[str] = None,
        max_retries: int = 0,
        retry_delay: float = 0.2,
    ):
        self.bridge_url = bridge_url.rstrip("/")
        self.default_client_id = default_client_id
        self.encryption_key = encryption_key
        self.api_key = api_key
        self.default_session_key = default_session_key
        self.max_retries = max_retries
        self.retry_delay = retry_delay

        # Random per-client salt, sent with every encrypted request.
        self._encryption_salt_b64 = (
            base64.b64encode(os.urandom(SALT_BYTES)).decode("utf-8")
            if encryption_key
            else None
        )
        # Cached PBKDF2 results, keyed by (salt_b64, iterations).
        self._derived_key_cache: Dict[tuple, bytes] = {}

    def _derive_key(self, salt_b64: str, iterations: int) -> bytes:
        """Derives the AES key via PBKDF2-HMAC-SHA256, caching by salt and iterations.

        PBKDF2 at 600k iterations is deliberately slow, so this must not run per
        request. Must match the derivation in the JS SDK, simulator, and dashboard.
        """
        if PBKDF2HMAC is None:
            raise ImportError(
                "The 'cryptography' package is required for E2EE support. "
                "Please install it using 'pip install cryptography'."
            )
        if not salt_b64:
            raise WAPError("Key derivation requires a salt.", code="ENCRYPTION_ERROR")

        cache_key = (salt_b64, iterations)
        cached = self._derived_key_cache.get(cache_key)
        if cached is not None:
            return cached

        kdf = PBKDF2HMAC(
            algorithm=hashes.SHA256(),
            length=32,
            salt=base64.b64decode(salt_b64),
            iterations=iterations,
        )
        derived = kdf.derive(self.encryption_key.encode("utf-8"))
        self._derived_key_cache[cache_key] = derived
        return derived

    def _get_auth_headers(self) -> Dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _request_with_retry(
        self,
        method: str,
        url: str,
        max_retries: int,
        **kwargs,
    ) -> requests.Response:
        attempt = 0
        while True:
            try:
                if method.upper() == "GET":
                    resp = requests.get(url, **kwargs)
                else:
                    resp = requests.post(url, **kwargs)

                status_code = getattr(resp, "status_code", 200)
                if isinstance(status_code, int):
                    if status_code == 200:
                        return resp
                    if status_code in (502, 503, 504) and attempt < max_retries:
                        attempt += 1
                        time.sleep(self.retry_delay * attempt)
                        continue
                return resp
            except (requests.exceptions.ConnectionError, requests.exceptions.Timeout, requests.exceptions.RequestException) as exc:
                if attempt < max_retries:
                    attempt += 1
                    time.sleep(self.retry_delay * attempt)
                    continue

                if isinstance(exc, requests.exceptions.Timeout):
                    raise RequestTimeoutError(
                        f"Request timed out connecting to bridge server at {self.bridge_url}: {exc}",
                        troubleshooting_advice="Request timed out connecting to bridge server. Check network connectivity or bridge server response.",
                    ) from exc
                else:
                    raise BridgeConnectionError(
                        f"Failed to connect to bridge server at {self.bridge_url}: {exc}",
                        troubleshooting_advice="Ensure bridge server is running via `npm run start:all` or `npm run dev:server`, and check bridge_url configuration.",
                    ) from exc

    def _handle_http_error(self, response: requests.Response) -> None:
        try:
            err_msg = response.json().get("error", response.text)
        except Exception:
            err_msg = getattr(response, "text", "") or f"HTTP Error {getattr(response, 'status_code', 500)}"

        status_code = getattr(response, "status_code", 500)
        if not isinstance(status_code, int):
            status_code = 500

        if status_code == 401:
            raise AuthenticationError(
                err_msg,
                status_code=401,
                troubleshooting_advice="Check that the API key provided in options is valid and correctly configured.",
            )

        if status_code in (502, 503):
            raise RunnerOfflineError(
                err_msg,
                status_code=status_code,
                troubleshooting_advice="Ensure at least one Playwright browser runner is connected to the bridge server via `npm run dev:simulator`.",
            )

        if status_code == 504:
            raise RequestTimeoutError(
                err_msg,
                status_code=504,
                troubleshooting_advice="Request timed out waiting for browser runner or execution. Try increasing timeout settings or checking target URL.",
            )

        err_msg_lower = str(err_msg).lower()
        if "runner" in err_msg_lower or "no browser" in err_msg_lower:
            raise RunnerOfflineError(
                err_msg,
                status_code=status_code,
                troubleshooting_advice="Ensure at least one Playwright browser runner is connected to the bridge server via `npm run dev:simulator`.",
            )

        if "timeout" in err_msg_lower:
            raise RequestTimeoutError(
                err_msg,
                status_code=status_code,
                troubleshooting_advice="Request timed out waiting for browser runner or execution. Try increasing timeout settings or checking target URL.",
            )

        if "unauthorized" in err_msg_lower or "api key" in err_msg_lower or "authentication" in err_msg_lower:
            raise AuthenticationError(
                err_msg,
                status_code=status_code,
                troubleshooting_advice="Check that the API key provided in options is valid and correctly configured.",
            )

        raise WAPError(
            err_msg,
            code="PROXY_ERROR",
            status_code=status_code,
            troubleshooting_advice="Check bridge server logs for details.",
        )

    def get_browsers(self, max_retries: Optional[int] = None) -> List[Dict[str, Any]]:
        """Retrieves a list of all active browser clients connected to the bridge."""
        retries = self.max_retries if max_retries is None else max_retries
        response = self._request_with_retry(
            "GET",
            f"{self.bridge_url}/api/browsers",
            max_retries=retries,
            headers=self._get_auth_headers(),
        )
        status_code = getattr(response, "status_code", 200)
        if isinstance(status_code, int) and status_code != 200:
            self._handle_http_error(response)
        return response.json()

    def request(
        self,
        url: str,
        action: str = "scrape",
        method: str = "GET",
        headers: Optional[Dict[str, str]] = None,
        cookies: Optional[List[Dict[str, Any]]] = None,
        client_id: Optional[str] = None,
        session_key: Optional[str] = None,
        profile_id: Optional[str] = None,
        persist_profile: Optional[bool] = None,
        steps: Optional[List[Dict[str, Any]]] = None,
        result: Optional[Dict[str, str]] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
        max_retries: Optional[int] = None,
    ) -> ProxyResponse:
        """Routes a web request through a registered browser client."""
        target_client_id = client_id or self.default_client_id or "auto"
        target_session_key = session_key or self.default_session_key
        target_max_retries = self.max_retries if max_retries is None else max_retries

        payload = {
            "clientId": target_client_id,
        }
        if target_session_key is not None:
            payload["sessionKey"] = target_session_key
        if profile_id is not None:
            payload["profileId"] = profile_id
        if persist_profile is not None:
            payload["persistProfile"] = persist_profile
        if steps is not None:
            payload["steps"] = steps
        if result is not None:
            payload["result"] = result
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

            key_bytes = self._derive_key(self._encryption_salt_b64, PBKDF2_ITERATIONS)
            aesgcm = AESGCM(key_bytes)
            iv = os.urandom(12)

            plaintext_parts = {
                "url": url,
                "action": action,
                "method": method,
                "headers": req_headers,
                "cookies": req_cookies,
            }
            if profile_id is not None:
                plaintext_parts["profileId"] = profile_id
            if persist_profile is not None:
                plaintext_parts["persistProfile"] = persist_profile
            if steps is not None:
                plaintext_parts["steps"] = steps
            if result is not None:
                plaintext_parts["result"] = result
            plaintext = json.dumps(plaintext_parts)

            encrypted_bytes = aesgcm.encrypt(iv, plaintext.encode("utf-8"), None)
            tag_bytes = encrypted_bytes[-16:]
            data_bytes = encrypted_bytes[:-16]

            payload["url"] = "[Encrypted]"
            payload["encrypted"] = True
            payload["kdf"] = KDF_NAME
            payload["salt"] = self._encryption_salt_b64
            payload["iterations"] = PBKDF2_ITERATIONS
            payload["iv"] = base64.b64encode(iv).decode("utf-8")
            payload["tag"] = base64.b64encode(tag_bytes).decode("utf-8")
            payload["data"] = base64.b64encode(data_bytes).decode("utf-8")
        else:
            payload["url"] = url
            payload["action"] = action
            payload["method"] = method
            payload["headers"] = req_headers
            payload["cookies"] = req_cookies
            if steps is not None:
                payload["steps"] = steps
            if result is not None:
                payload["result"] = result

        response = self._request_with_retry(
            "POST",
            f"{self.bridge_url}/api/request",
            max_retries=target_max_retries,
            json=payload,
            headers=self._get_auth_headers(),
        )

        status_code = getattr(response, "status_code", 200)
        if isinstance(status_code, int) and status_code != 200:
            self._handle_http_error(response)

        response_data = response.json()

        if response_data.get("encrypted"):
            if not self.encryption_key:
                raise WAPError("Received encrypted response, but no encryption_key is configured.", code="ENCRYPTION_ERROR")
            if not AESGCM:
                raise ImportError(
                    "The 'cryptography' package is required to decrypt E2EE responses. "
                    "Please install it using 'pip install cryptography'."
                )

            # The runner echoes the salt it derived with, normally the one we sent,
            # so the cached key applies. Derive fresh only if it differs.
            key_bytes = self._derive_key(
                response_data.get("salt") or self._encryption_salt_b64,
                response_data.get("iterations") or PBKDF2_ITERATIONS,
            )
            aesgcm = AESGCM(key_bytes)

            iv_bytes = base64.b64decode(response_data["iv"])
            tag_bytes = base64.b64decode(response_data["tag"])
            data_bytes = base64.b64decode(response_data["data"])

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
        session_key: Optional[str] = None,
        profile_id: Optional[str] = None,
        persist_profile: Optional[bool] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
        max_retries: Optional[int] = None,
    ) -> str:
        """Helper method to scrape the raw HTML of a web page."""
        res = self.request(
            url,
            action="scrape",
            method=method,
            headers=headers,
            cookies=cookies,
            client_id=client_id,
            session_key=session_key,
            profile_id=profile_id,
            persist_profile=persist_profile,
            failover_retries=failover_retries,
            idempotent=idempotent,
            max_retries=max_retries,
        )
        return res.content or ""

    def capture_screenshot(
        self,
        url: str,
        method: str = "GET",
        headers: Optional[Dict[str, str]] = None,
        cookies: Optional[List[Dict[str, Any]]] = None,
        client_id: Optional[str] = None,
        session_key: Optional[str] = None,
        profile_id: Optional[str] = None,
        persist_profile: Optional[bool] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
        max_retries: Optional[int] = None,
    ) -> str:
        """Helper method to capture a screenshot of a web page (returns base64 data URI)."""
        res = self.request(
            url,
            action="screenshot",
            method=method,
            headers=headers,
            cookies=cookies,
            client_id=client_id,
            session_key=session_key,
            profile_id=profile_id,
            persist_profile=persist_profile,
            failover_retries=failover_retries,
            idempotent=idempotent,
            max_retries=max_retries,
        )
        return res.screenshot or ""

    def scrape_markdown(
        self,
        url: str,
        method: str = "GET",
        headers: Optional[Dict[str, str]] = None,
        cookies: Optional[List[Dict[str, Any]]] = None,
        client_id: Optional[str] = None,
        session_key: Optional[str] = None,
        profile_id: Optional[str] = None,
        persist_profile: Optional[bool] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
        max_retries: Optional[int] = None,
    ) -> str:
        """Helper method to extract page content as markdown."""
        res = self.request(
            url,
            action="markdown",
            method=method,
            headers=headers,
            cookies=cookies,
            client_id=client_id,
            session_key=session_key,
            profile_id=profile_id,
            persist_profile=persist_profile,
            failover_retries=failover_retries,
            idempotent=idempotent,
            max_retries=max_retries,
        )
        return res.content or ""

    def interact(
        self,
        steps: List[Dict[str, Any]],
        profile_id: Optional[str] = None,
        persist_profile: Optional[bool] = None,
        result: Optional[Dict[str, str]] = None,
        session_key: Optional[str] = None,
        failover_retries: Optional[int] = None,
        idempotent: Optional[bool] = None,
        max_retries: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Execute a multi-step browser interaction."""
        res = self.request(
            url="",
            action="interact",
            steps=steps,
            profile_id=profile_id,
            persist_profile=persist_profile,
            result=result,
            session_key=session_key,
            failover_retries=failover_retries,
            idempotent=idempotent,
            max_retries=max_retries,
        )

        return getattr(res, 'interact_result', {})
