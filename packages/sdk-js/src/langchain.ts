import { StructuredTool } from "@langchain/core/tools";
import { z } from "zod";
import { WebAgentProxyClient } from "./client.js";

export interface WAPLangChainToolOptions {
  bridgeUrl?: string;
  apiKey?: string;
  encryptionKey?: string;
}

const scrapeSchema = z.object({
  url: z.string().url().describe("Target URL to scrape via Web Agent Proxy"),
});

/**
 * LangChain StructuredTool that scrapes HTML through Web Agent Proxy browser runners.
 *
 * Requires peer dependency: `@langchain/core` (and `zod`, which it uses for schemas).
 *
 * @example
 * ```ts
 * import { WAPLangChainTool } from "@web-agent-proxy/sdk-js/langchain";
 * const tool = new WAPLangChainTool({ bridgeUrl: "http://localhost:8080" });
 * // Pass into a LangChain agent tools array
 * ```
 */
export class WAPLangChainTool extends StructuredTool {
  name = "web_agent_proxy_scrape";
  description =
    "Scrapes web page HTML through consent-based browser runners connected to Web Agent Proxy.";
  schema = scrapeSchema;

  private client: WebAgentProxyClient;

  constructor(options: WAPLangChainToolOptions = {}) {
    super();
    this.client = new WebAgentProxyClient(options);
  }

  protected async _call(input: z.infer<typeof scrapeSchema>): Promise<string> {
    return this.client.scrape(input.url);
  }
}

const screenshotSchema = z.object({
  url: z.string().url().describe("Target URL to capture as a PNG screenshot"),
});

/**
 * LangChain StructuredTool that captures full-page PNG screenshots via Web Agent Proxy.
 */
export class WAPLangChainScreenshotTool extends StructuredTool {
  name = "web_agent_proxy_screenshot";
  description =
    "Captures a full-page PNG screenshot (data URI) through consent-based browser runners connected to Web Agent Proxy.";
  schema = screenshotSchema;

  private client: WebAgentProxyClient;

  constructor(options: WAPLangChainToolOptions = {}) {
    super();
    this.client = new WebAgentProxyClient(options);
  }

  protected async _call(input: z.infer<typeof screenshotSchema>): Promise<string> {
    return this.client.captureScreenshot(input.url);
  }
}

/**
 * Factory that returns both scrape and screenshot LangChain tools.
 */
export function createWAPLangChainTools(options: WAPLangChainToolOptions = {}) {
  return [new WAPLangChainTool(options), new WAPLangChainScreenshotTool(options)];
}
