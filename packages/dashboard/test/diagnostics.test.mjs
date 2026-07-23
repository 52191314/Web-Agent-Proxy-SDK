import test from "node:test";
import assert from "node:assert/strict";

test("Dashboard Diagnostics & Metrics Unit Tests", async (t) => {
  await t.test("Calculates success rate and stats correctly", () => {
    const totalRequests = 10;
    const successfulRequests = 8;
    const failedRequests = 2;

    const successRate = Math.round((successfulRequests / totalRequests) * 100);
    const errorRate = 100 - successRate;

    assert.equal(successRate, 80);
    assert.equal(errorRate, 20);
  });

  await t.test("Formats bytes correctly", () => {
    const formatBytes = (bytes) => {
      if (bytes === 0) return "0 Bytes";
      const k = 1024;
      const sizes = ["Bytes", "KB", "MB", "GB"];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
    };

    assert.equal(formatBytes(0), "0 Bytes");
    assert.equal(formatBytes(1024), "1 KB");
    assert.equal(formatBytes(1048576), "1 MB");
  });

  await t.test("Maps error codes to actionable troubleshooting advice", () => {
    const getAdvice = (code) => {
      if (code === "NO_RUNNER_AVAILABLE") {
        return "No active Playwright runner is connected to the bridge server.";
      }
      if (code === "E2EE_DECRYPTION_FAILED") {
        return "Failed to decrypt response. Ensure the passphrase entered matches the runner's configured key.";
      }
      return "Check server logs.";
    };

    assert.ok(getAdvice("NO_RUNNER_AVAILABLE").includes("Playwright runner"));
    assert.ok(getAdvice("E2EE_DECRYPTION_FAILED").includes("passphrase"));
  });
});
