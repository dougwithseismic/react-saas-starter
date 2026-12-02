/*
 * The buyer's own API routes (PRD 105, part B). `routes` in
 * apps/server/src/app/index.ts add OpenAPI routes, mounted under /api/app
 * and listed in the OpenAPI document under "App". Their input is checked by
 * its zod schema before the handler runs. The helpers guard a route on the
 * server: `requireUser`, `requireAdmin` (the role, as the admin panel
 * checks it) and `requireEntitlement(feature)` (the active organisation's
 * plan, as billing reads it). With no routes nothing is mounted.
 */
import { createRoute, OpenAPIHono, type RouteConfig } from "@hono/zod-openapi";
import {
  type Entitlements,
  type Feature,
  featureIds,
  hasFeature,
  opensAdmin,
  readOnlyMessage,
  upgradeRequiredCode,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv, Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { errorResponse, invalidRequest, signedIn } from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";
import type { App, HookLogger } from "./define.js";

/** What every route under /api/app can read: `c.var.db`, `c.var.logger`. */
export type AppRouteEnv = {
  Variables: { requestId: string; db: Database; logger: HookLogger };
};
export type AppUser = Session["user"];
type SignedIn = { Variables: { user: AppUser; session: Session } };

type Kit = {
  auth: Auth;
  db: Database;
  entitlements: (organizationId: string) => Promise<Entitlements>;
};
type KitEnv = { Variables: { appKit: Kit } };
const readMethods = new Set(["GET", "HEAD"]);
const tags = ["App"];

// The helpers, so appRoute can say in the document that a route needs a
// session.
const guards = new WeakSet<MiddlewareHandler>();
function guard<M extends MiddlewareHandler>(middleware: M) {
  guards.add(middleware);
  return middleware;
}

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
 * panel. 401 signed out, 403 for anyone else.
 */
export const requireAdmin = guard(
  createMiddleware<SignedIn>(async (c, next) => {
    const session = await sessionOf(c);
    if (!opensAdmin(session.user.role))
      throw new HTTPException(403, { message: "Only admins can do this" });
    if (session.user.role !== "admin" && !readMethods.has(c.req.method))
      throw new HTTPException(403, { message: readOnlyMessage });
    c.set("user", session.user);
    c.set("session", session);
    await next();
  }),
);

/**
 * A member of their active organisation, on a plan with `feature` (from
 * `featureIds` in packages/contracts/src/billing.ts), as billing reads it
 * now: `c.var.organizationId` and `c.var.entitlements` too. 401 signed out;
 * 403 with no active organisation, for someone who isn't a member, and
 * (with the code UPGRADE_REQUIRED) on a plan without it.
 */
export function requireEntitlement(feature: Feature) {
  if (!featureIds.includes(feature))
    throw new Error(
      `requireEntitlement: "${feature}" isn't one of the plans' features (${featureIds.join(", ")})`,
    );
  return guard(
    createMiddleware<{
      Variables: SignedIn["Variables"] & {
        organizationId: string;
        entitlements: Entitlements;
      };
    }>(async (c, next) => {
      const session = await sessionOf(c);
      const kit = kitOf(c);
      const organizationId = session.session.activeOrganizationId;
      if (!organizationId)
        throw new HTTPException(403, {
          message: "Choose an organisation first",
        });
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
        throw new HTTPException(403, {
          message: "You're not a member of this organisation",
        });
      const entitlements = await kit.entitlements(organizationId);
      if (!hasFeature(entitlements, feature))
        throw new HTTPException(403, {
          message: `This organisation's plan doesn't include ${feature}`,
          cause: { code: upgradeRequiredCode },
        });
      c.set("user", session.user);
      c.set("session", session);
      c.set("organizationId", organizationId);
      c.set("entitlements", entitlements);
      await next();
    }),
  );
}

/**
 * `createRoute` for a route under /api/app: tagged "App" in the OpenAPI
 * document, and, when one of the helpers guards it, marked as needing a
 * session with its 401 and 403 answers listed.
 */
export function appRoute<R extends RouteConfig>(config: R): R {
  const middleware = [config.middleware ?? []].flat() as MiddlewareHandler[];
  const guarded = middleware.some((each) => guards.has(each));
  return createRoute({
    ...config,
    tags,
    ...(guarded
      ? {
          security: config.security ?? signedIn,
          responses: {
            401: errorResponse("Sign in to continue"),
            403: errorResponse(
              "Not allowed: the route needs a role, an organisation or a plan feature",
            ),
            ...config.responses,
          },
        }
      : {}),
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
  routes.use("*", async (c, next) => {
    (c as unknown as Context<KitEnv>).set("appKit", shared);
    c.set("db", kit.db);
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
