import { z } from "zod";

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
    url: z.string().min(1, "url is required"),
    method: z.string().min(1).optional(),
    headers: z.record(z.string(), z.string()).optional(),
    cookies: z.array(cookieSchema).optional(),
    action: z.enum(["scrape", "screenshot"]).optional(),
    encrypted: z.boolean().optional(),
    iv: z.string().optional(),
    tag: z.string().optional(),
    data: z.string().optional(),
    failoverRetries: z.number().int().min(0).max(5).optional(),
    idempotent: z.boolean().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.encrypted) {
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

    // Plain requests must look like absolute http(s) URLs.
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
