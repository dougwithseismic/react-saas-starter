import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppEnv } from "../lib/context.js";
import { adminApiKeyRoutes } from "../modules/admin-api/routes.js";
import { agentJobRoutes } from "../modules/agent-jobs/routes.js";
import { agentToolRoutes } from "../modules/agent-tools/routes.js";
import { annotationRoutes } from "../modules/annotations/routes.js";
import { apiSecurityRoutes } from "../modules/api-security/routes.js";
import { designRoutes } from "../modules/design/routes.js";
import { designTaskRoutes } from "../modules/design-tasks/routes.js";
import { docsAdminRoutes } from "../modules/docs/admin-routes.js";
import { healthRoutes } from "../modules/health/routes.js";
import { mcpAnalyticsRoutes } from "../modules/mcp-analytics/routes.js";
import { platformRoutes } from "../modules/platform/routes.js";
import { shipRoutes } from "../modules/ship/routes.js";
import { videoRoutes } from "../modules/videos/routes.js";
import type { ResolvedApiContext } from "./services.js";
import type { RouteRegistrar } from "./types.js";

/**
 * Design map, docs coverage, MCP analytics, Explore design tasks, annotations,
 * video analytics, Ship review boards, agent jobs/tools, and health checks.
 */
export const mountDeveloperRoutes: RouteRegistrar<ResolvedApiContext> = (
  app,
  ctx,
) => {
  const {
    db,
    auth,
    env,
    design,
    docsCoverage,
    mcpAnalytics,
    designTasks,
    annotations,
    videos,
    ship,
    agentJobs,
    agentTools,
    adminApiKeys,
    apiSecurity,
    platform,
  } = ctx;

  app
    .route("/api", platformRoutes(auth, platform))
    .route(
      "/api",
      adminApiKeyRoutes(auth, adminApiKeys, env.MCP_URL, apiSecurity),
    )
    .route("/api", apiSecurityRoutes(auth, apiSecurity))
    .route("/api", designRoutes(auth, design))
    .route(
      "/api",
      docsCoverage
        ? docsAdminRoutes(auth, docsCoverage)
        : new OpenAPIHono<AppEnv>(),
    )
    .route("/api", mcpAnalyticsRoutes(auth, mcpAnalytics))
    .route("/api", designTaskRoutes(auth, designTasks))
    .route("/api", annotationRoutes(auth, annotations))
    .route("/api", videoRoutes(auth, videos, env))
    .route("/api", shipRoutes(auth, ship))
    .route("/api", agentJobRoutes(auth, agentJobs))
    .route(
      "/api",
      agentToolRoutes(
        auth,
        agentTools,
        env,
        undefined,
        adminApiKeys,
        apiSecurity,
      ),
    )
    .route("/", healthRoutes(db));
};
