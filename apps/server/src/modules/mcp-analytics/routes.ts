import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  mcpAnalyticsSettingsSchema,
  mcpAnalyticsSettingsUpdateSchema,
  mcpCapabilityMarkSchema,
  mcpCapabilityUpdateSchema,
  mcpIntentListSchema,
  mcpMissingListSchema,
  mcpSamplesRemovedSchema,
  mcpSessionDetailSchema,
  mcpSessionListSchema,
  mcpSessionQuerySchema,
  mcpToolDetailSchema,
  mcpUsageQuerySchema,
  mcpUsageSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { AgentToolFailure } from "../agent-tools/registry.js";
import type { Auth } from "../auth/auth.js";
import type { McpAnalytics } from "./index.js";
import {
  mcpIntentsShown,
  mcpMissingShown,
  mcpQueryFor,
  mcpSessionShown,
  mcpSessionsShown,
  mcpToolFor,
  mcpToolShown,
  mcpUsageShown,
  toolKeysOf,
} from "./privacy.js";

const tags = ["MCP analytics"];
const base = "/admin/mcp-analytics";
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
// A name an agent called, which may not be a tool.
const toolParams = z.object({ name: z.string().min(1).max(100) });
const sessionParams = z.object({ key: z.string().min(1).max(100) });
// A group in Missing: r:<request id> or tool:<name>.
const groupParams = z.object({ key: z.string().min(1).max(140) });

/** Agents → Analytics (PRD 113): admins only, checked here. */
export function mcpAnalyticsRoutes(auth: Auth, analytics: McpAnalytics) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use(base, requireAdmin(auth));
  app.use(`${base}/*`, requireAdmin(auth));
  const { report } = analytics;
  // The tools the server registers: other names are callers' (PRD 114).
  const tools = toolKeysOf(analytics);

  return app
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/usage`,
        tags,
        security: signedIn,
        request: { query: mcpUsageQuerySchema },
        responses: {
          200: {
            description:
              "Calls, error rate, latency, agent sessions and callers for a range against the one before, with each tool and each client (harness and version). 24 hours to 30 days read each call; 90 days reads the daily rollups.",
            content: json(mcpUsageSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        // The demo login reads callers masked (PRD 114).
        const privacy = privacyOf(c);
        const query = mcpQueryFor(c.req.valid("query"), privacy, tools);
        return c.json(
          mcpUsageShown(await report.usage(query), privacy, tools),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/tools/{name}`,
        tags,
        security: signedIn,
        request: { params: toolParams, query: mcpUsageQuerySchema },
        responses: {
          200: {
            description:
              "One tool's errors by type, slowest calls, harnesses and parameter names, over the range's last 30 days at most",
            content: json(mcpToolDetailSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const query = mcpQueryFor(c.req.valid("query"), privacy, tools);
        const name = mcpToolFor(c.req.valid("param").name, privacy, tools);
        const detail = await report.tool(name, query);
        return c.json(mcpToolShown(detail, privacy, tools), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/sessions`,
        tags,
        security: signedIn,
        request: { query: mcpSessionQuerySchema },
        responses: {
          200: {
            description:
              "Recent agent sessions, newest first: the client's conversation, or calls by one caller from one harness less than 30 minutes apart",
            content: json(mcpSessionListSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const query = mcpQueryFor(c.req.valid("query"), privacy, tools);
        return c.json(
          mcpSessionsShown(await report.sessions(query), privacy, tools),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/sessions/{key}`,
        tags,
        security: signedIn,
        request: { params: sessionParams },
        responses: {
          200: {
            description: "One agent session's calls, in order",
            content: json(mcpSessionDetailSchema),
          },
          404: errorResponse("No such session in the last 30 days"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const detail = await report.session(c.req.valid("param").key);
        if (!detail)
          throw new HTTPException(404, { message: "No such session" });
        return c.json(mcpSessionShown(detail, privacyOf(c), tools), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/intents`,
        tags,
        security: signedIn,
        request: { query: mcpUsageQuerySchema },
        responses: {
          200: {
            description:
              "What agents said the people they helped were doing (the `context` argument), worded alike counted together, from the newest calls in the range's last 30 days at most",
            content: json(mcpIntentListSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const query = mcpQueryFor(c.req.valid("query"), privacy, tools);
        return c.json(
          mcpIntentsShown(await report.intents(query), privacy, tools),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/missing`,
        tags,
        security: signedIn,
        request: { query: mcpUsageQuerySchema },
        responses: {
          200: {
            description:
              "What agents asked for with request_capability, grouped by wording, and tool names they called that no tool has, most asked first, with agents' ratings and notes",
            content: json(mcpMissingListSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const query = mcpQueryFor(c.req.valid("query"), privacy, tools);
        return c.json(
          mcpMissingShown(await analytics.missing(query), privacy),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: `${base}/missing/{key}`,
        tags,
        security: signedIn,
        request: {
          params: groupParams,
          body: { required: true, content: json(mcpCapabilityUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Marks a group planned, built (with the tool it became) or won't do; open takes the mark away. Audited.",
            content: json(mcpCapabilityMarkSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such group"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { key } = c.req.valid("param");
        const marked = await analytics
          .updateCapability(key, c.req.valid("json"), c.get("session").user.id)
          .catch((error: unknown) => {
            if (error instanceof AgentToolFailure)
              throw new HTTPException(400, { message: error.message });
            throw error;
          });
        if (!marked) throw new HTTPException(404, { message: "No such group" });
        c.set("auditDetails", {
          key,
          status: marked.status,
          builtTool: marked.builtTool,
        });
        return c.json(marked, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: `${base}/settings`,
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Whether arguments are captured, whether calls go to PostHog, and whether tools offer the `context` argument",
            content: json(mcpAnalyticsSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await analytics.settings(), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: `${base}/settings`,
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(mcpAnalyticsSettingsUpdateSchema),
          },
        },
        responses: {
          200: {
            description:
              "Turns full capture (redacted arguments and responses, never for admin tools), sending to PostHog, or the `context` argument on or off. Audited.",
            content: json(mcpAnalyticsSettingsSchema),
          },
          400: errorResponse("The change is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await analytics.updateSettings(
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: `${base}/samples`,
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Deletes the sample agent activity (PRD 113, part A2) and stops the hourly upkeep adding more. Nothing was rolled up from it. Audited.",
            content: json(mcpSamplesRemovedSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const removed = await analytics.removeSamples();
        c.set("auditDetails", { calls: removed });
        return c.json({ removed }, 200);
      },
    );
}
