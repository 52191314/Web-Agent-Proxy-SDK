import { z } from "zod";

// Max interact steps enforced at bridge level
const MAX_INTERACT_STEPS = 20;

const interactStepSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("goto"), url: z.string().min(1) }),
  z.object({ type: z.literal("click"), selector: z.string().min(1) }),
  z.object({ type: z.literal("fill"), selector: z.string().min(1), value: z.string() }),
  z.object({ type: z.literal("press"), selector: z.string().optional(), key: z.string().min(1) }),
  z.object({ type: z.literal("wait"), ms: z.number().int().min(0).max(15000).optional(), selector: z.string().optional() }),
  z.object({ type: z.literal("waitForURL"), urlGlob: z.string().min(1) }),
]);

const interactResultSchema = z.object({
  type: z.enum(["scrape", "screenshot", "markdown", "none"]),
});

const cookieSchema = z
  .object({
    name: z.string().min(1),
    value: z.string(),
    domain: z.string().optional(),
    path: z.string().optional(),
    expires: z.number().optional(),
    httpOnly: z.boolean().optional(),
    secure: z.boolean().optional(),
    sameSite: z.enum(["Strict", "Lax", "None"]).optional(),
  })
  .passthrough();

export const proxyRequestSchema = z
  .object({
    clientId: z.string().min(1).optional(),
    sessionKey: z.string().min(1).max(256).optional(),
    profileId: z.string().min(1).max(256).optional(),
    persistProfile: z.boolean().optional(),
    url: z.string().optional(),
    method: z.string().min(1).optional(),
    headers: z.record(z.string(), z.string()).optional(),
    cookies: z.array(cookieSchema).optional(),
    action: z.enum(["scrape", "screenshot", "markdown", "interact"]).optional(),
    steps: z.array(interactStepSchema).min(1).max(MAX_INTERACT_STEPS).optional(),
    result: interactResultSchema.optional(),
    encrypted: z.boolean().optional(),
    kdf: z.literal("pbkdf2-sha256").optional(),
    salt: z.string().min(1).max(256).optional(),
    iterations: z.number().int().min(1).max(10_000_000).optional(),
    iv: z.string().optional(),
    tag: z.string().optional(),
    data: z.string().optional(),
    failoverRetries: z.number().int().min(0).max(5).optional(),
    idempotent: z.boolean().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.encrypted) {
      if (!body.kdf) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'kdf is required when encrypted is true (expected "pbkdf2-sha256")',
          path: ["kdf"],
        });
      }
      if (!body.salt) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "salt is required when encrypted is true", path: ["salt"] });
      }
      if (body.iterations === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "iterations is required when encrypted is true",
          path: ["iterations"],
        });
      }
      if (!body.iv) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "iv is required when encrypted is true", path: ["iv"] });
      }
      if (!body.tag) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "tag is required when encrypted is true", path: ["tag"] });
      }
      if (!body.data) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "data is required when encrypted is true",
          path: ["data"],
        });
      }
      return;
    }

    // Interact requests don't require url (they use steps[...].goto)
    if (body.action === "interact") {
      if (!body.steps || body.steps.length === 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "steps are required for interact action", path: ["steps"] });
      }
      return;
    }

    // Non-encrypted non-interact requests require a valid URL
    if (!body.url) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "url is required", path: ["url"] });
      return;
    }

    try {
      const parsed = new URL(body.url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "url must use http or https",
          path: ["url"],
        });
      }
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "url must be a valid absolute URL",
        path: ["url"],
      });
    }
  });

export type ProxyRequestBody = z.infer<typeof proxyRequestSchema>;

export function validateProxyRequestBody(body: unknown):
  | { success: true; data: ProxyRequestBody }
  | { success: false; error: string; details: z.ZodIssue[] } {
  const result = proxyRequestSchema.safeParse(body);
  if (result.success) {
    return { success: true, data: result.data };
  }

  const first = result.error.issues[0];
  const path = first?.path?.length ? first.path.join(".") : "body";
  const message = first ? `${path}: ${first.message}` : "Invalid request body";
  return { success: false, error: message, details: result.error.issues };
}
