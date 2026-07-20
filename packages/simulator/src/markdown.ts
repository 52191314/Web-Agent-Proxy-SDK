/**
 * Markdown extraction from Playwright pages.
 *
 * Uses a heuristic approach: extract the page title, then find the main
 * content area (via `main`, `article`, or `[role=main]` selectors), or
 * fall back to `document.body.innerText` if no semantic container exists.
 *
 * This is intentionally lightweight — not a full DOM-to-markdown converter.
 * For richer extraction, swap in turndown or readability when needed.
 */

import type { Page } from "playwright";

export interface MarkdownResult {
  content: string;
  format: "markdown";
  title: string;
}

/**
 * Navigates the given page and extracts a markdown representation of the
 * main content.
 *
 * @param page - A Playwright Page, already navigated to the target URL.
 * @returns The markdown content and metadata.
 */
export async function extractMarkdown(page: Page): Promise<MarkdownResult> {
  const title = await page.title();

  // Evaluate in-browser — runs inside the page context where `document` exists.
  // The string form avoids TypeScript DOM lib requirements in the Node process.
  const bodyText: string = await page.evaluate(`(() => {
    const selectors = ["main", "article", "[role=main]", "[role=article]"];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.innerText.trim().length > 0) {
        return el.innerText;
      }
    }
    return document.body?.innerText || "";
  })()`);

  const content = bodyText.trim()
    ? `# ${title}\n\n${bodyText.trim()}`
    : `# ${title}`;

  return { content, format: "markdown", title };
}
