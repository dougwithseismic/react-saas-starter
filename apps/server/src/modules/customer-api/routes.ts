/*
 * Public Customer REST API v1 (`/api/v1/*`, PRD 173).
 *
 * Tenant-isolated, fine-grained scoped REST API authenticated exclusively by
 * organisation API keys (`org_live_...` / `org_test_...`). Exposes its own
 * clean OpenAPI 3.0 spec at `GET /api/v1/openapi.json` (zero `/api/admin/*`
 * paths) and Scalar reference at `/docs/api-v1`.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type CreditLedgerEntry,
  creditLedgerKindSchema,
  customerApiV1McpPath,
  customerApiV1OpenApiPath,
  customerApiV1Prefix,
  customerMcpToolCatalog,
  entitlementsFor,
  flagKeySchema,
  orgKeyHasScope,
  orgWebhookDeleteSchema,
  orgWebhookEndpointCreatedSchema,
  orgWebhookEndpointCreateSchema,
  paidPlanIdSchema,
  planCurrency,
  plans,
  prepaidRenewable,
  roadmapItemIdSchema,
  roadmapPublicQuerySchema,
  type V1CatalogBooking,
  type V1CatalogCourse,
  type V1CatalogEvent,
  type V1CatalogProduct,
  type V1Member,
  v1BillingResponseSchema,
  v1CatalogBookingsResponseSchema,
  v1CatalogCoursesResponseSchema,
  v1CatalogEventsResponseSchema,
  v1CatalogProductsResponseSchema,
  v1CreditSpendRequestSchema,
  v1CreditSpendResponseSchema,
  v1CreditsLedgerResponseSchema,
  v1CreditsResponseSchema,
  v1CursorQuerySchema,
  v1FlagSingleResponseSchema,
  v1FlagsResponseSchema,
  v1McpToolsResponseSchema,
  v1MembersResponseSchema,
  v1MeSchema,
  v1RoadmapCreateSchema,
  v1RoadmapItemResponseSchema,
  v1RoadmapListResponseSchema,
  v1RoadmapVoteResponseSchema,
  v1WebhookDeliveriesResponseSchema,
  v1WebhookListResponseSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  schema,
} from "@repo/db";
import { Scalar } from "@scalar/hono-api-reference";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import type { KeyRateLimiter } from "../../lib/ip-allowlist.js";
import type { Logger } from "../../lib/logger.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import { errorHandler } from "../../middleware/error-handler.js";
import { organizationSubscriptions } from "../billing/queries.js";
import type { Billing } from "../billing/service.js";
import type { Credits } from "../credits/service.js";
import type { Flags } from "../flags/service.js";
import type { OrgApiKeys } from "../org-api/keys.js";
import type { OrgWebhooks } from "../org-api/webhooks.js";
import type { RoadmapService } from "../roadmap/service.js";
import { customerMcpRpcErrors, handleCustomerMcp } from "./mcp.js";
import { createCustomerMcpTools } from "./mcp-tools.js";
import {
  authenticatedOrgKey,
  type IdempotencyStore,
  type RequireCustomerApiKeyOptions,
  requireCustomerApiKey,
  requireOrgScope,
  withIdempotency,
} from "./middleware.js";

const orgApiSecurity: Record<string, string[]>[] = [{ orgApiKey: [] }];

const commonErrors = {
  401: errorResponse("Missing, invalid, expired, or revoked Bearer API key"),
  403: errorResponse(
    "Insufficient scope (INSUFFICIENT_SCOPE), blocked IP (IP_NOT_ALLOWED), or plan lacks API access (UPGRADE_REQUIRED)",
  ),
  429: errorResponse("Per-key rate limit exceeded (RATE_LIMITED)"),
};

const idempotencyHeaderSchema = z.object({
  "idempotency-key": z.string().trim().min(1).max(128).optional().openapi({
    description:
      "Optional client-supplied idempotency key (max 128 chars) for safe retries.",
  }),
});

export type CustomerApiV1Deps = {
  db: Database;
  keys: Pick<OrgApiKeys, "authenticateKey">;
  billing: Pick<Billing, "entitlements" | "recordUsage" | "seats" | "usage">;
  credits: Pick<Credits, "getSummary" | "spendCredits">;
  flags: Pick<Flags, "evaluateAll" | "isEnabled">;
  roadmap: Pick<RoadmapService, "listPublic" | "submit" | "toggleVote">;
  webhooks: Pick<
    OrgWebhooks,
    "listEndpoints" | "createEndpoint" | "deleteEndpoint" | "listDeliveries"
  >;
  logger?: Logger;
  limiter?: KeyRateLimiter;
  idempotencyStore?: IdempotencyStore;
  now?: () => Date;
  getClientIp?: RequireCustomerApiKeyOptions["getClientIp"];
  /** Allowed browser Origin for DNS-rebinding guard on POST /api/v1/mcp. */
  appOrigin?: string;
};

// ---------------------------------------------------------------------------
// Cursor encoding/decoding helpers
// ---------------------------------------------------------------------------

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

/**
 * Generates the standalone OpenAPI 3.0 document for Customer API v1,
 * strictly scoped to `/api/v1/*` with ZERO `/api/admin/*` routes.
 */
export function buildCustomerApiV1OpenApiDocument(app: OpenAPIHono<AppEnv>) {
  const raw = app.getOpenAPIDocument({
    openapi: "3.0.0",
    info: {
      title: "Customer API v1",
      version: "1.0.0",
      description:
        "Organisation-scoped Customer REST API v1. Authenticate every request with `Authorization: Bearer org_live_...` (or `org_test_...`).",
    },
  });
  const prefixedPaths = Object.fromEntries(
    Object.entries(raw.paths ?? {}).map(([path, spec]) => [
      path.startsWith(customerApiV1Prefix)
        ? path
        : `${customerApiV1Prefix}${path}`,
      spec,
    ]),
  );
  return {
    ...raw,
    paths: prefixedPaths,
  };
}

export function customerApiV1Routes(deps: CustomerApiV1Deps) {
  const { db, keys, billing, credits, flags, roadmap, webhooks } = deps;
  const silentLogger = {
    info() {},
    warn() {},
    error() {},
    debug() {},
    child() {
      return silentLogger;
    },
  } as unknown as Logger;
  const logger = deps.logger ?? silentLogger;

  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.onError(errorHandler(logger));

  app.openAPIRegistry.registerComponent("securitySchemes", "orgApiKey", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "org_live_... / org_test_...",
    description:
      "Organisation-scoped Bearer API key created in Organisation Settings → API & Webhooks.",
  });

  // Public OpenAPI 3.0 spec for Customer API v1 (no auth required).
  app.get("/openapi.json", (c) =>
    c.json(buildCustomerApiV1OpenApiDocument(app), 200),
  );

  // Every other `/api/v1/*` route requires a valid organisation Bearer API key.
  const authMiddleware = requireCustomerApiKey(keys, billing, billing, {
    limiter: deps.limiter,
    logger,
    getClientIp: deps.getClientIp,
  });
  app.use("*", async (c, next) => {
    if (
      c.req.path === "/openapi.json" ||
      c.req.path.endsWith("/v1/openapi.json") ||
      c.req.path === "/mcp" ||
      c.req.path.endsWith("/v1/mcp")
    ) {
      await next();
      return;
    }
    return authMiddleware(c, next);
  });

  // -------------------------------------------------------------------------
  // Customer & Organisation MCP Server: POST /api/v1/mcp (PRD 174)
  // -------------------------------------------------------------------------

  const allowedOrigin =
    deps.appOrigin ?? process.env.APP_ORIGIN ?? "http://localhost:4300";
  const mcpRegistry = createCustomerMcpTools({
    db,
    billing,
    credits,
    flags,
    roadmap,
    webhooks,
    now: deps.now,
  });

  app.on(["GET", "DELETE"], "/mcp", (c) => {
    c.header("Allow", "POST");
    return c.json(
      {
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "POST JSON-RPC messages to this endpoint",
          requestId: c.get("requestId"),
        },
      },
      405,
    );
  });

  app.post("/mcp", async (c) => {
    c.header("Cache-Control", "no-store");
    const origin = c.req.header("origin");
    if (origin !== undefined && origin !== allowedOrigin) {
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: customerMcpRpcErrors.invalidRequest,
            message: "Origin refused",
          },
        },
        403,
      );
    }

    try {
      await authMiddleware(c, async () => {});
    } catch (error) {
      if (error instanceof HTTPException) {
        const status = error.status;
        const cause = error.cause as { code?: string } | undefined;
        const code = cause?.code;
        const rpcCode =
          status === 429
            ? customerMcpRpcErrors.rateLimited
            : customerMcpRpcErrors.invalidRequest;
        return c.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: {
              code: rpcCode,
              message: error.message,
              ...(code ? { data: { code } } : {}),
            },
          },
          status as 401 | 403 | 429,
        );
      }
      throw error;
    }

    const key = authenticatedOrgKey(c);
    if (!orgKeyHasScope(key.scopes, "mcp:invoke")) {
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: customerMcpRpcErrors.invalidRequest,
            message:
              'This API key lacks the required "mcp:invoke" scope for POST /api/v1/mcp.',
            data: { code: "INSUFFICIENT_SCOPE" },
          },
        },
        403,
      );
    }

    const reply = await handleCustomerMcp(
      await c.req.text(),
      c.req.raw.headers,
      mcpRegistry,
      {
        organizationId: key.organizationId,
        key,
        requestId: c.get("requestId") ?? "",
      },
    );
    if (!reply.body) return c.body(null, 202);
    return c.json(reply.body, reply.status);
  });

  app.openapi(
    createRoute({
      method: "get",
      path: "/mcp/tools",
      summary:
        "List Customer MCP tools discoverable by this organisation API key",
      tags: ["MCP"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("mcp:invoke")] as const,
      responses: {
        200: {
          description:
            "Customer MCP endpoint and tools available under this API key's scopes",
          content: json(v1McpToolsResponseSchema),
        },
        ...commonErrors,
      },
    }),
    (c) => {
      const key = authenticatedOrgKey(c);
      const tools = customerMcpToolCatalog.filter((tool) =>
        orgKeyHasScope(key.scopes, tool.requiredScope),
      );
      return c.json(
        {
          endpoint: customerApiV1McpPath,
          tools,
        },
        200,
      );
    },
  );

  const runIdempotent = withIdempotency(db, {
    store: deps.idempotencyStore,
    now: deps.now,
  });

  /**
   * Resolves a real user in the authenticated organisation for roadmap actions
   * (prefers the API key's creator, falling back to an org owner/member).
   */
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

  // -------------------------------------------------------------------------
  // Organisation: GET /me, GET /members
  // -------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: "get",
      path: "/me",
      summary: "Get authenticated organisation and API key metadata",
      tags: ["Organisation"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("org:read")] as const,
      responses: {
        200: {
          description: "Organisation profile and active API key metadata",
          content: json(v1MeSchema),
        },
        ...commonErrors,
        404: errorResponse("Organisation not found"),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const [org] = await db
        .select({
          id: schema.organization.id,
          name: schema.organization.name,
          slug: schema.organization.slug,
          logo: schema.organization.logo,
          createdAt: schema.organization.createdAt,
        })
        .from(schema.organization)
        .where(eq(schema.organization.id, key.organizationId))
        .limit(1);
      if (!org) {
        throw new HTTPException(404, { message: "Organisation not found" });
      }
      return c.json(
        {
          organization: {
            id: org.id,
            name: org.name,
            slug: org.slug,
            logo: org.logo ?? null,
            createdAt: org.createdAt.toISOString(),
          },
          key: {
            id: key.id,
            name: key.name,
            prefix: key.prefix,
            scopes: key.scopes,
            allowedIps: key.allowedIps,
            rateLimitPerMinute: key.rateLimitPerMinute,
          },
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/members",
      summary: "List organisation members (cursor-paginated)",
      tags: ["Organisation"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("members:read")] as const,
      request: { query: v1CursorQuerySchema },
      responses: {
        200: {
          description: "Cursor-paginated list of organisation members",
          content: json(v1MembersResponseSchema),
        },
        400: errorResponse("Invalid query parameters or pagination cursor"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { limit, cursor } = c.req.valid("query");
      const after = cursor ? decodeTimeCursor(cursor) : null;

      const where = after
        ? and(
            eq(schema.member.organizationId, key.organizationId),
            or(
              gt(schema.member.createdAt, after.createdAt),
              and(
                eq(schema.member.createdAt, after.createdAt),
                gt(schema.member.id, after.id),
              ),
            ),
          )
        : eq(schema.member.organizationId, key.organizationId);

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

      return c.json(
        {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        },
        200,
      );
    },
  );

  // -------------------------------------------------------------------------
  // Billing: GET /billing
  // -------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: "get",
      path: "/billing",
      summary:
        "Get organisation plan, entitlements, subscription, seats, and usage",
      tags: ["Billing"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("billing:read")] as const,
      responses: {
        200: {
          description: "Organisation billing summary",
          content: json(v1BillingResponseSchema),
        },
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { current, plan, grant } = await organizationSubscriptions(
        db,
        key.organizationId,
      );
      const [seatSummary, usageSummary] = await Promise.all([
        billing.seats.summary(key.organizationId, plan, current),
        billing.usage.summary(key.organizationId, plan, current),
      ]);
      return c.json(
        {
          organizationId: key.organizationId,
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
        },
        200,
      );
    },
  );

  // -------------------------------------------------------------------------
  // Credits: GET /credits, GET /credits/ledger, POST /credits/spend
  // -------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: "get",
      path: "/credits",
      summary: "Get organisation credit wallet balance and allowance summary",
      tags: ["Credits"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("credits:read")] as const,
      responses: {
        200: {
          description: "Organisation credit wallet summary",
          content: json(v1CreditsResponseSchema),
        },
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const summary = await credits.getSummary(key.organizationId);
      return c.json(
        {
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
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/credits/ledger",
      summary:
        "List credit ledger entries for this organisation (cursor-paginated)",
      tags: ["Credits"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("credits:read")] as const,
      request: { query: v1CursorQuerySchema },
      responses: {
        200: {
          description: "Cursor-paginated credit ledger entries (newest first)",
          content: json(v1CreditsLedgerResponseSchema),
        },
        400: errorResponse("Invalid query parameters or pagination cursor"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { limit, cursor } = c.req.valid("query");
      const before = cursor ? decodeTimeCursor(cursor) : null;

      const where = before
        ? and(
            eq(schema.creditLedger.organizationId, key.organizationId),
            or(
              lt(schema.creditLedger.createdAt, before.createdAt),
              and(
                eq(schema.creditLedger.createdAt, before.createdAt),
                lt(schema.creditLedger.id, before.id),
              ),
            ),
          )
        : eq(schema.creditLedger.organizationId, key.organizationId);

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

      return c.json(
        {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/credits/spend",
      summary: "Atomically spend credits from the organisation wallet",
      tags: ["Credits"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("credits:write")] as const,
      request: {
        headers: idempotencyHeaderSchema,
        body: { content: json(v1CreditSpendRequestSchema), required: true },
      },
      responses: {
        200: {
          description: "Credits deducted and ledger entry recorded",
          content: json(v1CreditSpendResponseSchema),
        },
        400: errorResponse("Invalid spend request"),
        402: errorResponse("Insufficient credits (INSUFFICIENT_CREDITS)"),
        ...commonErrors,
        409: errorResponse(
          "Idempotency-Key reused with a different request payload (IDEMPOTENCY_CONFLICT)",
        ),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const body = c.req.valid("json");
      const result = await runIdempotent(c, body, async (idemKey) => {
        const spent = await credits.spendCredits({
          organizationId: key.organizationId,
          amount: body.amount,
          reason: body.reason,
          idempotencyKey: idemKey ? `v1:${idemKey}` : undefined,
          actorUserId: key.createdBy,
          metadata: {
            ...(body.metadata ?? {}),
            source: "api_v1",
            apiKeyId: key.id,
          },
        });
        return { status: 200 as const, body: spent };
      });
      return c.json(result.body, result.status);
    },
  );

  // -------------------------------------------------------------------------
  // Feature Flags: GET /flags, GET /flags/{key}
  // -------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: "get",
      path: "/flags",
      summary: "Evaluate all runtime feature flags for this organisation",
      tags: ["Feature Flags"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("flags:read")] as const,
      responses: {
        200: {
          description: "Evaluated feature flag map for the organisation",
          content: json(v1FlagsResponseSchema),
        },
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { plan } = await organizationSubscriptions(db, key.organizationId);
      const evaluated = await flags.evaluateAll({
        organizationId: key.organizationId,
        plan,
        userId: key.createdBy,
      });
      return c.json(
        {
          organizationId: key.organizationId,
          plan,
          flags: evaluated,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/flags/{key}",
      summary: "Evaluate a single runtime feature flag for this organisation",
      tags: ["Feature Flags"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("flags:read")] as const,
      request: {
        params: z.object({ key: flagKeySchema }),
      },
      responses: {
        200: {
          description: "Evaluated feature flag state",
          content: json(v1FlagSingleResponseSchema),
        },
        400: errorResponse("Invalid feature flag key"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { key: flagKey } = c.req.valid("param");
      const { plan } = await organizationSubscriptions(db, key.organizationId);
      const enabled = await flags.isEnabled(flagKey, {
        organizationId: key.organizationId,
        plan,
        userId: key.createdBy,
      });
      return c.json(
        {
          organizationId: key.organizationId,
          plan,
          key: flagKey,
          enabled,
        },
        200,
      );
    },
  );

  // -------------------------------------------------------------------------
  // Public Roadmap: GET /roadmap, POST /roadmap, POST /roadmap/{itemId}/vote
  // -------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: "get",
      path: "/roadmap",
      summary: "List public roadmap items",
      tags: ["Roadmap"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("roadmap:read")] as const,
      request: { query: roadmapPublicQuerySchema },
      responses: {
        200: {
          description: "Public roadmap items and status counts",
          content: json(v1RoadmapListResponseSchema),
        },
        400: errorResponse("Invalid filter parameters"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const query = c.req.valid("query");
      const listed = await roadmap.listPublic(query, key.createdBy);
      return c.json({ data: listed.items, counts: listed.counts }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/roadmap",
      summary: "Submit a new public roadmap feature request",
      tags: ["Roadmap"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("roadmap:write")] as const,
      request: {
        headers: idempotencyHeaderSchema,
        body: { content: json(v1RoadmapCreateSchema), required: true },
      },
      responses: {
        201: {
          description: "Created roadmap item",
          content: json(v1RoadmapItemResponseSchema),
        },
        400: errorResponse("Invalid roadmap request"),
        ...commonErrors,
        409: errorResponse("Idempotency-Key payload conflict"),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const body = c.req.valid("json");
      const result = await runIdempotent(c, body, async () => {
        const actor = await resolveRoadmapActor(
          key.organizationId,
          key.createdBy,
        );
        const item = await roadmap.submit(body, {
          userId: actor.userId,
          userName: actor.userName,
          activeOrganizationId: key.organizationId,
        });
        return { status: 201 as const, body: { item } };
      });
      return c.json(result.body, result.status);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/roadmap/{itemId}/vote",
      summary: "Toggle a vote on a public roadmap item",
      tags: ["Roadmap"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("roadmap:write")] as const,
      request: {
        headers: idempotencyHeaderSchema,
        params: z.object({ itemId: roadmapItemIdSchema }),
      },
      responses: {
        200: {
          description: "Updated vote state and vote count",
          content: json(v1RoadmapVoteResponseSchema),
        },
        ...commonErrors,
        404: errorResponse("Roadmap item not found"),
        409: errorResponse("Idempotency-Key payload conflict"),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { itemId } = c.req.valid("param");
      const result = await runIdempotent(c, { itemId }, async () => {
        const actor = await resolveRoadmapActor(
          key.organizationId,
          key.createdBy,
        );
        const voted = await roadmap.toggleVote(itemId, {
          userId: actor.userId,
          activeOrganizationId: key.organizationId,
        });
        return { status: 200 as const, body: voted };
      });
      return c.json(result.body, result.status);
    },
  );

  // -------------------------------------------------------------------------
  // Catalogue (published items only): products, courses, events, bookings
  // -------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: "get",
      path: "/catalog/products",
      summary: "List published store products (cursor-paginated)",
      tags: ["Catalogue"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("catalog:read")] as const,
      request: { query: v1CursorQuerySchema },
      responses: {
        200: {
          description: "Cursor-paginated published store products",
          content: json(v1CatalogProductsResponseSchema),
        },
        400: errorResponse("Invalid query parameters or pagination cursor"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const { limit, cursor } = c.req.valid("query");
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

      return c.json(
        {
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
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/catalog/courses",
      summary: "List published courses (cursor-paginated)",
      tags: ["Catalogue"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("catalog:read")] as const,
      request: { query: v1CursorQuerySchema },
      responses: {
        200: {
          description: "Cursor-paginated published courses",
          content: json(v1CatalogCoursesResponseSchema),
        },
        400: errorResponse("Invalid query parameters or pagination cursor"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const { limit, cursor } = c.req.valid("query");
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

      return c.json(
        {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodeTimeCursor(last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/catalog/events",
      summary: "List published public events (cursor-paginated)",
      tags: ["Catalogue"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("catalog:read")] as const,
      request: { query: v1CursorQuerySchema },
      responses: {
        200: {
          description: "Cursor-paginated published public events",
          content: json(v1CatalogEventsResponseSchema),
        },
        400: errorResponse("Invalid query parameters or pagination cursor"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const { limit, cursor } = c.req.valid("query");
      const after = cursor ? decodeTimeCursor(cursor) : null;

      const baseFilter = and(
        eq(schema.communityEvents.audience, "anyone"),
        isNotNull(schema.communityEvents.publishedAt),
        isNull(schema.communityEvents.cancelledAt),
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

      return c.json(
        {
          data,
          page: {
            nextCursor:
              hasMore && last ? encodeTimeCursor(last.startsAt, last.id) : null,
            hasMore,
            limit,
          },
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/catalog/bookings",
      summary: "List active booking types (cursor-paginated)",
      tags: ["Catalogue"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("catalog:read")] as const,
      request: { query: v1CursorQuerySchema },
      responses: {
        200: {
          description: "Cursor-paginated active booking types",
          content: json(v1CatalogBookingsResponseSchema),
        },
        400: errorResponse("Invalid query parameters or pagination cursor"),
        ...commonErrors,
      },
    }),
    async (c) => {
      const { limit, cursor } = c.req.valid("query");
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

      return c.json(
        {
          data,
          page: {
            nextCursor:
              hasMore && last
                ? encodePositionCursor(last.position, last.createdAt, last.id)
                : null,
            hasMore,
            limit,
          },
        },
        200,
      );
    },
  );

  // -------------------------------------------------------------------------
  // Organisation Webhooks: GET, POST, DELETE, GET /{endpointId}/deliveries
  // -------------------------------------------------------------------------

  const endpointParams = z.object({
    endpointId: z.string().min(1).max(200),
  });

  app.openapi(
    createRoute({
      method: "get",
      path: "/webhooks",
      summary: "List organisation webhook endpoints",
      tags: ["Webhooks"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("webhooks:read")] as const,
      responses: {
        200: {
          description: "Organisation webhook endpoints (without secrets)",
          content: json(v1WebhookListResponseSchema),
        },
        ...commonErrors,
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const endpoints = await webhooks.listEndpoints(key.organizationId);
      return c.json({ data: endpoints }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/webhooks",
      summary: "Create an organisation webhook endpoint",
      tags: ["Webhooks"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("webhooks:write")] as const,
      request: {
        headers: idempotencyHeaderSchema,
        body: { content: json(orgWebhookEndpointCreateSchema), required: true },
      },
      responses: {
        201: {
          description: "Created webhook endpoint with its signing secret",
          content: json(orgWebhookEndpointCreatedSchema),
        },
        400: errorResponse(
          "Invalid webhook endpoint or URL refused by SSRF guard",
        ),
        ...commonErrors,
        409: errorResponse(
          "Maximum webhook endpoints reached or Idempotency-Key conflict",
        ),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const body = c.req.valid("json");
      const result = await runIdempotent(c, body, async () => {
        const created = await webhooks.createEndpoint(
          key.organizationId,
          key.createdBy,
          body,
        );
        return { status: 201 as const, body: created };
      });
      return c.json(result.body, result.status);
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/webhooks/{endpointId}",
      summary: "Delete an organisation webhook endpoint",
      tags: ["Webhooks"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("webhooks:write")] as const,
      request: { params: endpointParams },
      responses: {
        200: {
          description: "Webhook endpoint deleted",
          content: json(orgWebhookDeleteSchema),
        },
        ...commonErrors,
        404: errorResponse("Webhook endpoint not found"),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { endpointId } = c.req.valid("param");
      const deleted = await webhooks.deleteEndpoint(
        key.organizationId,
        endpointId,
      );
      return c.json(deleted, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/webhooks/{endpointId}/deliveries",
      summary: "List recent deliveries for a webhook endpoint",
      tags: ["Webhooks"],
      security: orgApiSecurity,
      middleware: [requireOrgScope("webhooks:read")] as const,
      request: { params: endpointParams },
      responses: {
        200: {
          description: "Recent webhook deliveries for this endpoint",
          content: json(v1WebhookDeliveriesResponseSchema),
        },
        ...commonErrors,
        404: errorResponse("Webhook endpoint not found"),
      },
    }),
    async (c) => {
      const key = authenticatedOrgKey(c);
      const { endpointId } = c.req.valid("param");
      const deliveries = await webhooks.listDeliveries(
        key.organizationId,
        endpointId,
      );
      return c.json({ data: deliveries }, 200);
    },
  );

  return app;
}

/** Interactive Scalar reference for Customer API v1 (`/docs/api-v1`). */
export function customerApiV1Docs() {
  return Scalar({
    url: customerApiV1OpenApiPath,
    theme: "default",
    pageTitle: "Customer API v1 Reference",
  });
}
