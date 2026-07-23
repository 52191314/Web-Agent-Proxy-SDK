export class WAPError extends Error {
  public code: string;
  public statusCode?: number;
  public troubleshootingAdvice: string;

  constructor(
    message: string,
    code: string = "WAP_ERROR",
    statusCode?: number,
    troubleshootingAdvice: string = ""
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.troubleshootingAdvice = troubleshootingAdvice;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BridgeConnectionError extends WAPError {
  constructor(
    message: string = "Failed to connect to Web Agent Proxy bridge server.",
    statusCode?: number,
    troubleshootingAdvice: string = "Ensure bridge server is running via `npm run start:all` or `npm run dev:server`, and check bridgeUrl configuration."
  ) {
    super(message, "BRIDGE_OFFLINE", statusCode, troubleshootingAdvice);
  }
}

export class RunnerOfflineError extends WAPError {
  constructor(
    message: string = "No active browser runner is available to handle the request.",
    statusCode: number = 502,
    troubleshootingAdvice: string = "Ensure at least one Playwright browser runner is connected to the bridge server via `npm run dev:simulator`."
  ) {
    super(message, "RUNNER_UNAVAILABLE", statusCode, troubleshootingAdvice);
  }
}

export class RequestTimeoutError extends WAPError {
  constructor(
    message: string = "Request timed out waiting for browser runner or execution.",
    statusCode: number = 504,
    troubleshootingAdvice: string = "The request timed out. Check target website response time or increase timeout settings."
  ) {
    super(message, "REQUEST_TIMEOUT", statusCode, troubleshootingAdvice);
  }
}

export class AuthenticationError extends WAPError {
  constructor(
    message: string = "Authentication failed with the bridge server.",
    statusCode: number = 401,
    troubleshootingAdvice: string = "Check that the API key provided in options is valid and correctly configured."
  ) {
    super(message, "AUTHENTICATION_ERROR", statusCode, troubleshootingAdvice);
  }
}
