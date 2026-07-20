import { Page } from "playwright";

export type ChallengeType = "recaptcha" | "hcaptcha" | "cloudflare" | "generic";

export interface ChallengeDetection {
  type: ChallengeType;
  selector?: string;
  reason?: string;
}

const SELECTOR_RULES: Array<{ type: ChallengeType; selector: string }> = [
  { type: "hcaptcha", selector: 'iframe[src*="hcaptcha"]' },
  { type: "hcaptcha", selector: ".h-captcha" },
  { type: "cloudflare", selector: 'iframe[src*="challenges.cloudflare.com"]' },
  { type: "cloudflare", selector: "#cf-turnstile" },
  { type: "cloudflare", selector: ".cf-turnstile" },
  { type: "cloudflare", selector: "#challenge-stage" },
  { type: "recaptcha", selector: 'iframe[src*="recaptcha"]' },
  { type: "recaptcha", selector: ".g-recaptcha" },
  { type: "recaptcha", selector: "#g-recaptcha" },
];

const GENERIC_TITLE_PATTERNS = [
  "just a moment",
  "verify you are human",
  "attention required",
  "access denied",
  "security check",
  "ddos-guard",
  "bot verification",
];

export async function detectChallenge(page: Page): Promise<ChallengeDetection | null> {
  try {
    for (const rule of SELECTOR_RULES) {
      const element = await page.$(rule.selector);
      if (element) {
        const isVisible = await element.isVisible().catch(() => false);
        if (isVisible) {
          return {
            type: rule.type,
            selector: rule.selector,
            reason: `Detected ${rule.type} challenge element matching "${rule.selector}"`,
          };
        }
      }
    }

    const title = (await page.title().catch(() => "")).toLowerCase();
    for (const pattern of GENERIC_TITLE_PATTERNS) {
      if (title.includes(pattern)) {
        return {
          type: "generic",
          reason: `Page title matches generic challenge pattern: "${pattern}"`,
        };
      }
    }
  } catch (error) {
    // Non-blocking detection failure fallback
  }

  return null;
}

export async function waitForChallengeResolution(
  page: Page,
  timeoutMs: number = 120000,
  pollIntervalMs: number = 2000
): Promise<boolean> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    const challenge = await detectChallenge(page);
    if (!challenge) {
      return true;
    }
    await page.waitForTimeout(pollIntervalMs).catch(() => {});
  }

  return false;
}
