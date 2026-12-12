import { z } from "zod";

/**
 * MCP & API Security Guardrails, Policy Engine & Security Events (PRD 175).
 */
export const apiSecuritySurfaces = [
  "admin_api",
  "admin_mcp",
  "customer_api",
  "customer_mcp",
] as const;
export const apiSecuritySurfaceSchema = z.enum(apiSecuritySurfaces);
export type ApiSecuritySurface = z.infer<typeof apiSecuritySurfaceSchema>;

export const apiSecurityEventTypes = [
  "invalid_key",
  "insufficient_scope",
  "ip_blocked",
  "rate_limited",
  "destructive_blocked",
  "surface_disabled",
  "kill_switch",
  "prompt_injection_flagged",
] as const;
export const apiSecurityEventTypeSchema = z.enum(apiSecurityEventTypes);
export type ApiSecurityEventType = z.infer<typeof apiSecurityEventTypeSchema>;

export const apiSecuritySurfaceLabels: Record<ApiSecuritySurface, string> = {
  admin_api: "Admin REST API",
  admin_mcp: "Admin MCP",
  customer_api: "Customer API v1",
  customer_mcp: "Customer MCP",
};

export const apiSecurityEventLabels: Record<ApiSecurityEventType, string> = {
  invalid_key: "Invalid / revoked key",
  insufficient_scope: "Insufficient scope",
  ip_blocked: "IP allowlist blocked",
  rate_limited: "Rate limit exceeded",
  destructive_blocked: "Destructive action blocked",
  surface_disabled: "Surface paused",
  kill_switch: "Kill switch triggered",
  prompt_injection_flagged: "Suspicious UGC pattern flagged",
};

export const apiSecurityPolicySchema = z.object({
  customerApiEnabled: z.boolean(),
  customerMcpEnabled: z.boolean(),
  adminApiKeysEnabled: z.boolean(),
  adminMcpKeysEnabled: z.boolean(),
  requireApprovalForDestructiveMcp: z.boolean(),
  maxKeyExpiryDays: z.number().int().min(1).max(365).nullable(),
  defaultRateLimitPerMinute: z.number().int().min(10).max(1000),
  updatedBy: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type ApiSecurityPolicy = z.infer<typeof apiSecurityPolicySchema>;

export const apiSecurityPolicyUpdateSchema = z
  .object({
    customerApiEnabled: z.boolean().optional(),
    customerMcpEnabled: z.boolean().optional(),
    adminApiKeysEnabled: z.boolean().optional(),
    adminMcpKeysEnabled: z.boolean().optional(),
    requireApprovalForDestructiveMcp: z.boolean().optional(),
    maxKeyExpiryDays: z.number().int().min(1).max(365).nullable().optional(),
    defaultRateLimitPerMinute: z.number().int().min(10).max(1000).optional(),
  })
  .strict();
export type ApiSecurityPolicyUpdate = z.infer<
  typeof apiSecurityPolicyUpdateSchema
>;

export const apiSecurityEventSchema = z.object({
  id: z.string(),
  surface: apiSecuritySurfaceSchema,
  eventType: apiSecurityEventTypeSchema,
  keyPrefix: z.string().nullable(),
  organizationId: z.string().nullable(),
  ipHash: z.string().nullable(),
  method: z.string().nullable(),
  pathOrTool: z.string(),
  detail: z.string(),
  createdAt: z.string(),
});
export type ApiSecurityEvent = z.infer<typeof apiSecurityEventSchema>;

export const apiSecurityOverviewSchema = z.object({
  policy: apiSecurityPolicySchema,
  stats: z.object({
    blocked24h: z.number().int().nonnegative(),
    rateLimited24h: z.number().int().nonnegative(),
    activeAdminKeys: z.number().int().nonnegative(),
    activeOrgKeys: z.number().int().nonnegative(),
  }),
  events: z.array(apiSecurityEventSchema),
  totalEvents: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
});
export type ApiSecurityOverview = z.infer<typeof apiSecurityOverviewSchema>;

export const apiSecurityEventQuerySchema = z.object({
  surface: apiSecuritySurfaceSchema.optional(),
  eventType: apiSecurityEventTypeSchema.optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});
export type ApiSecurityEventQuery = z.infer<typeof apiSecurityEventQuerySchema>;
