import { createMiddleware } from "hono/factory";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import type { ApiSecurityService } from "./service.js";

/**
 * Master kill-switch middleware for `/api/v1/*` (Customer REST API v1 and
 * Customer MCP `/api/v1/mcp`, PRD 175). Always keeps `/api/v1/openapi.json`
 * accessible for public docs.
 */
export function customerSurfaceKillSwitch(security: ApiSecurityService) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const path = c.req.path;
    if (path === "/api/v1/openapi.json") {
      await next();
      return;
    }

    const policy = await security.getPolicy();
    const isMcp = path === "/api/v1/mcp" || path.startsWith("/api/v1/mcp/");
    const enabled = isMcp
      ? policy.customerMcpEnabled
      : policy.customerApiEnabled;

    if (enabled) {
      await next();
      return;
    }

    const clientIp = c.req.header(CLIENT_IP_HEADER) ?? null;
    const auth = c.req.header("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
    const prefix = match?.[1]?.slice(0, 14) ?? null;

    security.recordEvent({
      surface: isMcp ? "customer_mcp" : "customer_api",
      eventType: "surface_disabled",
      keyPrefix: prefix,
      clientIp,
      method: c.req.method,
      pathOrTool: path,
      detail: isMcp
        ? "Customer MCP server is paused by security policy"
        : "Customer REST API v1 is paused by security policy",
    });

    if (isMcp) {
      return c.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32600,
            message:
              "Customer MCP access is temporarily paused by security policy.",
          },
        },
        503,
      );
    }

    return c.json(
      {
        error: {
          code: "SURFACE_DISABLED",
          message: "Customer API v1 is temporarily paused by security policy.",
          requestId: c.get("requestId"),
        },
      },
      503,
    );
  });
}
