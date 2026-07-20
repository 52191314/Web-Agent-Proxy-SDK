import assert from "node:assert/strict";
import test from "node:test";
import { StructuredTool } from "@langchain/core/tools";
import {
  WAPLangChainTool,
  WAPLangChainScreenshotTool,
  createWAPLangChainTools,
} from "../dist/langchain.js";

const originalFetch = globalThis.fetch;

test.after(() => {
  globalThis.fetch = originalFetch;
});

test("WAPLangChainTool extends StructuredTool and exposes schema", () => {
  const tool = new WAPLangChainTool({ bridgeUrl: "http://bridge.test" });
  assert.ok(tool instanceof StructuredTool);
  assert.equal(tool.name, "web_agent_proxy_scrape");
  assert.ok(tool.schema);
});

test("WAPLangChainTool._call scrapes through the SDK client", async () => {
  globalThis.fetch = async (input, init = {}) => {
    assert.equal(input, "http://bridge.test/api/request");
    const body = JSON.parse(init.body);
    assert.equal(body.url, "https://example.com/lc");
    assert.equal(body.action, "scrape");

    return {
      ok: true,
      statusText: "OK",
      json: async () => ({
        status: 200,
        headers: {},
        content: "<html>langchain</html>",
      }),
    };
  };

  const tool = new WAPLangChainTool({ bridgeUrl: "http://bridge.test" });
  const result = await tool.invoke({ url: "https://example.com/lc" });
  assert.equal(result, "<html>langchain</html>");
});

test("createWAPLangChainTools returns scrape and screenshot tools", () => {
  const tools = createWAPLangChainTools({ bridgeUrl: "http://bridge.test" });
  assert.equal(tools.length, 2);
  assert.ok(tools[0] instanceof WAPLangChainTool);
  assert.ok(tools[1] instanceof WAPLangChainScreenshotTool);
});

test("WAPLangChainScreenshotTool captures screenshots", async () => {
  globalThis.fetch = async (_input, init = {}) => {
    const body = JSON.parse(init.body);
    assert.equal(body.action, "screenshot");
    return {
      ok: true,
      statusText: "OK",
      json: async () => ({
        status: 200,
        headers: {},
        screenshot: "data:image/png;base64,abc",
      }),
    };
  };

  const tool = new WAPLangChainScreenshotTool({ bridgeUrl: "http://bridge.test" });
  const result = await tool.invoke({ url: "https://example.com/shot" });
  assert.equal(result, "data:image/png;base64,abc");
});
