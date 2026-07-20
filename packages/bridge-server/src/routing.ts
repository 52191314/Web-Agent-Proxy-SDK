export const DEFAULT_QUEUE_TIMEOUT_MS = 60000;

export interface BrowserRoutingState {
  id: string;
  status: "idle" | "busy";
}

export interface QueuedRequest<TBrowser extends BrowserRoutingState> {
  requestId: string;
  clientId: string;
  onAssigned: (browser: TBrowser) => void;
  rejectQueue: (error: Error) => void;
}

export function formatQueueTimeoutMessage(timeoutMs: number): string {
  const seconds = Math.round(timeoutMs / 1000);
  return `Gateway Timeout (Queue Timeout ${seconds}s)`;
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
    return {
      browser: idleBrowsers[0],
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
  if (browser.status !== "idle") {
    return null;
  }

  const index = requestQueue.findIndex(
    queued => queued.clientId === "auto" || queued.clientId === browser.id
  );

  if (index === -1) {
    return null;
  }

  return requestQueue.splice(index, 1)[0];
}
