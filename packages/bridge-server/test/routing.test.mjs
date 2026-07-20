import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_QUEUE_TIMEOUT_MS,
  dequeueMatchingQueuedRequest,
  formatQueueTimeoutMessage,
  isQueuedRequestEligible,
  selectIdleBrowserForPolicy,
} from "../dist/routing.js";

function browser(id, status = "idle", extras = {}) {
  return { id, status, ...extras };
}

function queuedRequest(requestId, clientId) {
  return {
    requestId,
    clientId,
    onAssigned: () => {},
    rejectQueue: () => {},
  };
}

test("queue timeout message reflects the configured timeout", () => {
  assert.equal(DEFAULT_QUEUE_TIMEOUT_MS, 60000);
  assert.equal(
    formatQueueTimeoutMessage(DEFAULT_QUEUE_TIMEOUT_MS),
    "Gateway Timeout (Queue Timeout 60s)"
  );
});

test("round-robin selection skips busy browsers and wraps", () => {
  const browsers = [
    browser("br-a"),
    browser("br-b", "busy"),
    browser("br-c"),
  ];

  let selection = selectIdleBrowserForPolicy(browsers, "round-robin", 0);
  assert.equal(selection.browser?.id, "br-a");
  assert.equal(selection.nextRoundRobinIndex, 1);

  selection = selectIdleBrowserForPolicy(browsers, "round-robin", selection.nextRoundRobinIndex);
  assert.equal(selection.browser?.id, "br-c");
  assert.equal(selection.nextRoundRobinIndex, 0);

  selection = selectIdleBrowserForPolicy(browsers, "round-robin", 99);
  assert.equal(selection.browser?.id, "br-a");
  assert.equal(selection.nextRoundRobinIndex, 1);
});

test("random selection can be made deterministic for tests", () => {
  const browsers = [browser("br-a"), browser("br-b"), browser("br-c")];
  const selection = selectIdleBrowserForPolicy(browsers, "random", 2, () => 0.66);

  assert.equal(selection.browser?.id, "br-b");
  assert.equal(selection.nextRoundRobinIndex, 2);
});

test("least-connections prefers lower in-flight then lower lifetime load", () => {
  const browsers = [
    browser("br-a", "busy", { inflightRequests: 2, totalRequests: 1 }),
    browser("br-b", "idle", { inflightRequests: 0, totalRequests: 10 }),
    browser("br-c", "idle", { inflightRequests: 0, totalRequests: 2 }),
    browser("br-d", "idle", { inflightRequests: 1, totalRequests: 0 }),
  ];

  const selection = selectIdleBrowserForPolicy(browsers, "least-connections", 0);
  assert.equal(selection.browser?.id, "br-c");
});

test("least-connections breaks ties with average latency then id", () => {
  const browsers = [
    browser("br-z", "idle", { inflightRequests: 0, totalRequests: 5, averageLatencyMs: 200 }),
    browser("br-a", "idle", { inflightRequests: 0, totalRequests: 5, averageLatencyMs: 50 }),
    browser("br-m", "idle", { inflightRequests: 0, totalRequests: 5, averageLatencyMs: 50 }),
  ];

  const selection = selectIdleBrowserForPolicy(browsers, "least-connections", 0);
  assert.equal(selection.browser?.id, "br-a");
});

test("dequeues the first request eligible for a browser", () => {
  const queue = [
    queuedRequest("req-specific-other", "br-other"),
    queuedRequest("req-auto", "auto"),
    queuedRequest("req-specific", "br-a"),
  ];

  const selected = dequeueMatchingQueuedRequest(queue, browser("br-a"));

  assert.equal(selected?.requestId, "req-auto");
  assert.deepEqual(queue.map(item => item.requestId), ["req-specific-other", "req-specific"]);
});

test("queue eligibility respects failover exclusions", () => {
  const queued = {
    ...queuedRequest("req-auto", "auto"),
    excludedBrowserIds: new Set(["br-a"]),
  };

  assert.equal(isQueuedRequestEligible(queued, browser("br-a")), false);
  assert.equal(isQueuedRequestEligible(queued, browser("br-b")), true);
});

test("queue eligibility can use runtime health predicates", () => {
  const queued = {
    ...queuedRequest("req-auto", "auto"),
    isBrowserEligible: item => item.healthState !== "unhealthy",
  };

  assert.equal(isQueuedRequestEligible(queued, { ...browser("br-a"), healthState: "unhealthy" }), false);
  assert.equal(isQueuedRequestEligible(queued, { ...browser("br-b"), healthState: "healthy" }), true);
});

test("does not dequeue for busy browsers", () => {
  const queue = [queuedRequest("req-auto", "auto")];

  const selected = dequeueMatchingQueuedRequest(queue, browser("br-a", "busy"));

  assert.equal(selected, null);
  assert.equal(queue.length, 1);
});
