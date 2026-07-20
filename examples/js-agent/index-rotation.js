import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

// Initialize the proxy client (no defaultClientId, delegates selection to bridge)
const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

async function run() {
  console.log("=== Web Agent Proxy Multi-Device Load Balancing & Queueing ===");
  
  try {
    // 1. Fetch connected browsers to see what we have
    const browsers = await proxy.getBrowsers();
    console.log(`[Agent] Active browser clients registered: ${browsers.length}`);
    browsers.forEach(b => console.log(`  - ${b.id} (${b.metadata.platform}) [${b.status}]`));

    // 2. Dispatch 4 concurrent requests at once!
    // If only 1 browser is online, the server queue will buffer the extra requests
    // and process them sequentially. If multiple are online, they will balance round-robin.
    const urls = [
      "https://api.ipify.org?format=json",
      "https://api.ipify.org?format=json",
      "https://api.ipify.org?format=json",
      "https://api.ipify.org?format=json"
    ];

    console.log(`\n[Agent] Sending ${urls.length} concurrent scrape requests to "auto" load balancer...`);

    const startTime = Date.now();
    const promises = urls.map((url, index) => {
      const reqId = index + 1;
      console.log(`[Agent] Dispatching Scrape #${reqId} to auto pool...`);
      return proxy.request(url, { action: "scrape" })
        .then(result => {
          const latency = Date.now() - startTime;
          console.log(`[Agent] Scrape #${reqId} Completed | Status: ${result.status} | Total time: ${latency}ms`);
          return result;
        })
        .catch(err => {
          const latency = Date.now() - startTime;
          console.error(`[Agent] Scrape #${reqId} Failed | Error: ${err.message} | Total time: ${latency}ms`);
        });
    });

    await Promise.all(promises);
    console.log(`\n=== All Scrape Requests Resolved in ${Date.now() - startTime}ms ===`);

  } catch (err) {
    console.error("[Agent] ❌ Fatal error executing example:", err.message);
  }
}

run();
