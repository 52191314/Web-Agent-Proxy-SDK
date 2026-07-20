import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveSession,
  bindSession,
  unbindSession,
  unbindBrowserSessions,
  sessionCount,
} from "../dist/session-sticky.js";

test("bindSession and resolveSession round-trip", () => {
  bindSession("session-a", "br-1");
  const browserId = resolveSession("session-a");
  assert.equal(browserId, "br-1");
});

test("resolveSession returns null for unknown key", () => {
  const browserId = resolveSession("unknown-session");
  assert.equal(browserId, null);
});

test("unbindSession removes mapping", () => {
  bindSession("session-to-remove", "br-2");
  assert.ok(resolveSession("session-to-remove"));

  unbindSession("session-to-remove");
  assert.equal(resolveSession("session-to-remove"), null);
});

test("unbindBrowserSessions removes all mappings for a browser", () => {
  bindSession("sess-a", "br-X");
  bindSession("sess-b", "br-X");
  bindSession("sess-c", "br-Y");

  unbindBrowserSessions("br-X");

  assert.equal(resolveSession("sess-a"), null);
  assert.equal(resolveSession("sess-b"), null);
  // br-Y session should still be active
  assert.ok(resolveSession("sess-c"));
});

test("bindSession overwrites previous mapping for the same key", () => {
  bindSession("reused-key", "br-old");
  assert.equal(resolveSession("reused-key"), "br-old");

  bindSession("reused-key", "br-new");
  assert.equal(resolveSession("reused-key"), "br-new");
});

test("sessionCount returns number of active sessions", () => {
  bindSession("count-1", "br-a");
  bindSession("count-2", "br-b");

  const count = sessionCount();
  assert.ok(count >= 2);
});
