import { deriveKey, encryptPayload, decryptPayload } from "./crypto-helper.js";

export interface ProxyRequestOptions {
  action?: "scrape" | "screenshot";
  method?: string;
  headers?: Record<string, string>;
  cookies?: any[];
  failoverRetries?: number;
  idempotent?: boolean;
}

export interface ProxyResponse {
  status: number;
  headers: Record<string, string>;
  content?: string;
  screenshot?: string;
  cookies?: any[];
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

export class WebAgentProxyClient {
  private bridgeUrl: string;
  private defaultClientId?: string;
  private encryptionKey?: string;
  private apiKey?: string;

  constructor(options: { bridgeUrl?: string; defaultClientId?: string; encryptionKey?: string; apiKey?: string } = {}) {
    // Default to localhost bridge
    this.bridgeUrl = (options.bridgeUrl || "http://localhost:8080").replace(/\/$/, "");
    this.defaultClientId = options.defaultClientId;
    this.encryptionKey = options.encryptionKey;
    this.apiKey = options.apiKey;
  }

  private getAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.apiKey) {
      headers["Authorization"] = `Bearer ${this.apiKey}`;
    }
    return headers;
  }

  /**
   * Retrieves a list of all active browser clients connected to the bridge.
   */
  async getBrowsers(): Promise<BrowserClientInfo[]> {
    const response = await fetch(`${this.bridgeUrl}/api/browsers`, {
      headers: this.getAuthHeaders(),
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch active browsers: ${response.statusText}`);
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

    let requestBody: any = {
      clientId,
      url,
    };

    const action = options.action || "scrape";
    const method = options.method || "GET";
    const headers = options.headers || {};
    const cookies = options.cookies || [];
    if (options.failoverRetries !== undefined) {
      requestBody.failoverRetries = options.failoverRetries;
    }
    if (options.idempotent !== undefined) {
      requestBody.idempotent = options.idempotent;
    }

    if (this.encryptionKey) {
      const key = deriveKey(this.encryptionKey);
      const plaintextPayload = JSON.stringify({ url, action, method, headers, cookies });
      const encrypted = encryptPayload(plaintextPayload, key);

      requestBody.url = "[Encrypted]";
      requestBody.encrypted = true;
      requestBody.iv = encrypted.iv;
      requestBody.tag = encrypted.tag;
      requestBody.data = encrypted.data;
    } else {
      requestBody.url = url;
      requestBody.action = action;
      requestBody.method = method;
      requestBody.headers = headers;
      requestBody.cookies = cookies;
    }

    const response = await fetch(`${this.bridgeUrl}/api/request`, {
      method: "POST",
      headers: this.getAuthHeaders(),
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorData = (await response.json().catch(() => ({}))) as any;
      throw new Error(errorData.error || `Proxy Request Failed: ${response.statusText}`);
    }

    const responseData = (await response.json()) as any;

    if (responseData.encrypted) {
      if (!this.encryptionKey) {
        throw new Error("Received encrypted response, but no encryptionKey is configured.");
      }
      const key = deriveKey(this.encryptionKey);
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
}
