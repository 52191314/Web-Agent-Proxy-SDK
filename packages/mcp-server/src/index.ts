#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";
import { z } from "zod";

const bridgeUrl = process.env.WAP_BRIDGE_URL || "http://localhost:8080";
const apiKey = process.env.WAP_API_KEY;
const defaultEncryptionKey = process.env.WAP_ENCRYPTION_KEY;

const defaultClient = new WebAgentProxyClient({
  bridgeUrl,
  apiKey,
  encryptionKey: defaultEncryptionKey,
});

export function createMcpServer(client: WebAgentProxyClient = defaultClient): McpServer {
  const server = new McpServer({
    name: "web-agent-proxy-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "wap_scrape",
    {
      title: "WAP Scrape",
      description:
        "Scrape web page HTML through consent-based browser runners connected to Web Agent Proxy.",
      inputSchema: {
        url: z.string().url().describe("Target URL to scrape"),
        encryptionKey: z
          .string()
          .optional()
          .describe("Optional AES-256-GCM encryption key for E2EE (overrides WAP_ENCRYPTION_KEY)"),
      },
    },
    async ({ url, encryptionKey }) => {
      const activeClient = encryptionKey
        ? new WebAgentProxyClient({ bridgeUrl, apiKey, encryptionKey })
        : client;
      const content = await activeClient.scrape(url);
      return {
        content: [{ type: "text" as const, text: content }],
      };
    }
  );

  server.registerTool(
    "wap_screenshot",
    {
      title: "WAP Screenshot",
      description: "Capture a full-page PNG screenshot of a web page through Web Agent Proxy.",
      inputSchema: {
        url: z.string().url().describe("Target URL to capture screenshot"),
      },
    },
    async ({ url }) => {
      const dataUri = await client.captureScreenshot(url);
      const base64Data = dataUri.replace(/^data:image\/png;base64,/, "");
      return {
        content: [
          {
            type: "image" as const,
            data: base64Data,
            mimeType: "image/png",
          },
        ],
      };
    }
  );

  server.registerTool(
    "wap_list_browsers",
    {
      title: "WAP List Browsers",
      description: "Retrieve a list of active browser runners connected to the Web Agent Proxy bridge.",
      inputSchema: {},
    },
    async () => {
      const browsers = await client.getBrowsers();
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(browsers, null, 2),
          },
        ],
      };
    }
  );

  return server;
}

async function main() {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("index.js") ||
    process.argv[1].endsWith("index.ts") ||
    process.argv[1].includes("mcp-server"));

if (isDirectRun) {
  main().catch((error) => {
    console.error("[MCP] Fatal error:", error);
    process.exit(1);
  });
}
