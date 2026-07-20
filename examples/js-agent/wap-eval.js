import { WebAgentProxyClient } from "@web-agent-proxy/sdk-js";
import fs from "fs";
import path from "path";

const bridgeUrl = process.env.WAP_BRIDGE_URL || "http://localhost:8080";
const encryptionKey = process.env.WAP_ENCRYPTION_KEY || "eval-secret-key";
const artifactDir = "C:\\Users\\Xian\\.gemini\\antigravity\\brain\\77381c2a-8638-469f-907f-812a71a90704";

const clientPlain = new WebAgentProxyClient({ bridgeUrl });
const clientE2EE = new WebAgentProxyClient({ bridgeUrl, encryptionKey });

async function runEvaluation() {
  console.log("=================================================");
  console.log("   WAP BENCH - AGENT BROWSER EVALUATION SUITE   ");
  console.log("=================================================");

  // Tier 1
  console.log("\n[1/3] Running Tier 1: Static Document Scrape...");
  const t1 = await clientPlain.scrape("https://example.com");
  fs.writeFileSync(path.join(artifactDir, "eval_tier1_example_com.html"), t1, "utf-8");
  console.log(`      Saved eval_tier1_example_com.html (${t1.length} bytes)`);

  // Tier 2
  console.log("\n[2/3] Running Tier 2: E2EE Encrypted Scrape...");
  const t2 = await clientE2EE.scrape("https://httpbin.org/headers");
  fs.writeFileSync(path.join(artifactDir, "eval_tier2_httpbin_decrypted.html"), t2, "utf-8");
  console.log(`      Saved eval_tier2_httpbin_decrypted.html (${t2.length} bytes)`);

  // Tier 3
  console.log("\n[3/3] Running Tier 3: Multimodal Screenshot Capture...");
  const t3DataUri = await clientPlain.captureScreenshot("https://example.com");
  const base64Data = t3DataUri.replace(/^data:image\/png;base64,/, "");
  const pngBuffer = Buffer.from(base64Data, "base64");
  fs.writeFileSync(path.join(artifactDir, "eval_tier3_example_screenshot.png"), pngBuffer);
  console.log(`      Saved eval_tier3_example_screenshot.png (${pngBuffer.length} bytes)`);

  console.log("\n=================================================");
  console.log("   EVALUATION SUITE COMPLETED & ARTIFACTS SAVED!  ");
  console.log("=================================================");
}

runEvaluation().catch(console.error);
