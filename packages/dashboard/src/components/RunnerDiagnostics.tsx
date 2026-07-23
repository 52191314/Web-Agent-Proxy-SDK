import React from "react";

export interface BrowserRunner {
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

interface RunnerDiagnosticsProps {
  runners: BrowserRunner[];
}

export const RunnerDiagnostics: React.FC<RunnerDiagnosticsProps> = ({ runners }) => {
  return (
    <section className="glass-panel panel-clients">
      <h2 className="section-title">
        Runner Diagnostics
        <span className="badge-count">{runners.length} Connected</span>
      </h2>
      {runners.length === 0 ? (
        <div className="empty-state">
          <span className="status-indicator inactive" style={{ width: 12, height: 12 }} />
          <p style={{ fontWeight: 500, marginTop: 12 }}>No Active Playwright Runners</p>
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
            Connect a simulator runner using <code>npm run dev:simulator</code> to begin proxying requests.
          </p>
        </div>
      ) : (
        <div className="client-list">
          {runners.map((runner) => {
            const activeSessions = runner.health?.inflightRequests || 0;
            const healthState = runner.health?.state || "healthy";
            const isIdle = runner.status === "idle";

            return (
              <div className="client-item" key={runner.id}>
                <div className="client-info">
                  <div className="runner-header-line" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    <span className="client-name">{runner.metadata.name}</span>
                    <span className="client-tag browser-type">{runner.metadata.platform}</span>
                    {runner.capabilities?.encryptedPayloads && (
                      <span className="client-tag neutral" title="End-to-End Encryption Capable">
                        E2EE
                      </span>
                    )}
                    {runner.capabilities?.binaryScreenshots && (
                      <span className="client-tag neutral" title="Binary Frame Screenshots">
                        Binary Frame
                      </span>
                    )}
                    {runner.capabilities?.mobileViewport && (
                      <span className="client-tag neutral" title="Mobile Viewport Support">
                        Mobile
                      </span>
                    )}
                  </div>

                  <div className="runner-sub-details" style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 4 }}>
                    <span className="client-id" title="Runner Connection ID">
                      ID: {runner.id}
                    </span>
                    <span className="runner-sessions-badge" title="Active In-flight Sessions">
                      Sessions: {activeSessions}
                    </span>
                  </div>

                  {runner.health?.lastError && (
                    <span className="client-error" title={runner.health.lastError}>
                      Warning: {runner.health.lastError}
                    </span>
                  )}
                </div>

                <div className="client-health">
                  <span
                    className={`status-indicator ${isIdle ? "active" : "busy"}`}
                    title={isIdle ? "Idle - Ready for requests" : "Busy - Processing session"}
                  />
                  <span className={`status-badge-pill ${runner.status}`}>
                    {runner.status.toUpperCase()}
                  </span>
                  <span className={`health-pill ${healthState}`}>
                    {healthState.toUpperCase()}
                  </span>
                  <span className="client-latency">
                    {runner.health?.averageLatencyMs !== undefined
                      ? `${runner.health.averageLatencyMs}ms avg`
                      : "0ms"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
