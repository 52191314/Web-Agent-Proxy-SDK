# Agent Guidelines for Web Agent Proxy (WAP)

This document provides guidelines, conventions, and operational instructions for AI agents working on the Web Agent Proxy SDK repository.

---

## 1. Project Overview & Architecture

Web Agent Proxy (WAP) is browser infrastructure that routes AI agent web requests through user-controlled, consent-based browser sessions.

- **SDK Clients** (`packages/sdk-js`, `packages/sdk-python`): Initiate scrape or screenshot requests over HTTP API.
- **Bridge Server** (`packages/bridge-server`): Express + WebSocket orchestration server that authenticates, queues, and load-balances requests across connected browser runners.
- **Browser Runner** (`packages/simulator`): Playwright-based browser client executing requests on target web pages.
- **Dashboard** (`packages/dashboard`): React + Vite web dashboard displaying live request logs, runner statuses, and statistics.

---

## 2. Repository Conventions & Formatting Rules

- **Text-Only Documentation**: Do **not** use ASCII box-drawing graphs or complex character diagrams in `.md` files or comments. Use clear Markdown headings, lists, and bold text.
- **TypeScript & Monorepo**: All JS/TS packages use `npm` workspaces. Always ensure `npm run build` succeeds across all packages without TypeScript or build errors.
- **End-to-End Encryption (E2EE)**: Maintain payload privacy. When E2EE is active, request parameters and response contents must remain encrypted with AES-256-GCM between the SDK and browser runner so the bridge server acts purely as a blind relay.
- **Responsible Automation**: Maintain consent-based automation models and respect legal, security, and site authorization boundaries.

---

## 3. Commands & Verification Workflow

Before completing any task, verify your changes with the following commands:

- **Build All Workspaces**:
  ```bash
  npm run build
  ```

- **Run Automated Test Suites**:
  ```bash
  npm test
  ```

- **Development Servers**:
  - Bridge Server: `npm run dev:server` (runs on `http://localhost:8080`)
  - Playwright Simulator: `npm run dev:simulator`
