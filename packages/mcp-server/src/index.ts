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
    "wap_markdown",
    {
      title: "WAP Markdown",
      description:
        "Extract web page content as LLM-ready markdown through consent-based browser runners connected to Web Agent Proxy.",
      inputSchema: {
        url: z.string().url().describe("Target URL to extract as markdown"),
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
      const content = await activeClient.scrapeMarkdown(url);
      return {
        content: [{ type: "text" as const, text: content }],
      };
    }
  );

  server.registerTool(
    "wap_interact",
    {
      title: "WAP Interact",
      description:
        "Execute a multi-step browser interaction (goto, click, fill, press, wait) through Web Agent Proxy. " +
        "Returns the final page state or extracted content. Strongly recommended with a profileId for session continuity.",
      inputSchema: {
        steps: z.array(z.object({
          type: z.enum(["goto", "click", "fill", "press", "wait", "waitForURL"]),
          url: z.string().optional().describe("URL for goto step"),
          selector: z.string().optional().describe("CSS selector for click/fill/press/wait steps"),
          value: z.string().optional().describe("Value for fill step"),
          key: z.string().optional().describe("Key for press step"),
          ms: z.number().optional().describe("Milliseconds for wait step"),
          urlGlob: z.string().optional().describe("URL glob pattern for waitForURL step"),
        })).min(1).max(20).describe("Array of interaction steps"),
        profileId: z.string().optional().describe("Persistent profile ID for session continuity"),
        persistProfile: z.boolean().optional().describe("Save storage state after request"),
        result: z.object({
          type: z.enum(["scrape", "screenshot", "markdown", "none"]),
        }).optional().describe("Optional content extraction after all steps"),
      },
    },
    async ({ steps, profileId, persistProfile, result }) => {
      const interactResult = await client.interact({ steps, profileId, persistProfile, result });
      const text = [
        `Status: ${interactResult.status}`,
        `Final URL: ${interactResult.finalUrl}`,
        interactResult.error ? `Error: ${interactResult.error}` : null,
        interactResult.content ? `\n--- Content ---\n${interactResult.content}` : null,
      ].filter(Boolean).join("\n");

      return {
        content: [{ type: "text" as const, text }],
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
