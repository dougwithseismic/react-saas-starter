/*
 * Isolated Customer & Organisation MCP Tool Registry (PRD 174).
 *
 * Completely separate from `modules/agent-tools` — NEVER imports or exposes
 * any admin or platform-internal tools. Every tool is strictly tenant-pinned
 * to `ctx.organizationId` from the authenticated `org_live_`/`org_test_` key;
 * NO tool accepts an `organizationId` input parameter.
 */
import {
  type CreditLedgerEntry,
  type CustomerMcpToolCatalogEntry,
  type CustomerMcpToolName,
  creditLedgerKindSchema,
  customerMcpToolCatalog,
  entitlementsFor,
  flagKeySchema,
  type OrgApiKeyScope,
  orgWebhookEndpointCreateSchema,
  paidPlanIdSchema,
  planCurrency,
  plans,
  prepaidRenewable,
  roadmapItemIdSchema,
  roadmapPublicQuerySchema,
  roadmapSubmitInputSchema,
  type V1CatalogBooking,
  type V1CatalogCourse,
  type V1CatalogEvent,
  type V1CatalogProduct,
  type V1Member,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { organizationSubscriptions } from "../billing/queries.js";
import type { Billing } from "../billing/service.js";
import type { Credits } from "../credits/service.js";
import type { Flags } from "../flags/service.js";
import type { AuthenticatedOrgApiKey } from "../org-api/keys.js";
import type { OrgWebhooks } from "../org-api/webhooks.js";
import type { RoadmapService } from "../roadmap/service.js";

export { customerMcpToolCatalog };

export type CustomerMcpContext = {
  organizationId: string;
  key: AuthenticatedOrgApiKey;
  requestId: string;
};

export type CustomerMcpToolAnnotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export type CustomerMcpTool<S extends z.ZodType = z.ZodType> = {
  name: CustomerMcpToolName;
  title: string;
  description: string;
  requiredScope: OrgApiKeyScope;
  inputSchema: S;
  annotations: CustomerMcpToolAnnotations;
  handler: (input: z.output<S>, ctx: CustomerMcpContext) => Promise<unknown>;
};

export type CustomerMcpToolsDeps = {
  db: Database;
  billing: Pick<Billing, "seats" | "usage">;
  credits: Pick<Credits, "getSummary" | "spendCredits">;
  flags: Pick<Flags, "evaluateAll" | "isEnabled">;
  roadmap: Pick<RoadmapService, "listPublic" | "submit" | "toggleVote">;
  webhooks: Pick<
    OrgWebhooks,
    "listEndpoints" | "createEndpoint" | "listDeliveries"
  >;
  now?: () => Date;
};

const catalogByName = new Map<CustomerMcpToolName, CustomerMcpToolCatalogEntry>(
  customerMcpToolCatalog.map((entry) => [entry.name, entry]),
);

function catalogEntry(name: CustomerMcpToolName): CustomerMcpToolCatalogEntry {
  const entry = catalogByName.get(name);
  if (!entry) {
    throw new Error(`Missing customer MCP catalog entry for tool "${name}"`);
  }
  return entry;
}

function defineCustomerTool<S extends z.ZodType>(
  name: CustomerMcpToolName,
  config: {
    inputSchema: S;
    annotations?: Partial<CustomerMcpToolAnnotations>;
    handler: (input: z.output<S>, ctx: CustomerMcpContext) => Promise<unknown>;
  },
): CustomerMcpTool {
  const meta = catalogEntry(name);
  const readOnlyHint = meta.readOnly;
  return {
    name: meta.name,
    title: meta.title,
    description: meta.description,
    requiredScope: meta.requiredScope,
    inputSchema: config.inputSchema,
    annotations: {
      readOnlyHint,
      destructiveHint: config.annotations?.destructiveHint ?? false,
      idempotentHint: config.annotations?.idempotentHint ?? readOnlyHint,
      openWorldHint: config.annotations?.openWorldHint ?? false,
    },
    handler: config.handler,
  } as unknown as CustomerMcpTool;
}

/** Converts a tool's Zod input schema into JSON Schema (draft 2020-12). */
export function customerToolInputJsonSchema(
  inputSchema: z.ZodType,
): Record<string, unknown> {
  const { $schema: _, ...rest } = z.toJSONSchema(inputSchema, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return rest;
}

// ---------------------------------------------------------------------------
// Shared input schemas & pagination helpers
// ---------------------------------------------------------------------------

const noInputSchema = z.object({}).strict();

const cursorInputSchema = z
  .object({
    limit: z.number().int().min(1).max(100).default(25),
    cursor: z.string().trim().min(1).max(256).optional(),
  })
  .strict();

const spendCreditsInputSchema = z
  .object({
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
    referenceId: z.string().trim().min(1).max(128).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

const checkFlagInputSchema = z
  .object({
    key: flagKeySchema,
  })
  .strict();

const listRoadmapInputSchema = roadmapPublicQuerySchema.strict();

const submitRoadmapInputSchema = roadmapSubmitInputSchema.strict();

const voteRoadmapInputSchema = z
  .object({
    itemId: roadmapItemIdSchema,
  })
  .strict();

const createWebhookInputSchema = orgWebhookEndpointCreateSchema.strict();

const listWebhookDeliveriesInputSchema = z
  .object({
    endpointId: z.string().trim().min(1).max(200),
  })
  .strict();

type TimeCursor = { createdAt: Date; id: string };
type PositionCursor = { position: number; createdAt: Date; id: string };

function encodeTimeCursor(createdAt: Date, id: string): string {
  return Buffer.from(
    JSON.stringify({ t: createdAt.toISOString(), id }),
    "utf8",
  ).toString("base64url");
}

function decodeTimeCursor(raw: string): TimeCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8"),
    ) as { t?: unknown; id?: unknown };
    if (typeof parsed.t !== "string" || typeof parsed.id !== "string") {
      throw new Error("invalid");
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime()) || !parsed.id) {
      throw new Error("invalid");
    }
    return { createdAt, id: parsed.id };
  } catch {
    throw new HTTPException(400, {
      message: "Invalid pagination cursor",
      cause: { code: "INVALID_CURSOR" },
    });
  }
}

function encodePositionCursor(
  position: number,
  createdAt: Date,
  id: string,
): string {
  return Buffer.from(
    JSON.stringify({ p: position, t: createdAt.toISOString(), id }),
    "utf8",
  ).toString("base64url");
}

function decodePositionCursor(raw: string): PositionCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8"),
    ) as { p?: unknown; t?: unknown; id?: unknown };
    if (
      typeof parsed.p !== "number" ||
      !Number.isInteger(parsed.p) ||
      typeof parsed.t !== "string" ||
      typeof parsed.id !== "string"
    ) {
      throw new Error("invalid");
    }
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime()) || !parsed.id) {
      throw new Error("invalid");
    }
    return { position: parsed.p, createdAt, id: parsed.id };
  } catch {
    throw new HTTPException(400, {
      message: "Invalid pagination cursor",
      cause: { code: "INVALID_CURSOR" },
    });
  }
}

// ---------------------------------------------------------------------------
// Customer MCP Registry factory
// ---------------------------------------------------------------------------

export function createCustomerMcpTools(deps: CustomerMcpToolsDeps) {
  const { db, billing, credits, flags, roadmap, webhooks } = deps;
  const now = deps.now ?? (() => new Date());

  async function resolveRoadmapActor(
    organizationId: string,
    createdBy: string | null,
  ): Promise<{ userId: string; userName: string | null }> {
    if (createdBy) {
      const [creator] = await db
        .select({ id: schema.user.id, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.id, createdBy))
        .limit(1);
      if (creator) return { userId: creator.id, userName: creator.name };
    }
    const members = await db
      .select({
        userId: schema.member.userId,
        role: schema.member.role,
        name: schema.user.name,
      })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
      .where(eq(schema.member.organizationId, organizationId))
      .orderBy(asc(schema.member.createdAt))
      .limit(10);
    const owner =
      members.find((m) => m.role.split(",").includes("owner")) ?? members[0];
    if (!owner) {
      throw new HTTPException(400, {
        message:
          "No active user found in this organisation to attribute roadmap activity",
        cause: { code: "NO_ORG_ACTOR" },
      });
    }
    return { userId: owner.userId, userName: owner.name };
  }

  const tools: CustomerMcpTool[] = [
    // 1. get_workspace_overview
    defineCustomerTool("get_workspace_overview", {
      inputSchema: noInputSchema,
      handler: async (_input, ctx) => {
        const [org] = await db
          .select({
            id: schema.organization.id,
            name: schema.organization.name,
            slug: schema.organization.slug,
            logo: schema.organization.logo,
            createdAt: schema.organization.createdAt,
          })
          .from(schema.organization)
          .where(eq(schema.organization.id, ctx.organizationId))
          .limit(1);
        if (!org) {
          throw new HTTPException(404, {
            message: "Organisation not found",
            cause: { code: "NOT_FOUND" },
          });
        }
        const { current, plan } = await organizationSubscriptions(
          db,
          ctx.organizationId,
        );
        const seats = await billing.seats.summary(
          ctx.organizationId,
          plan,
          current,
        );
        return {
          organization: {
            id: org.id,
            name: org.name,
            slug: org.slug,
            logo: org.logo ?? null,
            createdAt: org.createdAt.toISOString(),
          },
          plan,
          planName: plans[plan].name,
          seats,
          key: {
            id: ctx.key.id,
            name: ctx.key.name,
            prefix: ctx.key.prefix,
            scopes: ctx.key.scopes,
            allowedIps: ctx.key.allowedIps,
            rateLimitPerMinute: ctx.key.rateLimitPerMinute,
          },
        };
      },
    }),

    // 2. list_workspace_members
    defineCustomerTool("list_workspace_members", {
      inputSchema: cursorInputSchema,
      handler: async ({ limit, cursor }, ctx) => {
        const after = cursor ? decodeTimeCursor(cursor) : null;
        const where = after
          ? and(
              eq(schema.member.organizationId, ctx.organizationId),
              or(
                gt(schema.member.createdAt, after.createdAt),
                and(
                  eq(schema.member.createdAt, after.createdAt),
                  gt(schema.member.id, after.id),
                ),
              ),
            )
          : eq(schema.member.organizationId, ctx.organizationId);

        const rows = await db
          .select({
            id: schema.member.id,
            userId: schema.member.userId,
            role: schema.member.role,
            createdAt: schema.member.createdAt,
            name: schema.user.name,
            email: schema.user.email,
            image: schema.user.image,
          })
          .from(schema.member)
          .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
          .where(where)
          .orderBy(asc(schema.member.createdAt), asc(schema.member.id))
          .limit(limit + 1);

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const last = slice[slice.length - 1];
        const data: V1Member[] = slice.map((row) => ({
          id: row.id,
          userId: row.userId,
          role: row.role,
          name: row.name,
          email: row.email,
          image: row.image ?? null,
          joinedAt: row.createdAt.toISOString(),
        }));
        return {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        };
      },
    }),

    // 3. get_billing_status
    defineCustomerTool("get_billing_status", {
      inputSchema: noInputSchema,
      handler: async (_input, ctx) => {
        const { current, plan, grant } = await organizationSubscriptions(
          db,
          ctx.organizationId,
        );
        const [seatSummary, usageSummary] = await Promise.all([
          billing.seats.summary(ctx.organizationId, plan, current),
          billing.usage.summary(ctx.organizationId, plan, current),
        ]);
        return {
          organizationId: ctx.organizationId,
          plan,
          planName: plans[plan].name,
          entitlements: entitlementsFor(plan),
          subscription: current
            ? {
                plan: paidPlanIdSchema.safeParse(current.plan).data ?? null,
                interval: null,
                status: current.status,
                cancelAtPeriodEnd: current.cancelAtPeriodEnd,
                cancelAt:
                  (
                    current.cancelAt ??
                    (current.cancelAtPeriodEnd
                      ? current.currentPeriodEnd
                      : null)
                  )?.toISOString() ?? null,
                currentPeriodEnd:
                  current.currentPeriodEnd?.toISOString() ?? null,
                trialEnd: current.trialEnd?.toISOString() ?? null,
                endedAt: current.endedAt?.toISOString() ?? null,
                cancellationReason: current.cancellationReason,
                paymentFailedAt: current.paymentFailedAt?.toISOString() ?? null,
              }
            : null,
          seats: seatSummary,
          usage: usageSummary,
          prepaid: grant
            ? {
                plan: grant.plan,
                endsAt: grant.endsAt.toISOString(),
                renewable: prepaidRenewable(grant.endsAt),
              }
            : null,
        };
      },
    }),

    // 4. get_credit_balance
    defineCustomerTool("get_credit_balance", {
      inputSchema: noInputSchema,
      handler: async (_input, ctx) => {
        const summary = await credits.getSummary(ctx.organizationId);
        return {
          organizationId: summary.organizationId,
          plan: summary.plan,
          balance: summary.balance,
          lifetimeGranted: summary.lifetimeGranted,
          lifetimeSpent: summary.lifetimeSpent,
          lowBalanceThreshold: summary.lowBalanceThreshold,
          lowBalance: summary.lowBalance,
          monthlyAllowance: summary.monthlyAllowance,
          rollover: summary.rollover,
          updatedAt: summary.updatedAt,
        };
      },
    }),

    // 5. list_credit_ledger
    defineCustomerTool("list_credit_ledger", {
      inputSchema: cursorInputSchema,
      handler: async ({ limit, cursor }, ctx) => {
        const before = cursor ? decodeTimeCursor(cursor) : null;
        const where = before
          ? and(
              eq(schema.creditLedger.organizationId, ctx.organizationId),
              or(
                lt(schema.creditLedger.createdAt, before.createdAt),
                and(
                  eq(schema.creditLedger.createdAt, before.createdAt),
                  lt(schema.creditLedger.id, before.id),
                ),
              ),
            )
          : eq(schema.creditLedger.organizationId, ctx.organizationId);

        const rows = await db
          .select()
          .from(schema.creditLedger)
          .where(where)
          .orderBy(
            desc(schema.creditLedger.createdAt),
            desc(schema.creditLedger.id),
          )
          .limit(limit + 1);

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const last = slice[slice.length - 1];
        const data: CreditLedgerEntry[] = slice.map((row) => {
          const parsedKind = creditLedgerKindSchema.safeParse(row.kind);
          return {
            id: row.id,
            organizationId: row.organizationId,
            kind: parsedKind.success ? parsedKind.data : "adjustment",
            delta: row.delta,
            balanceAfter: row.balanceAfter,
            reason: row.reason,
            idempotencyKey: row.idempotencyKey ?? null,
            actorUserId: row.actorUserId ?? null,
            metadata: (row.metadata as Record<string, unknown> | null) ?? null,
            createdAt: row.createdAt.toISOString(),
          };
        });
        return {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        };
      },
    }),

    // 6. spend_credits
    defineCustomerTool("spend_credits", {
      inputSchema: spendCreditsInputSchema,
      annotations: { idempotentHint: true },
      handler: async (input, ctx) => {
        return credits.spendCredits({
          organizationId: ctx.organizationId,
          amount: input.amount,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          actorUserId: ctx.key.createdBy,
          metadata: {
            source: "mcp_v1",
            apiKeyId: ctx.key.id,
            requestId: ctx.requestId,
            ...(input.referenceId ? { referenceId: input.referenceId } : {}),
          },
        });
      },
    }),

    // 7. evaluate_feature_flags
    defineCustomerTool("evaluate_feature_flags", {
      inputSchema: noInputSchema,
      handler: async (_input, ctx) => {
        const { plan } = await organizationSubscriptions(
          db,
          ctx.organizationId,
        );
        const evaluated = await flags.evaluateAll({
          organizationId: ctx.organizationId,
          plan,
          userId: ctx.key.createdBy,
        });
        return {
          organizationId: ctx.organizationId,
          plan,
          flags: evaluated,
        };
      },
    }),

    // 8. check_feature_flag
    defineCustomerTool("check_feature_flag", {
      inputSchema: checkFlagInputSchema,
      handler: async ({ key: flagKey }, ctx) => {
        const { plan } = await organizationSubscriptions(
          db,
          ctx.organizationId,
        );
        const enabled = await flags.isEnabled(flagKey, {
          organizationId: ctx.organizationId,
          plan,
          userId: ctx.key.createdBy,
        });
        return {
          organizationId: ctx.organizationId,
          plan,
          key: flagKey,
          enabled,
          reason: enabled
            ? "Enabled for this organisation"
            : "Disabled or not configured for this organisation",
        };
      },
    }),

    // 9. list_roadmap_items
    defineCustomerTool("list_roadmap_items", {
      inputSchema: listRoadmapInputSchema,
      handler: async (query, ctx) => {
        const listed = await roadmap.listPublic(query, ctx.key.createdBy);
        return { data: listed.items, counts: listed.counts };
      },
    }),

    // 10. submit_roadmap_item
    defineCustomerTool("submit_roadmap_item", {
      inputSchema: submitRoadmapInputSchema,
      handler: async (input, ctx) => {
        const actor = await resolveRoadmapActor(
          ctx.organizationId,
          ctx.key.createdBy,
        );
        const item = await roadmap.submit(input, {
          userId: actor.userId,
          userName: actor.userName,
          activeOrganizationId: ctx.organizationId,
        });
        return { item };
      },
    }),

    // 11. vote_roadmap_item
    defineCustomerTool("vote_roadmap_item", {
      inputSchema: voteRoadmapInputSchema,
      handler: async ({ itemId }, ctx) => {
        const actor = await resolveRoadmapActor(
          ctx.organizationId,
          ctx.key.createdBy,
        );
        return roadmap.toggleVote(itemId, {
          userId: actor.userId,
          activeOrganizationId: ctx.organizationId,
        });
      },
    }),

    // 12. list_store_products
    defineCustomerTool("list_store_products", {
      inputSchema: cursorInputSchema,
      handler: async ({ limit, cursor }) => {
        const before = cursor ? decodeTimeCursor(cursor) : null;
        const publicKinds = ["physical", "digital", "bundle", "course"];
        const baseFilter = and(
          eq(schema.storeProducts.status, "active"),
          inArray(schema.storeProducts.kind, publicKinds),
        );
        const where = before
          ? and(
              baseFilter,
              or(
                lt(schema.storeProducts.createdAt, before.createdAt),
                and(
                  eq(schema.storeProducts.createdAt, before.createdAt),
                  lt(schema.storeProducts.id, before.id),
                ),
              ),
            )
          : baseFilter;

        const [rows, settingsRows] = await Promise.all([
          db
            .select({
              id: schema.storeProducts.id,
              slug: schema.storeProducts.slug,
              title: schema.storeProducts.title,
              description: schema.storeProducts.description,
              kind: schema.storeProducts.kind,
              price: schema.storeProducts.price,
              compareAtPrice: schema.storeProducts.compareAtPrice,
              tags: schema.storeProducts.tags,
              media: schema.storeProducts.media,
              publishedAt: schema.storeProducts.publishedAt,
              createdAt: schema.storeProducts.createdAt,
              updatedAt: schema.storeProducts.updatedAt,
            })
            .from(schema.storeProducts)
            .where(where)
            .orderBy(
              desc(schema.storeProducts.createdAt),
              desc(schema.storeProducts.id),
            )
            .limit(limit + 1),
          db
            .select({ currency: schema.storeSettings.currency })
            .from(schema.storeSettings)
            .limit(1),
        ]);

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const last = slice[slice.length - 1];
        const data: V1CatalogProduct[] = slice.map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title,
          description: row.description,
          kind: row.kind,
          price: row.price ?? null,
          compareAtPrice: row.compareAtPrice ?? null,
          tags: Array.isArray(row.tags) ? row.tags : [],
          media: Array.isArray(row.media) ? row.media : [],
          publishedAt: row.publishedAt?.toISOString() ?? null,
          updatedAt: row.updatedAt.toISOString(),
        }));

        return {
          data,
          currency: settingsRows[0]?.currency ?? planCurrency,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        };
      },
    }),

    // 13. list_courses
    defineCustomerTool("list_courses", {
      inputSchema: cursorInputSchema,
      handler: async ({ limit, cursor }) => {
        const before = cursor ? decodeTimeCursor(cursor) : null;
        const where = before
          ? and(
              eq(schema.courses.status, "published"),
              or(
                lt(schema.courses.createdAt, before.createdAt),
                and(
                  eq(schema.courses.createdAt, before.createdAt),
                  lt(schema.courses.id, before.id),
                ),
              ),
            )
          : eq(schema.courses.status, "published");

        const rows = await db
          .select({
            id: schema.courses.id,
            slug: schema.courses.slug,
            title: schema.courses.title,
            summary: schema.courses.summary,
            certificates: schema.courses.certificates,
            cover: schema.courses.cover,
            publishedAt: schema.courses.publishedAt,
            createdAt: schema.courses.createdAt,
            updatedAt: schema.courses.updatedAt,
          })
          .from(schema.courses)
          .where(where)
          .orderBy(desc(schema.courses.createdAt), desc(schema.courses.id))
          .limit(limit + 1);

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const last = slice[slice.length - 1];
        const data: V1CatalogCourse[] = slice.map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title,
          summary: row.summary,
          certificates: row.certificates,
          cover: row.cover ?? null,
          publishedAt: row.publishedAt?.toISOString() ?? null,
          updatedAt: row.updatedAt.toISOString(),
        }));

        return {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        };
      },
    }),

    // 14. list_upcoming_events
    defineCustomerTool("list_upcoming_events", {
      inputSchema: cursorInputSchema,
      handler: async ({ limit, cursor }) => {
        const after = cursor ? decodeTimeCursor(cursor) : null;
        const baseFilter = and(
          eq(schema.communityEvents.audience, "anyone"),
          isNotNull(schema.communityEvents.publishedAt),
          isNull(schema.communityEvents.cancelledAt),
          gte(schema.communityEvents.endsAt, now()),
        );
        const where = after
          ? and(
              baseFilter,
              or(
                gt(schema.communityEvents.startsAt, after.createdAt),
                and(
                  eq(schema.communityEvents.startsAt, after.createdAt),
                  gt(schema.communityEvents.id, after.id),
                ),
              ),
            )
          : baseFilter;

        const rows = await db
          .select({
            id: schema.communityEvents.id,
            slug: schema.communityEvents.slug,
            title: schema.communityEvents.title,
            summary: schema.communityEvents.summary,
            startsAt: schema.communityEvents.startsAt,
            endsAt: schema.communityEvents.endsAt,
            timeZone: schema.communityEvents.timeZone,
            place: schema.communityEvents.place,
            venueName: schema.communityEvents.venueName,
            category: schema.communityEvents.category,
            tags: schema.communityEvents.tags,
            capacity: schema.communityEvents.capacity,
            publishedAt: schema.communityEvents.publishedAt,
            updatedAt: schema.communityEvents.updatedAt,
          })
          .from(schema.communityEvents)
          .where(where)
          .orderBy(
            asc(schema.communityEvents.startsAt),
            asc(schema.communityEvents.id),
          )
          .limit(limit + 1);

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const last = slice[slice.length - 1];
        const data: V1CatalogEvent[] = slice.map((row) => ({
          id: row.id,
          slug: row.slug ?? null,
          title: row.title,
          summary: row.summary,
          startsAt: row.startsAt.toISOString(),
          endsAt: row.endsAt.toISOString(),
          timeZone: row.timeZone,
          place: row.place,
          venueName: row.venueName,
          category: row.category,
          tags: Array.isArray(row.tags) ? row.tags : [],
          capacity: row.capacity ?? null,
          publishedAt: row.publishedAt?.toISOString() ?? null,
          updatedAt: row.updatedAt.toISOString(),
        }));

        return {
          data,
          page: {
            nextCursor:
              hasMore && last ? encodeTimeCursor(last.startsAt, last.id) : null,
            hasMore,
            limit,
          },
        };
      },
    }),

    // 15. list_booking_types
    defineCustomerTool("list_booking_types", {
      inputSchema: cursorInputSchema,
      handler: async ({ limit, cursor }) => {
        const after = cursor ? decodePositionCursor(cursor) : null;
        const where = after
          ? and(
              eq(schema.bookingTypes.status, "active"),
              or(
                gt(schema.bookingTypes.position, after.position),
                and(
                  eq(schema.bookingTypes.position, after.position),
                  gt(schema.bookingTypes.createdAt, after.createdAt),
                ),
                and(
                  eq(schema.bookingTypes.position, after.position),
                  eq(schema.bookingTypes.createdAt, after.createdAt),
                  gt(schema.bookingTypes.id, after.id),
                ),
              ),
            )
          : eq(schema.bookingTypes.status, "active");

        const rows = await db
          .select({
            id: schema.bookingTypes.id,
            slug: schema.bookingTypes.slug,
            title: schema.bookingTypes.title,
            description: schema.bookingTypes.description,
            minutes: schema.bookingTypes.minutes,
            price: schema.bookingTypes.price,
            bufferMinutes: schema.bookingTypes.bufferMinutes,
            noticeMinutes: schema.bookingTypes.noticeMinutes,
            horizonDays: schema.bookingTypes.horizonDays,
            position: schema.bookingTypes.position,
            createdAt: schema.bookingTypes.createdAt,
            updatedAt: schema.bookingTypes.updatedAt,
          })
          .from(schema.bookingTypes)
          .where(where)
          .orderBy(
            asc(schema.bookingTypes.position),
            asc(schema.bookingTypes.createdAt),
            asc(schema.bookingTypes.id),
          )
          .limit(limit + 1);

        const hasMore = rows.length > limit;
        const slice = hasMore ? rows.slice(0, limit) : rows;
        const last = slice[slice.length - 1];
        const data: V1CatalogBooking[] = slice.map((row) => ({
          id: row.id,
          slug: row.slug,
          title: row.title,
          description: row.description,
          minutes: row.minutes,
          price: row.price,
          bufferMinutes: row.bufferMinutes,
          noticeMinutes: row.noticeMinutes,
          horizonDays: row.horizonDays,
          updatedAt: row.updatedAt.toISOString(),
        }));

        return {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodePositionCursor(last.position, last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        };
      },
    }),

    // 16. list_webhooks (signing secrets are NEVER returned)
    defineCustomerTool("list_webhooks", {
      inputSchema: noInputSchema,
      handler: async (_input, ctx) => {
        const endpoints = await webhooks.listEndpoints(ctx.organizationId);
        // Defense-in-depth redaction: explicitly pick safe fields so no signing
        // secret can ever be serialized by list_webhooks.
        const safeEndpoints = endpoints.map((ep) => ({
          id: ep.id,
          organizationId: ep.organizationId,
          url: ep.url,
          description: ep.description,
          events: ep.events,
          enabled: ep.enabled,
          secretHint: ep.secretHint,
          createdBy: ep.createdBy,
          createdAt: ep.createdAt,
          updatedAt: ep.updatedAt,
        }));
        return { data: safeEndpoints };
      },
    }),

    // 17. create_webhook (SSRF guard enforced by webhooks.createEndpoint)
    defineCustomerTool("create_webhook", {
      inputSchema: createWebhookInputSchema,
      annotations: { openWorldHint: true },
      handler: async (input, ctx) => {
        return webhooks.createEndpoint(
          ctx.organizationId,
          ctx.key.createdBy,
          input,
        );
      },
    }),

    // 18. list_webhook_deliveries (strictly tenant-scoped by organizationId)
    defineCustomerTool("list_webhook_deliveries", {
      inputSchema: listWebhookDeliveriesInputSchema,
      handler: async ({ endpointId }, ctx) => {
        const deliveries = await webhooks.listDeliveries(
          ctx.organizationId,
          endpointId,
        );
        return { data: deliveries };
      },
    }),
  ];

  const byName = new Map<string, CustomerMcpTool>();
  for (const tool of tools) {
    if (byName.has(tool.name)) {
      throw new Error(`Duplicate Customer MCP tool: ${tool.name}`);
    }
    const jsonSchema = customerToolInputJsonSchema(tool.inputSchema);
    const properties = (jsonSchema.properties ?? {}) as Record<string, unknown>;
    if (Object.hasOwn(properties, "organizationId")) {
      throw new Error(
        `Customer MCP tool "${tool.name}" must never accept an organizationId parameter`,
      );
    }
    byName.set(tool.name, tool);
  }

  return {
    all: tools,
    get: (name: string): CustomerMcpTool | undefined => byName.get(name),
    catalog: customerMcpToolCatalog,
  };
}

export type CustomerMcpRegistry = ReturnType<typeof createCustomerMcpTools>;
