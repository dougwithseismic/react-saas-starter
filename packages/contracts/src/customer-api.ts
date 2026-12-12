import { z } from "zod";
import {
  billingSubscriptionSchema,
  entitlementsSchema,
  meterUsageSchema,
  planIdSchema,
  prepaidTermSchema,
  seatSummarySchema,
} from "./billing.js";
import { creditLedgerEntrySchema } from "./credits.js";
import {
  orgApiKeyScopeSchema,
  orgWebhookDeliverySchema,
  orgWebhookEndpointSchema,
} from "./org-api.js";
import {
  roadmapItemSchema,
  roadmapPublicListSchema,
  roadmapSubmitInputSchema,
  roadmapVoteResultSchema,
} from "./roadmap.js";

/**
 * Public Customer REST API v1 (`/api/v1/*`) contracts (PRD 173).
 */

export const customerApiV1Prefix = "/api/v1";
export const customerApiV1DocsPath = "/docs/api-v1";
export const customerApiV1OpenApiPath = "/api/v1/openapi.json";
export const customerApiV1McpPath = "/api/v1/mcp";

export const v1CursorQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().trim().min(1).max(256).optional(),
});
export type V1CursorQuery = z.infer<typeof v1CursorQuerySchema>;

export const v1PageInfoSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  limit: z.number().int().positive(),
});
export type V1PageInfo = z.infer<typeof v1PageInfoSchema>;

export const v1MeSchema = z.object({
  organization: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    logo: z.string().nullable(),
    createdAt: z.string(),
  }),
  key: z.object({
    id: z.string(),
    name: z.string(),
    prefix: z.string(),
    scopes: z.array(orgApiKeyScopeSchema),
    allowedIps: z.array(z.string()),
    rateLimitPerMinute: z.number().int().positive(),
  }),
});
export type V1Me = z.infer<typeof v1MeSchema>;

export const v1MemberSchema = z.object({
  id: z.string(),
  userId: z.string(),
  role: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  joinedAt: z.string(),
});
export type V1Member = z.infer<typeof v1MemberSchema>;

export const v1MembersResponseSchema = z.object({
  data: z.array(v1MemberSchema),
  page: v1PageInfoSchema,
});
export type V1MembersResponse = z.infer<typeof v1MembersResponseSchema>;

export const v1BillingResponseSchema = z.object({
  organizationId: z.string(),
  plan: planIdSchema,
  planName: z.string(),
  entitlements: entitlementsSchema,
  subscription: billingSubscriptionSchema.nullable(),
  seats: seatSummarySchema,
  usage: z.array(meterUsageSchema),
  prepaid: prepaidTermSchema.nullable(),
});
export type V1BillingResponse = z.infer<typeof v1BillingResponseSchema>;

export const v1CreditsResponseSchema = z.object({
  organizationId: z.string(),
  plan: planIdSchema,
  balance: z.number().int().nonnegative(),
  lifetimeGranted: z.number().int().nonnegative(),
  lifetimeSpent: z.number().int().nonnegative(),
  lowBalanceThreshold: z.number().int().nonnegative(),
  lowBalance: z.boolean(),
  monthlyAllowance: z.number().int().nonnegative(),
  rollover: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type V1CreditsResponse = z.infer<typeof v1CreditsResponseSchema>;

export const v1CreditsLedgerResponseSchema = z.object({
  data: z.array(creditLedgerEntrySchema),
  page: v1PageInfoSchema,
});
export type V1CreditsLedgerResponse = z.infer<
  typeof v1CreditsLedgerResponseSchema
>;

export const v1CreditSpendRequestSchema = z.object({
  amount: z
    .number()
    .int("Amount must be a whole number")
    .positive("Amount must be greater than zero")
    .max(1_000_000, "Amount exceeds single-request limit"),
  reason: z
    .string()
    .trim()
    .min(1, "Enter a reason for spending credits")
    .max(300, "Keep the reason under 300 characters"),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type V1CreditSpendRequest = z.infer<typeof v1CreditSpendRequestSchema>;

export const v1CreditSpendResponseSchema = z.object({
  balance: z.number().int().nonnegative(),
  entry: creditLedgerEntrySchema,
  deduplicated: z.boolean(),
});
export type V1CreditSpendResponse = z.infer<typeof v1CreditSpendResponseSchema>;

export const v1FlagsResponseSchema = z.object({
  organizationId: z.string(),
  plan: planIdSchema,
  flags: z.record(z.string(), z.boolean()),
});
export type V1FlagsResponse = z.infer<typeof v1FlagsResponseSchema>;

export const v1FlagSingleResponseSchema = z.object({
  organizationId: z.string(),
  plan: planIdSchema,
  key: z.string(),
  enabled: z.boolean(),
});
export type V1FlagSingleResponse = z.infer<typeof v1FlagSingleResponseSchema>;

export const v1RoadmapListResponseSchema = z.object({
  data: z.array(roadmapItemSchema),
  counts: roadmapPublicListSchema.shape.counts,
});
export type V1RoadmapListResponse = z.infer<typeof v1RoadmapListResponseSchema>;

export const v1RoadmapCreateSchema = roadmapSubmitInputSchema;
export type V1RoadmapCreate = z.infer<typeof v1RoadmapCreateSchema>;

export const v1RoadmapItemResponseSchema = z.object({
  item: roadmapItemSchema,
});
export type V1RoadmapItemResponse = z.infer<typeof v1RoadmapItemResponseSchema>;

export const v1RoadmapVoteResponseSchema = roadmapVoteResultSchema;
export type V1RoadmapVoteResponse = z.infer<typeof v1RoadmapVoteResponseSchema>;

export const v1CatalogMediaItemSchema = z.object({
  src: z.string(),
  alt: z.string(),
});

export const v1CatalogProductSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  kind: z.string(),
  price: z.number().int().nullable(),
  compareAtPrice: z.number().int().nullable(),
  tags: z.array(z.string()),
  media: z.array(v1CatalogMediaItemSchema),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type V1CatalogProduct = z.infer<typeof v1CatalogProductSchema>;

export const v1CatalogProductsResponseSchema = z.object({
  data: z.array(v1CatalogProductSchema),
  currency: z.string(),
  page: v1PageInfoSchema,
});
export type V1CatalogProductsResponse = z.infer<
  typeof v1CatalogProductsResponseSchema
>;

export const v1CatalogCourseSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  summary: z.string(),
  certificates: z.boolean(),
  cover: v1CatalogMediaItemSchema.nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type V1CatalogCourse = z.infer<typeof v1CatalogCourseSchema>;

export const v1CatalogCoursesResponseSchema = z.object({
  data: z.array(v1CatalogCourseSchema),
  page: v1PageInfoSchema,
});
export type V1CatalogCoursesResponse = z.infer<
  typeof v1CatalogCoursesResponseSchema
>;

export const v1CatalogEventSchema = z.object({
  id: z.string(),
  slug: z.string().nullable(),
  title: z.string(),
  summary: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  place: z.string(),
  venueName: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
  capacity: z.number().int().nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
});
export type V1CatalogEvent = z.infer<typeof v1CatalogEventSchema>;

export const v1CatalogEventsResponseSchema = z.object({
  data: z.array(v1CatalogEventSchema),
  page: v1PageInfoSchema,
});
export type V1CatalogEventsResponse = z.infer<
  typeof v1CatalogEventsResponseSchema
>;

export const v1CatalogBookingSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  minutes: z.number().int().positive(),
  price: z.number().int().nonnegative(),
  bufferMinutes: z.number().int().nonnegative(),
  noticeMinutes: z.number().int().nonnegative(),
  horizonDays: z.number().int().positive(),
  updatedAt: z.string(),
});
export type V1CatalogBooking = z.infer<typeof v1CatalogBookingSchema>;

export const v1CatalogBookingsResponseSchema = z.object({
  data: z.array(v1CatalogBookingSchema),
  page: v1PageInfoSchema,
});
export type V1CatalogBookingsResponse = z.infer<
  typeof v1CatalogBookingsResponseSchema
>;

export const v1WebhookListResponseSchema = z.object({
  data: z.array(orgWebhookEndpointSchema),
});
export type V1WebhookListResponse = z.infer<typeof v1WebhookListResponseSchema>;

export const v1WebhookDeliveriesResponseSchema = z.object({
  data: z.array(orgWebhookDeliverySchema),
});
export type V1WebhookDeliveriesResponse = z.infer<
  typeof v1WebhookDeliveriesResponseSchema
>;

// ---------------------------------------------------------------------------
// Customer & Organisation MCP Server tool catalog (PRD 174)
// ---------------------------------------------------------------------------

export const customerMcpToolNames = [
  "get_workspace_overview",
  "list_workspace_members",
  "get_billing_status",
  "get_credit_balance",
  "list_credit_ledger",
  "spend_credits",
  "evaluate_feature_flags",
  "check_feature_flag",
  "list_roadmap_items",
  "submit_roadmap_item",
  "vote_roadmap_item",
  "list_store_products",
  "list_courses",
  "list_upcoming_events",
  "list_booking_types",
  "list_webhooks",
  "create_webhook",
  "list_webhook_deliveries",
] as const;
export const customerMcpToolNameSchema = z.enum(customerMcpToolNames);
export type CustomerMcpToolName = z.infer<typeof customerMcpToolNameSchema>;

export const customerMcpToolCatalogEntrySchema = z.object({
  name: customerMcpToolNameSchema,
  title: z.string(),
  description: z.string(),
  requiredScope: orgApiKeyScopeSchema,
  readOnly: z.boolean(),
});
export type CustomerMcpToolCatalogEntry = z.infer<
  typeof customerMcpToolCatalogEntrySchema
>;

export const v1McpToolsResponseSchema = z.object({
  endpoint: z.string(),
  tools: z.array(customerMcpToolCatalogEntrySchema),
});
export type V1McpToolsResponse = z.infer<typeof v1McpToolsResponseSchema>;

/**
 * Canonical catalog of all 18 built-in Customer & Organisation MCP tools
 * exposed by `POST /api/v1/mcp` (PRD 174). Shared between the server registry
 * and the self-serve `/organisation/api` UI so strings never diverge.
 */
export const customerMcpToolCatalog: readonly CustomerMcpToolCatalogEntry[] = [
  {
    name: "get_workspace_overview",
    title: "Workspace overview",
    description:
      "Read this organisation's profile, active plan, seat summary, and the caller's API key scopes.",
    requiredScope: "org:read",
    readOnly: true,
  },
  {
    name: "list_workspace_members",
    title: "List workspace members",
    description:
      "List members and their roles in this organisation with cursor pagination.",
    requiredScope: "members:read",
    readOnly: true,
  },
  {
    name: "get_billing_status",
    title: "Billing status",
    description:
      "Inspect subscription state, plan limits, entitlements, seats, and metered usage for this organisation.",
    requiredScope: "billing:read",
    readOnly: true,
  },
  {
    name: "get_credit_balance",
    title: "Credit balance",
    description:
      "Check the organisation's current credit balance, monthly allowance, and low-balance threshold.",
    requiredScope: "credits:read",
    readOnly: true,
  },
  {
    name: "list_credit_ledger",
    title: "Credit ledger",
    description:
      "List recent credit grants, top-ups, and debits for this organisation (newest first).",
    requiredScope: "credits:read",
    readOnly: true,
  },
  {
    name: "spend_credits",
    title: "Spend credits",
    description:
      "Atomically deduct credits from this organisation's wallet with optional idempotency key deduplication.",
    requiredScope: "credits:write",
    readOnly: false,
  },
  {
    name: "evaluate_feature_flags",
    title: "Evaluate feature flags",
    description:
      "Evaluate all runtime feature flags for this organisation and its active plan.",
    requiredScope: "flags:read",
    readOnly: true,
  },
  {
    name: "check_feature_flag",
    title: "Check feature flag",
    description:
      "Evaluate a single runtime feature flag by key for this organisation.",
    requiredScope: "flags:read",
    readOnly: true,
  },
  {
    name: "list_roadmap_items",
    title: "List roadmap items",
    description:
      "Browse public roadmap feature requests, statuses, and vote counts.",
    requiredScope: "roadmap:read",
    readOnly: true,
  },
  {
    name: "submit_roadmap_item",
    title: "Submit roadmap item",
    description:
      "Submit a new public roadmap feature request attributed to this organisation.",
    requiredScope: "roadmap:write",
    readOnly: false,
  },
  {
    name: "vote_roadmap_item",
    title: "Vote on roadmap item",
    description:
      "Toggle or cast a vote on a public roadmap item on behalf of this organisation.",
    requiredScope: "roadmap:write",
    readOnly: false,
  },
  {
    name: "list_store_products",
    title: "List store products",
    description:
      "List published store products, prices, tags, and currency with cursor pagination.",
    requiredScope: "catalog:read",
    readOnly: true,
  },
  {
    name: "list_courses",
    title: "List courses",
    description: "List published courses with cursor pagination.",
    requiredScope: "catalog:read",
    readOnly: true,
  },
  {
    name: "list_upcoming_events",
    title: "List upcoming events",
    description: "List published upcoming public events ordered by start time.",
    requiredScope: "catalog:read",
    readOnly: true,
  },
  {
    name: "list_booking_types",
    title: "List booking types",
    description: "List active bookable session types, durations, and prices.",
    requiredScope: "catalog:read",
    readOnly: true,
  },
  {
    name: "list_webhooks",
    title: "List webhooks",
    description:
      "List configured organisation webhook endpoints (signing secrets are never returned).",
    requiredScope: "webhooks:read",
    readOnly: true,
  },
  {
    name: "create_webhook",
    title: "Create webhook",
    description:
      "Create an SSRF-validated outbound webhook endpoint for this organisation.",
    requiredScope: "webhooks:write",
    readOnly: false,
  },
  {
    name: "list_webhook_deliveries",
    title: "List webhook deliveries",
    description:
      "Inspect recent webhook delivery attempts for a specific endpoint owned by this organisation.",
    requiredScope: "webhooks:read",
    readOnly: true,
  },
] as const;
