import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";

// Site Compatibility Evaluation
// Use only with sites, accounts, and diagnostics where automation is authorized.

const proxy = new WebAgentProxyClient({
  bridgeUrl: "http://localhost:8080",
});

const EVALUATION_TARGETS = [
  {
    name: "SannySoft Browser Diagnostics",
    url: "https://bot.sannysoft.com",
    category: "Browser Diagnostics",
    provider: "Public diagnostic",
    successCriteria: html => html.includes("navigator") && !html.includes("Access Denied"),
  },
  {
    name: "BrowserScan Bot Detection",
    url: "https://www.browserscan.net/bot-detection",
    category: "Browser Diagnostics",
    provider: "Public diagnostic",
    successCriteria: html => html.includes("browserscan") || html.includes("Bot Detection"),
  },
  {
    name: "PixelScan",
    url: "https://pixelscan.net",
    category: "Browser Diagnostics",
    provider: "Public diagnostic",
    successCriteria: html => html.includes("pixelscan") || html.includes("Pixel"),
  },
  {
    name: "ipify JSON API",
    url: "https://api.ipify.org?format=json",
    category: "Baseline",
    provider: "Public API",
    successCriteria: html => html.includes("ip"),
  },
  {
    name: "HTTPBin Headers",
    url: "https://httpbin.org/headers",
    category: "Baseline",
    provider: "Public API",
    successCriteria: html => html.includes("headers") || html.includes("Host"),
  },
];

async function runEvaluation() {
  console.log("==============================================================");
  console.log("          Web Agent Proxy Site Compatibility Evaluation       ");
  console.log("==============================================================");
  console.log("Use this only with approved targets and authorized sessions.");
  console.log();

  const browsers = await proxy.getBrowsers();
  if (browsers.length === 0) {
    console.log("No browser clients registered. Start the simulator first.");
    return;
  }

  console.log(`Browser pool: ${browsers.length} client(s) available`);
  browsers.forEach(browser => {
    console.log(`   - ${browser.id} (${browser.metadata.platform}) [${browser.status}]`);
  });
  console.log();

  const results = [];
  let passed = 0;
  let failed = 0;
  let errors = 0;

  for (const target of EVALUATION_TARGETS) {
    const label = `[${target.provider}] ${target.name}`;
    process.stdout.write(`  Checking ${label}... `);

    const startTime = Date.now();
    try {
      const result = await proxy.request(target.url, { action: "scrape" });
      const latency = Date.now() - startTime;
      const html = result.content || "";
      const isCompatible = target.successCriteria(html);

      if (isCompatible) {
        console.log(`PASS | ${result.status} | ${latency}ms | ${html.length} bytes`);
        passed++;
        results.push({ ...target, status: "PASS", httpStatus: result.status, latency, size: html.length });
      } else {
        console.log(`CHECK | ${result.status} | ${latency}ms | ${html.length} bytes`);
        failed++;
        results.push({ ...target, status: "CHECK", httpStatus: result.status, latency, size: html.length });
      }
    } catch (err) {
      const latency = Date.now() - startTime;
      console.log(`ERROR | ${err.message} | ${latency}ms`);
      errors++;
      results.push({ ...target, status: "ERROR", error: err.message, latency });
    }
  }

  console.log();
  console.log("==============================================================");
  console.log("                      EVALUATION RESULTS                      ");
  console.log("==============================================================");
  console.log();

  const categories = [...new Set(results.map(result => result.category))];
  for (const category of categories) {
    console.log(`  ${category}:`);
    const categoryResults = results.filter(result => result.category === category);
    for (const result of categoryResults) {
      const detail = result.status === "ERROR"
        ? result.error
        : `${result.httpStatus} | ${result.latency}ms | ${result.size} bytes`;
      console.log(`     ${result.status} ${result.name} (${result.provider}) -> ${detail}`);
    }
    console.log();
  }

  const total = EVALUATION_TARGETS.length;
  const passRate = ((passed / total) * 100).toFixed(1);
  console.log(`Score: ${passed}/${total} passed (${passRate}%) | ${failed} needs review | ${errors} errors`);
}

runEvaluation().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});
