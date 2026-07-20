/**
 * Session sticky routing map.
 *
 * Maps a logical sessionKey to a specific browser runner (by id) so that
 * consecutive requests from the same agent session prefer the same runner.
 * This gives the browser profile (cookies, localStorage) continuity without
 * the agent having to know or pin a runner id directly.
 *
 * The map is in-memory and TTL-based.  For multi-node deployments a
 * shared store (Redis) would be needed — out of scope for v1.
 */

const SESSION_STICKY_TTL_MS = readStickyTtlEnv();

function readStickyTtlEnv(): number {
  const raw = process.env.WAP_SESSION_STICKY_TTL_MS;
  if (raw === undefined || raw === "") {
    return 30 * 60 * 1000; // default 30 minutes
  }
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 30 * 60 * 1000;
}

interface SessionMapping {
  browserId: string;
  expiresAt: number;
}

const sessionMap = new Map<string, SessionMapping>();

// Periodic cleanup every 60s to evict expired entries.
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, mapping] of sessionMap) {
    if (mapping.expiresAt <= now) {
      sessionMap.delete(key);
    }
  }
}, 60_000);
cleanupTimer.unref?.();

/**
 * Returns the mapped browser ID for a sessionKey if the mapping is still
 * valid (not expired).  Returns `null` if there is no mapping or it expired.
 */
export function resolveSession(sessionKey: string): string | null {
  const mapping = sessionMap.get(sessionKey);
  if (!mapping) return null;
  if (mapping.expiresAt <= Date.now()) {
    sessionMap.delete(sessionKey);
    return null;
  }
  return mapping.browserId;
}

/**
 * Creates or refreshes a sessionKey → browserId mapping with the
 * configured TTL.
 */
export function bindSession(sessionKey: string, browserId: string): void {
  sessionMap.set(sessionKey, {
    browserId,
    expiresAt: Date.now() + SESSION_STICKY_TTL_MS,
  });
}

/**
 * Removes a session mapping (e.g. when a runner disconnects).
 */
export function unbindSession(sessionKey: string): void {
  sessionMap.delete(sessionKey);
}

/**
 * Returns the number of active session mappings.
 */
export function sessionCount(): number {
  const now = Date.now();
  let count = 0;
  for (const mapping of sessionMap.values()) {
    if (mapping.expiresAt > now) count++;
  }
  return count;
}

/**
 * Returns the configured session sticky TTL in milliseconds.
 */
export function getSessionStickyTtlMs(): number {
  return SESSION_STICKY_TTL_MS;
}

/**
 * Removes all session mappings that point to a given browser ID.
 * Called when a browser disconnects so stale mappings are cleared.
 */
export function unbindBrowserSessions(browserId: string): void {
  for (const [key, mapping] of sessionMap) {
    if (mapping.browserId === browserId) {
      sessionMap.delete(key);
    }
  }
}
