# Web Agent Proxy — LangChain Integration Example

This example demonstrates how to integrate **Web Agent Proxy (WAP)** tools into **LangChain** agents using both TypeScript/JavaScript and Python.

## Prerequisites

1. Running Bridge Server on `http://localhost:8080` and an active Browser Runner:
   ```bash
   npm run start:all
   ```

## Running the TypeScript Example

```bash
# Build monorepo packages first
npm run build

# Peer dependencies (@langchain/core and zod) are included in sdk-js devDependencies
npx tsx examples/langchain/index.ts
```

## Running the Python Example

```bash
# Install SDK with LangChain extra (from PyPI)
pip install web-agent-proxy[langchain]

# Or install from local repository (editable mode)
pip install -e ./packages/sdk-python[langchain]

# Run script
python examples/langchain/index.py
```

## Features Demonstrated

- Direct usage of `WAPLangChainTool` / `WAPWebScraperTool` and `WAPLangChainScreenshotTool` / `WAPScreenshotTool`.
- Using helper functions (`createWAPLangChainTools` / `get_wap_langchain_tools`) to produce tool arrays ready for LangChain agent binding.
- Tools are invoked with `.invoke({"url": "..."})` (the recommended LangChain structured tool API).
