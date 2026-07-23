import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

async function main() {
  console.log("=== Reading https://info.devpost.com/legal/terms-of-service via Web Agent Proxy (WAP) ===");

  const maxRetries = 10;
  let browsers = [];
  for (let i = 0; i < maxRetries; i++) {
    try {
      browsers = await proxy.getBrowsers();
      if (browsers.length > 0) break;
    } catch (e) {}
    console.log(`[WAP Agent] Waiting for browser client... (${i + 1}/${maxRetries})`);
    await new Promise((r) => setTimeout(r, 1500));
  }

  if (browsers.length === 0) {
    console.error("[WAP Agent] ❌ Error: No browser runner available.");
    process.exit(1);
  }

  const targetUrl = "https://info.devpost.com/legal/terms-of-service";
  console.log(`[WAP Agent] Dispatching request through WAP proxy to: ${targetUrl}`);
  const startTime = Date.now();
  const result = await proxy.request(targetUrl, {
    clientId: browsers[0].id,
    action: "scrape"
  });
  const duration = Date.now() - startTime;

  console.log(`[WAP Agent] Response status: ${result.status} | Time: ${duration}ms`);
  console.log(`\n=== EXTRACTED TERMS OF SERVICE ===\n`);
  console.log(result.content.substring(0, 4000));
}

main().catch((err) => {
  console.error("[WAP Agent] Error:", err);
  process.exit(1);
});
