import fs from "fs";
import path from "path";
import { type BrowserContext, type Browser } from "playwright";
import { getContextOptions } from "./helpers.js";

const PROFILES_DIR = process.env.WAP_PROFILES_DIR || "./.wap-profiles";

/**
 * In-memory cache of open persistent browser contexts keyed by profileId.
 * Contexts stay open so cookies, localStorage, and session state survive
 * across sequential requests for the same profile.
 */
const profileContexts = new Map<string, BrowserContext>();

function ensureProfilesDir(): void {
  if (!fs.existsSync(PROFILES_DIR)) {
    fs.mkdirSync(PROFILES_DIR, { recursive: true });
  }
}

function storageStatePath(profileId: string): string {
  return path.join(PROFILES_DIR, `${profileId}.json`);
}

/**
 * Returns the number of currently open profile contexts.
 */
export function openProfileCount(): number {
  return profileContexts.size;
}

/**
 * Returns the list of profile IDs that have saved state on disk.
 */
export function listProfiles(): string[] {
  ensureProfilesDir();
  return fs
    .readdirSync(PROFILES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""));
}

/**
 * Checks whether a profile context is currently open in memory.
 */
export function hasOpenContext(profileId: string): boolean {
  return profileContexts.has(profileId);
}

/**
 * Gets the existing context for a profile ID, or creates a new one.
 *
 * If a context is already open in memory, it is returned directly —
 * all cookies, localStorage, and session state are preserved.
 *
 * If no context is open but a storage state file exists on disk, the
 * context is created with that saved state restored.
 *
 * If neither exists, a fresh context is created.
 */
export async function getOrCreateContext(
  browser: Browser,
  profileId: string,
): Promise<BrowserContext> {
  // 1. Return cached context if still usable
  const existing = profileContexts.get(profileId);
  if (existing) {
    try {
      // Quick liveness check via pages() — throws if context is closed
      existing.pages();
      console.log(`[Profiles] Reusing open context for profile [${profileId}]`);
      return existing;
    } catch {
      // Context was closed (e.g. browser restart) — remove from cache
      profileContexts.delete(profileId);
    }
  }

  // 2. Create new context, optionally loading saved storage state
  const contextOptions = getContextOptions();
  const statePath = storageStatePath(profileId);

  if (fs.existsSync(statePath)) {
    console.log(`[Profiles] Restoring storage state for profile [${profileId}]`);
    const context = await browser.newContext({
      ...contextOptions,
      storageState: statePath,
    });
    profileContexts.set(profileId, context);
    return context;
  }

  console.log(`[Profiles] Creating fresh context for profile [${profileId}]`);
  const context = await browser.newContext(contextOptions);
  profileContexts.set(profileId, context);
  return context;
}

/**
 * Saves the storage state (cookies, localStorage, sessionStorage) of a
 * profile context to disk.  Call this after a request that should persist
 * any state changes the page made.
 */
export async function saveProfileState(profileId: string): Promise<void> {
  const context = profileContexts.get(profileId);
  if (!context) {
    console.warn(`[Profiles] Cannot save state for profile [${profileId}]: no open context`);
    return;
  }

  ensureProfilesDir();
  const statePath = storageStatePath(profileId);
  console.log(`[Profiles] Saving storage state for profile [${profileId}]`);
  await context.storageState({ path: statePath });
}

/**
 * Closes and removes a profile context from the cache without saving.
 * The saved storage state file (if any) is preserved so the next request
 * can restore from it.
 */
export async function closeProfileContext(profileId: string): Promise<void> {
  const context = profileContexts.get(profileId);
  if (context) {
    profileContexts.delete(profileId);
    try {
      await context.close();
    } catch {
      // ignore close errors
    }
    console.log(`[Profiles] Closed context for profile [${profileId}]`);
  }
}

/**
 * Closes all open profile contexts. Called during shutdown.
 */
export async function closeAllProfiles(): Promise<void> {
  for (const profileId of profileContexts.keys()) {
    await closeProfileContext(profileId);
  }
}

/**
 * Deletes the saved storage state for a profile from disk.
 * The in-memory context (if any) is unaffected.  Next simulator restart
 * for this profile will start fresh.
 */
export function deleteStorageState(profileId: string): void {
  const statePath = storageStatePath(profileId);
  if (fs.existsSync(statePath)) {
    fs.unlinkSync(statePath);
    console.log(`[Profiles] Deleted storage state file for profile [${profileId}]`);
  }
}
