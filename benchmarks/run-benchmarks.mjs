import fs from "fs";
import path from "path";
import { performance } from "perf_hooks";
import { WebAgentProxyClient } from "../packages/sdk-js/dist/client.js";

const BRIDGE_URL = process.env.BRIDGE_URL || "http://localhost:8080";
const ITERATIONS = parseInt(process.env.BENCHMARK_ITERATIONS || "5", 10);
const TARGET_URL = process.env.BENCHMARK_TARGET || "https://example.com";
const E2EE_KEY = process.env.BENCHMARK_E2EE_KEY || "benchmark-secret-passphrase-2026";

if (isNaN(ITERATIONS) || ITERATIONS <= 0) {
  console.error(`[ERROR] Invalid BENCHMARK_ITERATIONS value: "${process.env.BENCHMARK_ITERATIONS}". Must be a positive integer.`);
  process.exit(1);
}

function computeStats(latencies) {
  if (latencies.length === 0) {
    return { min: 0, max: 0, mean: 0, p95: 0, stdDev: 0 };
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;

  const p95Index = Math.min(Math.floor(sorted.length * 0.95), sorted.length - 1);
  const p95 = sorted[p95Index];

  const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / sorted.length;
  const stdDev = Math.sqrt(variance);

  return {
    min: Number(min.toFixed(2)),
    max: Number(max.toFixed(2)),
    mean: Number(mean.toFixed(2)),
    p95: Number(p95.toFixed(2)),
    stdDev: Number(stdDev.toFixed(2)),
  };
}

async function runBenchmarkScenario(name, scenarioFn, iterations) {
  console.log(`\nRunning Benchmark: [${name}] (${iterations} iterations)...`);
  const latencies = [];
  let successCount = 0;
  let failCount = 0;
  let lastError = null;

  for (let i = 1; i <= iterations; i++) {
    const start = performance.now();
    try {
      await scenarioFn();
      const duration = performance.now() - start;
      latencies.push(duration);
      successCount++;
      process.stdout.write(`  Iteration ${i}/${iterations}: ${duration.toFixed(2)}ms (OK)\n`);
    } catch (err) {
      const duration = performance.now() - start;
      failCount++;
      lastError = err.message;
      process.stdout.write(`  Iteration ${i}/${iterations}: ${duration.toFixed(2)}ms (FAILED: ${err.message})\n`);
    }
  }

  const stats = computeStats(latencies);
  return {
    name,
    iterations,
    successCount,
    failCount,
    successRatePct: Number(((successCount / iterations) * 100).toFixed(1)),
    stats,
    lastError,
  };
}

async function main() {
  console.log("=================================================");
  console.log("   Web Agent Proxy (WAP) Performance Benchmark   ");
  console.log("=================================================");
  console.log(`Bridge URL:          ${BRIDGE_URL}`);
  console.log(`Target URL:          ${TARGET_URL}`);
  console.log(`Iterations per run:  ${ITERATIONS}`);
  console.log(`Timestamp:           ${new Date().toISOString()}`);
  console.log("-------------------------------------------------");

  // Check if Bridge Server is reachable
  const plainClient = new WebAgentProxyClient({ bridgeUrl: BRIDGE_URL });
  const e2eeClient = new WebAgentProxyClient({ bridgeUrl: BRIDGE_URL, encryptionKey: E2EE_KEY });

  try {
    const healthRes = await fetch(`${BRIDGE_URL}/api/health`);
    if (!healthRes.ok) {
      throw new Error(`HTTP ${healthRes.status}`);
    }
  } catch (err) {
    console.error(`\n[ERROR] Bridge server is unreachable at ${BRIDGE_URL}.`);
    console.error("Please launch the development stack before running benchmarks:");
    console.error("  npm run start:all\n");
    process.exit(1);
  }

  const results = [];

  // Scenario 1: Direct HTTP Baseline (Fetch)
  results.push(
    await runBenchmarkScenario(
      "Direct HTTP Baseline (Fetch)",
      async () => {
        const res = await fetch(TARGET_URL);
        await res.text();
      },
      ITERATIONS
    )
  );

  // Scenario 2: WAP Plain Scrape
  results.push(
    await runBenchmarkScenario(
      "WAP Plain Scrape",
      async () => {
        await plainClient.scrape(TARGET_URL);
      },
      ITERATIONS
    )
  );

  // Scenario 3: WAP AES-256-GCM E2EE Scrape
  results.push(
    await runBenchmarkScenario(
      "WAP AES-256-GCM Encrypted Scrape",
      async () => {
        await e2eeClient.scrape(TARGET_URL);
      },
      ITERATIONS
    )
  );

  // Scenario 4: WAP Scrape Markdown
  results.push(
    await runBenchmarkScenario(
      "WAP Scrape Markdown",
      async () => {
        await plainClient.scrapeMarkdown(TARGET_URL);
      },
      ITERATIONS
    )
  );

  // Scenario 5: WAP Full-Page Screenshot
  results.push(
    await runBenchmarkScenario(
      "WAP Full-Page PNG Screenshot",
      async () => {
        await plainClient.captureScreenshot(TARGET_URL);
      },
      ITERATIONS
    )
  );

  // Summary Output
  console.log("\n==========================================================================================");
  console.log("                                 BENCHMARK SUMMARY REPORT                                 ");
  console.log("==========================================================================================");
  console.log("| Scenario                           | Success | Mean (ms) | P95 (ms) | Min (ms) | Max (ms) |");
  console.log("|------------------------------------|---------|-----------|----------|----------|----------|");

  for (const r of results) {
    const namePad = r.name.padEnd(34, " ");
    const successStr = `${r.successRatePct}%`.padStart(7, " ");
    const meanStr = `${r.stats.mean}`.padStart(9, " ");
    const p95Str = `${r.stats.p95}`.padStart(8, " ");
    const minStr = `${r.stats.min}`.padStart(8, " ");
    const maxStr = `${r.stats.max}`.padStart(8, " ");
    console.log(`| ${namePad} | ${successStr} | ${meanStr} | ${p95Str} | ${minStr} | ${maxStr} |`);
  }
  console.log("==========================================================================================");

  // Calculate E2EE Overhead
  const plainRes = results.find((r) => r.name === "WAP Plain Scrape");
  const e2eeRes = results.find((r) => r.name === "WAP AES-256-GCM Encrypted Scrape");
  if (plainRes && e2eeRes && plainRes.stats.mean > 0) {
    const diff = e2eeRes.stats.mean - plainRes.stats.mean;
    const pctOverhead = ((diff / plainRes.stats.mean) * 100).toFixed(2);
    console.log(`\nE2EE Encryption Overhead: +${diff.toFixed(2)}ms (+${pctOverhead}% vs Plain Scrape)`);
  }

  // Save report JSON
  const outputFilePath = path.join(process.cwd(), "benchmarks", "results.json");
  const reportPayload = {
    timestamp: new Date().toISOString(),
    bridgeUrl: BRIDGE_URL,
    targetUrl: TARGET_URL,
    iterations: ITERATIONS,
    scenarios: results,
  };

  fs.mkdirSync(path.dirname(outputFilePath), { recursive: true });
  fs.writeFileSync(outputFilePath, JSON.stringify(reportPayload, null, 2), "utf-8");
  console.log(`\n[SUCCESS] Benchmark results saved to ${outputFilePath}\n`);
}

main().catch((err) => {
  console.error("Benchmark suite failed:", err);
  process.exit(1);
});
