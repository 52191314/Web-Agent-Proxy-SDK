import assert from "node:assert/strict";
import test from "node:test";

const interact = await import("../dist/interact.js");
const { validateInteractRequest, runInteract } = interact;

// ---------------------------------------------------------------------------
// validateInteractRequest
// ---------------------------------------------------------------------------

test("validateInteractRequest rejects non-object", () => {
  const errors = validateInteractRequest(null);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /object/);
});

test("validateInteractRequest rejects missing steps", () => {
  const errors = validateInteractRequest({});
  assert.equal(errors.length, 1);
  assert.match(errors[0], /steps/);
});

test("validateInteractRequest rejects empty steps", () => {
  const errors = validateInteractRequest({ steps: [] });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /at least one step/);
});

test("validateInteractRequest rejects unknown step type", () => {
  const errors = validateInteractRequest({ steps: [{ type: "fly" }] });
  assert.ok(errors.some(e => e.includes("unknown step type")));
});

test("validateInteractRequest accepts valid goto step", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "goto", url: "https://example.com" }],
  });
  assert.equal(errors.length, 0);
});

test("validateInteractRequest requires url for goto", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "goto" }],
  });
  assert.ok(errors.some(e => e.includes("url")));
});

test("validateInteractRequest requires selector for click", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "click" }],
  });
  assert.ok(errors.some(e => e.includes("selector")));
});

test("validateInteractRequest requires selector and value for fill", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "fill" }],
  });
  assert.ok(errors.some(e => e.includes("selector")));
  assert.ok(errors.some(e => e.includes("value")));
});

test("validateInteractRequest accepts valid wait step", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "wait", ms: 1000 }],
  });
  assert.equal(errors.length, 0);
});

test("validateInteractRequest rejects wait ms over limit", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "wait", ms: 999999 }],
  });
  assert.ok(errors.some(e => e.includes("ms")));
});

test("validateInteractRequest requires urlGlob for waitForURL", () => {
  const errors = validateInteractRequest({
    steps: [{ type: "waitForURL" }],
  });
  assert.ok(errors.some(e => e.includes("urlGlob")));
});

test("validateInteractRequest rejects too many steps", () => {
  const steps = Array.from({ length: 21 }, (_, i) => ({
    type: "wait",
    ms: 100,
  }));
  const errors = validateInteractRequest({ steps });
  assert.ok(errors.some(e => e.includes("20")));
});

// ---------------------------------------------------------------------------
// runInteract — mock page tests
// ---------------------------------------------------------------------------

function mockPage(opts = {}) {
  const events = [];
  let currentUrl = opts.startUrl || "about:blank";

  return {
    events: () => events,
    url: () => currentUrl,
    async goto(url) {
      events.push({ method: "goto", url });
      currentUrl = url;
    },
    locator(sel) {
      return {
        async click(clickOpts) {
          events.push({ method: "click", selector: sel, ...clickOpts });
        },
        async fill(value, fillOpts) {
          events.push({ method: "fill", selector: sel, value, ...fillOpts });
        },
        async press(key, pressOpts) {
          events.push({ method: "press", selector: sel, key, ...pressOpts });
        },
      };
    },
    async waitForSelector(sel, waitOpts) {
      events.push({ method: "waitForSelector", selector: sel, ...waitOpts });
    },
    async waitForTimeout(ms) {
      events.push({ method: "waitForTimeout", ms });
    },
    async waitForURL(urlGlob, waitOpts) {
      events.push({ method: "waitForURL", urlGlob, ...waitOpts });
      currentUrl = urlGlob.replace(/\*\*/g, "example.com").replace(/\*/g, "test");
    },
    async content() {
      return "<html><body>Mock content</body></html>";
    },
    async title() {
      return "Mock Page";
    },
    async screenshot() {
      return Buffer.from("mock-image-data");
    },
    async evaluate(fn) {
      if (typeof fn === "string") {
        return "# Mock Page\n\nMock content body";
      }
      throw new Error("Unexpected evaluate call");
    },
  };
}

test("runInteract executes goto and click steps", async () => {
  const page = mockPage();
  const signal = new AbortController().signal;

  const result = await runInteract(page, {
    steps: [
      { type: "goto", url: "https://example.com/login" },
      { type: "click", selector: "button#submit" },
    ],
    result: { type: "none" },
  }, signal);

  assert.equal(result.status, "ok");
  assert.equal(result.finalUrl, "https://example.com/login");

  const events = page.events();
  assert.equal(events[0].method, "goto");
  assert.equal(events[0].url, "https://example.com/login");
  assert.equal(events[1].method, "click");
  assert.equal(events[1].selector, "button#submit");
});

test("runInteract executes fill step", async () => {
  const page = mockPage();
  const signal = new AbortController().signal;

  const result = await runInteract(page, {
    steps: [
      { type: "goto", url: "https://example.com/form" },
      { type: "fill", selector: "#email", value: "test@example.com" },
    ],
    result: { type: "none" },
  }, signal);

  assert.equal(result.status, "ok");
  assert.equal(page.events()[1].method, "fill");
  assert.equal(page.events()[1].selector, "#email");
  assert.equal(page.events()[1].value, "test@example.com");
});

test("runInteract returns step_failed on bad selector", async () => {
  const page = mockPage();
  // Monkey-patch locator to throw
  page.locator = () => ({
    click: async () => { throw new Error("Element not found"); },
    fill: async () => { throw new Error("Element not found"); },
    press: async () => { throw new Error("Element not found"); },
  });
  const signal = new AbortController().signal;

  const result = await runInteract(page, {
    steps: [
      { type: "goto", url: "https://example.com" },
      { type: "click", selector: "#nonexistent" },
    ],
    result: { type: "none" },
  }, signal);

  assert.equal(result.status, "step_failed");
  assert.equal(result.failedStep, 1);
  assert.match(result.error, /Element not found/);
});

test("runInteract extracts markdown result after steps", async () => {
  const page = mockPage();
  const signal = new AbortController().signal;

  const result = await runInteract(page, {
    steps: [
      { type: "goto", url: "https://example.com/article" },
    ],
    result: { type: "markdown" },
  }, signal);

  assert.equal(result.status, "ok");
  assert.ok(result.content);
  assert.equal(result.format, "markdown");
});
