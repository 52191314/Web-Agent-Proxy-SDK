import {
  deriveKey,
  encryptPayload,
  decryptPayload,
  generateSalt,
  KDF_NAME,
  PBKDF2_ITERATIONS,
} from "./crypto-helper.js";
import {
  WAPError,
  BridgeConnectionError,
  RunnerOfflineError,
  RequestTimeoutError,
  AuthenticationError,
} from "./errors.js";

export interface InteractStep {
  type: "goto" | "click" | "fill" | "press" | "wait" | "waitForURL";
  url?: string;
  selector?: string;
  value?: string;
  key?: string;
  ms?: number;
  urlGlob?: string;
}

export interface InteractResult {
  status: "ok" | "step_failed";
  finalUrl: string;
  failedStep?: number;
  error?: string;
  content?: string;
  format?: string;
}

export interface InteractOptions {
  profileId?: string;
  persistProfile?: boolean;
  steps: InteractStep[];
  result?: { type: "scrape" | "screenshot" | "markdown" | "none" };
  sessionKey?: string;
  failoverRetries?: number;
  idempotent?: boolean;
  maxRetries?: number;
}

export interface ProxyRequestOptions {
  action?: "scrape" | "screenshot" | "markdown" | "interact";
  method?: string;
  headers?: Record<string, string>;
  cookies?: any[];
  sessionKey?: string;
  profileId?: string;
  persistProfile?: boolean;
  steps?: InteractStep[];
  result?: { type: "scrape" | "screenshot" | "markdown" | "none" };
  failoverRetries?: number;
  idempotent?: boolean;
  maxRetries?: number;
}

export interface ProxyResponse {
  status: number;
  headers: Record<string, string>;
  content?: string;
  screenshot?: string;
  cookies?: any[];
  format?: string;
  interventionRequired?: boolean;
  interventionType?: string;
}

export interface BrowserClientInfo {
  id: string;
  metadata: {
    name: string;
    platform: string;
    userAgent?: string;
  };
  capabilities?: {
    binaryScreenshots?: boolean;
    mobileViewport?: boolean;
    [key: string]: unknown;
  };
  health?: {
    state: "healthy" | "degraded" | "unhealthy";
    consecutiveFailures: number;
    totalFailures: number;
    totalSuccesses: number;
    inflightRequests: number;
    lastSeen: number;
    lastSuccessAt?: number;
    lastFailureAt?: number;
    lastError?: string;
    circuitOpenedUntil?: number;
    averageLatencyMs?: number;
  };
  status: "idle" | "busy";
}

export interface WebAgentProxyClientOptions {
  bridgeUrl?: string;
  defaultClientId?: string;
  encryptionKey?: string;
  apiKey?: string;
  maxRetries?: number;
  retryDelayMs?: number;
}

export class WebAgentProxyClient {
  private bridgeUrl: string;
  private defaultClientId?: string;
  private encryptionKey?: string;
  private apiKey?: string;
  private maxRetries: number;
  private retryDelayMs: number;
  /** Random per-client salt, sent with every encrypted request. */
  private encryptionSalt?: Buffer;
  /** Cached PBKDF2 result, keyed by "<saltBase64>:<iterations>". */
  private derivedKeyCache = new Map<string, Buffer>();

  constructor(options: WebAgentProxyClientOptions = {}) {
    // Default to localhost bridge
    this.bridgeUrl = (options.bridgeUrl || "http://localhost:8080").replace(/\/$/, "");
    this.defaultClientId = options.defaultClientId;
    this.encryptionKey = options.encryptionKey;
    this.apiKey = options.apiKey;
    this.maxRetries = options.maxRetries ?? 0;
    this.retryDelayMs = options.retryDelayMs ?? 200;

    if (this.encryptionKey) {
      this.encryptionSalt = generateSalt();
    }
  }

  /**
   * Returns the AES key for the given salt and iteration count, deriving it once
   * and caching the result. PBKDF2 at 600k iterations is deliberately slow, so
   * this must not run per request.
   */
  private getEncryptionKeyMaterial(
    saltBase64?: string,
    iterations?: number
  ): Buffer {
    if (!this.encryptionKey) {
      throw new WAPError("No encryptionKey is configured.", "ENCRYPTION_ERROR");
    }

    const salt = saltBase64 || this.encryptionSalt!.toString("base64");
    const rounds = iterations ?? PBKDF2_ITERATIONS;
    const cacheKey = `${salt}:${rounds}`;

    let derived = this.derivedKeyCache.get(cacheKey);
    if (!derived) {
      derived = deriveKey(this.encryptionKey, salt, rounds);
      this.derivedKeyCache.set(cacheKey, derived);
    }
    return derived;
  }

  private getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.apiKey) {
      headers["Authorization"] = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  private async fetchWithRetry(
    url: string,
    init: RequestInit,
    maxRetries: number
  ): Promise<Response> {
    let attempt = 0;
    while (true) {
      try {
        const response = await fetch(url, init);
        if (response.ok) {
          return response;
        }

        const isRetriableStatus = [502, 503, 504].includes(response.status);
        if (isRetriableStatus && attempt < maxRetries) {
          attempt++;
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
          continue;
        }

        return response;
      } catch (err: any) {
        if (attempt < maxRetries) {
          attempt++;
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
          continue;
        }
        throw new BridgeConnectionError(
          `Failed to connect to bridge server at ${this.bridgeUrl}: ${err?.message || err}`,
          undefined,
          "Ensure bridge server is running via `npm run start:all` or `npm run dev:server`, and check bridgeUrl configuration."
        );
      }
    }
  }

  private async handleHttpError(response: Response): Promise<never> {
    const errorData = (await response.json().catch(() => ({}))) as any;
    const errorMsg = errorData.error || response.statusText || `HTTP Error ${response.status}`;
    const status = response.status || 500;

    if (status === 401) {
      throw new AuthenticationError(
        errorMsg,
        status,
        "Check that the API key provided in options is valid and correctly configured."
      );
    }

    if (status === 502 || status === 503) {
      throw new RunnerOfflineError(
        errorMsg,
        status,
        "Ensure at least one Playwright browser runner is connected to the bridge server via `npm run dev:simulator`."
      );
    }

    if (status === 504) {
      throw new RequestTimeoutError(
        errorMsg,
        status,
        "Request timed out waiting for browser runner or execution. Try increasing timeout settings or checking target URL."
      );
    }

    if (/runner|no browser/i.test(errorMsg)) {
      throw new RunnerOfflineError(
        errorMsg,
        status,
        "Ensure at least one Playwright browser runner is connected to the bridge server via `npm run dev:simulator`."
      );
    }

    if (/timeout/i.test(errorMsg)) {
      throw new RequestTimeoutError(
        errorMsg,
        status,
        "Request timed out waiting for browser runner or execution. Try increasing timeout settings or checking target URL."
      );
    }

    if (/unauthorized|api key|authentication/i.test(errorMsg)) {
      throw new AuthenticationError(
        errorMsg,
        status,
        "Check that the API key provided in options is valid and correctly configured."
      );
    }

    throw new WAPError(
      errorMsg,
      "PROXY_ERROR",
      status,
      "Check bridge server logs for details."
    );
  }

  /**
   * Retrieves a list of all active browser clients connected to the bridge.
   */
  async getBrowsers(options?: { maxRetries?: number }): Promise<BrowserClientInfo[]> {
    const maxRetries = options?.maxRetries ?? this.maxRetries;
    const response = await this.fetchWithRetry(
      `${this.bridgeUrl}/api/browsers`,
      { headers: this.getAuthHeaders() },
      maxRetries
    );
    if (!response.ok) {
      await this.handleHttpError(response);
    }
    return response.json() as Promise<BrowserClientInfo[]>;
  }

  /**
   * Routes a web request through a registered browser client.
   */
  async request(
    url: string,
    options: ProxyRequestOptions & { clientId?: string } = {}
  ): Promise<ProxyResponse> {
    const clientId = options.clientId || this.defaultClientId || "auto";
    const maxRetries = options.maxRetries ?? this.maxRetries;

    let requestBody: any = {
      clientId,
      url,
    };

    const action = options.action || "scrape";
    const method = options.method || "GET";
    const headers = options.headers || {};
    const cookies = options.cookies || [];
    if (options.sessionKey !== undefined) {
      requestBody.sessionKey = options.sessionKey;
    }
    if (options.profileId !== undefined) {
      requestBody.profileId = options.profileId;
    }
    if (options.persistProfile !== undefined) {
      requestBody.persistProfile = options.persistProfile;
    }
    if (options.steps !== undefined) {
      requestBody.steps = options.steps;
    }
    if (options.result !== undefined) {
      requestBody.result = options.result;
    }
    if (options.failoverRetries !== undefined) {
      requestBody.failoverRetries = options.failoverRetries;
    }
    if (options.idempotent !== undefined) {
      requestBody.idempotent = options.idempotent;
    }

    if (this.encryptionKey) {
      const key = this.getEncryptionKeyMaterial();
      const plaintextPayload = JSON.stringify({
        url,
        action,
        method,
        headers,
        cookies,
        profileId: options.profileId,
        persistProfile: options.persistProfile,
        steps: options.steps,
        result: options.result,
      });
      const encrypted = encryptPayload(plaintextPayload, key);

      requestBody.url = "[Encrypted]";
      requestBody.encrypted = true;
      requestBody.kdf = KDF_NAME;
      requestBody.salt = this.encryptionSalt!.toString("base64");
      requestBody.iterations = PBKDF2_ITERATIONS;
      requestBody.iv = encrypted.iv;
      requestBody.tag = encrypted.tag;
      requestBody.data = encrypted.data;
    } else {
      requestBody.url = url;
      requestBody.action = action;
      requestBody.method = method;
      requestBody.headers = headers;
      requestBody.cookies = cookies;
      requestBody.profileId = options.profileId;
      requestBody.persistProfile = options.persistProfile;
    }

    const response = await this.fetchWithRetry(
      `${this.bridgeUrl}/api/request`,
      {
        method: "POST",
        headers: this.getAuthHeaders(),
        body: JSON.stringify(requestBody),
      },
      maxRetries
    );

    if (!response.ok) {
      await this.handleHttpError(response);
    }

    const responseData = (await response.json()) as any;

    if (responseData.encrypted) {
      if (!this.encryptionKey) {
        throw new WAPError("Received encrypted response, but no encryptionKey is configured.", "ENCRYPTION_ERROR");
      }
      // The runner echoes back the salt it derived with, which is normally the one
      // we sent, so the cached key applies. Derive fresh only if it differs.
      const key = this.getEncryptionKeyMaterial(responseData.salt, responseData.iterations);
      const decryptedJson = decryptPayload(
        responseData.data,
        key,
        responseData.iv,
        responseData.tag
      );
      return JSON.parse(decryptedJson) as ProxyResponse;
    }

    return responseData as ProxyResponse;
  }

  /**
   * Helper method to scrape the raw HTML of a web page.
   */
  async scrape(url: string, options: Omit<ProxyRequestOptions, "action"> = {}): Promise<string> {
    const res = await this.request(url, { ...options, action: "scrape" });
    return res.content || "";
  }

  /**
   * Helper method to capture a screenshot of a web page (returns base64 data URI).
   */
  async captureScreenshot(
    url: string,
    options: Omit<ProxyRequestOptions, "action"> = {}
  ): Promise<string> {
    const res = await this.request(url, { ...options, action: "screenshot" });
    return res.screenshot || "";
  }

  /**
   * Helper method to extract page content as markdown.
   */
  async scrapeMarkdown(
    url: string,
    options: Omit<ProxyRequestOptions, "action"> = {}
  ): Promise<string> {
    const res = await this.request(url, { ...options, action: "markdown" });
    return res.content || "";
  }

  /**
   * Executes a multi-step browser interaction (goto, click, fill, press, wait).
   *
   * Unlike scrape/screenshot which return immediately, interact runs a sequence
   * of steps on the page and optionally extracts content at the end.
   *
   * Strongly recommended to use with `profileId` so cookies and session state
   * persist across steps internally (and across calls if `persistProfile` is true).
   */
  async interact(options: InteractOptions): Promise<InteractResult> {
    const res = await this.request("", {
      ...options,
      action: "interact",
    });
    return (res as any).interactResult || {
      status: "ok",
      finalUrl: "",
      ...(res.content ? { content: res.content, format: res.format } : {}),
    };
  }
}
