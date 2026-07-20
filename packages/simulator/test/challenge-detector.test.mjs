import assert from "node:assert/strict";
import test from "node:test";
import { detectChallenge, waitForChallengeResolution } from "../dist/challenge-detector.js";

function createMockPage({ selectors = [], title = "Normal Page" } = {}) {
  return {
    async $(selector) {
      if (selectors.includes(selector)) {
        return {
          async isVisible() {
            return true;
          },
        };
      }
      return null;
    },
    async title() {
      return title;
    },
    async waitForTimeout(ms) {
      // Fast-forward in tests
    },
  };
}

test("detectChallenge identifies reCAPTCHA", async () => {
  const page = createMockPage({ selectors: ['iframe[src*="recaptcha"]'] });
  const result = await detectChallenge(page);
  assert.notEqual(result, null);
  assert.equal(result.type, "recaptcha");
});

test("detectChallenge identifies hCaptcha", async () => {
  const page = createMockPage({ selectors: [".h-captcha"] });
  const result = await detectChallenge(page);
  assert.notEqual(result, null);
  assert.equal(result.type, "hcaptcha");
});

test("detectChallenge identifies Cloudflare Turnstile", async () => {
  const page = createMockPage({ selectors: ["#cf-turnstile"] });
  const result = await detectChallenge(page);
  assert.notEqual(result, null);
  assert.equal(result.type, "cloudflare");
});

test("detectChallenge identifies generic title challenge", async () => {
  const page = createMockPage({ title: "Just a moment... Security Check" });
  const result = await detectChallenge(page);
  assert.notEqual(result, null);
  assert.equal(result.type, "generic");
});

test("detectChallenge returns null for clean page", async () => {
  const page = createMockPage({ title: "Welcome to My Site" });
  const result = await detectChallenge(page);
  assert.equal(result, null);
});

test("waitForChallengeResolution succeeds when challenge resolves", async () => {
  let callCount = 0;
  const page = {
    async $(selector) {
      callCount++;
      // Return challenge on first check, then clean
      if (callCount <= 1 && selector === ".g-recaptcha") {
        return { async isVisible() { return true; } };
      }
      return null;
    },
    async title() { return "Clean Page"; },
    async waitForTimeout() {},
  };

  const resolved = await waitForChallengeResolution(page, 5000, 10);
  assert.equal(resolved, true);
});

test("waitForChallengeResolution times out if challenge persists", async () => {
  const page = createMockPage({ selectors: [".g-recaptcha"] });
  const resolved = await waitForChallengeResolution(page, 50, 10);
  assert.equal(resolved, false);
});
