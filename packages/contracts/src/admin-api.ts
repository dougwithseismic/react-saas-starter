import { z } from "zod";

/**
 * Scoped Admin API keys (`adm_live_...` / `adm_test_...`) for programmatic
 * access to `/api/admin/*` REST routes and `/api/mcp` (PRD 172).
 */
export const adminApiKeyScopes = [
  "admin:read",
  "content:read",
  "content:write",
  "commerce:read",
  "commerce:write",
  "growth:read",
  "growth:write",
  "billing:read",
  "credits:write",
  "users:read",
  "users:write",
  "analytics:read",
  "ops:read",
  "ops:write",
  "mcp:invoke",
  "admin:destructive",
] as const;
export const adminApiKeyScopeSchema = z.enum(adminApiKeyScopes);
export type AdminApiKeyScope = z.infer<typeof adminApiKeyScopeSchema>;

export type AdminApiKeyScopeRisk = "read" | "write" | "destructive";

export const adminApiKeyScopeInfo: Record<
  AdminApiKeyScope,
  {
    label: string;
    group: string;
    description: string;
    risk: AdminApiKeyScopeRisk;
  }
> = {
  "admin:read": {
    label: "Read all admin data",
    group: "General",
    description:
      "Read-only access across every admin GET endpoint and read-only MCP tool (implies all *:read scopes).",
    risk: "read",
  },
  "mcp:invoke": {
    label: "Invoke Admin MCP",
    group: "General",
    description:
      "Allow this key to authenticate against POST /api/mcp. Tools remain filtered to this key's granted domain scopes.",
    risk: "read",
  },
  "content:read": {
    label: "Content (read)",
    group: "Content & site",
    description:
      "Read pages, media, forms, overlays, answers, glossary, docs, components and designs.",
    risk: "read",
  },
  "content:write": {
    label: "Content (write)",
    group: "Content & site",
    description:
      "Create, edit and publish pages, media, forms, overlays, answers, glossary and designs.",
    risk: "write",
  },
  "commerce:read": {
    label: "Commerce (read)",
    group: "Commerce",
    description:
      "Read store products, orders, discounts, licenses, courses, bookings, events, feeds and reviews.",
    risk: "read",
  },
  "commerce:write": {
    label: "Commerce (write)",
    group: "Commerce",
    description:
      "Manage store products, discounts, licenses, courses, bookings, events and reviews.",
    risk: "write",
  },
  "growth:read": {
    label: "Growth (read)",
    group: "Growth",
    description:
      "Read newsletters, email campaigns, audience, automations, links, experiments, affiliates, community and roadmap.",
    risk: "read",
  },
  "growth:write": {
    label: "Growth (write)",
    group: "Growth",
    description:
      "Create and manage campaigns, automations, links, experiments, affiliates, community and roadmap items.",
    risk: "write",
  },
  "billing:read": {
    label: "Billing & credits (read)",
    group: "Billing & customers",
    description:
      "Read subscriptions, revenue, gifts and credit wallets (Stripe webhooks remain the sole writer of subscriptions).",
    risk: "read",
  },
  "credits:write": {
    label: "Credits (adjust)",
    group: "Billing & customers",
    description: "Grant or adjust organisation credit balances manually.",
    risk: "write",
  },
  "users:read": {
    label: "Users & orgs (read)",
    group: "Billing & customers",
    description:
      "Read user profiles, organisations, customer health scores, NPS responses and support threads.",
    risk: "read",
  },
  "users:write": {
    label: "Users & orgs (write)",
    group: "Billing & customers",
    description:
      "Update user metadata, customer health refreshes, support replies and member notifications.",
    risk: "write",
  },
  "analytics:read": {
    label: "Analytics & audit (read)",
    group: "Observability",
    description:
      "Read analytics reports, live traffic, MCP analytics and the admin audit log.",
    risk: "read",
  },
  "ops:read": {
    label: "Operations (read)",
    group: "Operations",
    description:
      "Read feature flags, site settings, redirects, status page, webhooks, integrations and background workers.",
    risk: "read",
  },
  "ops:write": {
    label: "Operations (write)",
    group: "Operations",
    description:
      "Modify feature flags, site settings, redirects, status incidents, webhooks, integrations and agent jobs.",
    risk: "write",
  },
  "admin:destructive": {
    label: "Destructive actions",
    group: "Privileged",
    description:
      "Explicitly unlocks DELETE operations on users/orgs, refunds, role changes, SSO changes, and destructive MCP tools.",
    risk: "destructive",
  },
};

export const adminApiKeyPresets = [
  {
    id: "read_only",
    label: "Read-only analyst",
    description: "Safe GET access across all admin endpoints.",
    scopes: ["admin:read"] as AdminApiKeyScope[],
  },
  {
    id: "mcp_readonly",
    label: "MCP agent (read-only)",
    description:
      "Connect Claude or Cursor to read admin metrics & content safely.",
    scopes: ["admin:read", "mcp:invoke"] as AdminApiKeyScope[],
  },
  {
    id: "content_cms",
    label: "Content & CMS automation",
    description: "Read and publish pages, docs, media, answers and glossary.",
    scopes: [
      "content:read",
      "content:write",
      "mcp:invoke",
    ] as AdminApiKeyScope[],
  },
  {
    id: "commerce_ops",
    label: "Commerce & growth ops",
    description:
      "Read billing/analytics and manage store, courses, events & growth.",
    scopes: [
      "commerce:read",
      "commerce:write",
      "growth:read",
      "growth:write",
      "billing:read",
      "analytics:read",
    ] as AdminApiKeyScope[],
  },
  {
    id: "full_admin",
    label: "Full admin (non-destructive)",
    description: "All read & write scopes + MCP without destructive deletes.",
    scopes: [
      "admin:read",
      "content:write",
      "commerce:write",
      "growth:write",
      "credits:write",
      "users:write",
      "ops:write",
      "mcp:invoke",
    ] as AdminApiKeyScope[],
  },
] as const;

/**
 * Checks whether a key's granted scopes satisfy a required admin scope.
 * `admin:read` implies every `*:read` domain scope; writes and
 * `admin:destructive` always require an explicit grant.
 */
export function adminKeyHasScope(
  granted: readonly string[],
  required: AdminApiKeyScope,
): boolean {
  if (granted.includes(required)) return true;
  if (required.endsWith(":read") && granted.includes("admin:read")) return true;
  return false;
}

export const adminApiKeyStatuses = ["active", "revoked", "expired"] as const;
export const adminApiKeyStatusSchema = z.enum(adminApiKeyStatuses);
export type AdminApiKeyStatus = z.infer<typeof adminApiKeyStatusSchema>;

export const adminApiKeyLimits = {
  maxKeys: 50,
  nameMax: 80,
  maxExpiryDays: 365,
  maxAllowedIps: 25,
  minRateLimit: 10,
  maxRateLimit: 1000,
  defaultRateLimit: 120,
} as const;

// Basic IPv4 / IPv6 address or CIDR validation (strict full check runs server-side too).
const ipOrCidrPattern =
  /^([0-9a-fA-F:.]+)(\/(?:[0-9]|[1-9][0-9]|1[0-1][0-9]|12[0-8]))?$/;

export const ipCidrEntrySchema = z
  .string()
  .trim()
  .min(3, "Enter a valid IP address or CIDR")
  .max(64, "IP/CIDR entry is too long")
  .regex(
    ipOrCidrPattern,
    "Enter a valid IPv4/IPv6 address or CIDR (e.g. 203.0.113.10 or 10.0.0.0/24)",
  );

export const adminApiKeySchema = z.object({
  id: z.string(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(adminApiKeyScopeSchema),
  allowedIps: z.array(z.string()),
  rateLimitPerMinute: z.number().int(),
  createdBy: z.string().nullable(),
  createdByEmail: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  lastUsedIp: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  revokedBy: z.string().nullable(),
  createdAt: z.string(),
  status: adminApiKeyStatusSchema,
});
export type AdminApiKey = z.infer<typeof adminApiKeySchema>;

/** Returned ONCE on creation with the plaintext bearer `token`. */
export const adminApiKeyCreatedSchema = adminApiKeySchema.extend({
  token: z.string(),
});
export type AdminApiKeyCreated = z.infer<typeof adminApiKeyCreatedSchema>;

export const adminApiKeyListSchema = z.object({
  keys: z.array(adminApiKeySchema),
  mcpUrl: z.string().nullable(),
});
export type AdminApiKeyList = z.infer<typeof adminApiKeyListSchema>;

export const adminApiKeyCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name for this key")
    .max(
      adminApiKeyLimits.nameMax,
      `Use at most ${adminApiKeyLimits.nameMax} characters`,
    ),
  scopes: z
    .array(adminApiKeyScopeSchema)
    .min(1, "Pick at least one scope")
    .max(adminApiKeyScopes.length)
    .transform((scopes) => [...new Set(scopes)]),
  allowedIps: z
    .array(ipCidrEntrySchema)
    .max(
      adminApiKeyLimits.maxAllowedIps,
      `Allow at most ${adminApiKeyLimits.maxAllowedIps} IP/CIDR entries`,
    )
    .default([])
    .transform((ips) => [...new Set(ips)]),
  rateLimitPerMinute: z
    .number()
    .int()
    .min(adminApiKeyLimits.minRateLimit)
    .max(adminApiKeyLimits.maxRateLimit)
    .default(adminApiKeyLimits.defaultRateLimit),
  expiresInDays: z
    .number()
    .int()
    .min(1, "Expiry must be at least 1 day")
    .max(
      adminApiKeyLimits.maxExpiryDays,
      `Expiry can be at most ${adminApiKeyLimits.maxExpiryDays} days`,
    )
    .nullable()
    .optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
});
export type AdminApiKeyCreate = z.input<typeof adminApiKeyCreateSchema>;

export const adminApiKeyRevokeSchema = z.object({
  key: adminApiKeySchema,
});
export type AdminApiKeyRevoke = z.infer<typeof adminApiKeyRevokeSchema>;

export const adminApiKeyRevokeAllSchema = z.object({
  revokedCount: z.number().int().nonnegative(),
});
export type AdminApiKeyRevokeAll = z.infer<typeof adminApiKeyRevokeAllSchema>;
