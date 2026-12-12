import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminAgentToolListSchema,
  adminAgentToolSchema,
  adminKeyHasScope,
  agentProposalDeclineSchema,
  agentProposalListSchema,
  agentProposalQuerySchema,
  agentProposalSchema,
  agentToolCallInputSchema,
  agentToolCallLogQuerySchema,
  agentToolCallLogSchema,
  agentToolCallResultSchema,
  agentToolListSchema,
  agentToolNameSchema,
  agentToolSettingUpdateSchema,
  agentToolStatsSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import { addressBlock, CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { isIpAllowed } from "../admin-api/ip-cidr.js";
import { syntheticAdminSession } from "../admin-api/middleware.js";
import { type AdminApiKeys, isAdminApiKeyToken } from "../admin-api/service.js";
import type { ApiSecurityService } from "../api-security/service.js";
import {
  type Auth,
  personalTokenHeaders,
  personalTokenPrefix,
} from "../auth/auth.js";
import {
  mcpHarnessShown,
  mcpQueryFor,
  mcpToolNameShown,
} from "../mcp-analytics/privacy.js";
import { handleMcp, rpcErrors } from "./mcp.js";
import { proposalShown } from "./privacy.js";
import { type AgentCaller, audienceOf } from "./registry.js";
import type { AgentTools } from "./service.js";

const tags = ["Agent tools"];
const nameParams = z.object({ name: agentToolNameSchema });
// Unknown names get the call's own 404 shape from the service.
const callParams = z.object({ name: z.string().min(1).max(100) });
const proposalParams = z.object({ proposalId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const callResponse = (description: string) => ({
  description,
  content: json(agentToolCallResultSchema),
});

// Listing and MCP traffic per address; tool calls also count per user and
// address in the service.
export const requestLimit = { limit: 240, windowMs: 60_000 };

export function agentToolRoutes(
  auth: Auth,
  agentTools: AgentTools,
  env: Pick<Environment, "APP_ORIGIN">,
  limits: { limit: number; windowMs: number } = requestLimit,
  adminApiKeys?: AdminApiKeys,
  security?: ApiSecurityService,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // By address, an IPv6 one by its /64, so stepping through a block
  // doesn't reset the count.
  const limited = rateLimit({ ...limits, key: addressBlock });
  app.use("/agent/tools", limited);
  app.use("/agent/tools/*", limited);
  app.use("/mcp", limited);
  app.use("/admin/agent-tools", requireAdmin(auth));
  app.use("/admin/agent-tools/*", requireAdmin(auth));

  async function caller(c: Context<AppEnv>): Promise<AgentCaller> {
    const headers = c.req.raw.headers;
    const session = headers.get("cookie")
      ? await auth.api.getSession({ headers })
      : null;
    return {
      session,
      headers,
      ip: headers.get(CLIENT_IP_HEADER) ?? "unknown",
    };
  }
  // MCP also takes a personal access token (PRD 46): the caller is then the
  // token's user, and tool calls run as them. null means a token was sent
  // but doesn't work (wrong, expired, revoked, or its user is banned).
  async function tokenCaller(
    c: Context<AppEnv>,
    token: string,
  ): Promise<AgentCaller | null> {
    const raw = c.req.raw.headers;
    const headers = personalTokenHeaders(token, raw);
    const session = await auth.api.getSession({ headers }).catch(() => null);
    if (!session) return null;
    // A ban with an end date stops counting once it has passed, as at sign-in.
    const { banned, banExpires } = session.user;
    if (banned && (!banExpires || new Date(banExpires).getTime() > Date.now()))
      return null;
    return { session, headers, ip: raw.get(CLIENT_IP_HEADER) ?? "unknown" };
  }
  const bearer = (c: Context<AppEnv>) => {
    const match = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "");
    return match?.[1] ?? null;
  };
  // Browsers send Origin on cross-site POSTs; anything but the app is
  // refused, which also guards MCP against DNS rebinding.
  const foreignOrigin = (c: Context<AppEnv>) => {
    const origin = c.req.header("origin");
    return origin !== undefined && origin !== env.APP_ORIGIN;
  };

  // MCP's single endpoint takes POST only: no SSE stream, no sessions.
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
    if (foreignOrigin(c))
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: rpcErrors.invalidRequest, message: "Origin refused" },
        },
        403,
      );
    const token = bearer(c);
    let who: AgentCaller | null = null;
    if (token && isAdminApiKeyToken(token)) {
      const clientIp = c.req.header(CLIENT_IP_HEADER) ?? null;
      const prefix = token.slice(0, 14);
      if (security) {
        const policy = await security.getPolicy();
        if (!policy.adminMcpKeysEnabled) {
          security.recordEvent({
            surface: "admin_mcp",
            eventType: "surface_disabled",
            keyPrefix: prefix,
            clientIp,
            method: "POST",
            pathOrTool: "/api/mcp",
            detail: "Admin MCP API key access is paused by security policy",
          });
          return c.json(
            {
              jsonrpc: "2.0",
              id: null,
              error: {
                code: rpcErrors.invalidRequest,
                message:
                  "Admin MCP API key access is temporarily paused by security policy.",
              },
            },
            503,
          );
        }
      }
      const key = adminApiKeys
        ? await adminApiKeys.authenticate(token, clientIp)
        : null;
      if (!key) {
        security?.recordEvent({
          surface: "admin_mcp",
          eventType: "invalid_key",
          keyPrefix: prefix,
          clientIp,
          method: "POST",
          pathOrTool: "/api/mcp",
          detail: "Invalid, expired, or revoked admin API key on MCP",
        });
        c.header(
          "WWW-Authenticate",
          'Bearer error="invalid_token", error_description="Admin API key is invalid, expired, or revoked"',
        );
        return c.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: {
              code: rpcErrors.invalidRequest,
              message:
                "That admin API key doesn't work. It may be wrong, expired, or revoked.",
            },
          },
          401,
        );
      }
      if (!isIpAllowed(clientIp, key.allowedIps)) {
        security?.recordEvent({
          surface: "admin_mcp",
          eventType: "ip_blocked",
          keyPrefix: key.prefix,
          clientIp,
          method: "POST",
          pathOrTool: "/api/mcp",
          detail: `Client IP blocked by allowlist on key "${key.name}"`,
        });
        return c.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: {
              code: rpcErrors.invalidRequest,
              message:
                "This admin API key is restricted to specific IP addresses and cannot be used from your IP.",
            },
          },
          403,
        );
      }
      if (!adminKeyHasScope(key.scopes, "mcp:invoke")) {
        security?.recordEvent({
          surface: "admin_mcp",
          eventType: "insufficient_scope",
          keyPrefix: key.prefix,
          clientIp,
          method: "POST",
          pathOrTool: "/api/mcp",
          detail: 'Missing required scope "mcp:invoke"',
        });
        return c.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: {
              code: rpcErrors.invalidRequest,
              message:
                'This admin API key lacks the required "mcp:invoke" scope for POST /api/mcp.',
            },
          },
          403,
        );
      }
      const rate = adminApiKeys?.takeRateLimit(key);
      if (rate) {
        c.header("X-RateLimit-Limit", String(rate.limit));
        c.header("X-RateLimit-Remaining", String(rate.remaining));
        c.header("X-RateLimit-Reset", String(rate.resetAtSeconds));
        if (!rate.allowed) {
          security?.recordEvent({
            surface: "admin_mcp",
            eventType: "rate_limited",
            keyPrefix: key.prefix,
            clientIp,
            method: "POST",
            pathOrTool: "/api/mcp",
            detail: `Rate limit (${rate.limit}/min) exceeded`,
          });
          c.header("Retry-After", String(rate.retryAfterSeconds));
          return c.json(
            {
              jsonrpc: "2.0",
              id: null,
              error: {
                code: rpcErrors.rateLimited,
                message: `Admin API key rate limit (${rate.limit}/min) exceeded. Retry in ${rate.retryAfterSeconds}s.`,
              },
            },
            429,
          );
        }
      }
      who = {
        session: syntheticAdminSession(key),
        headers: c.req.raw.headers,
        ip: clientIp ?? "unknown",
        adminApiKey: key,
      };
    } else {
      who = token
        ? token.startsWith(personalTokenPrefix)
          ? await tokenCaller(c, token)
          : null
        : await caller(c);
    }
    if (!who) {
      c.header(
        "WWW-Authenticate",
        'Bearer error="invalid_token", error_description="Make a new access token in your account settings"',
      );
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: rpcErrors.invalidRequest,
            message:
              "That access token doesn't work. It may be wrong, expired or revoked.",
          },
        },
        401,
      );
    }
    const reply = await handleMcp(await c.req.text(), c.req.raw.headers, {
      signedIn: who.session !== null,
      list: () => agentTools.list(who),
      call: (name, input, request) =>
        agentTools.call({ ...who, request }, name, input, "mcp"),
      listed: (request) => agentTools.analytics.listed({ ...who, request }),
      throttle: () => agentTools.throttle(who),
    });
    if (reply.retryAfter) c.header("Retry-After", String(reply.retryAfter));
    if (!reply.body) return c.body(null, 202);
    return c.json(reply.body, reply.status);
  });

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/agent/tools",
        tags,
        responses: {
          200: {
            description:
              "The tools this caller may use: public ones for anyone, account tools with a session and admin tools for admins. Disabled tools are never listed. WebMCP registers these in the browser.",
            content: json(agentToolListSchema),
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "private, no-store");
        c.header("Vary", "Cookie");
        return c.json(
          {
            tools: await agentTools.list(await caller(c)),
            mcpPath: "/api/mcp",
            mcpUrl: agentTools.mcpUrl,
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/agent/tools/{name}",
        tags,
        request: {
          params: callParams,
          body: { required: false, content: json(agentToolCallInputSchema) },
        },
        responses: {
          200: callResponse("The tool's result"),
          400: callResponse("The input doesn't match the tool's schema"),
          401: callResponse("Sign in to use this tool"),
          403: callResponse("Only admins can use this tool"),
          404: callResponse(
            "No such tool, it's disabled, or the thing it looked for doesn't exist",
          ),
          409: callResponse("The tool can't do that in the current state"),
          429: callResponse("Too many calls; see Retry-After"),
          500: callResponse("The tool failed"),
          503: callResponse("The service the tool needs is unavailable"),
          504: callResponse(
            "A tool that writes ran past its time limit; whether it took effect is unknown",
          ),
        },
      }),
      async (c) => {
        c.header("Cache-Control", "no-store");
        const requestId = c.get("requestId");
        if (foreignOrigin(c))
          return c.json(
            {
              ok: false as const,
              error: {
                code: "FORBIDDEN" as const,
                message: "Origin refused",
                requestId,
              },
            },
            403,
          );
        const { name } = c.req.valid("param");
        const body = c.req.valid("json") as { input?: unknown } | undefined;
        // The site's own clients name themselves (PRD 113). Anyone can send
        // the header, so "admin" is believed only from an admin.
        const who = await caller(c);
        const client = c.req.header("x-agent-client");
        const spoofed =
          client?.trim().toLowerCase() === "admin" &&
          audienceOf(who.session) !== "admin";
        const outcome = await agentTools.call(
          { ...who, client: spoofed ? undefined : client },
          name,
          body?.input ?? {},
          "api",
        );
        if (outcome.ok)
          return c.json({ ok: true as const, result: outcome.result }, 200);
        if (outcome.retryAfter)
          c.header("Retry-After", String(outcome.retryAfter));
        return c.json(
          {
            ok: false as const,
            error: { code: outcome.code, message: outcome.message, requestId },
          },
          outcome.status,
        );
      },
      (result, c) => {
        if (!result.success)
          return c.json(
            {
              ok: false as const,
              error: {
                code: "INVALID_INPUT" as const,
                message: "Send { input: { ... } } as JSON",
                requestId: c.get("requestId"),
              },
            },
            400,
          );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-tools",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every tool in the registry with its audience, whether it writes, whether it is enabled, its description override and its calls over the last 30 days",
            content: json(adminAgentToolListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await agentTools.adminList(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-tools/calls",
        tags,
        security: signedIn,
        request: { query: agentToolCallLogQuerySchema },
        responses: {
          200: {
            description:
              "The most recent tool calls, newest first: tool, user, audience, transport, success, duration, error code, harness and agent session. Only the names of a call's inputs are kept unless full capture is on (Agents → Analytics).",
            content: json(agentToolCallLogSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const { toolKeys } = agentTools;
        const calls = await agentTools.log(
          mcpQueryFor(c.req.valid("query"), privacy, toolKeys),
        );
        return c.json(
          {
            calls: calls.map((call) => ({
              ...call,
              tool: mcpToolNameShown(call.tool, privacy, toolKeys, call.id),
              user: privacy.person(call.user),
              harness: mcpHarnessShown(call.harness, privacy, call.id),
            })),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-tools/stats",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Tool calls and errors per day over the last 30 days, with totals",
            content: json(agentToolStatsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await agentTools.stats(), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/agent-tools/{name}",
        tags,
        security: signedIn,
        request: {
          params: nameParams,
          body: { required: true, content: json(agentToolSettingUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Enables or disables the tool, or overrides its description (null or empty restores the one in code). Takes effect on the next listing everywhere.",
            content: json(adminAgentToolSchema),
          },
          400: errorResponse("The change is not valid"),
          404: errorResponse("No such tool"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await agentTools.update(
            c.req.valid("param").name,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/agent-tools/proposals",
        tags,
        security: signedIn,
        request: { query: agentProposalQuerySchema },
        responses: {
          200: {
            description:
              "Calls to tools in approval mode, newest first: pending ones, decided ones (approved, declined, failed, expired), or both, with how many are waiting",
            content: json(agentProposalListSchema),
          },
          400: errorResponse("The query is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const privacy = privacyOf(c);
        const list = await agentTools.proposals(c.req.valid("query"));
        return c.json(
          {
            ...list,
            proposals: list.proposals.map((each) =>
              proposalShown(each, privacy),
            ),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/agent-tools/proposals/{proposalId}/approve",
        tags,
        security: signedIn,
        request: { params: proposalParams },
        responses: {
          200: {
            description:
              "Runs the tool with the input the agent sent: a starter tool as you, one of your app's own tools as the person who asked, in the organisation they asked from (refused if they've since lost access or left it). The proposal comes back approved with the tool's result, or failed with its error.",
            content: json(agentProposalSchema),
          },
          404: errorResponse("No such proposal"),
          409: errorResponse("Already decided, expired, or sample data"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const session = c.get("session");
        const headers = c.req.raw.headers;
        const proposal = await agentTools.approve(
          c.req.valid("param").proposalId,
          { session, headers, ip: headers.get(CLIENT_IP_HEADER) ?? "unknown" },
        );
        // The approval's entry says how it went: a run that was refused
        // (the person who asked lost access) or failed is in the log too.
        c.set("auditDetails", {
          status: proposal.status,
          ...(proposal.error && { errorCode: proposal.error.code }),
        });
        return c.json(proposal, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/agent-tools/proposals/{proposalId}/decline",
        tags,
        security: signedIn,
        request: {
          params: proposalParams,
          body: { required: false, content: json(agentProposalDeclineSchema) },
        },
        responses: {
          200: {
            description: "Declines the proposal; the tool never runs.",
            content: json(agentProposalSchema),
          },
          400: errorResponse("The reason is too long"),
          404: errorResponse("No such proposal"),
          409: errorResponse("Already decided, expired, or sample data"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const body = c.req.valid("json") as
          | { reason?: string | null }
          | undefined;
        return c.json(
          await agentTools.decline(
            c.req.valid("param").proposalId,
            c.get("session").user.id,
            body?.reason ?? null,
          ),
          200,
        );
      },
    );
}
