import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

async function main() {
  console.log("=== Running WAP Request with Persistent Profile ('default_user') ===");

  const browsers = await proxy.getBrowsers();
  if (browsers.length === 0) {
    console.error("No active browser runner found!");
    process.exit(1);
  }

  const targetUrl = "https://github.com/settings/profile";
  console.log(`Routing request to [${browsers[0].id}] for URL: ${targetUrl} using profile: default_user`);

  const result = await proxy.request(targetUrl, {
    clientId: browsers[0].id,
    action: "screenshot",
    profileId: "default_user",
    persistProfile: true,
  });

  console.log(`Success! Status: ${result.status}`);
  if (result.screenshot) {
    console.log(`Screenshot captured! (${result.screenshot.length} characters)`);
  }
}

main().catch(console.error);
