import type { BrowserContextOptions } from "playwright";

export function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function parseViewport(
  value: string | undefined,
  fallback: { width: number; height: number }
): { width: number; height: number } {
  if (!value) {
    return fallback;
  }

  const [width, height] = value.toLowerCase().split("x").map(Number);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    return fallback;
  }

  return { width, height };
}

export function getContextOptions(env: NodeJS.ProcessEnv = process.env): BrowserContextOptions {
  const mobileViewport = env.RUNNER_PLATFORM === "mobile" || env.MOBILE_VIEWPORT === "true";
  const viewport = parseViewport(
    env.VIEWPORT,
    mobileViewport ? { width: 390, height: 844 } : { width: 1280, height: 800 }
  );
  const deviceScaleFactor = Number(env.DEVICE_SCALE_FACTOR || (mobileViewport ? 3 : 1));

  return {
    viewport,
    userAgent: env.USER_AGENT,
    locale: env.LOCALE,
    timezoneId: env.TIMEZONE_ID,
    colorScheme: env.COLOR_SCHEME as BrowserContextOptions["colorScheme"],
    reducedMotion: env.REDUCED_MOTION as BrowserContextOptions["reducedMotion"],
    deviceScaleFactor:
      Number.isFinite(deviceScaleFactor) && deviceScaleFactor > 0 ? deviceScaleFactor : undefined,
    isMobile: mobileViewport,
    hasTouch: mobileViewport || env.HAS_TOUCH === "true",
  };
}

export function createBinaryFrame(requestId: string, chunk: Buffer): Buffer {
  const requestIdBuffer = Buffer.from(requestId, "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32BE(requestIdBuffer.length, 0);
  return Buffer.concat([header, requestIdBuffer, chunk]);
}
