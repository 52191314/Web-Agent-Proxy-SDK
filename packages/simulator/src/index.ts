import crypto from "crypto";
import { chromium, Browser } from "playwright";
import WebSocket from "ws";
import {
  deriveKeyCached,
  encryptPayload,
  decryptPayload,
  KDF_NAME,
  PBKDF2_ITERATIONS,
} from "./crypto-helper.js";
import {
  createBinaryFrame,
  getContextOptions,
  readPositiveIntegerEnv,
} from "./helpers.js";
import { getOrCreateContext, saveProfileState, closeAllProfiles } from "./profiles.js";
import { extractMarkdown } from "./markdown.js";
import { validateInteractRequest, runInteract } from "./interact.js";
import { detectChallenge, waitForChallengeResolution } from "./challenge-detector.js";


const BRIDGE_WS_URL = process.env.BRIDGE_WS_URL || "ws://localhost:8080/ws";
const SIMULATOR_ID =
  process.env.SIMULATOR_ID || `sim_desktop_${crypto.randomBytes(4).toString("hex")}`;
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
const RUNNER_NAME = process.env.RUNNER_NAME || "Playwright Local Simulator";
const RUNNER_PLATFORM =
  process.env.RUNNER_PLATFORM || (process.env.MOBILE_VIEWPORT === "true" ? "mobile" : "desktop");
const ENABLE_BINARY_SCREENSHOTS = process.env.BINARY_SCREENSHOTS !== "false";
const BINARY_CHUNK_BYTES = readPositiveIntegerEnv("BINARY_CHUNK_BYTES", 64 * 1024);

let browserInstance: Browser | null = null;
let activeSocket: WebSocket | null = null;
let reconnectTimer: NodeJS.Timeout | null = null;
let isShuttingDown = false;

function sendBinaryScreenshotResponse(
  ws: WebSocket,
  requestId: string,
  payload: Record<string, unknown>,
  screenshotBuffer: Buffer
) {
  ws.send(JSON.stringify({
    type: "RESPONSE_BINARY_START",
    requestId,
    field: "screenshot",
    mimeType: "image/png",
    payload,
  }));

  for (let offset = 0; offset < screenshotBuffer.length; offset += BINARY_CHUNK_BYTES) {
    const chunk = screenshotBuffer.subarray(offset, offset + BINARY_CHUNK_BYTES);
    ws.send(createBinaryFrame(requestId, chunk));
  }

  ws.send(JSON.stringify({ type: "RESPONSE_BINARY_END", requestId }));
}

async function getBrowser(): Promise<Browser> {
  if (!browserInstance) {
    const isHeadless = process.env.HEADLESS !== "false";
    console.log(`[Simulator] Launching Chromium instance (headless: ${isHeadless})...`);
    browserInstance = await chromium.launch({
      headless: isHeadless,
      channel: process.env.PLAYWRIGHT_CHANNEL,
      args: process.env.PLAYWRIGHT_ARGS?.split(" ").filter(Boolean),
    });
  }
  return browserInstance;
}

function connectToBridge() {
  if (isShuttingDown) {
    return;
  }

  console.log(`[Simulator] Connecting to Bridge Server at ${BRIDGE_WS_URL}...`);
  const ws = new WebSocket(BRIDGE_WS_URL);
  activeSocket = ws;

  let pingInterval: NodeJS.Timeout;

  ws.on("open", () => {
    console.log("[Simulator] Connected to Bridge Server.");
    
    // Register
    ws.send(
      JSON.stringify({
        type: "REGISTER",
        role: "BROWSER",
        clientId: SIMULATOR_ID,
        metadata: {
          name: RUNNER_NAME,
          platform: RUNNER_PLATFORM,
          userAgent: process.env.USER_AGENT,
        },
        capabilities: {
          actions: ["scrape", "screenshot", "markdown", "interact"],
          profiles: true,
          binaryScreenshots: ENABLE_BINARY_SCREENSHOTS,
          encryptedPayloads: Boolean(ENCRYPTION_KEY),
          mobileViewport: RUNNER_PLATFORM === "mobile" || process.env.MOBILE_VIEWPORT === "true",
        },
      })
    );

    // Keep alive pings
    pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "PING" }));
      }
    }, 20000);
  });

  ws.on("message", async (data: string) => {
    try {
      const message = JSON.parse(data);

      if (message.type === "REGISTER_ACK") {
        console.log(`[Simulator] Successfully registered with ID: ${message.clientId}`);
      }

      if (message.type === "REQUEST") {
        const { requestId } = message;
        
        try {
          const {
            payload,
            encrypted,
            iv,
            tag,
            data: encryptedData,
            kdf,
            salt,
            iterations,
            transport = {},
          } = message;
          let finalPayload = payload;

          if (encrypted) {
            console.log(`[Simulator] Request [${requestId}] is encrypted. Decrypting...`);
            if (!ENCRYPTION_KEY) {
              throw new Error("Decryption failed: ENCRYPTION_KEY not configured on simulator");
            }
            if (kdf !== KDF_NAME) {
              throw new Error(
                `Decryption failed: unsupported key derivation "${kdf ?? "none"}". ` +
                  `This runner requires "${KDF_NAME}" — upgrade the SDK sending this request.`
              );
            }
            if (!salt) {
              throw new Error("Decryption failed: encrypted request is missing its key derivation salt");
            }
            const key = deriveKeyCached(ENCRYPTION_KEY, salt, iterations);
            const decryptedJson = decryptPayload(encryptedData, key, iv, tag);
            finalPayload = JSON.parse(decryptedJson);
          }

          if (!finalPayload) {
            throw new Error("Invalid request: No payload or decrypted data available.");
          }

          const {
            url,
            method = "GET",
            headers = {},
            cookies = [],
            action = "scrape",
            profileId,
            persistProfile = false,
            steps,
            result,
          } = finalPayload;
          console.log(`[Simulator] Routing request [${requestId}] -> ${encrypted ? "[Encrypted]" : url} (${action})${profileId ? ` profile=[${profileId}]` : ""}${action === "interact" && steps ? ` (${steps.length} steps)` : ""}`);

          // Playwright operations with a global 35s timeout
          const runScrape = async () => {
            console.log(`[Simulator] [${requestId}] Accessing Playwright browser instance...`);
            const browser = await getBrowser();

            let context;
            let isPersistent = false;

            if (profileId) {
              // Use or create a persistent profile context (stays open across requests)
              context = await getOrCreateContext(browser, profileId);
              isPersistent = true;
            } else {
              // Ephemeral context for one-off requests (existing behavior)
              console.log(`[Simulator] [${requestId}] Creating isolated ephemeral context...`);
              context = await browser.newContext(
                getContextOptions({ ...process.env, RUNNER_PLATFORM })
              );
            }

            try {
              if (cookies && cookies.length > 0) {
                console.log(`[Simulator] [${requestId}] Seeding ${cookies.length} cookies...`);
                await context.addCookies(cookies);
              }

              console.log(`[Simulator] [${requestId}] Spawning new page...`);
              const page = await context.newPage();

              if (headers && Object.keys(headers).length > 0) {
                console.log(`[Simulator] [${requestId}] Setting ${Object.keys(headers).length} custom headers...`);
                await page.setExtraHTTPHeaders(headers);
              }

              console.log(`[Simulator] [${requestId}] Navigating to URL: ${url}...`);
              const response = await page.goto(url, {
                waitUntil: "load",
                timeout: 25000,
              });

              console.log(`[Simulator] [${requestId}] Settling scripts...`);
              await page.waitForTimeout(2000);

              const status = response ? response.status() : 200;
              const respHeaders = response ? response.headers() : {};
              const activeCookies = await context.cookies();

              const resultPayload: any = {
                status,
                headers: respHeaders,
                cookies: activeCookies,
              };

              const challenge = await detectChallenge(page);
              if (challenge) {
                console.log(`[Simulator] [${requestId}] Challenge/CAPTCHA detected: ${challenge.type} (${challenge.reason})`);
                if (ws && ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: "STATUS_UPDATE",
                      requestId,
                      status: "HUMAN_INTERVENTION_NEEDED",
                      metadata: {
                        challengeType: challenge.type,
                        reason: challenge.reason,
                        url,
                        isHeadless: process.env.HEADLESS !== "false",
                      },
                    })
                  );
                }

                const isHeadless = process.env.HEADLESS !== "false";
                if (isHeadless) {
                  console.log(`[Simulator] [${requestId}] Running headless — user cannot manually resolve challenge.`);
                  resultPayload.interventionRequired = true;
                  resultPayload.interventionType = challenge.type;
                } else {
                  console.log(`[Simulator] [${requestId}] Non-headless mode — waiting for user to solve challenge...`);
                  const captchaTimeoutMs = readPositiveIntegerEnv("CAPTCHA_WAIT_TIMEOUT", 120000);
                  const resolved = await waitForChallengeResolution(page, captchaTimeoutMs);
                  if (resolved) {
                    console.log(`[Simulator] [${requestId}] Challenge resolved! Resuming request...`);
                  } else {
                    console.log(`[Simulator] [${requestId}] Challenge resolution timed out.`);
                    resultPayload.interventionRequired = true;
                    resultPayload.interventionType = challenge.type;
                  }
                }
              }

              let binaryScreenshot: Buffer | undefined;


              if (action === "scrape") {
                console.log(`[Simulator] [${requestId}] Scraping HTML content...`);
                resultPayload.content = await page.content();
              } else if (action === "screenshot") {
                console.log(`[Simulator] [${requestId}] Taking page screenshot...`);
                const screenshotBuffer = await page.screenshot({
                  type: "png",
                  fullPage: process.env.FULL_PAGE_SCREENSHOT !== "false",
                });
                resultPayload.content = await page.content();

                if (transport.binaryScreenshots && ENABLE_BINARY_SCREENSHOTS && !encrypted) {
                  binaryScreenshot = screenshotBuffer;
                } else {
                  resultPayload.screenshot = `data:image/png;base64,${screenshotBuffer.toString("base64")}`;
                }
              } else if (action === "markdown") {
                console.log(`[Simulator] [${requestId}] Extracting markdown content...`);
                const md = await extractMarkdown(page);
                resultPayload.content = md.content;
                resultPayload.format = md.format;
              } else if (action === "interact") {
                console.log(`[Simulator] [${requestId}] Running interact steps...`);

                // Validate interact request before executing
                const validationErrors = validateInteractRequest({ steps: finalPayload.steps, result: finalPayload.result });
                if (validationErrors.length > 0) {
                  throw new Error(`Interact validation failed: ${validationErrors.join("; ")}`);
                }

                const aborted = new AbortController();
                const interactTimeout = setTimeout(() => aborted.abort(), 35000);

                try {
                  const interactResult = await runInteract(page, {
                    steps: finalPayload.steps || [],
                    result: finalPayload.result || { type: "none" },
                  }, aborted.signal);

                  resultPayload.interactResult = interactResult;
                  resultPayload.status = interactResult.status === "ok" ? 200 : 400;
                  if (interactResult.content) {
                    resultPayload.content = interactResult.content;
                    if (interactResult.format) {
                      resultPayload.format = interactResult.format;
                    }
                  }
                  if (interactResult.error) {
                    resultPayload.error = interactResult.error;
                  }
                  resultPayload.finalUrl = interactResult.finalUrl;
                } finally {
                  clearTimeout(interactTimeout);
                }
              }

              // Save storage state to disk if requested and profile is active
              if (isPersistent && persistProfile) {
                await saveProfileState(profileId!);
              }

              return { resultPayload, binaryScreenshot };
            } finally {
              if (!isPersistent) {
                console.log(`[Simulator] [${requestId}] Closing ephemeral context...`);
                await context.close();
              }
              // Persistent contexts are NOT closed — they stay cached in memory
              // so cookies/session survive across requests for the same profileId.
            }
          };

          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Simulator Request Timeout (35s)")), 35000)
          );

          const { resultPayload, binaryScreenshot } = await Promise.race([runScrape(), timeoutPromise]);

          // Respond back
          if (binaryScreenshot) {
            sendBinaryScreenshotResponse(ws, requestId, resultPayload, binaryScreenshot);
          } else if (encrypted && ENCRYPTION_KEY) {
            // Reuse the requester's salt so the client can decrypt with the key it
            // already derived, instead of paying PBKDF2 again per response.
            const key = deriveKeyCached(ENCRYPTION_KEY, salt, iterations);
            const encryptedResponse = encryptPayload(JSON.stringify(resultPayload), key);
            ws.send(
              JSON.stringify({
                type: "RESPONSE",
                requestId,
                payload: {
                  encrypted: true,
                  kdf: KDF_NAME,
                  salt,
                  iterations: iterations ?? PBKDF2_ITERATIONS,
                  iv: encryptedResponse.iv,
                  tag: encryptedResponse.tag,
                  data: encryptedResponse.data,
                },
              })
            );
          } else {
            ws.send(
              JSON.stringify({
                type: "RESPONSE",
                requestId,
                payload: resultPayload,
              })
            );
          }
          console.log(`[Simulator] Request [${requestId}] resolved successfully.`);

        } catch (err: any) {
          console.error(`[Simulator] Request [${requestId}] failed:`, err.message);
          ws.send(
            JSON.stringify({
              type: "ERROR",
              requestId,
              error: err.message || "Unknown error during page retrieval",
            })
          );
        }
      }
    } catch (err) {
      console.error("[Simulator] Error handling message:", err);
    }
  });

  ws.on("close", () => {
    clearInterval(pingInterval);
    if (activeSocket === ws) {
      activeSocket = null;
    }
    if (isShuttingDown) {
      return;
    }
    console.log("[Simulator] Socket disconnected. Reconnecting in 3s...");
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }
    reconnectTimer = setTimeout(connectToBridge, 3000);
  });

  ws.on("error", (err) => {
    console.error("[Simulator] Connection error:", err.message);
    ws.close();
  });
}

// Start Simulator
connectToBridge();

async function shutdown(signal: string) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`[Simulator] Received ${signal}. Shutting down...`);

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
    activeSocket.close(1000, "Simulator shutting down");
  }

  if (browserInstance) {
    // Close all cached profile contexts first
    await closeAllProfiles();
    await browserInstance.close();
    browserInstance = null;
  }

  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
