import { z } from "zod";
import { webhookUrlSchema } from "./webhooks.js";

/**
 * Organisation-scoped customer API keys & self-serve org webhooks (PRD 164).
 */
export const orgApiKeyScopes = ["read", "write"] as const;
export const orgApiKeyScopeSchema = z.enum(orgApiKeyScopes);
export type OrgApiKeyScope = z.infer<typeof orgApiKeyScopeSchema>;

export const orgApiKeyScopeInfo: Record<
  OrgApiKeyScope,
  { label: string; description: string }
> = {
  read: {
    label: "Read",
    description: "Call GET and HEAD endpoints on /api/app/*.",
  },
  write: {
    label: "Write",
    description:
      "Call mutating endpoints (POST, PUT, PATCH, DELETE) on /api/app/*.",
  },
};

export const orgApiKeyStatuses = ["active", "revoked", "expired"] as const;
export const orgApiKeyStatusSchema = z.enum(orgApiKeyStatuses);
export type OrgApiKeyStatus = z.infer<typeof orgApiKeyStatusSchema>;

export const orgApiKeyLimits = {
  maxKeys: 50,
  nameMax: 80,
  maxExpiryDays: 365,
} as const;

export const orgApiKeySchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(orgApiKeyScopeSchema),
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
    .max(10)
    .transform((scopes) => [...new Set(scopes)]),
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
