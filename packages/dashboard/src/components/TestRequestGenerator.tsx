import React, { useState, useEffect, useRef } from "react";
import type { BrowserRunner } from "./RunnerDiagnostics";
import {
  deriveKey,
  encryptPayload,
  decryptPayload,
  generateSaltBase64,
  KDF_NAME,
  PBKDF2_ITERATIONS,
} from "../utils/crypto";

export interface DiagnosticError {
  code: string;
  message: string;
  troubleshootingAdvice: string;
}

interface TestRequestGeneratorProps {
  runners: BrowserRunner[];
  apiHost?: string;
  onLogGenerated?: (logEntry: any) => void;
}

const SAMPLE_URLS = [
  "https://example.com",
  "https://api.ipify.org?format=json",
  "https://news.ycombinator.com",
];

export const TestRequestGenerator: React.FC<TestRequestGeneratorProps> = ({
  runners,
  apiHost: customApiHost,
}) => {
  const [targetUrl, setTargetUrl] = useState("https://example.com");
  const [selectedRunnerId, setSelectedRunnerId] = useState("");
  const [requestMode, setRequestMode] = useState<"scrape" | "screenshot">("scrape");
  const [passphrase, setPassphrase] = useState("");
  const [profileId, setProfileId] = useState("default_user");
  const [persistProfile, setPersistProfile] = useState(true);

  // Execution states
  const [loading, setLoading] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [executionDurationMs, setExecutionDurationMs] = useState<number | null>(null);
  const [responseResult, setResponseResult] = useState<any>(null);
  const [diagnosticError, setDiagnosticError] = useState<DiagnosticError | null>(null);
  const [activeTab, setActiveTab] = useState<"json" | "preview" | "metadata">("json");

  const timerRef = useRef<number | null>(null);

  // Auto-select first runner if not set
  useEffect(() => {
    if (!selectedRunnerId && runners.length > 0) {
      setSelectedRunnerId(runners[0].id);
    }
  }, [runners, selectedRunnerId]);

  const getApiHost = () => {
    if (customApiHost) return customApiHost;
    const isDev = window.location.port !== "8080" && window.location.port !== "";
    return isDev ? `http://${window.location.hostname}:8080` : "";
  };

  const getTroubleshootingAdvice = (code: string, message: string): string => {
    const lower = message.toLowerCase();
    if (code === "NO_RUNNER_AVAILABLE" || lower.includes("no available browser") || lower.includes("runner offline")) {
      return "No active Playwright runner is connected to the bridge server. Start a simulator runner using command: 'npm run dev:simulator'.";
    }
    if (code === "E2EE_DECRYPTION_FAILED" || lower.includes("decrypt") || lower.includes("encryption")) {
      return "Failed to decrypt response. Ensure the passphrase entered matches the runner's configured AES-256 key.";
    }
    if (code === "REQUEST_TIMEOUT" || lower.includes("timeout")) {
      return "The proxy request exceeded the execution timeout limit. Verify that the target website is reachable and responsive.";
    }
    if (code === "NETWORK_DISCONNECTED" || lower.includes("failed to fetch") || lower.includes("networkerror")) {
      return "The Bridge server is unreachable. Verify the bridge server process is running on http://localhost:8080 ('npm run dev:server').";
    }
    return "Check bridge server logs and runner console for detailed diagnostic trace.";
  };

  const applyPreset = (preset: "scrape" | "screenshot" | "e2ee") => {
    setDiagnosticError(null);
    setResponseResult(null);

    switch (preset) {
      case "scrape":
        setRequestMode("scrape");
        setTargetUrl("https://example.com");
        setPassphrase("");
        setProfileId("default_user");
        setPersistProfile(true);
        break;
      case "screenshot":
        setRequestMode("screenshot");
        setTargetUrl("https://example.com");
        setPassphrase("");
        setProfileId("default_user");
        setPersistProfile(true);
        break;
      case "e2ee":
        setRequestMode("scrape");
        setTargetUrl("https://api.ipify.org?format=json");
        setPassphrase("demo-e2ee-secret");
        setProfileId("e2ee_secure_user");
        setPersistProfile(true);
        break;
    }
  };

  const handleExecute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUrl.trim()) return;

    setLoading(true);
    setResponseResult(null);
    setDiagnosticError(null);
    setExecutionDurationMs(null);
    setElapsedMs(0);

    const startTime = performance.now();

    // Start execution timer interval
    timerRef.current = window.setInterval(() => {
      setElapsedMs(Math.round(performance.now() - startTime));
    }, 50);

    const apiHost = getApiHost();

    try {
      let requestBody: any = {
        action: requestMode,
        ...(selectedRunnerId ? { clientId: selectedRunnerId } : {}),
        ...(profileId.trim()
          ? { profileId: profileId.trim(), persistProfile }
          : {}),
      };

      if (passphrase.trim()) {
        // E2EE Flow directly in dashboard
        const salt = generateSaltBase64();
        const key = await deriveKey(passphrase.trim(), salt, PBKDF2_ITERATIONS);
        const plaintextPayload = JSON.stringify({
          url: targetUrl.trim(),
          action: requestMode,
          method: "GET",
          profileId: profileId.trim() || undefined,
          persistProfile,
        });

        const encrypted = await encryptPayload(plaintextPayload, key);
        requestBody.url = "[Encrypted]";
        requestBody.encrypted = true;
        requestBody.kdf = KDF_NAME;
        requestBody.salt = salt;
        requestBody.iterations = PBKDF2_ITERATIONS;
        requestBody.iv = encrypted.iv;
        requestBody.tag = encrypted.tag;
        requestBody.data = encrypted.data;
      } else {
        requestBody.url = targetUrl.trim();
        requestBody.method = "GET";
      }

      const res = await fetch(`${apiHost}/api/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const totalDuration = Math.round(performance.now() - startTime);
      setExecutionDurationMs(totalDuration);

      if (!res.ok) {
        let errJson: any = {};
        try {
          errJson = await res.json();
        } catch {
          // empty
        }

        const code = errJson.code || `HTTP_${res.status}`;
        const message = errJson.error || errJson.message || `Request failed with status ${res.status}`;
        const advice = errJson.troubleshootingAdvice || getTroubleshootingAdvice(code, message);

        setDiagnosticError({
          code,
          message,
          troubleshootingAdvice: advice,
        });
        return;
      }

      const resData = await res.json();

      let finalResult = resData;
      if (resData.encrypted) {
        if (!passphrase.trim()) {
          setDiagnosticError({
            code: "E2EE_DECRYPTION_FAILED",
            message: "Received encrypted response from bridge server, but no decryption passphrase was provided.",
            troubleshootingAdvice: "Enter the AES-256 passphrase in the request generator to decrypt response content.",
          });
          return;
        }

        try {
          // The runner echoes back the salt it derived with, so decrypt with that.
          const key = await deriveKey(
            passphrase.trim(),
            resData.salt,
            resData.iterations ?? PBKDF2_ITERATIONS
          );
          const decryptedJson = await decryptPayload(
            resData.data,
            key,
            resData.iv,
            resData.tag
          );
          finalResult = JSON.parse(decryptedJson);
          finalResult._e2eeDecrypted = true;
        } catch (decryptErr: any) {
          setDiagnosticError({
            code: "E2EE_DECRYPTION_FAILED",
            message: `Decryption failed: ${decryptErr.message}`,
            troubleshootingAdvice: "Ensure the E2EE passphrase matches the runner's encryption passphrase.",
          });
          return;
        }
      }

      setResponseResult(finalResult);
      if (requestMode === "screenshot" || finalResult.screenshot) {
        setActiveTab("preview");
      } else {
        setActiveTab("json");
      }
    } catch (networkErr: any) {
      const totalDuration = Math.round(performance.now() - startTime);
      setExecutionDurationMs(totalDuration);
      setDiagnosticError({
        code: "NETWORK_DISCONNECTED",
        message: networkErr.message || "Failed to reach Bridge server",
        troubleshootingAdvice: getTroubleshootingAdvice("NETWORK_DISCONNECTED", networkErr.message || ""),
      });
    } finally {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setLoading(false);
    }
  };

  return (
    <section className="glass-panel panel-playground">
      <div className="playground-header">
        <h2 className="section-title">Interactive Test Request Generator</h2>
        <div className="preset-button-group">
          <span className="preset-label">Quick Presets:</span>
          <button
            type="button"
            className="preset-btn"
            onClick={() => applyPreset("scrape")}
          >
            ⚡ Quick Test Scrape
          </button>
          <button
            type="button"
            className="preset-btn"
            onClick={() => applyPreset("screenshot")}
          >
            📸 Quick Test Screenshot
          </button>
          <button
            type="button"
            className="preset-btn"
            onClick={() => applyPreset("e2ee")}
          >
            🔐 Quick E2EE Test
          </button>
        </div>
      </div>

      <form className="playground-form" onSubmit={handleExecute}>
        <div className="form-group">
          <div className="label-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <label htmlFor="gen-target-url">Target URL</label>
            <div className="sample-urls-group">
              <span className="field-hint" style={{ marginRight: 6 }}>Sample URLs:</span>
              {SAMPLE_URLS.map((url) => (
                <button
                  key={url}
                  type="button"
                  className="sample-url-pill"
                  onClick={() => setTargetUrl(url)}
                >
                  {url.replace("https://", "")}
                </button>
              ))}
            </div>
          </div>
          <input
            id="gen-target-url"
            type="url"
            required
            placeholder="https://example.com"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
          />
        </div>

        <div className="row-inputs">
          <div className="form-group">
            <label htmlFor="gen-mode-select">Request Mode</label>
            <select
              id="gen-mode-select"
              value={requestMode}
              onChange={(e) => setRequestMode(e.target.value as "scrape" | "screenshot")}
            >
              <option value="scrape">Scrape Page (Text / HTML)</option>
              <option value="screenshot">Take Screenshot (Rendered Image)</option>
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="gen-runner-select">Target Runner</label>
            <select
              id="gen-runner-select"
              value={selectedRunnerId}
              onChange={(e) => setSelectedRunnerId(e.target.value)}
            >
              <option value="">Auto-Select Available Runner</option>
              {runners.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.metadata.name} ({r.id.substring(0, 8)}) - {r.status.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="gen-passphrase-input">
              E2EE Passphrase <span className="field-hint">(AES-256-GCM)</span>
            </label>
            <input
              id="gen-passphrase-input"
              type="password"
              placeholder="Optional encryption key"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
          </div>
        </div>

        <div className="row-inputs">
          <div className="form-group">
            <label htmlFor="gen-profile-input">Profile ID</label>
            <input
              id="gen-profile-input"
              type="text"
              placeholder="e.g. default_user"
              value={profileId}
              onChange={(e) => setProfileId(e.target.value)}
            />
          </div>

          <div className="form-group" style={{ justifyContent: "center" }}>
            <label className="checkbox-label" htmlFor="gen-persist-profile" style={{ marginTop: 22 }}>
              <input
                id="gen-persist-profile"
                type="checkbox"
                checked={persistProfile}
                disabled={!profileId.trim()}
                onChange={(e) => setPersistProfile(e.target.checked)}
              />
              <span>
                Persist Profile Session
                <span className="field-hint">Retain cookies & state across runner restarts</span>
              </span>
            </label>
          </div>
        </div>

        <button
          type="submit"
          className="submit-btn"
          disabled={loading || (runners.length === 0 && !selectedRunnerId)}
        >
          {loading ? (
            <>
              <span className="spinner" /> Executing Request... ({elapsedMs}ms)
            </>
          ) : (
            `Execute ${requestMode === "scrape" ? "Scrape" : "Screenshot"} Route`
          )}
        </button>
      </form>

      {/* Execution Timer & Result Display */}
      {loading && (
        <div className="execution-timer-bar">
          <span className="timer-spinner" />
          <span>Executing {requestMode} request... ⏱️ {elapsedMs} ms elapsed</span>
        </div>
      )}

      {/* Error Diagnostic Card */}
      {diagnosticError && (
        <div className="error-diagnostic-card">
          <div className="error-diagnostic-header">
            <span className="error-badge">{diagnosticError.code}</span>
            <span className="error-title">Request Execution Failure</span>
          </div>
          <p className="error-message">{diagnosticError.message}</p>
          <div className="troubleshooting-box">
            <span className="troubleshooting-title">🛠️ Troubleshooting Advice:</span>
            <p className="troubleshooting-advice">{diagnosticError.troubleshootingAdvice}</p>
          </div>
          {executionDurationMs !== null && (
            <span className="execution-duration-tag">Failed after {executionDurationMs} ms</span>
          )}
        </div>
      )}

      {/* Formatted Response Viewer */}
      {responseResult && !diagnosticError && (
        <div className="result-box">
          <div className="result-header-bar">
            <div className="result-tabs">
              <button
                type="button"
                className={`tab-btn ${activeTab === "json" ? "active" : ""}`}
                onClick={() => setActiveTab("json")}
              >
                Formatted JSON
              </button>
              {(responseResult.screenshot || requestMode === "screenshot") && (
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "preview" ? "active" : ""}`}
                  onClick={() => setActiveTab("preview")}
                >
                  📸 Rendered Image Preview
                </button>
              )}
              <button
                type="button"
                className={`tab-btn ${activeTab === "metadata" ? "active" : ""}`}
                onClick={() => setActiveTab("metadata")}
              >
                Metadata & Headers
              </button>
            </div>

            {executionDurationMs !== null && (
              <span className="execution-duration-tag">⏱️ Execution Time: {executionDurationMs} ms</span>
            )}
          </div>

          {activeTab === "json" && (
            <pre className="code-viewer">
              {JSON.stringify(responseResult, null, 2)}
            </pre>
          )}

          {activeTab === "preview" && (
            <div className="screenshot-tab">
              {responseResult.screenshot ? (
                <div className="image-preview-container">
                  <img src={responseResult.screenshot} alt="Captured Web Page Screenshot" />
                  <span className="image-caption">Rendered Screenshot Preview ({responseResult.width || "Auto"}x{responseResult.height || "Auto"})</span>
                </div>
              ) : (
                <div className="empty-state">
                  <p>No screenshot data returned in response payload.</p>
                </div>
              )}
            </div>
          )}

          {activeTab === "metadata" && (
            <pre className="code-viewer">
              {JSON.stringify(
                {
                  status: responseResult.status || 200,
                  profileId: responseResult.profileId,
                  persistProfile: responseResult.persistProfile,
                  e2eeEncrypted: !!responseResult._e2eeDecrypted,
                  headers: responseResult.headers,
                  cookiesCount: responseResult.cookies?.length || 0,
                  executionDurationMs,
                },
                null,
                2
              )}
            </pre>
          )}
        </div>
      )}
    </section>
  );
};
