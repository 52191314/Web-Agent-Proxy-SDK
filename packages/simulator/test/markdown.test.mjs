import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

// Import after module is built
const { extractMarkdown } = await import("../dist/markdown.js");

/**
 * Creates a minimal mock Playwright Page with title() and evaluate().
 * The evaluate mock runs the string in a sandboxed VM with a mock document.
 * This accurately simulates Playwright's page.evaluate(string) behavior.
 */
function mockPage(title, innerText) {
  const mockDocument = {
    querySelector(sel) {
      const map = {
        main: innerText.main ? { innerText: innerText.main } : null,
        article: innerText.article ? { innerText: innerText.article } : null,
        "[role=main]": innerText.roleMain ? { innerText: innerText.roleMain } : null,
        "[role=article]": null,
      };
      return map[sel] || null;
    },
    body: innerText.body ? { innerText: innerText.body } : null,
  };

  return {
    async title() {
      return title;
    },
    async evaluate(fn) {
      if (typeof fn === "string") {
        return vm.runInNewContext(fn, { document: mockDocument });
      }
      throw new Error("Unexpected evaluate call type");
    },
  };
}

test("extractMarkdown returns title and content from <main> element", async () => {
  const page = mockPage("Test Page", {
    main: "This is the main content.\n\nIt has multiple paragraphs.",
  });

  const result = await extractMarkdown(page);

  assert.equal(result.format, "markdown");
  assert.equal(result.title, "Test Page");
  assert.match(result.content, /^# Test Page/);
  assert.match(result.content, /main content/);
});

test("extractMarkdown prefers <main> over <article>", async () => {
  const page = mockPage("Prefer Main", {
    main: "Main content here",
    article: "Article content here",
  });

  const result = await extractMarkdown(page);
  assert.match(result.content, /Main content/);
  assert.doesNotMatch(result.content, /Article content/);
});

test("extractMarkdown falls back to <article> when no <main>", async () => {
  const page = mockPage("Article Page", {
    main: null,
    article: "Article body text",
    body: "Body fallback",
  });

  const result = await extractMarkdown(page);
  assert.match(result.content, /Article body/);
});

test("extractMarkdown falls back to document.body when no semantic elements", async () => {
  const page = mockPage("Fallback", {
    main: null,
    article: null,
    roleMain: null,
    body: "Raw body text here",
  });

  const result = await extractMarkdown(page);
  assert.match(result.content, /Raw body text/);
});

test("extractMarkdown trims body whitespace", async () => {
  const page = mockPage("Exact Title", {
    main: "  Body text with whitespace  ",
  });

  const result = await extractMarkdown(page);
  assert.ok(result.content.startsWith("# Exact Title"));
  assert.ok(result.content.includes("Body text with whitespace"));
  // Body text is trimmed by bodyText.trim() in the module
  assert.ok(!result.content.includes("  Body text"));
});
