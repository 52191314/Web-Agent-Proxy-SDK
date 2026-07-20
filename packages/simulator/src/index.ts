import { chromium, Browser } from "playwright";
import WebSocket from "ws";
import { deriveKey, encryptPayload, decryptPayload } from "./crypto-helper.js";

const BRIDGE_WS_URL = process.env.BRIDGE_WS_URL || "ws://localhost:8080/ws";
const SIMULATOR_ID = process.env.SIMULATOR_ID || `sim_desktop_${Math.random().toString(36).substring(2, 9)}`;
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;

let browserInstance: Browser | null = null;

async function getBrowser(): Promise<Browser> {
  if (!browserInstance) {
    console.log("[Simulator] Launching Chromium instance...");
    browserInstance = await chromium.launch({
      headless: process.env.HEADLESS !== "false",
    });
  }
  return browserInstance;
}

function connectToBridge() {
  console.log(`[Simulator] Connecting to Bridge Server at ${BRIDGE_WS_URL}...`);
  const ws = new WebSocket(BRIDGE_WS_URL);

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
          name: "Playwright Local Simulator",
          platform: "desktop",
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
          const { payload, encrypted, iv, tag, data: encryptedData } = message;
          let finalPayload = payload;

          if (encrypted) {
            console.log(`[Simulator] Request [${requestId}] is encrypted. Decrypting...`);
            if (!ENCRYPTION_KEY) {
              throw new Error("Decryption failed: ENCRYPTION_KEY not configured on simulator");
            }
            const key = deriveKey(ENCRYPTION_KEY);
            const decryptedJson = decryptPayload(encryptedData, key, iv, tag);
            finalPayload = JSON.parse(decryptedJson);
          }

          if (!finalPayload) {
            throw new Error("Invalid request: No payload or decrypted data available.");
          }

          const { url, method = "GET", headers = {}, cookies = [], action = "scrape" } = finalPayload;
          console.log(`[Simulator] Routing request [${requestId}] -> ${encrypted ? "[Encrypted]" : url} (${action})`);

          // Playwright operations with a global 35s timeout
          const runScrape = async () => {
            console.log(`[Simulator] [${requestId}] Accessing Playwright browser instance...`);
            const browser = await getBrowser();
            
            console.log(`[Simulator] [${requestId}] Creating isolated context...`);
            const context = await browser.newContext({
              viewport: { width: 1280, height: 800 },
            });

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

            if (action === "scrape") {
              console.log(`[Simulator] [${requestId}] Scraping HTML content...`);
              resultPayload.content = await page.content();
            } else if (action === "screenshot") {
              console.log(`[Simulator] [${requestId}] Taking page screenshot...`);
              const screenshotBuffer = await page.screenshot({ type: "png" });
              resultPayload.screenshot = `data:image/png;base64,${screenshotBuffer.toString("base64")}`;
              resultPayload.content = await page.content();
            }

            console.log(`[Simulator] [${requestId}] Closing context...`);
            await context.close();
            return resultPayload;
          };

          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("Simulator Request Timeout (35s)")), 35000)
          );

          const resultPayload = await Promise.race([runScrape(), timeoutPromise]);

          // Respond back
          if (encrypted && ENCRYPTION_KEY) {
            const key = deriveKey(ENCRYPTION_KEY);
            const encryptedResponse = encryptPayload(JSON.stringify(resultPayload), key);
            ws.send(
              JSON.stringify({
                type: "RESPONSE",
                requestId,
                payload: {
                  encrypted: true,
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
    console.log("[Simulator] Socket disconnected. Reconnecting in 3s...");
    clearInterval(pingInterval);
    setTimeout(connectToBridge, 3000);
  });

  ws.on("error", (err) => {
    console.error("[Simulator] Connection error:", err.message);
    ws.close();
  });
}

// Start Simulator
connectToBridge();

// Cleanup on shutdown
process.on("SIGINT", async () => {
  console.log("[Simulator] Shutting down...");
  if (browserInstance) {
    await browserInstance.close();
  }
  process.exit(0);
});
