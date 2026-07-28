import express from "express";
import { WebSocketServer, WebSocket, type RawData } from "ws";
import http from "http";
import cors from "cors";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import rateLimit from "express-rate-limit";
import {
  DEFAULT_QUEUE_TIMEOUT_MS,
  dequeueMatchingQueuedRequest,
  formatQueueTimeoutMessage,
  selectIdleBrowserForPolicy,
  type BrowserRoutingState,
  type QueuedRequest,
} from "./routing.js";
import { validateProxyRequestBody } from "./validation.js";
import {
  resolveSession,
  bindSession,
  unbindBrowserSessions,
} from "./session-sticky.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// CORS: default to localhost/loopback only. Set WAP_CORS_ORIGINS=* to allow all,
// or a comma-separated allowlist of origins.
function buildCorsOptions(): cors.CorsOptions {
  const raw = process.env.WAP_CORS_ORIGINS;
  if (!raw) {
    return {
      origin(origin, callback) {
        // Non-browser clients (curl, SDKs) often omit Origin.
        if (!origin) {
          callback(null, true);
          return;
        }
        if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS origin not allowed: ${origin}`));
      },
    };
  }

  if (raw.trim() === "*") {
    return { origin: true };
  }

  const allowed = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  return {
    origin(origin, callback) {
      if (!origin || allowed.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`CORS origin not allowed: ${origin}`));
    },
  };
}

app.use(cors(buildCorsOptions()));

const jsonBodyLimit = process.env.WAP_JSON_BODY_LIMIT || "10mb";
app.use(express.json({ limit: jsonBodyLimit }));

// Optional API Key Authentication
const API_KEY = process.env.WAP_API_KEY || "";
const REQUEST_EXECUTION_TIMEOUT_MS = readPositiveIntegerEnv("WAP_REQUEST_TIMEOUT_MS", 45000);
const RUNNER_FAILURE_THRESHOLD = readPositiveIntegerEnv("WAP_RUNNER_FAILURE_THRESHOLD", 3);
const RUNNER_CIRCUIT_COOLDOWN_MS = readPositiveIntegerEnv("WAP_RUNNER_CIRCUIT_COOLDOWN_MS", 30000);
const RUNNER_HEARTBEAT_TIMEOUT_MS = readPositiveIntegerEnv("WAP_RUNNER_HEARTBEAT_TIMEOUT_MS", 60000);
const DEFAULT_FAILOVER_RETRIES = readPositiveIntegerEnv("WAP_FAILOVER_RETRIES", 1);
const RATE_LIMIT_WINDOW_MS = readPositiveIntegerEnv("WAP_RATE_LIMIT_WINDOW_MS", 60_000);
const RATE_LIMIT_MAX = readPositiveIntegerEnv("WAP_RATE_LIMIT_MAX", 120);

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

function createRequestId(): string {
  return `req_${crypto.randomBytes(8).toString("hex")}_${Date.now()}`;
}

function createBrowserId(): string {
  return `br_${crypto.randomBytes(6).toString("hex")}`;
}

function apiKeyMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!API_KEY) return next(); // No API key configured, allow all

  const authHeader = req.headers.authorization;
  if (authHeader === `Bearer ${API_KEY}`) return next();

  // Also check x-api-key header as alternative
  const xApiKey = req.headers["x-api-key"];
  if (xApiKey === API_KEY) return next();

  return res.status(401).json({ error: "Unauthorized: Invalid or missing API key" });
}

const requestRateLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

// Types
type BrowserHealthState = "healthy" | "degraded" | "unhealthy";

interface BrowserCapabilities {
  binaryScreenshots?: boolean;
  mobileViewport?: boolean;
  [key: string]: unknown;
}

interface BrowserHealth {
  state: BrowserHealthState;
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
}

interface BrowserClient extends BrowserRoutingState {
  id: string;
  ws: WebSocket;
  metadata: {
    name: string;
    platform: string;
    userAgent?: string;
  };
  capabilities: BrowserCapabilities;
  health: BrowserHealth;
  status: "idle" | "busy";
  inflightRequests: number;
  totalRequests: number;
  averageLatencyMs?: number;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  clientId: string;
  url?: string;
  timestamp: number;
  attempt: number;
}

interface PendingBinaryResponse {
  requestId: string;
  payload: Record<string, unknown>;
  field: string;
  mimeType: string;
  chunks: Buffer[];
  receivedBytes: number;
}

// State
const browsers = new Map<string, BrowserClient>();
const dashboards = new Set<WebSocket>();
const pendingRequests = new Map<string, PendingRequest>();
const pendingBinaryResponses = new Map<string, PendingBinaryResponse>();
let isShuttingDown = false;

// Metrics for Dashboard
const stats = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  failoverRetries: 0,
  circuitBreakerTrips: 0,
  bytesTransferred: 0,
};

// Broadcast state to dashboards
function broadcastToDashboards(message: any) {
  const payload = JSON.stringify(message);
  for (const dbWs of dashboards) {
    if (dbWs.readyState === WebSocket.OPEN) {
      dbWs.send(payload);
    }
  }
}

function createBrowserHealth(): BrowserHealth {
  return {
    state: "healthy",
    consecutiveFailures: 0,
    totalFailures: 0,
    totalSuccesses: 0,
    inflightRequests: 0,
    lastSeen: Date.now(),
  };
}

function syncRoutingMetrics(browser: BrowserClient) {
  browser.inflightRequests = browser.health.inflightRequests;
  browser.totalRequests = browser.health.totalSuccesses + browser.health.totalFailures;
  browser.averageLatencyMs = browser.health.averageLatencyMs;
}

function markBrowserSeen(browser: BrowserClient) {
  browser.health.lastSeen = Date.now();
  refreshBrowserHealth(browser);
}

function refreshBrowserHealth(browser: BrowserClient): BrowserHealthState {
  const now = Date.now();

  if (browser.health.circuitOpenedUntil && browser.health.circuitOpenedUntil > now) {
    browser.health.state = "unhealthy";
    return browser.health.state;
  }

  if (browser.health.circuitOpenedUntil && browser.health.circuitOpenedUntil <= now) {
    browser.health.circuitOpenedUntil = undefined;
  }

  if (now - browser.health.lastSeen > RUNNER_HEARTBEAT_TIMEOUT_MS) {
    browser.health.state = "unhealthy";
    browser.health.lastError = "Runner heartbeat timed out";
    return browser.health.state;
  }

  browser.health.state = browser.health.consecutiveFailures > 0 ? "degraded" : "healthy";
  return browser.health.state;
}

function isBrowserAssignable(browser: BrowserClient): boolean {
  return (
    browser.status === "idle" &&
    browser.ws.readyState === WebSocket.OPEN &&
    refreshBrowserHealth(browser) !== "unhealthy"
  );
}

function openBrowserCircuit(browser: BrowserClient, errorMessage: string) {
  const now = Date.now();
  const wasOpen = Boolean(browser.health.circuitOpenedUntil && browser.health.circuitOpenedUntil > now);
  browser.health.state = "unhealthy";
  browser.health.lastError = errorMessage;
  browser.health.lastFailureAt = now;
  browser.health.circuitOpenedUntil = now + RUNNER_CIRCUIT_COOLDOWN_MS;

  if (!wasOpen) {
    stats.circuitBreakerTrips++;
  }
}

function markBrowserSuccess(browser: BrowserClient, latencyMs: number) {
  const previousAverage = browser.health.averageLatencyMs;
  browser.health.totalSuccesses++;
  browser.health.consecutiveFailures = 0;
  browser.health.lastSuccessAt = Date.now();
  browser.health.lastError = undefined;
  browser.health.circuitOpenedUntil = undefined;
  browser.health.averageLatencyMs = previousAverage
    ? Math.round(previousAverage * 0.8 + latencyMs * 0.2)
    : latencyMs;
  browser.health.state = "healthy";
  syncRoutingMetrics(browser);
}

function markBrowserFailure(browser: BrowserClient, errorMessage: string) {
  browser.health.totalFailures++;
  browser.health.consecutiveFailures++;
  browser.health.lastFailureAt = Date.now();
  browser.health.lastError = errorMessage;
  syncRoutingMetrics(browser);

  if (browser.health.consecutiveFailures >= RUNNER_FAILURE_THRESHOLD) {
    openBrowserCircuit(browser, errorMessage);
  } else {
    browser.health.state = "degraded";
  }
}

function normalizeCapabilities(capabilities: unknown): BrowserCapabilities {
  if (!capabilities || typeof capabilities !== "object" || Array.isArray(capabilities)) {
    return {};
  }

  return capabilities as BrowserCapabilities;
}

function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) {
    return data;
  }

  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }

  return Buffer.from(data);
}

function parseBinaryFrame(data: RawData): { requestId: string; chunk: Buffer } {
  const frame = rawDataToBuffer(data);

  if (frame.length < 4) {
    throw new Error("Invalid binary response frame: missing request id length");
  }

  const requestIdLength = frame.readUInt32BE(0);
  const chunkOffset = 4 + requestIdLength;

  if (requestIdLength <= 0 || frame.length < chunkOffset) {
    throw new Error("Invalid binary response frame: malformed request id");
  }

  return {
    requestId: frame.subarray(4, chunkOffset).toString("utf8"),
    chunk: frame.subarray(chunkOffset),
  };
}

function handleBinaryResponseFrame(data: RawData) {
  const { requestId, chunk } = parseBinaryFrame(data);
  const binaryResponse = pendingBinaryResponses.get(requestId);

  if (!binaryResponse) {
    console.warn(`[Server] Ignoring binary frame for unknown request [${requestId}]`);
    return;
  }

  binaryResponse.chunks.push(chunk);
  binaryResponse.receivedBytes += chunk.length;
}

function getBrowsersList() {
  return Array.from(browsers.values()).map(browser => {
    refreshBrowserHealth(browser);

    return {
      id: browser.id,
      metadata: browser.metadata,
      capabilities: browser.capabilities,
      status: browser.status,
      health: browser.health,
    };
  });
}

function sendDashboardUpdate() {
  broadcastToDashboards({
    type: "SYSTEM_STATUS",
    payload: {
      browsers: getBrowsersList(),
      stats,
      pendingRequestsCount: pendingRequests.size,
      queuedRequestsCount: requestQueue.length,
      rotationPolicy: ROTATION_POLICY,
    },
  });
}

const ROTATION_POLICY = process.env.ROTATION_POLICY || "round-robin";
let roundRobinIndex = 0;

const requestQueue: QueuedRequest<BrowserClient>[] = [];

function selectIdleBrowserClient(excludedBrowserIds = new Set<string>()): BrowserClient | null {
  const eligibleBrowsers = Array.from(browsers.values())
    .filter(browser => !excludedBrowserIds.has(browser.id) && isBrowserAssignable(browser))
    .map(browser => {
      syncRoutingMetrics(browser);
      return browser;
    });
  const selection = selectIdleBrowserForPolicy(
    eligibleBrowsers,
    ROTATION_POLICY,
    roundRobinIndex
  );
  roundRobinIndex = selection.nextRoundRobinIndex;
  return selection.browser;
}

function processNextQueuedRequest(browser: BrowserClient) {
  if (!isBrowserAssignable(browser)) {
    return;
  }

  const queued = dequeueMatchingQueuedRequest(requestQueue, browser);
  if (queued) {
    browser.status = "busy";
    queued.onAssigned(browser);
  }
}

function hasPotentialBrowser(targetClientId: string, excludedBrowserIds: Set<string>): boolean {
  if (targetClientId !== "auto") {
    const browser = browsers.get(targetClientId);
    return Boolean(browser && !excludedBrowserIds.has(browser.id));
  }

  return Array.from(browsers.values()).some(browser => !excludedBrowserIds.has(browser.id));
}

async function assignBrowserForRequest(
  targetClientId: string,
  requestId: string,
  excludedBrowserIds: Set<string>,
  allowWaitingForNewRunner: boolean,
  sessionKey?: string
): Promise<BrowserClient> {
  let assignedBrowser: BrowserClient | null = null;

  // Session sticky: if sessionKey is mapped to a healthy browser, prefer it
  if (sessionKey) {
    const mappedBrowserId = resolveSession(sessionKey);
    if (mappedBrowserId) {
      const mappedBrowser = browsers.get(mappedBrowserId);
      if (mappedBrowser && isBrowserAssignable(mappedBrowser)) {
        assignedBrowser = mappedBrowser;
      }
    }
  }

  if (!assignedBrowser) {
    if (targetClientId === "auto") {
      assignedBrowser = selectIdleBrowserClient(excludedBrowserIds);
    } else {
      const specificBrowser = browsers.get(targetClientId);
      if (
        specificBrowser &&
        !excludedBrowserIds.has(specificBrowser.id) &&
        isBrowserAssignable(specificBrowser)
      ) {
        assignedBrowser = specificBrowser;
      }
    }
  }

  if (assignedBrowser) {
    assignedBrowser.status = "busy";
    // If sessionKey was provided but not yet mapped (or expired), bind it now
    if (sessionKey) {
      bindSession(sessionKey, assignedBrowser.id);
    }
    return assignedBrowser;
  }

  if (!allowWaitingForNewRunner && !hasPotentialBrowser(targetClientId, excludedBrowserIds)) {
    throw new Error("No eligible failover browser clients available");
  }

  console.log(`[Server] No idle browser available for request [${requestId}]. Entering queue...`);

  const queueTimeoutMs = DEFAULT_QUEUE_TIMEOUT_MS;
  assignedBrowser = await new Promise<BrowserClient>((resolve, reject) => {
    const timeoutTimer = setTimeout(() => {
      const idx = requestQueue.findIndex(q => q.requestId === requestId);
      if (idx !== -1) {
        requestQueue.splice(idx, 1);
      }
      reject(new Error(formatQueueTimeoutMessage(queueTimeoutMs)));
    }, queueTimeoutMs);

    requestQueue.push({
      requestId,
      clientId: targetClientId,
      excludedBrowserIds: new Set(excludedBrowserIds),
      isBrowserEligible: isBrowserAssignable,
      onAssigned: (browser) => {
        clearTimeout(timeoutTimer);
        // Bind session when request comes out of queue
        if (sessionKey) {
          bindSession(sessionKey, browser.id);
        }
        resolve(browser);
      },
      rejectQueue: (err) => {
        clearTimeout(timeoutTimer);
        reject(err);
      }
    });
    sendDashboardUpdate();
  });

  console.log(`[Server] Request [${requestId}] successfully assigned to browser [${assignedBrowser.id}] from queue.`);
  return assignedBrowser;
}

class AttemptFailure extends Error {
  browserId?: string;
  retriable: boolean;

  constructor(message: string, options: { browserId?: string; retriable?: boolean } = {}) {
    super(message);
    this.name = "AttemptFailure";
    this.browserId = options.browserId;
    this.retriable = options.retriable ?? true;
  }
}

function normalizeRetryLimit(value: unknown): number {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_FAILOVER_RETRIES;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return DEFAULT_FAILOVER_RETRIES;
  }

  return Math.min(parsed, 5);
}

function isRetriableError(error: Error): boolean {
  const message = error.message.toLowerCase();
  return (
    message.includes("timeout") ||
    message.includes("disconnect") ||
    message.includes("socket") ||
    message.includes("target closed") ||
    message.includes("navigation") ||
    message.includes("browser client")
  );
}

function statusCodeForError(error: Error): number {
  const message = error.message.toLowerCase();

  if (message.includes("timeout")) {
    return 504;
  }

  if (message.includes("no eligible") || message.includes("no idle")) {
    return 503;
  }

  return 502;
}

function shouldUseBinaryScreenshotTransport(
  browser: BrowserClient,
  encrypted: boolean,
  action: string
): boolean {
  return !encrypted && action === "screenshot" && browser.capabilities.binaryScreenshots === true;
}

async function executeBrowserAttempt(options: {
  requestId: string;
  attempt: number;
  targetClientId: string;
  sessionKey?: string;
  profileId?: string;
  persistProfile?: boolean;
  url?: string;
  method: string;
  headers: Record<string, string>;
  cookies: unknown[];
  action: string;
  steps?: unknown[];
  result?: { type: string };
  encrypted: boolean;
  kdf?: string;
  salt?: string;
  iterations?: number;
  iv?: string;
  tag?: string;
  data?: string;
  excludedBrowserIds: Set<string>;
  allowWaitingForNewRunner: boolean;
}): Promise<any> {
  const attemptId = `${options.requestId}_try${options.attempt}`;
  let assignedBrowser: BrowserClient | null = null;
  const startTime = Date.now();

  try {
    assignedBrowser = await assignBrowserForRequest(
      options.targetClientId,
      attemptId,
      options.excludedBrowserIds,
      options.allowWaitingForNewRunner,
      options.sessionKey
    );

    markBrowserSeen(assignedBrowser);
    assignedBrowser.health.inflightRequests++;
    syncRoutingMetrics(assignedBrowser);
    sendDashboardUpdate();

    const binaryScreenshots = shouldUseBinaryScreenshotTransport(
      assignedBrowser,
      options.encrypted,
      options.action
    );

    const stepCount = options.action === "interact" && Array.isArray(options.steps) ? options.steps.length : undefined;

    broadcastToDashboards({
      type: "REQUEST_LOG",
      payload: {
        id: attemptId,
        clientId: assignedBrowser.id,
        sessionKey: options.sessionKey,
        profileId: options.profileId,
        url: options.url,
        method: options.encrypted ? "DECRYPT" : options.method,
        action: options.encrypted ? "decrypt" : options.action,
        stepCount,
        status: "pending",
        timestamp: Date.now(),
        encrypted: options.encrypted,
        attempt: options.attempt,
        binaryTransport: binaryScreenshots,
      },
    });

    const requestPromise = new Promise((resolve, reject) => {
      pendingRequests.set(attemptId, {
        resolve,
        reject,
        clientId: assignedBrowser!.id,
        url: options.url,
        timestamp: Date.now(),
        attempt: options.attempt,
      });

      assignedBrowser!.ws.send(
        JSON.stringify({
          type: "REQUEST",
          requestId: attemptId,
          encrypted: options.encrypted,
          kdf: options.kdf,
          salt: options.salt,
          iterations: options.iterations,
          iv: options.iv,
          tag: options.tag,
          data: options.data,
          transport: {
            binaryScreenshots,
          },
          payload: options.encrypted ? undefined : {
            url: options.url,
            method: options.method,
            headers: options.headers,
            cookies: options.cookies,
            action: options.action,
            profileId: options.profileId,
            persistProfile: options.persistProfile,
            steps: (options as any).steps,
            result: (options as any).result,
          },
        })
      );
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`Gateway Timeout (Execution ${Math.round(REQUEST_EXECUTION_TIMEOUT_MS / 1000)}s)`)),
        REQUEST_EXECUTION_TIMEOUT_MS
      )
    );

    const result: any = await Promise.race([requestPromise, timeoutPromise]);
    const latency = Date.now() - startTime;
    markBrowserSuccess(assignedBrowser, latency);

    broadcastToDashboards({
      type: "REQUEST_LOG",
      payload: {
        id: attemptId,
        clientId: assignedBrowser.id,
        sessionKey: options.sessionKey,
        profileId: options.profileId,
        url: options.url,
        method: options.encrypted ? "DECRYPT" : options.method,
        action: options.encrypted ? "decrypt" : options.action,
        status: "success",
        statusCode: result.status,
        latency,
        timestamp: Date.now(),
        encrypted: options.encrypted,
        attempt: options.attempt,
        binaryTransport: binaryScreenshots,
      },
    });

    return result;
  } catch (error: any) {
    const message = error.message || "Unknown browser attempt failure";

    if (assignedBrowser) {
      markBrowserFailure(assignedBrowser, message);

      broadcastToDashboards({
        type: "REQUEST_LOG",
        payload: {
          id: attemptId,
          clientId: assignedBrowser.id,
          sessionKey: options.sessionKey,
          profileId: options.profileId,
          url: options.url,
          method: options.encrypted ? "DECRYPT" : options.method,
          action: options.encrypted ? "decrypt" : options.action,
          status: "failed",
          error: message,
          timestamp: Date.now(),
          encrypted: options.encrypted,
          attempt: options.attempt,
        },
      });
    }

    throw new AttemptFailure(message, {
      browserId: assignedBrowser?.id,
      retriable: isRetriableError(error),
    });
  } finally {
    pendingRequests.delete(attemptId);
    pendingBinaryResponses.delete(attemptId);

    if (assignedBrowser) {
      assignedBrowser.health.inflightRequests = Math.max(0, assignedBrowser.health.inflightRequests - 1);
      syncRoutingMetrics(assignedBrowser);

      const activeBrowser = browsers.get(assignedBrowser.id);
      if (activeBrowser) {
        activeBrowser.status = "idle";
        refreshBrowserHealth(activeBrowser);
        processNextQueuedRequest(activeBrowser);
      }
    }

    sendDashboardUpdate();
  }
}

// HTTP Routes
app.get("/api/browsers", apiKeyMiddleware, (req, res) => {
  res.json(getBrowsersList());
});

// Health is intentionally unauthenticated so load balancers and smoke checks can probe it.
// Detailed browser inventory remains on the authenticated /api/browsers route.
app.get("/api/health", (req, res) => {
  res.json({
    status: isShuttingDown ? "shutting_down" : "ok",
    rotationPolicy: ROTATION_POLICY,
    pendingRequestsCount: pendingRequests.size,
    queuedRequestsCount: requestQueue.length,
    browserCount: browsers.size,
    stats,
  });
});

app.post("/api/request", apiKeyMiddleware, requestRateLimiter, async (req, res) => {
  if (isShuttingDown) {
    return res.status(503).json({ error: "Server is shutting down" });
  }

  const validation = validateProxyRequestBody(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: validation.error, details: validation.details });
  }

  const {
    clientId,
    sessionKey,
    profileId,
    persistProfile,
    url,
    method = "GET",
    headers = {},
    cookies = [],
    action = "scrape",
    steps,
    result: interactResult,
    encrypted = false,
    kdf,
    salt,
    iterations,
    iv,
    tag,
    data,
    failoverRetries,
    idempotent,
  } = validation.data;

  const requestId = createRequestId();
  stats.totalRequests++;

  const targetClientId = clientId || "auto";
  const retryLimit = normalizeRetryLimit(failoverRetries);
  const methodName = String(method).toUpperCase();
  const canFailover = targetClientId === "auto" && (idempotent === true || (!encrypted && methodName === "GET"));
  const excludedBrowserIds = new Set<string>();

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= retryLimit + 1; attempt++) {
    try {
      const result: any = await executeBrowserAttempt({
        requestId,
        attempt,
        targetClientId,
        sessionKey,
        profileId,
        persistProfile,
        url,
        method: methodName,
        headers,
        cookies,
        action,
        steps,
        result: interactResult,
        encrypted,
        kdf,
        salt,
        iterations,
        iv,
        tag,
        data,
        excludedBrowserIds,
        allowWaitingForNewRunner: attempt === 1,
      });

      stats.successfulRequests++;

      let size = 0;
      if (result.content) size += result.content.length;
      if (result.screenshot) size += result.screenshot.length;
      stats.bytesTransferred += size;

      return res.json(result);
    } catch (error: any) {
      lastError = error;

      if (error.browserId) {
        excludedBrowserIds.add(error.browserId);
      }

      const hasRetryRemaining = attempt <= retryLimit;
      if (canFailover && hasRetryRemaining && error.retriable) {
        stats.failoverRetries++;
        console.warn(
          `[Server] Request [${requestId}] failed on attempt ${attempt}; retrying on another browser (${error.message})`
        );
        continue;
      }

      break;
    }
  }

  const finalError = lastError || new Error("Proxy request failed");
  stats.failedRequests++;

  broadcastToDashboards({
    type: "REQUEST_LOG",
    payload: {
      id: requestId,
      clientId: targetClientId,
      url,
      method: encrypted ? "DECRYPT" : methodName,
      action: encrypted ? "decrypt" : action,
      status: "failed",
      error: finalError.message,
      timestamp: Date.now(),
      encrypted,
    },
  });

  return res.status(statusCodeForError(finalError)).json({ error: finalError.message });
});

// Serve frontend dashboard in production
const dashboardDist = path.join(__dirname, "../../dashboard/dist");
app.use(express.static(dashboardDist));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api") || req.path.startsWith("/ws")) {
    return next();
  }
  res.sendFile(path.join(dashboardDist, "index.html"));
});

function extractWebSocketApiKey(request: http.IncomingMessage): string | null {
  const url = new URL(request.url || "", `http://${request.headers.host}`);
  const queryKey = url.searchParams.get("apiKey");
  if (queryKey) {
    return queryKey;
  }

  const authHeader = request.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice("Bearer ".length).trim();
  }

  const xApiKey = request.headers["x-api-key"];
  if (typeof xApiKey === "string") {
    return xApiKey;
  }
  if (Array.isArray(xApiKey) && xApiKey[0]) {
    return xApiKey[0];
  }

  return null;
}

// Handle upgrade for WebSocket
server.on("upgrade", (request, socket, head) => {
  if (isShuttingDown) {
    socket.write("HTTP/1.1 503 Service Unavailable\r\n\r\n");
    socket.destroy();
    return;
  }

  const { pathname } = new URL(request.url || "", `http://${request.headers.host}`);

  if (pathname === "/ws") {
    // Prefer Authorization / x-api-key headers over query-string apiKey so the secret
    // is less likely to appear in access logs. Query-string remains supported for
    // browser clients that cannot set upgrade headers easily.
    if (API_KEY) {
      const wsApiKey = extractWebSocketApiKey(request);
      if (wsApiKey !== API_KEY) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        console.log("[Server] WebSocket upgrade rejected: Invalid API key");
        return;
      }
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  } else {
    socket.destroy();
  }
});

// WebSocket Connection Handler
wss.on("connection", (ws: WebSocket) => {
  let clientRole: "BROWSER" | "DASHBOARD" | null = null;
  let clientUuid: string | null = null;

  ws.on("message", (message: RawData, isBinary: boolean) => {
    try {
      if (isBinary) {
        handleBinaryResponseFrame(message);
        return;
      }

      const data = JSON.parse(rawDataToBuffer(message).toString("utf8"));

      if (clientRole === "BROWSER" && clientUuid) {
        const browser = browsers.get(clientUuid);
        if (browser) {
          markBrowserSeen(browser);
        }
      }

      if (data.type === "REGISTER") {
        const { role, clientId, metadata, capabilities } = data;
        clientRole = role;

        if (role === "BROWSER") {
          clientUuid = clientId || createBrowserId();
          const newBrowser: BrowserClient = {
            id: clientUuid!,
            ws,
            metadata: metadata || { name: "Unknown Browser", platform: "unknown" },
            capabilities: normalizeCapabilities(capabilities),
            health: createBrowserHealth(),
            status: "idle",
            inflightRequests: 0,
            totalRequests: 0,
          };
          browsers.set(clientUuid!, newBrowser);

          ws.send(JSON.stringify({ type: "REGISTER_ACK", clientId: clientUuid }));
          sendDashboardUpdate();
          console.log(`[Server] Registered Browser Client: ${clientUuid}`);

          // Try to immediately pick up any queued request
          processNextQueuedRequest(newBrowser);
        } else if (role === "DASHBOARD") {
          dashboards.add(ws);
          ws.send(JSON.stringify({ type: "REGISTER_ACK", role: "DASHBOARD" }));
          sendDashboardUpdate();
          console.log("[Server] Registered Dashboard Client");
        }
      }

      if (data.type === "RESPONSE") {
        const { requestId, payload } = data;
        const pending = pendingRequests.get(requestId);
        if (pending) {
          pending.resolve(payload);
        }
      }

      if (data.type === "RESPONSE_BINARY_START") {
        const { requestId, payload = {}, field = "screenshot", mimeType = "image/png" } = data;
        if (!pendingRequests.has(requestId)) {
          console.warn(`[Server] Ignoring binary response start for unknown request [${requestId}]`);
          return;
        }

        pendingBinaryResponses.set(requestId, {
          requestId,
          payload: payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {},
          field,
          mimeType,
          chunks: [],
          receivedBytes: 0,
        });
      }

      if (data.type === "RESPONSE_BINARY_END") {
        const { requestId } = data;
        const pending = pendingRequests.get(requestId);
        const binaryResponse = pendingBinaryResponses.get(requestId);

        if (pending && binaryResponse) {
          const binaryPayload = Buffer.concat(binaryResponse.chunks, binaryResponse.receivedBytes);
          pending.resolve({
            ...binaryResponse.payload,
            [binaryResponse.field]: `data:${binaryResponse.mimeType};base64,${binaryPayload.toString("base64")}`,
          });
        }

        pendingBinaryResponses.delete(requestId);
      }

      if (data.type === "RESPONSE_BINARY_ABORT") {
        const { requestId, error } = data;
        const pending = pendingRequests.get(requestId);
        if (pending) {
          pending.reject(new Error(error || "Binary response aborted by browser client"));
        }
        pendingBinaryResponses.delete(requestId);
      }

      if (data.type === "STATUS_UPDATE") {
        const { requestId, status, metadata } = data;
        if (status === "HUMAN_INTERVENTION_NEEDED") {
          console.log(`[Server] Request [${requestId}] requires human intervention (${metadata?.challengeType || "challenge"}).`);
          for (const dashWs of dashboards) {
            if (dashWs.readyState === WebSocket.OPEN) {
              dashWs.send(
                JSON.stringify({
                  type: "REQUEST_LOG",
                  id: requestId,
                  clientId: clientUuid,
                  status: "awaiting_human",
                  error: `Human intervention required: ${metadata?.challengeType || "CAPTCHA detected"}`,
                  timestamp: Date.now(),
                })
              );
            }
          }
        }
      }

      if (data.type === "ERROR") {
        const { requestId, error } = data;
        const pending = pendingRequests.get(requestId);
        if (pending) {
          pending.reject(new Error(error));
        }
        pendingBinaryResponses.delete(requestId);
      }

      if (data.type === "PING") {
        ws.send(JSON.stringify({ type: "PONG" }));
      }
    } catch (err) {
      console.error("[Server] Error processing message:", err);
    }
  });

  ws.on("close", () => {
    if (clientRole === "BROWSER" && clientUuid) {
      // Clear session sticky mappings that point to this browser
      unbindBrowserSessions(clientUuid);

      browsers.delete(clientUuid);
      // Fail any pending requests for this client
      for (const [reqId, pending] of pendingRequests.entries()) {
        if (pending.clientId === clientUuid) {
          pending.reject(new Error("Browser client disconnected during request"));
          pendingRequests.delete(reqId);
          pendingBinaryResponses.delete(reqId);
        }
      }
      // Fail any queued requests specifically waiting for this client ID
      for (let i = requestQueue.length - 1; i >= 0; i--) {
        const queued = requestQueue[i];
        if (queued.clientId === clientUuid) {
          queued.rejectQueue(new Error("Browser client disconnected while in queue"));
          requestQueue.splice(i, 1);
        }
      }
      sendDashboardUpdate();
      console.log(`[Server] Browser Client Disconnected: ${clientUuid}`);
    } else if (clientRole === "DASHBOARD") {
      dashboards.delete(ws);
      console.log("[Server] Dashboard Client Disconnected");
    }
  });
});

const healthMonitor = setInterval(() => {
  let changed = false;

  for (const browser of browsers.values()) {
    const previousState = browser.health.state;
    const nextState = refreshBrowserHealth(browser);

    if (previousState !== nextState) {
      changed = true;
    }

    if (browser.status === "idle") {
      processNextQueuedRequest(browser);
    }
  }

  if (changed) {
    sendDashboardUpdate();
  }
}, Math.min(10000, Math.max(1000, Math.floor(RUNNER_HEARTBEAT_TIMEOUT_MS / 2))));
healthMonitor.unref?.();

function gracefulShutdown(signal: string) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`[Server] Received ${signal}. Starting graceful shutdown...`);

  clearInterval(healthMonitor);

  // Drain queue: reject waiters so clients fail fast instead of hanging.
  while (requestQueue.length > 0) {
    const queued = requestQueue.shift();
    queued?.rejectQueue(new Error("Server is shutting down"));
  }

  for (const [reqId, pending] of pendingRequests.entries()) {
    pending.reject(new Error("Server is shutting down"));
    pendingRequests.delete(reqId);
    pendingBinaryResponses.delete(reqId);
  }

  for (const browser of browsers.values()) {
    try {
      browser.ws.close(1001, "Server shutting down");
    } catch {
      // ignore close errors during shutdown
    }
  }
  browsers.clear();

  for (const dashboard of dashboards) {
    try {
      dashboard.close(1001, "Server shutting down");
    } catch {
      // ignore
    }
  }
  dashboards.clear();

  wss.close();

  server.close((err) => {
    if (err) {
      console.error("[Server] Error during shutdown:", err);
      process.exit(1);
    }
    console.log("[Server] Shutdown complete.");
    process.exit(0);
  });

  // Force exit if connections linger.
  setTimeout(() => {
    console.warn("[Server] Forcing shutdown after timeout.");
    process.exit(1);
  }, 10_000).unref?.();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`[Server] Web Agent Proxy Bridge running on port ${PORT}`);
});
