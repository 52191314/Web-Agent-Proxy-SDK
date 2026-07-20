import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const mcpEntry = path.join(packageRoot, "../dist/index.js");

async function startMockBridge() {
  const server = createServer((req, res) => {
    if (req.url === "/api/browsers") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify([
          {
            id: "br-mock",
            metadata: { name: "Mock", platform: "test" },
            status: "idle",
          },
        ])
      );
      return;
    }

    if (req.url === "/api/request" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        const parsed = JSON.parse(body || "{}");
        const isMarkdown = parsed.action === "markdown";
        const isInteract = parsed.action === "interact";

        if (isInteract) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            status: 200,
            interactResult: {
              status: "ok",
              finalUrl: "https://example.com/dashboard",
              content: "# Dashboard\n\nInteraction completed.",
              format: "markdown",
            },
          }));
          return;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: 200,
            headers: { "content-type": isMarkdown ? "text/plain" : "text/html" },
            content: isMarkdown
              ? `# Mock Page\n\nScraped markdown from: ${parsed.url}`
              : `<html>scraped:${parsed.url}</html>`,
            format: isMarkdown ? "markdown" : undefined,
            screenshot:
              parsed.action === "screenshot"
                ? "data:image/png;base64,aGVsbG8="
                : undefined,
            cookies: [],
          })
        );
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function withMcpClient(bridgeUrl, fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpEntry],
    env: {
      ...process.env,
      WAP_BRIDGE_URL: bridgeUrl,
    },
  });

  const client = new Client({ name: "wap-mcp-test", version: "1.0.0" });
  await client.connect(transport);

  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

test("MCP tools/list exposes the five WAP tools", async () => {
  const bridge = await startMockBridge();
  try {
    await withMcpClient(bridge.baseUrl, async (client) => {
      const listed = await client.listTools();
      const names = listed.tools.map((tool) => tool.name).sort();
      assert.deepEqual(names, [
        "wap_interact",
        "wap_list_browsers",
        "wap_markdown",
        "wap_scrape",
        "wap_screenshot",
      ]);

      const scrape = listed.tools.find((tool) => tool.name === "wap_scrape");
      assert.ok(scrape?.inputSchema);
      assert.equal(scrape.inputSchema.type, "object");
      assert.ok(scrape.inputSchema.properties?.url);
    });
  } finally {
    await bridge.close();
  }
});

test("MCP tools/call wap_scrape returns page content", async () => {
  const bridge = await startMockBridge();
  try {
    await withMcpClient(bridge.baseUrl, async (client) => {
      const result = await client.callTool({
        name: "wap_scrape",
        arguments: { url: "https://example.com/mcp" },
      });

      assert.equal(result.isError ?? false, false);
      assert.equal(result.content[0].type, "text");
      assert.match(result.content[0].text, /scraped:https:\/\/example.com\/mcp/);
    });
  } finally {
    await bridge.close();
  }
});

test("MCP tools/call wap_list_browsers returns runner list", async () => {
  const bridge = await startMockBridge();
  try {
    await withMcpClient(bridge.baseUrl, async (client) => {
      const result = await client.callTool({
        name: "wap_list_browsers",
        arguments: {},
      });

      assert.equal(result.content[0].type, "text");
      const browsers = JSON.parse(result.content[0].text);
      assert.equal(browsers[0].id, "br-mock");
    });
  } finally {
    await bridge.close();
  }
});

test("MCP tools/call wap_markdown returns markdown content", async () => {
  const bridge = await startMockBridge();
  try {
    await withMcpClient(bridge.baseUrl, async (client) => {
      const result = await client.callTool({
        name: "wap_markdown",
        arguments: { url: "https://example.com/md-test" },
      });

      assert.equal(result.isError ?? false, false);
      assert.equal(result.content[0].type, "text");
      assert.match(result.content[0].text, /# Mock Page/);
      assert.match(result.content[0].text, /Scraped markdown/);
    });
  } finally {
    await bridge.close();
  }
});

test("MCP tools/call wap_interact returns interaction result", async () => {
  const bridge = await startMockBridge();
  try {
    await withMcpClient(bridge.baseUrl, async (client) => {
      const result = await client.callTool({
        name: "wap_interact",
        arguments: {
          steps: [
            { type: "goto", url: "https://example.com/login" },
            { type: "fill", selector: "#email", value: "user@test.com" },
            { type: "click", selector: "button[type=submit]" },
          ],
          profileId: "test-session",
          result: { type: "markdown" },
        },
      });

      assert.equal(result.isError ?? false, false);
      assert.equal(result.content[0].type, "text");
      assert.match(result.content[0].text, /Status: ok/);
      assert.match(result.content[0].text, /Dashboard/);
    });
  } finally {
    await bridge.close();
  }
});

test("MCP tools/call wap_screenshot returns image content", async () => {
  const bridge = await startMockBridge();
  try {
    await withMcpClient(bridge.baseUrl, async (client) => {
      const result = await client.callTool({
        name: "wap_screenshot",
        arguments: { url: "https://example.com/shot" },
      });

      assert.equal(result.content[0].type, "image");
      assert.equal(result.content[0].mimeType, "image/png");
      assert.equal(result.content[0].data, "aGVsbG8=");
    });
  } finally {
    await bridge.close();
  }
});
