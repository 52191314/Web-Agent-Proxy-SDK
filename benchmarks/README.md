# Web Agent Proxy — Reproducible Benchmark Suite

This directory contains a reproducible performance benchmark suite for **Web Agent Proxy (WAP)**.

It measures latency, request success rates, and End-to-End Encryption (AES-256-GCM E2EE) overhead against standard targets.

---

## Benchmark Scenarios

1. **Direct HTTP Baseline (Fetch)**: Plain HTTP `fetch` directly from node process to the target URL.
2. **WAP Plain Scrape**: Routing HTML scraping requests through Bridge Server and Playwright Chromium Browser Runner.
3. **WAP AES-256-GCM Encrypted Scrape**: Routing encrypted zero-knowledge request and response payloads over Bridge Server relay.
4. **WAP Scrape Markdown**: Extracting clean semantic markdown content via Playwright DOM parsing.
5. **WAP Full-Page PNG Screenshot**: Capturing full-page screenshots streamed over WebSocket.

---

## Running Benchmarks

### Step 1: Start WAP Stack

```bash
npm run start:all
```

### Step 2: Run Benchmark Suite

In a separate terminal:

```bash
npm run benchmark
```

### Optional Environment Variables

- `BRIDGE_URL`: Bridge Server URL (default: `http://localhost:8080`)
- `BENCHMARK_TARGET`: Target web page (default: `https://example.com`)
- `BENCHMARK_ITERATIONS`: Iterations per scenario (default: `5`)
- `BENCHMARK_E2EE_KEY`: E2EE passphrase for encrypted benchmark (default: built-in test key)

### Examples

**Linux / macOS:**

```bash
BENCHMARK_ITERATIONS=10 BENCHMARK_TARGET="https://example.org" npm run benchmark
```

**Windows (PowerShell):**

```powershell
$env:BENCHMARK_ITERATIONS=10; $env:BENCHMARK_TARGET="https://example.org"; npm run benchmark
```

**Windows (Command Prompt):**

```cmd
set BENCHMARK_ITERATIONS=10 && set BENCHMARK_TARGET=https://example.org && npm run benchmark
```

---

## Output Artifacts

Running the benchmark script automatically updates `benchmarks/results.json` containing:
- Environment & target parameters
- ISO 8601 execution timestamp
- Per-scenario success rate % and latency metrics (mean, p95, min, max, stdDev)
