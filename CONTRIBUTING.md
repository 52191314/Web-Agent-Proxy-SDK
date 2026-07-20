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

## Security and Abuse Reports

Please do not open public issues for sensitive security reports or misuse-enabling details. Use the repository security advisory flow when available, or contact the maintainer privately.
