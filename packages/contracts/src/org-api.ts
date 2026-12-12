import { z } from "zod";
import { webhookUrlSchema } from "./webhooks.js";

/**
 * Pure zero-dependency validator for IPv4, IPv6, and CIDR notation (PRD 173).
 * Shared between browser and server contracts without Node builtins.
 */
function parseIpv4(input: string): boolean {
  const parts = input.split(".");
  if (parts.length !== 4) return false;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return false;
    const num = Number(part);
    if (num < 0 || num > 255) return false;
  }
  return true;
}

function parseIpv6(input: string): boolean {
  if (!input || input.includes(":::")) return false;
  const lower = input.toLowerCase();
  const doubleColonParts = lower.split("::");
  if (doubleColonParts.length > 2) return false;

  const parseGroups = (
    segment: string,
    allowEmbeddedIpv4: boolean,
  ): number | null => {
    if (segment === "") return 0;
    const tokens = segment.split(":");
    let count = 0;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) return null;
      if (allowEmbeddedIpv4 && i === tokens.length - 1 && token.includes(".")) {
        if (!parseIpv4(token)) return null;
        count += 2;
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        count += 1;
      }
    }
    return count;
  };

  if (doubleColonParts.length === 1) {
    const count = parseGroups(doubleColonParts[0] ?? "", true);
    return count === 8;
  }

  const leftCount = parseGroups(doubleColonParts[0] ?? "", false);
  const rightCount = parseGroups(doubleColonParts[1] ?? "", true);
  if (leftCount === null || rightCount === null) return false;
  return leftCount + rightCount < 8;
}

/** Validates an IPv4/IPv6 address or IPv4/IPv6 CIDR range (e.g. `203.0.113.0/24`, `2001:db8::/32`). */
export function isValidOrgApiIpOrCidr(entry: string): boolean {
  const trimmed = entry.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx === -1) {
    return parseIpv4(trimmed) || parseIpv6(trimmed);
  }
  if (trimmed.indexOf("/", slashIdx + 1) !== -1) return false;
  const addr = trimmed.slice(0, slashIdx);
  const prefixStr = trimmed.slice(slashIdx + 1);
  if (!/^(?:0|[1-9]\d{0,2})$/.test(prefixStr)) return false;
  const prefix = Number(prefixStr);
  if (parseIpv4(addr)) return prefix >= 0 && prefix <= 32;
  if (parseIpv6(addr)) return prefix >= 0 && prefix <= 128;
  return false;
}

/**
 * Organisation-scoped customer API keys & self-serve org webhooks (PRD 164 + PRD 173).
 *
 * Legacy `"read"` and `"write"` scopes remain 100% supported alongside
 * fine-grained `resource:action` scopes for Customer REST API v1 and MCP.
 */
export const orgApiKeyScopes = [
  "read",
  "write",
  "org:read",
  "members:read",
  "billing:read",
  "credits:read",
  "credits:write",
  "flags:read",
  "roadmap:read",
  "roadmap:write",
  "catalog:read",
  "webhooks:read",
  "webhooks:write",
  "mcp:invoke",
] as const;
export const orgApiKeyScopeSchema = z.enum(orgApiKeyScopes);
export type OrgApiKeyScope = z.infer<typeof orgApiKeyScopeSchema>;

/** Fine-grained scopes for Customer API v1 & MCP (excluding legacy wildcard scopes). */
export const orgApiKeyGranularScopes = [
  "org:read",
  "members:read",
  "billing:read",
  "credits:read",
  "credits:write",
  "flags:read",
  "roadmap:read",
  "roadmap:write",
  "catalog:read",
  "webhooks:read",
  "webhooks:write",
  "mcp:invoke",
] as const satisfies readonly OrgApiKeyScope[];

export const orgApiKeyScopeInfo: Record<
  OrgApiKeyScope,
  { label: string; description: string }
> = {
  read: {
    label: "Read",
    description:
      "Legacy broad read access: grants GET/HEAD on /api/app/*, all *:read scopes on /api/v1/*, and read-only MCP.",
  },
  write: {
    label: "Write",
    description:
      "Legacy broad write access: grants mutating calls on /api/app/* and all *:write scopes on /api/v1/*.",
  },
  "org:read": {
    label: "Organisation (read)",
    description:
      "Read organisation profile and key metadata via GET /api/v1/me.",
  },
  "members:read": {
    label: "Members (read)",
    description: "List organisation members via GET /api/v1/members.",
  },
  "billing:read": {
    label: "Billing (read)",
    description:
      "Inspect plan, entitlements, subscription status, seats, and usage via GET /api/v1/billing.",
  },
  "credits:read": {
    label: "Credits (read)",
    description:
      "Read credit wallet balance and ledger history via GET /api/v1/credits*.",
  },
  "credits:write": {
    label: "Credits (write)",
    description:
      "Deduct credits from the organisation wallet via POST /api/v1/credits/spend.",
  },
  "flags:read": {
    label: "Feature flags (read)",
    description:
      "Evaluate runtime feature flags for this organisation via GET /api/v1/flags*.",
  },
  "roadmap:read": {
    label: "Roadmap (read)",
    description: "Read public roadmap items via GET /api/v1/roadmap.",
  },
  "roadmap:write": {
    label: "Roadmap (write)",
    description:
      "Submit feature requests and toggle votes via POST /api/v1/roadmap*.",
  },
  "catalog:read": {
    label: "Catalogue (read)",
    description:
      "Read published store products, courses, events, and booking types via GET /api/v1/catalog/*.",
  },
  "webhooks:read": {
    label: "Webhooks (read)",
    description:
      "List organisation webhook endpoints and delivery logs via GET /api/v1/webhooks*.",
  },
  "webhooks:write": {
    label: "Webhooks (write)",
    description:
      "Create and delete organisation webhook endpoints via /api/v1/webhooks*.",
  },
  "mcp:invoke": {
    label: "MCP invoke",
    description:
      "Invoke organisation-scoped Model Context Protocol (MCP) tools.",
  },
};

/**
 * Checks whether a key's granted scopes satisfy `required` (PRD 173).
 *
 * Backward-compatibility rules:
 * - Exact match always returns true.
 * - Legacy `"read"` grants any `*:read` scope (and `"read"`).
 * - Legacy `"write"` grants any `*:write` scope (and `"write"`).
 * - `"mcp:invoke"` is satisfied by explicit `"mcp:invoke"` OR legacy `"read"`.
 */
export function orgKeyHasScope(
  grantedScopes: readonly string[],
  required: OrgApiKeyScope,
): boolean {
  if (grantedScopes.includes(required)) return true;
  if (required.endsWith(":read") && grantedScopes.includes("read")) return true;
  if (required.endsWith(":write") && grantedScopes.includes("write")) {
    return true;
  }
  if (required === "mcp:invoke" && grantedScopes.includes("read")) return true;
  return false;
}

export type OrgApiKeyPresetId =
  | "read_only"
  | "credits_billing"
  | "webhooks_ops"
  | "full_api_mcp";

export const orgApiKeyPresets: Record<
  OrgApiKeyPresetId,
  {
    id: OrgApiKeyPresetId;
    label: string;
    description: string;
    scopes: readonly OrgApiKeyScope[];
  }
> = {
  read_only: {
    id: "read_only",
    label: "Read-only",
    description:
      "Safe read access across org, members, billing, credits, flags, roadmap, catalogue, and webhooks.",
    scopes: [
      "org:read",
      "members:read",
      "billing:read",
      "credits:read",
      "flags:read",
      "roadmap:read",
      "catalog:read",
      "webhooks:read",
    ],
  },
  credits_billing: {
    id: "credits_billing",
    label: "Credits & Billing",
    description:
      "Check plan entitlements, inspect credit balances and ledger entries, and spend credits.",
    scopes: ["org:read", "billing:read", "credits:read", "credits:write"],
  },
  webhooks_ops: {
    id: "webhooks_ops",
    label: "Webhooks & Automation",
    description:
      "Manage outbound webhooks, read feature flags, and interact with the public roadmap.",
    scopes: [
      "org:read",
      "flags:read",
      "roadmap:read",
      "roadmap:write",
      "webhooks:read",
      "webhooks:write",
    ],
  },
  full_api_mcp: {
    id: "full_api_mcp",
    label: "Full API + MCP",
    description:
      "All granular Customer API v1 read/write scopes plus MCP tool invocation.",
    scopes: [...orgApiKeyGranularScopes],
  },
};

export const orgApiKeyStatuses = ["active", "revoked", "expired"] as const;
export const orgApiKeyStatusSchema = z.enum(orgApiKeyStatuses);
export type OrgApiKeyStatus = z.infer<typeof orgApiKeyStatusSchema>;

export const orgApiKeyLimits = {
  maxKeys: 50,
  nameMax: 80,
  maxExpiryDays: 365,
  maxAllowedIps: 25,
  rateLimitMin: 10,
  rateLimitMax: 1000,
  rateLimitDefault: 120,
} as const;

export const orgApiKeySchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(orgApiKeyScopeSchema),
  allowedIps: z.array(z.string()).default([]),
  rateLimitPerMinute: z
    .number()
    .int()
    .min(orgApiKeyLimits.rateLimitMin)
    .max(orgApiKeyLimits.rateLimitMax)
    .default(orgApiKeyLimits.rateLimitDefault),
  lastUsedIp: z.string().nullable().default(null),
  createdBy: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
  status: orgApiKeyStatusSchema,
});
export type OrgApiKey = z.infer<typeof orgApiKeySchema>;

/** Returned ONCE on creation with the plaintext bearer `token`. */
export const orgApiKeyCreatedSchema = orgApiKeySchema.extend({
  token: z.string(),
});
export type OrgApiKeyCreated = z.infer<typeof orgApiKeyCreatedSchema>;

export const orgApiKeyListSchema = z.object({
  keys: z.array(orgApiKeySchema),
  entitled: z.boolean(),
});
export type OrgApiKeyList = z.infer<typeof orgApiKeyListSchema>;

export const orgApiKeyCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name for this key")
    .max(
      orgApiKeyLimits.nameMax,
      `Use at most ${orgApiKeyLimits.nameMax} characters`,
    ),
  scopes: z
    .array(orgApiKeyScopeSchema)
    .min(1, "Pick at least one scope")
    .max(orgApiKeyScopes.length)
    .transform((scopes) => [...new Set(scopes)]),
  allowedIps: z
    .array(
      z
        .string()
        .trim()
        .refine(
          isValidOrgApiIpOrCidr,
          "Enter valid IPv4/IPv6 addresses or CIDR ranges (e.g. 203.0.113.0/24)",
        ),
    )
    .max(
      orgApiKeyLimits.maxAllowedIps,
      `Use at most ${orgApiKeyLimits.maxAllowedIps} IP or CIDR entries`,
    )
    .default([])
    .transform((ips) => [...new Set(ips.map((entry) => entry.trim()))]),
  rateLimitPerMinute: z
    .number()
    .int("Rate limit must be a whole number")
    .min(
      orgApiKeyLimits.rateLimitMin,
      `Rate limit must be at least ${orgApiKeyLimits.rateLimitMin} requests/min`,
    )
    .max(
      orgApiKeyLimits.rateLimitMax,
      `Rate limit can be at most ${orgApiKeyLimits.rateLimitMax} requests/min`,
    )
    .default(orgApiKeyLimits.rateLimitDefault),
  expiresInDays: z
    .number()
    .int()
    .min(1, "Expiry must be at least 1 day")
    .max(
      orgApiKeyLimits.maxExpiryDays,
      `Expiry can be at most ${orgApiKeyLimits.maxExpiryDays} days`,
    )
    .nullable()
    .optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
});
export type OrgApiKeyCreate = z.input<typeof orgApiKeyCreateSchema>;

export const orgApiKeyRevokeSchema = z.object({
  key: orgApiKeySchema,
});
export type OrgApiKeyRevoke = z.infer<typeof orgApiKeyRevokeSchema>;

// ---------------------------------------------------------------------------
// Self-serve organisation webhooks
// ---------------------------------------------------------------------------

export const orgWebhookEvents = [
  "member.joined",
  "member.removed",
  "billing.plan_changed",
  "api_key.created",
  "api_key.revoked",
  "test.ping",
] as const;
export const orgWebhookEventSchema = z.enum(orgWebhookEvents);
export type OrgWebhookEvent = z.infer<typeof orgWebhookEventSchema>;

export const orgWebhookSubscribableEvents = [
  "member.joined",
  "member.removed",
  "billing.plan_changed",
  "api_key.created",
  "api_key.revoked",
] as const satisfies readonly OrgWebhookEvent[];

export const orgWebhookEventInfo: Record<
  OrgWebhookEvent,
  { label: string; description: string }
> = {
  "member.joined": {
    label: "Member joined",
    description:
      "Someone joined or accepted an invitation to this organisation.",
  },
  "member.removed": {
    label: "Member removed",
    description: "A member was removed from or left this organisation.",
  },
  "billing.plan_changed": {
    label: "Billing plan changed",
    description: "The organisation moved to another plan or seat count.",
  },
  "api_key.created": {
    label: "API key created",
    description: "A new organisation API key was generated.",
  },
  "api_key.revoked": {
    label: "API key revoked",
    description: "An organisation API key was revoked.",
  },
  "test.ping": {
    label: "Test ping",
    description: "A manual test delivery sent from organisation settings.",
  },
};

export const orgWebhookLimits = {
  maxEndpoints: 20,
  maxAttempts: 6,
  timeoutMs: 10_000,
  responseSnippet: 500,
  recentDeliveries: 100,
  urlMax: 2_000,
  descriptionMax: 200,
} as const;

export const orgWebhookDeliveryStatuses = [
  "pending",
  "delivered",
  "failed",
] as const;
export const orgWebhookDeliveryStatusSchema = z.enum(
  orgWebhookDeliveryStatuses,
);
export type OrgWebhookDeliveryStatus = z.infer<
  typeof orgWebhookDeliveryStatusSchema
>;

export const orgWebhookEventListSchema = z
  .array(orgWebhookEventSchema)
  .min(1, "Pick at least one event")
  .max(20)
  .transform((events) => [...new Set(events)]);

export const orgWebhookEndpointSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  url: z.string(),
  description: z.string(),
  events: z.array(orgWebhookEventSchema),
  enabled: z.boolean(),
  secretHint: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrgWebhookEndpoint = z.infer<typeof orgWebhookEndpointSchema>;

/** Returned ONCE on create with the signing `secret`. */
export const orgWebhookEndpointCreatedSchema = orgWebhookEndpointSchema.extend({
  secret: z.string(),
});
export type OrgWebhookEndpointCreated = z.infer<
  typeof orgWebhookEndpointCreatedSchema
>;

export const orgWebhookEndpointListSchema = z.object({
  endpoints: z.array(orgWebhookEndpointSchema),
  entitled: z.boolean(),
});
export type OrgWebhookEndpointList = z.infer<
  typeof orgWebhookEndpointListSchema
>;

export const orgWebhookEndpointCreateSchema = z.object({
  url: webhookUrlSchema,
  description: z
    .string()
    .trim()
    .max(orgWebhookLimits.descriptionMax)
    .default(""),
  events: orgWebhookEventListSchema,
});
export type OrgWebhookEndpointCreate = z.input<
  typeof orgWebhookEndpointCreateSchema
>;

export const orgWebhookEndpointUpdateSchema = z
  .object({
    url: webhookUrlSchema.optional(),
    description: z
      .string()
      .trim()
      .max(orgWebhookLimits.descriptionMax)
      .optional(),
    events: orgWebhookEventListSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "Nothing to change",
  });
export type OrgWebhookEndpointUpdate = z.input<
  typeof orgWebhookEndpointUpdateSchema
>;

export const orgWebhookSecretSchema = z.object({
  secret: z.string(),
  secretHint: z.string(),
});
export type OrgWebhookSecret = z.infer<typeof orgWebhookSecretSchema>;

export const orgWebhookDeliverySchema = z.object({
  id: z.string(),
  endpointId: z.string(),
  organizationId: z.string(),
  event: z.string(),
  eventId: z.string(),
  payload: z.record(z.string(), z.unknown()),
  status: orgWebhookDeliveryStatusSchema,
  attempts: z.number().int().nonnegative(),
  responseStatus: z.number().int().nullable(),
  responseBody: z.string().nullable(),
  error: z.string().nullable(),
  nextAttemptAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  createdAt: z.string(),
});
export type OrgWebhookDelivery = z.infer<typeof orgWebhookDeliverySchema>;

export const orgWebhookDeliveryListSchema = z.object({
  deliveries: z.array(orgWebhookDeliverySchema),
});
export type OrgWebhookDeliveryList = z.infer<
  typeof orgWebhookDeliveryListSchema
>;

export const orgWebhookDeleteSchema = z.object({
  deleted: z.literal(true),
});
export type OrgWebhookDelete = z.infer<typeof orgWebhookDeleteSchema>;
