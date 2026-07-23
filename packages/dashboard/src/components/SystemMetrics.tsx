import React from "react";

export interface SystemStats {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  failoverRetries: number;
  circuitBreakerTrips: number;
  bytesTransferred: number;
}

interface SystemMetricsProps {
  stats: SystemStats;
  queueDepth: number;
  activeRunnersCount: number;
  unavailableRunnersCount: number;
  rotationPolicy: string;
  requestRatePerMin?: number;
}

export const SystemMetrics: React.FC<SystemMetricsProps> = ({
  stats,
  queueDepth,
  activeRunnersCount,
  unavailableRunnersCount,
  rotationPolicy,
  requestRatePerMin = 0,
}) => {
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

  const errorRate = 100 - successRate;

  const formattedRotation = rotationPolicy.replace(/-/g, " ");

  return (
    <section className="stats-strip" aria-label="System Metrics Summary">
      <div className="glass-panel stat-card azure-theme">
        <span className="stat-label">Total Requests</span>
        <span className="stat-value">{stats.totalRequests}</span>
        <span className="stat-footnote">
          {requestRatePerMin > 0 ? `${requestRatePerMin} req/min` : "Live traffic"}
        </span>
      </div>

      <div className="glass-panel stat-card">
        <span className="stat-label">Success Rate</span>
        <span className={`stat-value ${successRate >= 80 ? "stat-value-solid" : "stat-value-muted"}`}>
          {successRate}%
        </span>
        <span className="stat-footnote" style={{ color: stats.failedRequests > 0 ? "var(--error-color, #ff6b6b)" : "var(--text-muted)" }}>
          {stats.successfulRequests} ok / {stats.failedRequests} err ({errorRate}%)
        </span>
      </div>

      <div className="glass-panel stat-card azure-theme">
        <span className="stat-label">Active Runners</span>
        <span className="stat-value">{activeRunnersCount}</span>
        <span className="stat-footnote">{unavailableRunnersCount} unavailable</span>
      </div>

      <div className="glass-panel stat-card">
        <span className="stat-label">Queue Depth</span>
        <span className="stat-value">{queueDepth}</span>
        <span className="stat-footnote">{formattedRotation} policy</span>
      </div>

      <div className="glass-panel stat-card">
        <span className="stat-label">Failover & Circuits</span>
        <span className="stat-value">{stats.failoverRetries}</span>
        <span className="stat-footnote">{stats.circuitBreakerTrips} circuit trips</span>
      </div>

      <div className="glass-panel stat-card">
        <span className="stat-label">Bandwidth Routed</span>
        <span className="stat-value">{formatBytes(stats.bytesTransferred)}</span>
        <span className="stat-footnote">AES-256 protected</span>
      </div>
    </section>
  );
};
