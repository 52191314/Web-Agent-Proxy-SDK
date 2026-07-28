# Codex Workflow Integration Guide

This document describes how automated CI workflows are integrated into the maintainer loop of the **Web Agent Proxy (WAP)** repository.

---

## Purpose

WAP uses GitHub Actions to automate:
- **Pull Request Build & Test Verification**: Ensuring monorepo integrity across all workspace packages on every PR.
- **Documentation Rule Enforcement**: Verifying that markdown files adhere to project conventions (no box-drawing diagrams, clean formatting).
- **Version Alignment Checks**: Confirming all JS and Python package versions are synchronized before release.

---

## GitHub Action Workflow (`.github/workflows/codex-review-and-changelog.yml`)

### Triggers

- `pull_request` (opened, synchronize, reopened)
- `workflow_dispatch` (manual execution)

### Workflow Steps

1. **Checkout & Environment Setup**: Clones repository, installs Node.js 22 LTS, and installs workspace dependencies (`npm ci`).
2. **Build & Test Verification**: Executes full monorepo build (`npm run build`) and test suite (`npm test`).
3. **Documentation Compliance Check**: Runs Python verification logic that scans all markdown files for prohibited box-drawing diagrams — both ASCII pipe-and-dash diagram patterns and Unicode box-drawing characters in the U+2500–U+257F range. (This description deliberately avoids quoting the characters literally, because the check scans every markdown file including this one.)
4. **Automated PR Comment**: Posts a summary comment on the pull request via GitHub API confirming build, test, and compliance status.

---

## Configuration & Repository Secrets

For automated publishing (separate workflow at `.github/workflows/publish-release.yml`):

1. Navigate to **Settings > Secrets and variables > Actions** in the GitHub repository.
2. Add repository secrets:
   - `NPM_TOKEN` — for publishing `@web-agent-proxy/sdk-js` to npm
   - `PYPI_TOKEN` — for publishing `web-agent-proxy` to PyPI

---

## Verification for Reviewers

Reviewers can independently verify the CI workflow by inspecting:
- Live GitHub Action runs in the **Actions** tab.
- Automated review comments posted by the workflow on open pull requests.
- The workflow definition in [codex-review-and-changelog.yml](file:///d:/02_Projects/Web%20Agent%20Proxy%20SDK/.github/workflows/codex-review-and-changelog.yml).
