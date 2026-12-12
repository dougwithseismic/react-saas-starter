/*
 * The buyer's own API routes (PRD 105, part B). `routes` in
 * apps/server/src/app/index.ts add OpenAPI routes, mounted under /api/app
 * and listed in the OpenAPI document under "App". Their input is checked by
 * its zod schema before the handler runs. The helpers guard a route on the
 * server: `requireUser`, `requireAdmin` (the role, as the admin panel
 * checks it, with the admin routes' passkey step-up and audit entry for a
 * change) and `requireEntitlement(feature)` (the active organisation's
 * plan, as billing reads it); `meterUsage(meter)` counts each call on one
 * of the plans' meters (PRD 70); `rateLimit` is the starter's limit per
 * address. Routes take the session cookie only: personal access tokens are
 * for MCP. With no routes nothing is mounted.
 */
import { randomUUID } from "node:crypto";
import { createRoute, OpenAPIHono, type RouteConfig } from "@hono/zod-openapi";
import {
  type CreateNotificationInput,
  type Entitlements,
  type Feature,
  featureIds,
  flagKeySchema,
  hasFeature,
  type MeterId,
  meterIds,
  opensAdmin,
  readOnlyMessage,
  upgradeRequiredCode,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { AppEnv, Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { errorResponse, invalidRequest, signedIn } from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { stepUpRefusal } from "../../middleware/admin-security.js";
import { rateLimit as limitPerAddress } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Usage } from "../billing/usage.js";
import {
  type CreditMutationResult,
  type CreditsClient,
  createCredits,
} from "../credits/service.js";
import {
  isFlagEnabled as evaluateRequestFlag,
  type RequireFlagOptions,
} from "../flags/middleware.js";
import type { Flags } from "../flags/service.js";
import {
  createNotifications,
  type Notifications,
  type NotifyResult,
} from "../notifications/service.js";
import type { AuthenticatedOrgApiKey } from "../org-api/keys.js";
import type { App, HookLogger } from "./define.js";

/** What every route under /api/app can read: `c.var.db`, `c.var.logger`, `c.var.notify`, `c.var.credits`. */
export type AppRouteEnv = {
  Variables: {
    requestId: string;
    db: Database;
    logger: HookLogger;
    notify: Notifications["notify"];
    credits: CreditsClient;
  };
};
export type AppUser = Session["user"];
type SignedIn = { Variables: { user: AppUser; session: Session } };

type Kit = {
  auth: Auth;
  db: Database;
  env: Pick<Environment, "ADMIN_PASSKEY_STEP_UP">;
  entitlements: (organizationId: string) => Promise<Entitlements>;
  // Billing's usage counter (PRD 70): 402 on a hard-capped meter used up.
  recordUsage: Usage["record"];
  // Runtime feature flags (PRD 166): gate buyer routes with `requireFlag`.
  flags?: Pick<Flags, "isEnabled">;
  // Organisation-scoped Bearer API keys (`org_live_...` / `org_test_...`, PRD 164).
  authenticateApiKey?: (
    token: string,
  ) => Promise<AuthenticatedOrgApiKey | null>;
  // Unified notification center (PRD 168): push in-app & optional email notifications.
  notify?: Notifications["notify"];
  // Credit wallet operations (PRD 169): deduct or grant credits atomically.
  credits?: CreditsClient;
};
type KitEnv = {
  Variables: { appKit: Kit; apiCallsMetered?: boolean };
};
const readMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const tags = ["App"];
const orgBearerPattern = /^Bearer\s+(org_\S+)$/i;

function orgBearerToken(c: Context): string | null {
  const header = c.req.header("authorization");
  if (!header) return null;
  const match = orgBearerPattern.exec(header.trim());
  return match?.[1] ?? null;
}

function apiKeySession(apiKey: AuthenticatedOrgApiKey): Session {
  const now = new Date();
  const user = {
    id: apiKey.createdBy ?? `apikey:${apiKey.id}`,
    name: apiKey.name,
    email: "",
    emailVerified: false,
    image: null,
    createdAt: now,
    updatedAt: now,
    role: "user",
    banned: false,
    banReason: null,
    banExpires: null,
    twoFactorEnabled: false,
    onboardedAt: now,
    canPublish: false,
  } as unknown as Session["user"];
  const session = {
    id: `apikey:${apiKey.id}`,
    userId: user.id,
    token: "",
    expiresAt: new Date(now.getTime() + 60_000),
    createdAt: now,
    updatedAt: now,
    ipAddress: null,
    userAgent: null,
    activeOrganizationId: apiKey.organizationId,
    impersonatedBy: null,
  } as unknown as Session["session"];
  return { user, session };
}

// The helpers, so appRoute can say in the document that a route needs a
// session, or may answer 402 or 429.
const guards = new WeakSet<MiddlewareHandler>();
function guard<M extends MiddlewareHandler>(middleware: M) {
  guards.add(middleware);
  return middleware;
}
const limited = new WeakSet<MiddlewareHandler>();
const metered = new WeakSet<MiddlewareHandler>();
const credited = new WeakSet<MiddlewareHandler>();
const flagged = new WeakMap<MiddlewareHandler, 403 | 404>();

function kitOf(c: Context) {
  const kit = (c as unknown as Context<KitEnv>).get("appKit");
  if (!kit)
    throw new Error("The app's route helpers run only on routes in /api/app");
  return kit;
}

async function sessionOf(c: Context) {
  const session = await requestSession(
    c as unknown as Context<AppEnv>,
    kitOf(c).auth,
  );
  if (!session)
    throw new HTTPException(401, { message: "Sign in to continue" });
  return session;
}

/** Signed in: `c.var.user` and `c.var.session`. 401 otherwise. */
export const requireUser = guard(
  createMiddleware<SignedIn>(async (c, next) => {
    const session = await sessionOf(c);
    c.set("user", session.user);
    c.set("session", session);
    await next();
  }),
);

/**
 * Someone who opens the admin panel, by the role on their account, checked
 * on the server: admins, and viewers for GET and HEAD only, as in the admin
 * panel. 401 signed out, 403 for anyone else. A change (anything but GET
 * and HEAD) is held to the admin routes' rules: it needs a passkey sign-in
 * in the last 15 minutes unless ADMIN_PASSKEY_STEP_UP is off (403
 * PASSKEY_REQUIRED or PASSKEY_SETUP_REQUIRED otherwise), and once it
 * succeeds it's in the audit log as an admin request.
 */
export const requireAdmin = guard(
  createMiddleware<SignedIn>(async (c, next) => {
    const session = await sessionOf(c);
    if (!opensAdmin(session.user.role))
      throw new HTTPException(403, { message: "Only admins can do this" });
    const change = !readMethods.has(c.req.method);
    if (session.user.role !== "admin" && change)
      throw new HTTPException(403, { message: readOnlyMessage });
    const app = c as unknown as Context<AppEnv>;
    if (change) {
      const kit = kitOf(c);
      const refusal = await stepUpRefusal(app, kit.db, kit.env, session);
      if (refusal) return refusal;
    }
    // The audit middleware records the change after the route answers.
    app.set("adminRoute", true);
    c.set("user", session.user);
    c.set("session", session);
    await next();
  }),
);

/**
 * At most `limit` requests per client address in each `windowMs`, for a
 * route anyone can call: the starter's own limiter, kept in this server's
 * memory, so each server counts its own. 429 with Retry-After past it.
 * Call it once per route: each call counts on its own.
 */
export function rateLimit(options: { limit: number; windowMs: number }) {
  const middleware = limitPerAddress(options);
  limited.add(middleware);
  return middleware;
}

/**
 * The session's active organisation and its plan, when the person is a
 * member and the plan has `feature`; why not otherwise. Shared by
 * `requireEntitlement` and agent tools' `ctx.requireEntitlement`.
 */
export async function activeEntitlement(
  kit: Pick<Kit, "db" | "entitlements">,
  session: Session,
  feature: Feature,
): Promise<
  | { ok: true; organizationId: string; entitlements: Entitlements }
  | { ok: false; message: string; upgrade: boolean }
> {
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId)
    return {
      ok: false,
      message: "Choose an organisation first",
      upgrade: false,
    };
  const [member] = await kit.db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        eq(schema.member.userId, session.user.id),
      ),
    );
  if (!member)
    return {
      ok: false,
      message: "You're not a member of this organisation",
      upgrade: false,
    };
  const entitlements = await kit.entitlements(organizationId);
  if (!hasFeature(entitlements, feature))
    return {
      ok: false,
      message: `This organisation's plan doesn't include ${feature}`,
      upgrade: true,
    };
  return { ok: true, organizationId, entitlements };
}

/** Refuses a feature that isn't one of the plans', when it's written. */
export function checkFeature(feature: Feature, where: string) {
  if (!featureIds.includes(feature))
    throw new Error(
      `${where}: "${feature}" isn't one of the plans' features (${featureIds.join(", ")})`,
    );
}

/**
 * A member of their active organisation, on a plan with `feature` (from
 * `featureIds` in packages/contracts/src/billing.ts), as billing reads it
 * now: `c.var.organizationId` and `c.var.entitlements` too. 401 signed out;
 * 403 with no active organisation, for someone who isn't a member, and
 * (with the code UPGRADE_REQUIRED) on a plan without it.
 */
export function requireEntitlement(feature: Feature) {
  checkFeature(feature, "requireEntitlement");
  return guard(
    createMiddleware<{
      Variables: SignedIn["Variables"] & {
        organizationId: string;
        entitlements: Entitlements;
        apiKey?: AuthenticatedOrgApiKey;
      };
    }>(async (c, next) => {
      const kit = kitOf(c);
      const bearer = orgBearerToken(c);
      if (bearer) {
        const apiKey = kit.authenticateApiKey
          ? await kit.authenticateApiKey(bearer)
          : null;
        if (!apiKey)
          throw new HTTPException(401, {
            message: "Invalid, expired, or revoked API key",
          });
        const isRead = readMethods.has(c.req.method);
        const neededScope = isRead ? "read" : "write";
        const hasScope = isRead
          ? apiKey.scopes.includes("read") || apiKey.scopes.includes("write")
          : apiKey.scopes.includes("write");
        if (!hasScope)
          throw new HTTPException(403, {
            message: `This API key lacks the "${neededScope}" scope`,
            cause: { code: "INSUFFICIENT_SCOPE" },
          });
        const entitlements = await kit.entitlements(apiKey.organizationId);
        if (
          !hasFeature(entitlements, "apiAccess") ||
          !hasFeature(entitlements, feature)
        )
          throw new HTTPException(403, {
            message: `This organisation's plan doesn't include ${hasFeature(entitlements, "apiAccess") ? feature : "apiAccess"}`,
            cause: { code: upgradeRequiredCode },
          });
        // Meter programmatic org API key calls against `apiCalls` (PRD 164).
        await kit.recordUsage(
          apiKey.organizationId,
          "apiCalls",
          1,
          randomUUID(),
        );
        (c as unknown as Context<KitEnv>).set("apiCallsMetered", true);
        const synthetic = apiKeySession(apiKey);
        c.set("user", synthetic.user);
        c.set("session", synthetic);
        c.set("organizationId", apiKey.organizationId);
        c.set("entitlements", entitlements);
        c.set("apiKey", apiKey);
        await next();
        return;
      }
      const session = await sessionOf(c);
      const checked = await activeEntitlement(kit, session, feature);
      if (!checked.ok)
        throw new HTTPException(403, {
          message: checked.message,
          ...(checked.upgrade ? { cause: { code: upgradeRequiredCode } } : {}),
        });
      c.set("user", session.user);
      c.set("session", session);
      c.set("organizationId", checked.organizationId);
      c.set("entitlements", checked.entitlements);
      await next();
    }),
  );
}

/**
 * Counts `quantity` units of `meter` (from `meterIds` in
 * packages/contracts/src/billing.ts) for the organisation
 * `requireEntitlement` found, once per `idempotencyKey`: an event or job id,
 * say, so a retry isn't counted twice. Billing reports it to Stripe off the
 * request path. Throws 402 (USAGE_LIMIT_REACHED, naming the plan that lifts
 * it) when the plan caps the meter and it's used up; nothing is counted
 * then. For a handler whose quantity depends on the work: tokens, rows,
 * minutes.
 */
export async function recordUsage(
  c: Context,
  meter: MeterId,
  quantity: number,
  idempotencyKey: string,
) {
  const organizationId = (
    c as unknown as Context<{ Variables: { organizationId?: string } }>
  ).get("organizationId");
  if (!organizationId)
    throw new Error("recordUsage runs on a route behind requireEntitlement");
  return kitOf(c).recordUsage(organizationId, meter, quantity, idempotencyKey);
}

/**
 * Counts each call to the route as `quantity` units of `meter`, before the
 * handler runs; 402 (USAGE_LIMIT_REACHED) instead when the organisation's
 * plan caps the meter and it's used up. Put it after `requireEntitlement`.
 * Every call counts, a retried one too: a client can't pick its key. Use
 * `recordUsage` in the handler to count once per key of your own.
 */
export function meterUsage(meter: MeterId, quantity = 1) {
  if (!meterIds.includes(meter))
    throw new Error(
      `meterUsage: "${meter}" isn't one of the plans' meters (${meterIds.join(", ")})`,
    );
  const middleware = createMiddleware(async (c, next) => {
    const already =
      meter === "apiCalls" &&
      Boolean((c as unknown as Context<KitEnv>).get("apiCallsMetered"));
    const remaining = already ? quantity - 1 : quantity;
    if (remaining > 0) await recordUsage(c, meter, remaining, randomUUID());
    await next();
  });
  metered.add(middleware);
  return middleware;
}

/**
 * Sends an in-app (and optional email) notification from any `/api/app/*`
 * handler, respecting the recipient's per-category notification preferences (PRD 168).
 */
export async function notify(
  c: Context,
  input: CreateNotificationInput,
): Promise<NotifyResult> {
  const kit = kitOf(c);
  if (kit.notify) return kit.notify(input);
  return createNotifications(kit.db).notify(input);
}

function creditsOf(c: Context): CreditsClient {
  const kit = kitOf(c);
  if (kit.credits) return kit.credits;
  return createCredits(kit.db, { notify: kit.notify }).client;
}

async function resolveCreditCaller(c: Context): Promise<{
  organizationId: string;
  actorUserId: string | null;
}> {
  const existingOrgId = (
    c as unknown as Context<{ Variables: { organizationId?: string } }>
  ).get("organizationId");
  const existingUser = (
    c as unknown as Context<{ Variables: { user?: AppUser } }>
  ).get("user");
  if (existingOrgId) {
    return {
      organizationId: existingOrgId,
      actorUserId: existingUser?.id ?? null,
    };
  }
  const kit = kitOf(c);
  const bearer = orgBearerToken(c);
  if (bearer) {
    const apiKey = kit.authenticateApiKey
      ? await kit.authenticateApiKey(bearer)
      : null;
    if (!apiKey) {
      throw new HTTPException(401, {
        message: "Invalid, expired, or revoked API key",
      });
    }
    const synthetic = apiKeySession(apiKey);
    (c as unknown as Context<{ Variables: Record<string, unknown> }>).set(
      "user",
      synthetic.user,
    );
    (c as unknown as Context<{ Variables: Record<string, unknown> }>).set(
      "session",
      synthetic,
    );
    (c as unknown as Context<{ Variables: Record<string, unknown> }>).set(
      "organizationId",
      apiKey.organizationId,
    );
    return {
      organizationId: apiKey.organizationId,
      actorUserId: synthetic.user.id,
    };
  }
  const session = await sessionOf(c);
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) {
    throw new HTTPException(403, { message: "Choose an organisation first" });
  }
  const [member] = await kit.db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        eq(schema.member.userId, session.user.id),
      ),
    )
    .limit(1);
  if (!member) {
    throw new HTTPException(403, {
      message: "You're not a member of this organisation",
    });
  }
  (c as unknown as Context<{ Variables: Record<string, unknown> }>).set(
    "user",
    session.user,
  );
  (c as unknown as Context<{ Variables: Record<string, unknown> }>).set(
    "session",
    session,
  );
  (c as unknown as Context<{ Variables: Record<string, unknown> }>).set(
    "organizationId",
    organizationId,
  );
  return { organizationId, actorUserId: session.user.id };
}

/**
 * Deducts credits from the active organisation's wallet inside any `/api/app/*`
 * handler (PRD 169). Throws 402 (`INSUFFICIENT_CREDITS`) if the balance is too low.
 */
export async function spendCredits(
  c: Context,
  input: {
    amount: number;
    reason: string;
    organizationId?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<CreditMutationResult> {
  const caller = input.organizationId
    ? {
        organizationId: input.organizationId,
        actorUserId:
          (c as unknown as Context<{ Variables: { user?: AppUser } }>).get(
            "user",
          )?.id ?? null,
      }
    : await resolveCreditCaller(c);
  return creditsOf(c).spend({
    organizationId: caller.organizationId,
    amount: input.amount,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey,
    actorUserId: caller.actorUserId,
    metadata: input.metadata,
  });
}

/**
 * Middleware that atomically deducts `amount` credits from the caller's active
 * organisation before running the route handler (PRD 169). Answers 402
 * (`INSUFFICIENT_CREDITS`) when the workspace's balance is below `amount`.
 */
export function requireCredits(amount: number, reason: string) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error("requireCredits: amount must be a positive whole number");
  }
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new Error("requireCredits: reason is required");
  }
  const middleware = guard(
    createMiddleware<{
      Variables: SignedIn["Variables"] & {
        organizationId: string;
        creditSpend: CreditMutationResult;
      };
    }>(async (c, next) => {
      const caller = await resolveCreditCaller(c);
      const spent = await creditsOf(c).spend({
        organizationId: caller.organizationId,
        amount,
        reason: trimmedReason,
        actorUserId: caller.actorUserId,
      });
      c.set("creditSpend", spent);
      await next();
    }),
  );
  credited.add(middleware);
  return middleware;
}

/**
 * Checks whether a runtime feature flag is enabled for the current caller's
 * session, active organisation, and billing plan (PRD 166).
 */
export async function isFlagEnabled(c: Context, key: string): Promise<boolean> {
  const kit = kitOf(c);
  if (!kit.flags) return false;
  return evaluateRequestFlag(c, kit.flags, kit.auth, kit.db, key);
}

/**
 * Gates a buyer `/api/app/*` route behind a runtime feature flag (PRD 166).
 * Evaluates the flag for the caller's session, active organisation, and plan,
 * returning 404 (default) or 403 (`FEATURE_DISABLED`) when off.
 */
export function requireFlag(key: string, options: RequireFlagOptions = {}) {
  const parsed = flagKeySchema.safeParse(key);
  if (!parsed.success) {
    throw new Error(
      `requireFlag: "${key}" is not a valid flag key (${parsed.error.issues[0]?.message ?? "invalid format"})`,
    );
  }
  const status = options.status ?? 404;
  const message = options.message ?? "This feature is not enabled";
  const middleware = createMiddleware(async (c, next) => {
    const enabled = await isFlagEnabled(c, parsed.data);
    if (!enabled) {
      throw new HTTPException(status, {
        message,
        cause: { code: "FEATURE_DISABLED" },
      });
    }
    await next();
  });
  flagged.set(middleware, status);
  return middleware;
}

/**
 * `createRoute` for a route under /api/app: tagged "App" in the OpenAPI
 * document, and, when one of the helpers guards it, marked as needing a
 * session with its 401 and 403 answers listed (and 402 when `meterUsage`
 * counts it).
 */
export function appRoute<R extends RouteConfig>(config: R): R {
  const middleware = [config.middleware ?? []].flat() as MiddlewareHandler[];
  const guarded = middleware.some((each) => guards.has(each));
  const throttled = middleware.some((each) => limited.has(each));
  const counted = middleware.some((each) => metered.has(each));
  const usesCredits = middleware.some((each) => credited.has(each));
  const flagStatuses = new Set(
    middleware
      .map((each) => flagged.get(each))
      .filter((code): code is 403 | 404 => code !== undefined),
  );
  return createRoute({
    ...config,
    tags,
    ...(guarded ? { security: config.security ?? signedIn } : {}),
    responses: {
      ...(guarded
        ? {
            401: errorResponse("Sign in to continue"),
            403: errorResponse(
              "Not allowed: the route needs a role, an organisation or a plan feature",
            ),
          }
        : {}),
      ...(flagStatuses.has(403)
        ? { 403: errorResponse("This feature flag is not enabled") }
        : {}),
      ...(flagStatuses.has(404)
        ? { 404: errorResponse("This feature flag is not enabled") }
        : {}),
      ...(counted || usesCredits
        ? {
            402: errorResponse(
              usesCredits
                ? "Insufficient credits for this operation"
                : "The plan's allowance for this meter is used up this billing period",
            ),
          }
        : {}),
      ...(throttled
        ? { 429: errorResponse("Too many requests; try again shortly") }
        : {}),
      ...config.responses,
    },
  }) as R;
}

/**
 * The buyer's routes, ready to mount at /api/app; null when there are
 * none, so the app behaves as it did before.
 */
export function appRoutes(
  app: App,
  kit: Kit & { logger: Logger },
): OpenAPIHono<AppRouteEnv> | null {
  if (!app.routes.length) return null;
  const routes = new OpenAPIHono<AppRouteEnv>({
    defaultHook: invalidRequest<AppRouteEnv>(),
  });
  const { logger, ...shared } = kit;
  const sendNotification: Notifications["notify"] =
    kit.notify ?? createNotifications(kit.db, { logger }).notify;
  const creditsClient: CreditsClient =
    kit.credits ??
    createCredits(kit.db, { logger, notify: sendNotification }).client;
  routes.use("*", async (c, next) => {
    (c as unknown as Context<KitEnv>).set("appKit", {
      ...shared,
      notify: sendNotification,
      credits: creditsClient,
    });
    c.set("db", kit.db);
    c.set("notify", sendNotification);
    c.set("credits", creditsClient);
    c.set(
      "logger",
      logger.child({ appRoute: c.req.path, requestId: c.get("requestId") }),
    );
    await next();
  });
  for (const add of app.routes) add(routes);
  // Every route the buyer adds sits under "App" in the document.
  for (const definition of routes.openAPIRegistry.definitions)
    if (definition.type === "route") definition.route.tags = tags;
  return routes;
}
