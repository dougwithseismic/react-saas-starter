import { OpenAPIHono } from "@hono/zod-openapi";
import type { Database } from "@repo/db";
import type { Environment } from "../config/env.js";
import type { AppEnv } from "../lib/context.js";
import type { Affiliates } from "../modules/affiliates/service.js";
import type { Auth } from "../modules/auth/auth.js";
import type { Billing } from "../modules/billing/service.js";
import {
  createExperiments,
  type Experiments,
} from "../modules/experiments/service.js";
import { mountCommerceCommunityRoutes } from "./commerce-community-routes.js";
import { mountCoreRoutes } from "./core-routes.js";
import { mountDeveloperRoutes } from "./developer-routes.js";
import { type ResolvedApiContext, resolveApiContext } from "./services.js";
import { mountSiteRoutes } from "./site-routes.js";
import type { ApiRoutesOptions, RouteRegistrar } from "./types.js";

export type { ApiRoutesOptions, ResolvedApiContext, RouteRegistrar };

const domainRegistrars: readonly RouteRegistrar<ResolvedApiContext>[] = [
  mountCoreRoutes,
  mountSiteRoutes,
  mountCommerceCommunityRoutes,
  mountDeveloperRoutes,
];

/**
 * Composes every server API route registrar onto a single OpenAPIHono router.
 */
export function apiRoutes(
  db: Database,
  auth: Auth,
  env: Environment,
  billing: Billing,
  affiliates: Affiliates,
  experiments: Experiments = createExperiments(db),
  options: ApiRoutesOptions = {},
) {
  const ctx = resolveApiContext(
    db,
    auth,
    env,
    billing,
    affiliates,
    experiments,
    options,
  );
  const app = new OpenAPIHono<AppEnv>();
  app.use("/api/*", ctx.tracking);
  for (const mount of domainRegistrars) {
    mount(app, ctx);
  }
  return app;
}
