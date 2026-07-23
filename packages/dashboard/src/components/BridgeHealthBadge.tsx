import React from "react";

export type ConnectionState = "connected" | "reconnecting" | "offline";

interface BridgeHealthBadgeProps {
  status: ConnectionState;
  latencyMs?: number;
  serverUrl?: string;
  lastPingTime?: number;
}

export const BridgeHealthBadge: React.FC<BridgeHealthBadgeProps> = ({
  status,
  latencyMs,
  serverUrl = "ws://localhost:8080/ws",
  lastPingTime,
}) => {
  const getStatusText = () => {
    switch (status) {
      case "connected":
        return "Healthy / Connected";
      case "reconnecting":
        return "Reconnecting...";
      case "offline":
      default:
        return "Bridge Server Offline";
    }
  };

  const getStatusClass = () => {
    switch (status) {
      case "connected":
        return "active";
      case "reconnecting":
        return "warning";
      case "offline":
      default:
        return "inactive";
    }
  };

  return (
    <div className="connection-badge-container" title={`Server: ${serverUrl}`}>
      <div className={`connection-badge ${status}`}>
        <span className={`status-indicator ${getStatusClass()}`} />
        <span className="connection-status-text">{getStatusText()}</span>
        {status === "connected" && latencyMs !== undefined && (
          <span className="connection-latency-badge" title="WebSocket Ping Latency">
            {latencyMs}ms
          </span>
        )}
      </div>
      {status === "connected" && lastPingTime && (
        <span className="connection-meta-sub">
          {serverUrl}
        </span>
      )}
    </div>
  );
};
