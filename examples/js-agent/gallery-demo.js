import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

async function main() {
  const browsers = await proxy.getBrowsers();
  if (browsers.length === 0) return;

  const targets = [
    "https://news.ycombinator.com/",
    "https://bot.sannysoft.com"
  ];

  for (const targetUrl of targets) {
    console.log(`Routing request to [${browsers[0].id}] for URL: ${targetUrl}`);
    await proxy.request(targetUrl, {
      clientId: browsers[0].id,
      action: "screenshot"
    });
  }
}

main().catch(console.error);
