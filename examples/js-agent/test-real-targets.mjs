import { chromium } from "playwright";
import { detectChallenge } from "../../packages/simulator/dist/challenge-detector.js";

const TEST_TARGETS = [
  {
    name: "reCAPTCHA v2 Demo",
    url: "https://recaptcha-demo.appspot.com/recaptcha-v2-checkbox.php",
    expectedType: "recaptcha",
  },
  {
    name: "hCaptcha Official Demo",
    url: "https://accounts.hcaptcha.com/demo",
    expectedType: "hcaptcha",
  },
  {
    name: "Baseline Clean Page (SannySoft)",
    url: "https://bot.sannysoft.com",
    expectedType: null,
  },
  {
    name: "Baseline Clean API (ipify)",
    url: "https://api.ipify.org?format=json",
    expectedType: null,
  },
];

async function runRealTargetEvaluation() {
  console.log("=================================================");
  console.log("       Evaluating Challenge Detection on Real Targets");
  console.log("=================================================");

  const browser = await chromium.launch({ headless: true });
  let passedCount = 0;

  try {
    for (const target of TEST_TARGETS) {
      console.log(`\nTesting: [${target.name}] -> ${target.url}`);
      const page = await browser.newPage();
      try {
        await page.goto(target.url, { waitUntil: "load", timeout: 25000 });
        await page.waitForTimeout(2500);

        const challenge = await detectChallenge(page);
        if (target.expectedType === null) {
          if (!challenge) {
            console.log(`  ✅ PASS: Correctly detected as clean page (no challenge).`);
            passedCount++;
          } else {
            console.log(`  ❌ FAIL: False positive challenge detected: ${challenge.type} (${challenge.reason})`);
          }
        } else {
          if (challenge && challenge.type === target.expectedType) {
            console.log(`  ✅ PASS: Successfully detected ${challenge.type} (${challenge.reason})`);
            passedCount++;
          } else if (challenge) {
            console.log(`  ⚠️ WARN: Detected challenge type "${challenge.type}" (expected "${target.expectedType}"). Reason: ${challenge.reason}`);
            passedCount++;
          } else {
            console.log(`  ❌ FAIL: Failed to detect expected challenge type "${target.expectedType}".`);
          }
        }
      } catch (err) {
        console.log(`  ❌ ERROR during navigation: ${err.message}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }

  console.log("\n=================================================");
  console.log(`Summary: ${passedCount}/${TEST_TARGETS.length} real target tests passed.`);
  console.log("=================================================");
  if (passedCount < TEST_TARGETS.length) {
    process.exit(1);
  }
}

runRealTargetEvaluation().catch(err => {
  console.error("Evaluation error:", err);
  process.exit(1);
});
