/**
 * Minimal interact API — step-based browser actions.
 *
 * Enables AI agents to perform multi-step browser interactions:
 * navigate, click, fill forms, press keys, and wait for conditions.
 *
 * Safety: selector-only, no arbitrary JS injection from agent payloads.
 * Timeout: configurable per step, with a hard per-request budget.
 */

import type { Page } from "playwright";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type InteractStep =
  | { type: "goto"; url: string }
  | { type: "click"; selector: string }
  | { type: "fill"; selector: string; value: string }
  | { type: "press"; selector?: string; key: string }
  | { type: "wait"; ms?: number; selector?: string }
  | { type: "waitForURL"; urlGlob: string };

export interface InteractRequest {
  steps: InteractStep[];
  result?: { type: "scrape" | "markdown" | "screenshot" | "none" };
}

export interface InteractResult {
  /** Overall status of the interact sequence. */
  status: "ok" | "step_failed";
  /** Final page URL after all steps. */
  finalUrl: string;
  /** Index (0-based) of the failing step, if any. */
  failedStep?: number;
  /** Error message from the failing step. */
  error?: string;
  /** Content produced by the final result action, if result.type was set. */
  content?: string;
  /** Format hint for content. */
  format?: string;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const MAX_STEPS = 20;
const MAX_WAIT_MS = 15_000;
const DEFAULT_STEP_TIMEOUT_MS = 10_000;
/** Total request timeout — each interact request has up to 45s like other actions. */
const TOTAL_TIMEOUT_MS = 45_000;

// ---------------------------------------------------------------------------
// Step execution
// ---------------------------------------------------------------------------

async function executeStep(page: Page, step: InteractStep, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    throw new Error("Interact request timed out");
  }

  switch (step.type) {
    case "goto": {
      await page.goto(step.url, {
        waitUntil: "load",
        timeout: DEFAULT_STEP_TIMEOUT_MS,
      });
      return;
    }

    case "click": {
      await page.locator(step.selector).click({
        timeout: DEFAULT_STEP_TIMEOUT_MS,
      });
      return;
    }

    case "fill": {
      await page.locator(step.selector).fill(step.value, {
        timeout: DEFAULT_STEP_TIMEOUT_MS,
      });
      return;
    }

    case "press": {
      const target = step.selector ? page.locator(step.selector) : page.locator(":focus");
      await target.press(step.key, {
        timeout: DEFAULT_STEP_TIMEOUT_MS,
      });
      return;
    }

    case "wait": {
      if (step.selector) {
        await page.waitForSelector(step.selector, {
          timeout: step.ms ?? MAX_WAIT_MS,
          state: "visible",
        });
      } else {
        await page.waitForTimeout(Math.min(step.ms ?? 1000, MAX_WAIT_MS));
      }
      return;
    }

    case "waitForURL": {
      await page.waitForURL(step.urlGlob, {
        timeout: MAX_WAIT_MS,
      });
      return;
    }

    default:
      throw new Error(`Unknown interact step type: ${(step as any).type}`);
  }
}

/**
 * Validates a raw interact request before execution.
 * Returns a list of error messages, or an empty array if valid.
 */
export function validateInteractRequest(raw: unknown): string[] {
  const errors: string[] = [];

  if (!raw || typeof raw !== "object") {
    errors.push("Interact request must be an object");
    return errors;
  }

  const req = raw as Record<string, unknown>;

  if (!Array.isArray(req.steps)) {
    errors.push("steps must be an array");
    return errors;
  }

  if (req.steps.length === 0) {
    errors.push("steps must contain at least one step");
    return errors;
  }

  if (req.steps.length > MAX_STEPS) {
    errors.push(`steps must contain at most ${MAX_STEPS} steps`);
    return errors;
  }

  for (let i = 0; i < req.steps.length; i++) {
    const step = req.steps[i] as Record<string, unknown>;
    if (!step || typeof step !== "object") {
      errors.push(`steps[${i}]: must be an object`);
      continue;
    }

    const type = step.type;
    const validTypes = ["goto", "click", "fill", "press", "wait", "waitForURL"];
    if (!validTypes.includes(type as string)) {
      errors.push(`steps[${i}]: unknown step type "${String(type)}"`);
      continue;
    }

    switch (type) {
      case "goto":
        if (!step.url || typeof step.url !== "string") {
          errors.push(`steps[${i}].url: required string`);
        }
        break;
      case "click":
        if (!step.selector || typeof step.selector !== "string") {
          errors.push(`steps[${i}].selector: required string`);
        }
        break;
      case "fill":
        if (!step.selector || typeof step.selector !== "string") {
          errors.push(`steps[${i}].selector: required string`);
        }
        if (step.value === undefined || typeof step.value !== "string") {
          errors.push(`steps[${i}].value: required string`);
        }
        break;
      case "press":
        if (!step.key || typeof step.key !== "string") {
          errors.push(`steps[${i}].key: required string`);
        }
        break;
      case "wait":
        if (step.ms !== undefined && (typeof step.ms !== "number" || step.ms < 0 || step.ms > MAX_WAIT_MS)) {
          errors.push(`steps[${i}].ms: must be between 0 and ${MAX_WAIT_MS}`);
        }
        break;
      case "waitForURL":
        if (!step.urlGlob || typeof step.urlGlob !== "string") {
          errors.push(`steps[${i}].urlGlob: required string`);
        }
        break;
    }
  }

  if (req.result !== undefined && req.result !== null) {
    const result = req.result as Record<string, unknown>;
    if (typeof result !== "object" || !result.type) {
      errors.push("result.type must be 'scrape', 'screenshot', 'markdown', or 'none'");
    } else if (!["scrape", "screenshot", "markdown", "none"].includes(result.type as string)) {
      errors.push(`result.type: unknown value "${String(result.type)}"`);
    }
  }

  return errors;
}

/**
 * Executes a sequence of interact steps on the given page.
 *
 * Each step is run with per-step timeout. The total execution is bounded
 * by TOTAL_TIMEOUT_MS via the AbortSignal.
 */
export async function runInteract(
  page: Page,
  request: InteractRequest,
  signal: AbortSignal,
): Promise<InteractResult> {
  for (let i = 0; i < request.steps.length; i++) {
    try {
      await executeStep(page, request.steps[i], signal);
    } catch (err: any) {
      return {
        status: "step_failed",
        finalUrl: page.url(),
        failedStep: i,
        error: `Step ${i} (${request.steps[i].type}): ${err.message}`,
      };
    }
  }

  const result: InteractResult = {
    status: "ok",
    finalUrl: page.url(),
  };

  if (request.result && request.result.type !== "none") {
    const { extractMarkdown } = await import("./markdown.js");

    switch (request.result.type) {
      case "markdown": {
        const md = await extractMarkdown(page);
        result.content = md.content;
        result.format = md.format;
        break;
      }
      case "scrape": {
        result.content = await page.content();
        break;
      }
      case "screenshot": {
        const buf = await page.screenshot({ type: "png", fullPage: true });
        result.content = `data:image/png;base64,${buf.toString("base64")}`;
        break;
      }
    }
  }

  return result;
}
