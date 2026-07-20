import { useState, useEffect, useRef } from "react";
import "./App.css";

interface Browser {
  id: string;
  metadata: {
    name: string;
    platform: string;
    userAgent?: string;
  };
  capabilities?: {
    binaryScreenshots?: boolean;
    mobileViewport?: boolean;
    encryptedPayloads?: boolean;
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

interface Stats {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  failoverRetries: number;
  circuitBreakerTrips: number;
  bytesTransferred: number;
}

interface RequestLog {
  id: string;
  clientId: string;
  sessionKey?: string;
  profileId?: string;
  url: string;
  method: string;
  action: string;
  status: "pending" | "success" | "failed";
  statusCode?: number;
  latency?: number;
  error?: string;
  timestamp: number;
  payload?: any;
  encrypted?: boolean;
  attempt?: number;
  binaryTransport?: boolean;
}

export default function App() {
  const [connected, setConnected] = useState(false);
  const [browsers, setBrowsers] = useState<Browser[]>([]);
  const [stats, setStats] = useState<Stats>({
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    failoverRetries: 0,
    circuitBreakerTrips: 0,
    bytesTransferred: 0,
  });
  const [queueDepth, setQueueDepth] = useState(0);
  const [rotationPolicy, setRotationPolicy] = useState("round-robin");
  const [logs, setLogs] = useState<RequestLog[]>([]);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);

  // Playground form state
  const [playgroundUrl, setPlaygroundUrl] = useState("https://api.ipify.org?format=json");
  const [playgroundBrowser, setPlaygroundBrowser] = useState("");
  const [playgroundAction, setPlaygroundAction] = useState("scrape");
  const [playgroundLoading, setPlaygroundLoading] = useState(false);
  const [playgroundResult, setPlaygroundResult] = useState<any>(null);
  const [playgroundTab, setPlaygroundTab] = useState<"html" | "screenshot" | "headers">("html");

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let reconnectTimer: number | undefined;
    let pingInterval: number | undefined;
    let shouldReconnect = true;

    const connect = () => {
      const isDev = window.location.port !== "8080" && window.location.port !== "";
      const wsHost = isDev ? `${window.location.hostname}:8080` : window.location.host;
      const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${wsProtocol}//${wsHost}/ws`;

      console.log("[Dashboard] Connecting to WS:", wsUrl);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        ws.send(JSON.stringify({ type: "REGISTER", role: "DASHBOARD" }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "SYSTEM_STATUS") {
            setBrowsers(msg.payload.browsers);
            setStats(current => ({ ...current, ...msg.payload.stats }));
            setQueueDepth(msg.payload.queuedRequestsCount || 0);
            setRotationPolicy(msg.payload.rotationPolicy || "round-robin");
            setPlaygroundBrowser(current => current || msg.payload.browsers[0]?.id || "");
          } else if (msg.type === "REQUEST_LOG") {
            setLogs((prev) => {
              const entryIndex = prev.findIndex((l) => l.id === msg.payload.id);
              if (entryIndex > -1) {
                const updated = [...prev];
                updated[entryIndex] = { ...updated[entryIndex], ...msg.payload };
                return updated;
              }
              return [msg.payload, ...prev].slice(0, 100);
            });
          }
        } catch (err) {
          console.error("[Dashboard] Error handling socket message:", err);
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (pingInterval) {
          window.clearInterval(pingInterval);
          pingInterval = undefined;
        }
        if (shouldReconnect) {
          reconnectTimer = window.setTimeout(connect, 3000);
        }
      };

      pingInterval = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "PING" }));
        }
      }, 25000);
    };

    connect();

    return () => {
      shouldReconnect = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingInterval) window.clearInterval(pingInterval);
      wsRef.current?.close();
    };
  }, []);

  const handleRunPlayground = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playgroundBrowser || !playgroundUrl) return;

    setPlaygroundLoading(true);
    setPlaygroundResult(null);

    const isDev = window.location.port !== "8080" && window.location.port !== "";
    const apiHost = isDev ? `http://${window.location.hostname}:8080` : "";

    try {
      const response = await fetch(`${apiHost}/api/request`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          clientId: playgroundBrowser,
          url: playgroundUrl,
          action: playgroundAction,
        }),
      });

      const data = await response.json();
      setPlaygroundResult(data);
      if (data.screenshot) {
        setPlaygroundTab("screenshot");
      } else {
        setPlaygroundTab("html");
      }
    } catch (err: any) {
      setPlaygroundResult({ error: err.message });
      setPlaygroundTab("html");
    } finally {
      setPlaygroundLoading(false);
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
  };

  const successRate =
    stats.totalRequests > 0
      ? Math.round((stats.successfulRequests / stats.totalRequests) * 100)
      : 100;
  const healthyRunners = browsers.filter(browser => browser.health?.state !== "unhealthy").length;
  const unavailableRunners = browsers.length - healthyRunners;
  const formattedRotationPolicy = rotationPolicy.replace(/-/g, " ");


  return (
    <div className="dashboard-container">
      {/* Header */}
      <header className="dashboard-header">
        <div className="brand-section">
          <h1>
            WAP <span style={{ color: "var(--text-muted)", fontWeight: 300 }}>//</span> Web Agent Proxy
          </h1>
          <p>Orchestrate authorized browser sessions for agent workflows</p>
        </div>
        <div className="connection-badge">
          <span className={`status-indicator ${connected ? "active" : "inactive"}`} />
          {connected ? "Bridge Connected" : "Connecting to Bridge..."}
        </div>
      </header>

      {/* Stats Strip */}
      <section className="stats-strip">
        <div className="glass-panel stat-card cyan-theme">
          <span className="stat-label">Total Requests</span>
          <span className="stat-value">{stats.totalRequests}</span>
        </div>
        <div className="glass-panel stat-card">
          <span className="stat-label">Success Rate</span>
          <span className="stat-value" style={{ color: successRate > 80 ? "var(--accent-green)" : "var(--accent-red)" }}>
            {successRate}%
          </span>
        </div>
        <div className="glass-panel stat-card purple-theme">
          <span className="stat-label">Active Runners</span>
          <span className="stat-value">{healthyRunners}</span>
          <span className="stat-footnote">{unavailableRunners} unavailable</span>
        </div>
        <div className="glass-panel stat-card">
          <span className="stat-label">Queue Depth</span>
          <span className="stat-value">{queueDepth}</span>
          <span className="stat-footnote">{formattedRotationPolicy}</span>
        </div>
        <div className="glass-panel stat-card">
          <span className="stat-label">Failover Retries</span>
          <span className="stat-value">{stats.failoverRetries}</span>
          <span className="stat-footnote">{stats.circuitBreakerTrips} circuit trips</span>
        </div>
        <div className="glass-panel stat-card">
          <span className="stat-label">Bandwidth Routed</span>
          <span className="stat-value" style={{ fontSize: "1.6rem" }}>
            {formatBytes(stats.bytesTransferred)}
          </span>
        </div>
      </section>

      {/* Main Grid */}
      <div className="dashboard-grid">
        {/* Left Column: Runners & Playground */}
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          {/* Active Runners */}
          <section className="glass-panel">
            <h2 className="section-title">
              Active Browser Clients
              <span className="badge-count">{browsers.length}</span>
            </h2>
            {browsers.length === 0 ? (
              <div className="empty-state">
                <span className="status-indicator inactive" style={{ width: 12, height: 12 }} />
                <p style={{ fontWeight: 500, marginTop: 12 }}>No Browsers Registered</p>
                <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                  Connect a simulator or the mobile client to begin proxying.
                </p>
              </div>
            ) : (
              <div className="client-list">
                {browsers.map((b) => (
                  <div className="client-item" key={b.id}>
                    <div className="client-info">
                      <div style={{ display: "flex", alignItems: "center" }}>
                        <span className="client-name">{b.metadata.name}</span>
                        <span className="client-tag">{b.metadata.platform}</span>
                        {b.capabilities?.binaryScreenshots && <span className="client-tag neutral">binary screenshots</span>}
                        {b.capabilities?.encryptedPayloads && <span className="client-tag neutral">E2EE</span>}
                      </div>
                      <span className="client-id">{b.id}</span>
                      {b.health?.lastError && (
                        <span className="client-error" title={b.health.lastError}>{b.health.lastError}</span>
                      )}
                    </div>
                    <div className="client-health">
                      <span
                        className={`status-indicator ${b.status === "idle" ? "active" : "busy"}`}
                      />
                      <span className={`health-pill ${b.health?.state || "healthy"}`}>
                        {(b.health?.state || "healthy").toUpperCase()}
                      </span>
                      <span className="client-latency">
                        {b.health?.averageLatencyMs ? `${b.health.averageLatencyMs}ms avg` : b.status.toUpperCase()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Playground */}
          <section className="glass-panel">
            <h2 className="section-title">Request Playground</h2>
            <form className="playground-form" onSubmit={handleRunPlayground}>
              <div className="form-group">
                <label htmlFor="target-url">Target URL</label>
                <input
                  id="target-url"
                  type="url"
                  required
                  placeholder="https://example.com"
                  value={playgroundUrl}
                  onChange={(e) => setPlaygroundUrl(e.target.value)}
                />
              </div>

              <div className="row-inputs">
                <div className="form-group">
                  <label htmlFor="client-select">Select Browser Client</label>
                  <select
                    id="client-select"
                    value={playgroundBrowser}
                    onChange={(e) => setPlaygroundBrowser(e.target.value)}
                    required
                  >
                    <option value="" disabled>Select...</option>
                    {browsers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.metadata.name} ({b.id.substring(0, 6)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="action-select">Action</label>
                  <select
                    id="action-select"
                    value={playgroundAction}
                    onChange={(e) => setPlaygroundAction(e.target.value)}
                  >
                    <option value="scrape">Scrape HTML</option>
                    <option value="screenshot">Capture Screenshot</option>
                    <option value="markdown">Extract Markdown</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                className="submit-btn"
                disabled={playgroundLoading || browsers.length === 0 || !playgroundBrowser}
              >
                {playgroundLoading ? (
                  <>
                    <span className="spinner" /> Proxying Request...
                  </>
                ) : (
                  "Execute Scrape Route"
                )}
              </button>
            </form>

            {/* Playground Results */}
            {playgroundResult && (
              <div className="result-box">
                <div className="result-tabs">
                  {playgroundResult.content && (
                    <button
                      className={`tab-btn ${playgroundTab === "html" ? "active" : ""}`}
                      onClick={() => setPlaygroundTab("html")}
                    >
                      Response Content
                    </button>
                  )}
                  {playgroundResult.screenshot && (
                    <button
                      className={`tab-btn ${playgroundTab === "screenshot" ? "active" : ""}`}
                      onClick={() => setPlaygroundTab("screenshot")}
                    >
                      Screenshot
                    </button>
                  )}
                  <button
                    className={`tab-btn ${playgroundTab === "headers" ? "active" : ""}`}
                    onClick={() => setPlaygroundTab("headers")}
                  >
                    Details & Headers
                  </button>
                </div>

                {playgroundTab === "html" && (
                  <pre className="code-viewer">
                    {playgroundResult.error || playgroundResult.content || "Empty response"}
                  </pre>
                )}

                {playgroundTab === "screenshot" && playgroundResult.screenshot && (
                  <div className="screenshot-tab">
                    <img src={playgroundResult.screenshot} alt="Page Screenshot" />
                  </div>
                )}

                {playgroundTab === "headers" && (
                  <pre className="code-viewer">
                    {JSON.stringify(
                      {
                        status: playgroundResult.status,
                        headers: playgroundResult.headers,
                        cookies: playgroundResult.cookies,
                        error: playgroundResult.error,
                      },
                      null,
                      2
                    )}
                  </pre>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Real-time Logs & Live Traffic */}
        <section className="glass-panel" style={{ display: "flex", flexDirection: "column" }}>
          <h2 className="section-title">Live Proxy Traffic</h2>

          {logs.length === 0 ? (
            <div className="empty-state" style={{ flex: 1 }}>
              <p>Waiting for agent requests...</p>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                Requests routed through the API will appear here instantly.
              </p>
            </div>
          ) : (
            <div className="logs-container">
              {logs.map((log) => {
                const isSelected = selectedLogId === log.id;
                const dateStr = new Date(log.timestamp).toLocaleTimeString();

                return (
                  <div
                    className={`log-entry ${isSelected ? "active" : ""}`}
                    key={log.id}
                    onClick={() => setSelectedLogId(isSelected ? null : log.id)}
                  >
                    <div className="log-header">
                      <div className="log-meta">
                        <span className={`log-method ${log.method}`}>
                          {log.method}
                        </span>
                        {false && log.encrypted && (
                          <span style={{ fontSize: "0.95rem", color: "var(--accent-purple)", marginRight: 4 }} title="End-to-End Encrypted">
                            🔒
                          </span>
                        )}
                        {log.encrypted && <span className="log-flag" title="End-to-End Encrypted">E2EE</span>}
                        {log.binaryTransport && (
                          <span className="log-flag" title="Screenshot transported over binary WebSocket frames">BIN</span>
                        )}
                        <span className="log-url" style={{ color: log.encrypted ? "var(--accent-purple)" : "inherit" }} title={log.url}>
                          {log.url}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <span className={`log-status ${log.status}`}>
                          {log.status.toUpperCase()}
                          {log.statusCode ? ` (${log.statusCode})` : ""}
                        </span>
                        <span className="log-time">{dateStr}</span>
                      </div>
                    </div>

                    {isSelected && (
                      <div className="log-details" onClick={(e) => e.stopPropagation()}>
                        <div className="detail-row">
                          <span className="detail-label">Request ID</span>
                          <span className="detail-value">{log.id}</span>
                        </div>
                        <div className="detail-row">
                          <span className="detail-label">Browser Client ID</span>
                          <span className="detail-value">{log.clientId}</span>
                        </div>
                        {log.sessionKey && (
                          <div className="detail-row">
                            <span className="detail-label">Session Key</span>
                            <span className="detail-value" style={{ color: "var(--accent-cyan)" }}>{log.sessionKey}</span>
                          </div>
                        )}
                        {log.profileId && (
                          <div className="detail-row">
                            <span className="detail-label">Profile ID</span>
                            <span className="detail-value" style={{ color: "var(--accent-purple)" }}>{log.profileId}</span>
                          </div>
                        )}
                        <div className="detail-row">
                          <span className="detail-label">Action</span>
                          <span className="detail-value">{log.action}</span>
                        </div>
                        {log.attempt && (
                          <div className="detail-row">
                            <span className="detail-label">Attempt</span>
                            <span className="detail-value">{log.attempt}</span>
                          </div>
                        )}
                        {log.binaryTransport && (
                          <div className="detail-row">
                            <span className="detail-label">Transport</span>
                            <span className="detail-value">Binary screenshot frames</span>
                          </div>
                        )}
                        {log.latency && (
                          <div className="detail-row">
                            <span className="detail-label">Latency</span>
                            <span className="detail-value">{log.latency}ms</span>
                          </div>
                        )}
                        {log.error && (
                          <div className="detail-row" style={{ color: "var(--accent-red)" }}>
                            <span className="detail-label">Error</span>
                            <span className="detail-value">{log.error}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
