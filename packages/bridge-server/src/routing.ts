export const DEFAULT_QUEUE_TIMEOUT_MS = 60000;

export interface BrowserRoutingState {
  id: string;
  status: "idle" | "busy";
  /** In-flight request count used by least-connections selection. */
  inflightRequests?: number;
  /** Lifetime completed requests (success + failure) as a load proxy among idle runners. */
  totalRequests?: number;
  /** Optional latency hint for least-connections tie-breaking. */
  averageLatencyMs?: number;
}

export interface QueuedRequest<TBrowser extends BrowserRoutingState> {
  requestId: string;
  clientId: string;
  excludedBrowserIds?: Set<string>;
  isBrowserEligible?: (browser: TBrowser) => boolean;
  onAssigned: (browser: TBrowser) => void;
  rejectQueue: (error: Error) => void;
}

export function formatQueueTimeoutMessage(timeoutMs: number): string {
  const seconds = Math.round(timeoutMs / 1000);
  return `Gateway Timeout (Queue Timeout ${seconds}s)`;
}

function connectionLoad(browser: BrowserRoutingState): number {
  const inflight = browser.inflightRequests ?? 0;
  // Prefer real in-flight counts; fall back to lifetime volume so idle runners
  // with lower historical load are chosen first when inflight is equal (usually 0).
  const lifetime = browser.totalRequests ?? 0;
  return inflight * 1_000_000 + lifetime;
}

export function selectIdleBrowserForPolicy<TBrowser extends BrowserRoutingState>(
  browsers: Iterable<TBrowser>,
  policy: string = "round-robin",
  roundRobinIndex = 0,
  random: () => number = Math.random
): { browser: TBrowser | null; nextRoundRobinIndex: number } {
  const idleBrowsers = Array.from(browsers).filter(browser => browser.status === "idle");

  if (idleBrowsers.length === 0) {
    return { browser: null, nextRoundRobinIndex: roundRobinIndex };
  }

  if (policy === "random") {
    const selectedIndex = Math.floor(random() * idleBrowsers.length);
    return {
      browser: idleBrowsers[selectedIndex],
      nextRoundRobinIndex: roundRobinIndex,
    };
  }

  if (policy === "least-connections") {
    const sorted = [...idleBrowsers].sort((a, b) => {
      const loadDiff = connectionLoad(a) - connectionLoad(b);
      if (loadDiff !== 0) {
        return loadDiff;
      }

      const latencyA = a.averageLatencyMs ?? Number.POSITIVE_INFINITY;
      const latencyB = b.averageLatencyMs ?? Number.POSITIVE_INFINITY;
      if (latencyA !== latencyB) {
        return latencyA - latencyB;
      }

      return a.id.localeCompare(b.id);
    });

    return {
      browser: sorted[0],
      nextRoundRobinIndex: roundRobinIndex,
    };
  }

  const selectedIndex = roundRobinIndex >= idleBrowsers.length ? 0 : roundRobinIndex;
  return {
    browser: idleBrowsers[selectedIndex],
    nextRoundRobinIndex: (selectedIndex + 1) % idleBrowsers.length,
  };
}

export function dequeueMatchingQueuedRequest<TBrowser extends BrowserRoutingState>(
  requestQueue: QueuedRequest<TBrowser>[],
  browser: TBrowser
): QueuedRequest<TBrowser> | null {
  const index = requestQueue.findIndex(queued => isQueuedRequestEligible(queued, browser));

  if (index === -1) {
    return null;
  }

  return requestQueue.splice(index, 1)[0];
}

export function isQueuedRequestEligible<TBrowser extends BrowserRoutingState>(
  queued: QueuedRequest<TBrowser>,
  browser: TBrowser
): boolean {
  if (browser.status !== "idle") {
    return false;
  }

  if (queued.clientId !== "auto" && queued.clientId !== browser.id) {
    return false;
  }

  if (queued.excludedBrowserIds?.has(browser.id)) {
    return false;
  }

  if (queued.isBrowserEligible && !queued.isBrowserEligible(browser)) {
    return false;
  }

  return true;
}
