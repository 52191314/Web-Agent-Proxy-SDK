import {
  WAPLangChainTool,
  WAPLangChainScreenshotTool,
  createWAPLangChainTools,
} from "@web-agent-proxy/sdk-js/langchain";

async function runLangChainExample() {
  console.log("=== Web Agent Proxy - LangChain Integration Example (TypeScript) ===");

  // Option 1: Instantiate individual tools
  const scrapeTool = new WAPLangChainTool({
    bridgeUrl: "http://localhost:8080",
  });

  const screenshotTool = new WAPLangChainScreenshotTool({
    bridgeUrl: "http://localhost:8080",
  });

  console.log("Executing scrape tool via LangChain adapter...");
  const html = await scrapeTool.invoke({ url: "https://example.com" });
  console.log("Success! Scraped HTML content length:", html.length);

  console.log("Executing screenshot tool via LangChain adapter...");
  const screenshotUri = await screenshotTool.invoke({ url: "https://example.com" });
  console.log("Success! Screenshot data URI length:", screenshotUri.length);

  // Option 2: Use factory helper to create array of tools for LangChain agent initialization
  const tools = createWAPLangChainTools({ bridgeUrl: "http://localhost:8080" });
  console.log(`Loaded ${tools.length} WAP tools for LangChain Agent registration.`);
}

runLangChainExample().catch((err) => {
  console.error("LangChain example failed:", err);
});
