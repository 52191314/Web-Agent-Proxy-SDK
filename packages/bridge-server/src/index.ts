import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import http from "http";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import {
  DEFAULT_QUEUE_TIMEOUT_MS,
  dequeueMatchingQueuedRequest,
  formatQueueTimeoutMessage,
  selectIdleBrowserForPolicy,
  type BrowserRoutingState,
  type QueuedRequest,
} from "./routing.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json({ limit: "50mb" }));

// Optional API Key Authentication
const API_KEY = process.env.WAP_API_KEY || "";

function apiKeyMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!API_KEY) return next(); // No API key configured, allow all
  
  const authHeader = req.headers.authorization;
  if (authHeader === `Bearer ${API_KEY}`) return next();
  
  // Also check x-api-key header as alternative
  const xApiKey = req.headers["x-api-key"];
  if (xApiKey === API_KEY) return next();
  
  return res.status(401).json({ error: "Unauthorized: Invalid or missing API key" });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

// Types
interface BrowserClient extends BrowserRoutingState {
  id: string;
  ws: WebSocket;
  metadata: {
    name: string;
    platform: string;
    userAgent?: string;
  };
  status: "idle" | "busy";
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (reason: any) => void;
  clientId: string;
  url: string;
  timestamp: number;
}

// State
const browsers = new Map<string, BrowserClient>();
const dashboards = new Set<WebSocket>();
const pendingRequests = new Map<string, PendingRequest>();

// Metrics for Dashboard
const stats = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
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

function getBrowsersList() {
  return Array.from(browsers.values()).map(b => ({
    id: b.id,
    metadata: b.metadata,
    status: b.status,
  }));
}

function sendDashboardUpdate() {
  broadcastToDashboards({
    type: "SYSTEM_STATUS",
    payload: {
      browsers: getBrowsersList(),
      stats,
      pendingRequestsCount: pendingRequests.size,
    },
  });
}

const ROTATION_POLICY = process.env.ROTATION_POLICY || "round-robin";
let roundRobinIndex = 0;

const requestQueue: QueuedRequest<BrowserClient>[] = [];

function selectIdleBrowserClient(): BrowserClient | null {
  const selection = selectIdleBrowserForPolicy(
    browsers.values(),
    ROTATION_POLICY,
    roundRobinIndex
  );
  roundRobinIndex = selection.nextRoundRobinIndex;
  return selection.browser;
}

function processNextQueuedRequest(browser: BrowserClient) {
  const queued = dequeueMatchingQueuedRequest(requestQueue, browser);
  if (queued) {
    queued.onAssigned(browser);
  }
}

// HTTP Routes
app.get("/api/browsers", apiKeyMiddleware, (req, res) => {
  res.json(getBrowsersList());
});

app.post("/api/request", apiKeyMiddleware, async (req, res) => {
  const { clientId, url, method = "GET", headers = {}, cookies = [], action = "scrape", encrypted, iv, tag, data } = req.body;

  if (!url) {
    return res.status(400).json({ error: "url is required" });
  }

  const requestId = `req_${Math.random().toString(36).substring(2, 11)}_${Date.now()}`;
  stats.totalRequests++;

  let targetClientId = clientId || "auto";
  let assignedBrowser: BrowserClient | null = null;

  try {
    // 1. Resolve browser client (either immediately or via queue waiter)
    if (targetClientId === "auto") {
      assignedBrowser = selectIdleBrowserClient();
    } else {
      const specificBrowser = browsers.get(targetClientId);
      if (specificBrowser && specificBrowser.status === "idle") {
        assignedBrowser = specificBrowser;
      }
    }

    if (!assignedBrowser) {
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
          onAssigned: (browser) => {
            clearTimeout(timeoutTimer);
            resolve(browser);
          },
          rejectQueue: (err) => {
            clearTimeout(timeoutTimer);
            reject(err);
          }
        });
      });
      
      // Update target client ID to the assigned one
      targetClientId = assignedBrowser.id;
      console.log(`[Server] Request [${requestId}] successfully assigned to browser [${targetClientId}] from queue.`);
    }

    // 2. Dispatch to resolved browser
    assignedBrowser.status = "busy";
    sendDashboardUpdate();

    // Log request start to dashboards
    broadcastToDashboards({
      type: "REQUEST_LOG",
      payload: {
        id: requestId,
        clientId: targetClientId,
        url,
        method: encrypted ? "DECRYPT" : method,
        action: encrypted ? "decrypt" : action,
        status: "pending",
        timestamp: Date.now(),
        encrypted,
      },
    });

    const requestPromise = new Promise((resolve, reject) => {
      pendingRequests.set(requestId, {
        resolve,
        reject,
        clientId: targetClientId,
        url,
        timestamp: Date.now(),
      });

      // Send command to the browser client via WebSocket
      assignedBrowser!.ws.send(
        JSON.stringify({
          type: "REQUEST",
          requestId,
          encrypted,
          iv,
          tag,
          data,
          payload: encrypted ? undefined : { url, method, headers, cookies, action },
        })
      );
    });

    // Timeout promise for execution
    const executionTimeoutMs = 45000;
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Gateway Timeout (Execution 45s)")), executionTimeoutMs)
    );

    const startTime = Date.now();
    const result: any = await Promise.race([requestPromise, timeoutPromise]);
    stats.successfulRequests++;

    // Calculate bytes approximately
    let size = 0;
    if (result.content) size += result.content.length;
    if (result.screenshot) size += result.screenshot.length;
    stats.bytesTransferred += size;

    // Log success to dashboards
    broadcastToDashboards({
      type: "REQUEST_LOG",
      payload: {
        id: requestId,
        clientId: targetClientId,
        url,
        method: encrypted ? "DECRYPT" : method,
        action: encrypted ? "decrypt" : action,
        status: "success",
        statusCode: result.status,
        latency: Date.now() - startTime,
        timestamp: Date.now(),
        encrypted,
      },
    });

    res.json(result);

  } catch (error: any) {
    stats.failedRequests++;

    // Log failure to dashboards
    broadcastToDashboards({
      type: "REQUEST_LOG",
      payload: {
        id: requestId,
        clientId: targetClientId,
        url,
        method: encrypted ? "DECRYPT" : method,
        action: encrypted ? "decrypt" : action,
        status: "failed",
        error: error.message,
        timestamp: Date.now(),
        encrypted,
      },
    });

    res.status(error.message.includes("Timeout") ? 504 : 500).json({ error: error.message });

  } finally {
    pendingRequests.delete(requestId);
    if (assignedBrowser) {
      const activeBrowser = browsers.get(assignedBrowser.id);
      if (activeBrowser) {
        activeBrowser.status = "idle";
        processNextQueuedRequest(activeBrowser);
      }
    }
    sendDashboardUpdate();
  }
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

// Handle upgrade for WebSocket
server.on("upgrade", (request, socket, head) => {
  const { pathname } = new URL(request.url || "", `http://${request.headers.host}`);

  if (pathname === "/ws") {
    // Validate API key on WebSocket upgrade if configured
    if (API_KEY) {
      const url = new URL(request.url || "", `http://${request.headers.host}`);
      const wsApiKey = url.searchParams.get("apiKey");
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

  ws.on("message", (message: string) => {
    try {
      const data = JSON.parse(message);

      if (data.type === "REGISTER") {
        const { role, clientId, metadata } = data;
        clientRole = role;

        if (role === "BROWSER") {
          clientUuid = clientId || `br_${Math.random().toString(36).substring(2, 9)}`;
          const newBrowser: BrowserClient = {
            id: clientUuid!,
            ws,
            metadata: metadata || { name: "Unknown Browser", platform: "unknown" },
            status: "idle",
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

      if (data.type === "ERROR") {
        const { requestId, error } = data;
        const pending = pendingRequests.get(requestId);
        if (pending) {
          pending.reject(new Error(error));
        }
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
      browsers.delete(clientUuid);
      // Fail any pending requests for this client
      for (const [reqId, pending] of pendingRequests.entries()) {
        if (pending.clientId === clientUuid) {
          pending.reject(new Error("Browser client disconnected during request"));
          pendingRequests.delete(reqId);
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

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`[Server] Web Agent Proxy Bridge running on port ${PORT}`);
});
