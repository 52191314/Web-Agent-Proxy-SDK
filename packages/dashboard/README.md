# @web-agent-proxy/dashboard

React 19 + Vite real-time monitoring web dashboard and interactive testing playground for **Web Agent Proxy (WAP)**.

---

## Overview

The Dashboard provides visual telemetry, live runner health diagnostics, request traffic logs, and an interactive Test Request Generator playground for operators and developers managing Web Agent Proxy infrastructure.

When running WAP, the dashboard is served directly by the Bridge Server at **`http://localhost:8080`**.

---

## Key Diagnostic Suite Features

- **Bridge Health Badge & System Metrics**: Real-time status indicator displaying operational health, API responsiveness, active runner counts, queue depth, and processed request totals from `GET /api/health`.
- **Live Request Traffic Stream**: Real-time log table showing incoming request status codes, execution latency (ms), HTTP methods, action types (`scrape`, `screenshot`, `markdown`, `interact`), E2EE status badges, and payload byte size metrics.
- **Runner Diagnostic Pills & Health Management**: Detailed status pills for all registered browser runners, showing active state (`idle` / `busy`), platform metadata, capabilities (`binaryScreenshots`, `mobileViewport`), consecutive failure counters, and circuit breaker trip timers.
- **Interactive Test Request Generator (Playground)**: Visual playground allowing developers to test web actions directly from the browser:
  - Supports HTML scraping, full-page screenshot capture, markdown extraction, and multi-step interactions.
  - Custom headers & cookies editor.
  - End-to-End Encryption (E2EE) toggle with live client-side Web Crypto AES-256-GCM key derivation, encryption, and decryption.
  - Persistent profile ID configuration with disk storage state saving toggle (`persistProfile`).
  - Live screenshot preview and raw HTML inspect modal.

---

## Technical Stack

- **Framework**: React 19 + TypeScript
- **Build Tool**: Vite
- **Styling**: Modern CSS with CSS Variables and Responsive Layouts
- **Cryptography**: Web Crypto API (`crypto.subtle`) for client-side AES-256-GCM E2EE playground testing

---

## Development Setup & Dev Server Commands

### 1. Standalone Vite Development Mode

To run the Vite dev server with Hot Module Replacement (HMR):

```bash
npm run dev --workspace=dashboard
```

The Vite dev server starts at `http://localhost:5173` and automatically proxies API requests to the local Bridge Server on port `8080`.

### 2. Production Build

Build static dashboard assets to `packages/dashboard/dist/`:

```bash
npm run build --workspace=dashboard
```

When built, the Bridge Server automatically serves these static assets on `http://localhost:8080`.

---

## License

MIT License. See repository root for details.
