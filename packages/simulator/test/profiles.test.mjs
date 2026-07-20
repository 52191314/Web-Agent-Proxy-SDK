import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

// Set the profiles dir to a temp directory for testing
const testProfilesDir = path.join(os.tmpdir(), `wap-profiles-test-${Date.now()}`);
process.env.WAP_PROFILES_DIR = testProfilesDir;

// Import after setting env
const profiles = await import("../dist/profiles.js");

test("listProfiles returns empty for fresh directory", () => {
  const list = profiles.listProfiles();
  assert.ok(Array.isArray(list));
  assert.equal(list.length, 0);
});

test("hasOpenContext returns false for unknown profile", () => {
  assert.equal(profiles.hasOpenContext("nonexistent"), false);
});

test("deleteStorageState does not throw for missing profile", () => {
  profiles.deleteStorageState("missing-profile");
  // Should not throw
});

test("openProfileCount starts at 0", () => {
  assert.equal(profiles.openProfileCount(), 0);
});

test("saveProfileState does not throw for missing open context", async () => {
  // Should warn but not throw
  await profiles.saveProfileState("no-context-profile");
});

// Clean up temp dir
test.after(() => {
  try {
    fs.rmSync(testProfilesDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
});
