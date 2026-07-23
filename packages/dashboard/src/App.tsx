import { useState, useEffect, useRef } from "react";
import "./App.css";
import { BridgeHealthBadge, type ConnectionState } from "./components/BridgeHealthBadge";
import { RunnerDiagnostics, type BrowserRunner } from "./components/RunnerDiagnostics";
import { SystemMetrics, type SystemStats } from "./components/SystemMetrics";
import { TestRequestGenerator } from "./components/TestRequestGenerator";

interface RequestLog {
  id: string;
  clientId: string;
  sessionKey?: string;
  profileId?: string;
  url: string;
  method: string;
  action: string;
  status: "pending" | "success" | "failed" | "awaiting_human";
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
  const [connectionStatus, setConnectionStatus] = useState<ConnectionState>("offline");
  const [latencyMs, setLatencyMs] = useState<number | undefined>(undefined);
  const [serverUrl, setServerUrl] = useState<string>("ws://localhost:8080/ws");
  const [lastPingTime, setLastPingTime] = useState<number | undefined>(undefined);

  const [browsers, setBrowsers] = useState<BrowserRunner[]>([]);
  const [stats, setStats] = useState<SystemStats>({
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
  const [requestRatePerMin, setRequestRatePerMin] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const pingStartRef = useRef<number>(0);
  const logTimestampsRef = useRef<number[]>([]);

  useEffect(() => {
    let reconnectTimer: number | undefined;
    let pingInterval: number | undefined;
    let shouldReconnect = true;

    const connect = () => {
      const isDev = window.location.port !== "8080" && window.location.port !== "";
      const wsHost = isDev ? `${window.location.hostname}:8080` : window.location.host;
      const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${wsProtocol}//${wsHost}/ws`;
      setServerUrl(wsUrl);

      console.log("[Dashboard] Connecting to WS:", wsUrl);
      setConnectionStatus("reconnecting");

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnectionStatus("connected");
        ws.send(JSON.stringify({ type: "REGISTER", role: "DASHBOARD" }));

        // Measure initial ping latency
        pingStartRef.current = performance.now();
        ws.send(JSON.stringify({ type: "PING" }));
      };

      ws.onmessage = (event) => {
        const now = Date.now();
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === "PONG") {
            if (pingStartRef.current > 0) {
              const roundTrip = Math.round(performance.now() - pingStartRef.current);
              setLatencyMs(roundTrip);
              pingStartRef.current = 0;
            }
            setLastPingTime(now);
          } else if (msg.type === "SYSTEM_STATUS") {
            setBrowsers(msg.payload.browsers || []);
            setStats((current) => ({ ...current, ...(msg.payload.stats || {}) }));
            setQueueDepth(msg.payload.queuedRequestsCount || 0);
            setRotationPolicy(msg.payload.rotationPolicy || "round-robin");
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

            // Track request rate in 1-minute rolling window
            logTimestampsRef.current.push(now);
            const cutoff = now - 60000;
            logTimestampsRef.current = logTimestampsRef.current.filter((ts) => ts >= cutoff);
            setRequestRatePerMin(logTimestampsRef.current.length);
          }
        } catch (err) {
          console.error("[Dashboard] Error handling socket message:", err);
        }
      };

      ws.onclose = () => {
        setConnectionStatus(shouldReconnect ? "reconnecting" : "offline");
        setLatencyMs(undefined);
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
          pingStartRef.current = performance.now();
          ws.send(JSON.stringify({ type: "PING" }));
        }
      }, 15000);
    };

    connect();

    return () => {
      shouldReconnect = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingInterval) window.clearInterval(pingInterval);
      wsRef.current?.close();
    };
  }, []);

  const healthyRunnersCount = browsers.filter((b) => b.health?.state !== "unhealthy").length;
  const unavailableRunnersCount = browsers.length - healthyRunnersCount;

  return (
    <div className="dashboard-container">
      {/* Header with Bridge Health Badge */}
      <header className="dashboard-header">
        <div className="brand-section">
          <h1>
            WAP <span style={{ color: "var(--text-muted)", fontWeight: 300 }}>//</span> Web Agent Proxy
          </h1>
          <p>Orchestrate authorized browser sessions for agent workflows</p>
        </div>

        <BridgeHealthBadge
          status={connectionStatus}
          latencyMs={latencyMs}
          serverUrl={serverUrl}
          lastPingTime={lastPingTime}
        />
      </header>

      {/* System Metrics Strip */}
      <SystemMetrics
        stats={stats}
        queueDepth={queueDepth}
        activeRunnersCount={healthyRunnersCount}
        unavailableRunnersCount={unavailableRunnersCount}
        rotationPolicy={rotationPolicy}
        requestRatePerMin={requestRatePerMin}
      />

      {/* Main Grid: Runner Diagnostics + Live Proxy Traffic */}
      <div className="dashboard-grid">
        <div className="dashboard-top-row">
          {/* Runner Diagnostics Component */}
          <RunnerDiagnostics runners={browsers} />

          {/* Live Proxy Traffic Panel */}
          <section className="glass-panel panel-traffic">
            <h2 className="section-title">Live Proxy Traffic</h2>

            {logs.length === 0 ? (
              <div className="empty-state traffic-empty">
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
                          {log.encrypted && <span className="log-flag" title="End-to-End Encrypted">E2EE</span>}
                          {log.binaryTransport && (
                            <span className="log-flag" title="Screenshot transported over binary WebSocket frames">BIN</span>
                          )}
                          <span className={`log-url${log.encrypted ? " encrypted" : ""}`} title={log.url}>
                            {log.url}
                          </span>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <span className={`log-status ${log.status}`}>
                            {log.status === "awaiting_human" ? "AWAITING HUMAN" : log.status.toUpperCase()}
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
                              <span className="detail-value accent">{log.sessionKey}</span>
                            </div>
                          )}
                          {log.profileId && (
                            <div className="detail-row">
                              <span className="detail-label">Profile ID</span>
                              <span className="detail-value accent">{log.profileId}</span>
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
                            <div className="detail-row error-row">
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

        {/* Interactive Test Request Generator */}
        <TestRequestGenerator runners={browsers} />
      </div>
    </div>
  );
}
