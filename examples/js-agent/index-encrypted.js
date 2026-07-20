import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

// Initialize the proxy client with an encryptionKey
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
  encryptionKey: "my-secret-key",
});

async function run() {
  console.log("=== Web Agent Proxy JS SDK Encrypted Example (E2EE) ===");
  
  try {
    // 1. Fetch connected browsers
    console.log("[Agent] Fetching active browser clients from bridge...");
    const browsers = await proxy.getBrowsers();
    
    if (browsers.length === 0) {
      console.log("[Agent] ❌ Error: No browser clients registered. Start the simulator first!");
      return;
    }
    
    console.log(`[Agent] Found ${browsers.length} browser(s):`);
    browsers.forEach(b => console.log(`  - ID: ${b.id} | Name: ${b.metadata.name} | Status: ${b.status}`));

    // 2. Perform scraping request (E2EE)
    const targetUrl = "https://api.ipify.org?format=json";
    console.log(`\n[Agent] Routing encrypted scrape request to [${browsers[0].id}] for URL: ${targetUrl}`);
    
    const startTime = Date.now();
    const result = await proxy.request(targetUrl, {
      clientId: browsers[0].id,
      action: "scrape"
    });
    const latency = Date.now() - startTime;

    console.log(`[Agent] Success! Status: ${result.status} | Latency: ${latency}ms`);
    console.log("[Agent] Decrypted Response Body excerpt:");
    
    try {
      const parsed = JSON.parse(result.content);
      console.log(JSON.stringify(parsed, null, 2));
    } catch {
      console.log(result.content.substring(0, 300) + "...");
    }

  } catch (err) {
    console.error("[Agent] ❌ Error executing proxy request:", err.message);
  }
}

run();
