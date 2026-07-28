# Contributing

Thanks for helping improve Web Agent Proxy. This project is early, so small, focused pull requests are easiest to review.

## Setup

```bash
git clone https://github.com/52191314/Web-Agent-Proxy-SDK.git
cd Web-Agent-Proxy-SDK
npm install
npm run build
npm test
```

## Development

- Use Node.js 18 or newer.
- Keep package changes scoped to the relevant workspace.
- Prefer tests for routing, queueing, encryption, and SDK request contracts.
- Do not commit generated `dist/`, local `.env` files, or dependency folders.
- Follow the responsible-use scope in the README when adding examples or docs.

## Pull Requests

Before opening a PR:

1. Run `npm run build`.
2. Run `npm test`.
3. Update docs when behavior, commands, or public APIs change.
4. Explain the user-facing impact and any compatibility risks.

## Automated Codex PR Triage & Code Review

Pull requests opened against this repository are automatically triaged by our **Codex GitHub Action Workflow** (`.github/workflows/codex-review-and-changelog.yml`).

The automated workflow verifies:
- Workspace build and test integrity (`npm run build && npm test`).
- Documentation style compliance (no prohibited box-drawing diagrams).
- Package version alignment across all monorepo workspaces.

See [docs/codex-workflow.md](docs/codex-workflow.md) for full details on the maintainer workflow.

## Security and Abuse Reports

Please do not open public issues for sensitive security reports or misuse-enabling details. Use the repository security advisory flow when available, or contact the maintainer privately.
