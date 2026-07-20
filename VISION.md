# Web Agent Proxy (WAP) - Vision & Philosophy

Web Agent Proxy provides browser infrastructure for AI agents that need to interact with web pages through real, user-controlled browser sessions.

The project is designed around three principles:

- User control: browser runners are operated by the person or team authorizing the automation.
- Payload privacy: optional end-to-end encryption keeps sensitive request and response data opaque to the bridge.
- Operational clarity: routing, queueing, metrics, and runner health should be visible and testable.

## 1. Why We Build This

Many AI agent workflows need web pages that are not well served by plain HTTP clients. Pages may depend on JavaScript execution, cookies, browser storage, user sessions, or normal browser APIs. Server-side agents often lack that runtime context, so developers end up rebuilding browser behavior by hand.

WAP takes a different path: it routes supported requests through browser runners that the user operates and authorizes.

**Architecture Overview:**
- **AI Agent (Cloud or Local):** Sends scrape/screenshot requests over HTTP to the Bridge Server.
- **Bridge Server (Orchestration):** Forwards the command via WebSocket to an available Browser Runner.
- **Browser Runner (Playwright / Browser):** Executes the page request on the Target Web Page and returns the response.


This keeps the architecture simple while preserving a clean separation between agent code, routing infrastructure, and browser execution.

## 2. How We Build This

The system is a decoupled, real-time architecture built on WebSockets and npm workspaces.

1. The bridge server (`@web-agent-proxy/bridge-server`)
   - Exposes REST endpoints for AI agents.
   - Maintains WebSocket channels for browser runners and dashboards.
   - Matches incoming requests to available runners, handles timeouts, and reports status.

2. The SDKs (`@web-agent-proxy/sdk-js` and `web-agent-proxy`)
   - Provide ergonomic client APIs for JavaScript/TypeScript and Python.
   - Support optional API key authentication.
   - Support optional AES-256-GCM payload encryption.

3. The simulator (`@web-agent-proxy/simulator`)
   - Provides a local Playwright browser runner for development and testing.
   - Registers with the bridge server and executes approved requests in isolated browser contexts.

4. The dashboard (`packages/dashboard`)
   - Shows browser runner health, live request logs, request metrics, and a playground for manual checks.

## 3. Responsible Automation

The project should help developers build reliable agent workflows without encouraging misuse. WAP is intended for sites, accounts, and environments where the operator has authorization to automate access.

Out of scope:

- Evading access controls on third-party services.
- Automated CAPTCHA solving.
- Scraping or account automation that violates terms, law, or user consent.
- Security testing without permission.

In scope:

- Internal tools and owned sites.
- Authorized QA and monitoring workflows.
- Agent browsing in environments where the user has a valid session and permission.
- Compatibility diagnostics for browser-runner infrastructure.

## 4. Direction

```mermaid
timeline
    title Web Agent Proxy Roadmap
    v0.1 - Foundation : Monorepo setup : Bridge server : JS/Python SDKs : Playwright simulator
    v0.2 - Runner Integrations : Additional browser clients : Mobile runner exploration
    v0.3 - Security and Pooling : End-to-end payload encryption : Multi-device rotation pool : Request queueing
    v1.0 - Open Source Readiness : CI : Tests : Publishing : Contributor workflow
    v1.1 - Efficient Media Transport : Binary screenshot frames : Runner context profiles
    v1.2 - Operational Resilience : Runner health circuits : Failover retries : Health dashboard
```

Future milestones:

1. Additional browser-runner integrations
   - Explore packaged desktop, mobile, and extension runners that register with the same health-aware WebSocket protocol.

2. Security and payload privacy
   - Continue improving E2EE coverage, key handling, and operational guidance.

3. Distributed runner pools
   - Continue improving coordination for multiple approved browser runners with clear status, queueing, failover, and auditability.

4. Ecosystem adapters
   - Add integrations for common agent frameworks and tool calling runtimes.
