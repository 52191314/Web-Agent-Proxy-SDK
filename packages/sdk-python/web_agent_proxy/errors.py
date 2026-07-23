from typing import Optional


class WAPError(Exception):
    def __init__(
        self,
        message: str,
        code: str = "WAP_ERROR",
        status_code: Optional[int] = None,
        troubleshooting_advice: str = "",
    ):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.troubleshooting_advice = troubleshooting_advice

    def __str__(self) -> str:
        advice_str = f" Troubleshooting: {self.troubleshooting_advice}" if self.troubleshooting_advice else ""
        return f"[{self.code}] {self.message}{advice_str}"


class BridgeConnectionError(WAPError):
    def __init__(
        self,
        message: str = "Failed to connect to Web Agent Proxy bridge server.",
        status_code: Optional[int] = None,
        troubleshooting_advice: str = "Ensure bridge server is running via `npm run start:all` or `npm run dev:server`, and check bridge_url configuration.",
    ):
        super().__init__(
            message=message,
            code="BRIDGE_OFFLINE",
            status_code=status_code,
            troubleshooting_advice=troubleshooting_advice,
        )


class RunnerOfflineError(WAPError):
    def __init__(
        self,
        message: str = "No active browser runner is available to execute the request.",
        status_code: int = 502,
        troubleshooting_advice: str = "Ensure at least one Playwright browser runner is connected to the bridge server via `npm run dev:simulator`.",
    ):
        super().__init__(
            message=message,
            code="RUNNER_UNAVAILABLE",
            status_code=status_code,
            troubleshooting_advice=troubleshooting_advice,
        )


class RequestTimeoutError(WAPError):
    def __init__(
        self,
        message: str = "Request timed out waiting for browser runner or execution.",
        status_code: int = 504,
        troubleshooting_advice: str = "The request timed out. Check network connectivity, target site response time, or increase timeout limits.",
    ):
        super().__init__(
            message=message,
            code="REQUEST_TIMEOUT",
            status_code=status_code,
            troubleshooting_advice=troubleshooting_advice,
        )


class AuthenticationError(WAPError):
    def __init__(
        self,
        message: str = "Authentication failed with the bridge server.",
        status_code: int = 401,
        troubleshooting_advice: str = "Check that the API key provided in options is valid and correctly configured.",
    ):
        super().__init__(
            message=message,
            code="AUTHENTICATION_ERROR",
            status_code=status_code,
            troubleshooting_advice=troubleshooting_advice,
        )
