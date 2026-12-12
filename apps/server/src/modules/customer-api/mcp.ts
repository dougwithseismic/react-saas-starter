/*
 * Customer & Organisation MCP Server over Streamable HTTP JSON-RPC 2.0 (PRD 174).
 *
 * Completely self-contained and isolated from `modules/agent-tools`:
 * - Speaks both the modern 2026-07-28 revision (protocol header + server/discover)
 *   and legacy handshake revisions (2025-11-25, 2025-06-18, 2025-03-26).
 * - Filters `tools/list` dynamically by the authenticated org API key's scopes.
 * - Rejects unknown tools (including any admin tool name) with CallToolResult
 *   `isError: true` and `code: "NOT_FOUND"`.
 * - Rejects out-of-scope `tools/call` with `isError: true` and
 *   `code: "INSUFFICIENT_SCOPE"`.
 * - Executes every tool strictly pinned to `ctx.organizationId`.
 */
import { orgKeyHasScope } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import {
  type CustomerMcpContext,
  type CustomerMcpRegistry,
  type CustomerMcpTool,
  customerToolInputJsonSchema,
} from "./mcp-tools.js";

export const customerMcpModernVersion = "2026-07-28";
export const customerMcpLegacyVersions = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
] as const;
export const customerMcpSupportedVersions: readonly string[] = [
  customerMcpModernVersion,
  ...customerMcpLegacyVersions,
];

const metaKey = {
  version: "io.modelcontextprotocol/protocolVersion",
  capabilities: "io.modelcontextprotocol/clientCapabilities",
  serverInfo: "io.modelcontextprotocol/serverInfo",
} as const;

export const customerMcpServerInfo = {
  name: "react-saas-starter-customer",
  title: "Workspace MCP",
  version: "1.0.0",
} as const;

const customerMcpInstructions =
  "Organisation-scoped workspace tools authenticated by your organisation API key. Every call is strictly pinned to the key's organisation and granted scopes.";

export const customerMcpRpcErrors = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
  rateLimited: -32029,
} as const;

type RpcId = string | number | null;

export type CustomerMcpReply = {
  status: 200 | 202 | 400 | 404 | 429;
  body: Record<string, unknown> | null;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function rpcError(
  status: CustomerMcpReply["status"],
  id: RpcId,
  code: number,
  message: string,
  data?: unknown,
): CustomerMcpReply {
  return {
    status,
    body: {
      jsonrpc: "2.0",
      id,
      error: { code, message, ...(data === undefined ? {} : { data }) },
    },
  };
}

function serializeTool(tool: CustomerMcpTool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: customerToolInputJsonSchema(tool.inputSchema),
    annotations: {
      title: tool.title,
      readOnlyHint: tool.annotations.readOnlyHint,
      destructiveHint: tool.annotations.destructiveHint,
      idempotentHint: tool.annotations.idempotentHint,
      openWorldHint: tool.annotations.openWorldHint,
    },
  };
}

function toolErrorResult(code: string, message: string) {
  return {
    content: [{ type: "text", text: message }],
    structuredContent: {
      error: { code, message },
    },
    isError: true,
  };
}

function toolSuccessResult(result: unknown) {
  const structured = isObject(result) ? result : { result };
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    structuredContent: structured,
    isError: false,
  };
}

function errorCodeFromHttpStatus(status: number, causeCode?: string): string {
  if (causeCode) return causeCode;
  switch (status) {
    case 400:
      return "INVALID_INPUT";
    case 401:
      return "UNAUTHORIZED";
    case 402:
      return "PAYMENT_REQUIRED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 429:
      return "RATE_LIMITED";
    default:
      return "INTERNAL_ERROR";
  }
}

/**
 * Handles one Streamable HTTP JSON-RPC 2.0 request to `POST /api/v1/mcp`.
 * Caller authentication, Origin guard, IP allowlist, rate limits, and
 * `mcp:invoke` scope verification are performed before invoking this handler.
 */
export async function handleCustomerMcp(
  raw: string,
  headers: Headers,
  registry: CustomerMcpRegistry,
  ctx: CustomerMcpContext,
): Promise<CustomerMcpReply> {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return rpcError(400, null, customerMcpRpcErrors.parse, "Parse error");
  }

  if (Array.isArray(message)) {
    return rpcError(
      400,
      null,
      customerMcpRpcErrors.invalidRequest,
      "Send one JSON-RPC message per request",
    );
  }
  if (!isObject(message) || message.jsonrpc !== "2.0") {
    return rpcError(
      400,
      null,
      customerMcpRpcErrors.invalidRequest,
      "Invalid request",
    );
  }

  // Client response to a server-initiated request (we never send any): accept.
  if (
    message.method === undefined &&
    "id" in message &&
    ("result" in message || "error" in message)
  ) {
    return { status: 202, body: null };
  }

  if (typeof message.method !== "string") {
    return rpcError(
      400,
      null,
      customerMcpRpcErrors.invalidRequest,
      "Invalid request",
    );
  }

  // Notifications (e.g. `notifications/initialized`, no `id`) return 202 Accepted.
  if (!("id" in message)) {
    return { status: 202, body: null };
  }

  const id = message.id;
  if (typeof id !== "string" && typeof id !== "number") {
    return rpcError(
      400,
      null,
      customerMcpRpcErrors.invalidRequest,
      "Invalid request id",
    );
  }

  const method = message.method;
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : undefined;
  const headerVersion = headers.get("mcp-protocol-version");

  let modern = false;
  if (method !== "initialize") {
    if (headerVersion) {
      if (!customerMcpSupportedVersions.includes(headerVersion)) {
        return rpcError(
          400,
          id,
          customerMcpRpcErrors.unsupportedVersion,
          "Unsupported protocol version",
          {
            supported: customerMcpSupportedVersions,
            requested: headerVersion,
          },
        );
      }
      modern = headerVersion === customerMcpModernVersion;
    } else if (meta?.[metaKey.version] !== undefined) {
      return rpcError(
        400,
        id,
        customerMcpRpcErrors.headerMismatch,
        "Send the MCP-Protocol-Version header",
      );
    }
  }

  if (modern) {
    if (
      typeof meta?.[metaKey.version] !== "string" ||
      !isObject(meta[metaKey.capabilities])
    ) {
      return rpcError(
        400,
        id,
        customerMcpRpcErrors.invalidParams,
        "params._meta needs the protocol version and client capabilities",
      );
    }
    if (meta[metaKey.version] !== headerVersion) {
      return rpcError(
        400,
        id,
        customerMcpRpcErrors.headerMismatch,
        "MCP-Protocol-Version doesn't match params._meta",
      );
    }
    if (headers.get("mcp-method") !== method) {
      return rpcError(
        400,
        id,
        customerMcpRpcErrors.headerMismatch,
        "Mcp-Method doesn't match the method",
      );
    }
    if (method === "tools/call" && headers.get("mcp-name") !== params.name) {
      return rpcError(
        400,
        id,
        customerMcpRpcErrors.headerMismatch,
        "Mcp-Name doesn't match the tool name",
      );
    }
  }

  const complete = modern ? { resultType: "complete" } : {};
  const ok = (result: Record<string, unknown>): CustomerMcpReply => ({
    status: 200,
    body: { jsonrpc: "2.0", id, result: { ...complete, ...result } },
  });

  switch (method) {
    case "initialize": {
      const requested = params.protocolVersion;
      const protocolVersion =
        typeof requested === "string" &&
        (customerMcpLegacyVersions as readonly string[]).includes(requested)
          ? requested
          : customerMcpLegacyVersions[0];
      return ok({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: customerMcpServerInfo,
        instructions: customerMcpInstructions,
      });
    }

    case "ping":
      return ok({});

    case "server/discover":
      return ok({
        supportedVersions: customerMcpSupportedVersions,
        capabilities: { tools: { listChanged: false } },
        ttlMs: 0,
        cacheScope: "private",
        instructions: customerMcpInstructions,
        _meta: { [metaKey.serverInfo]: customerMcpServerInfo },
      });

    case "tools/list": {
      const allowedTools = registry.all
        .filter((tool) => orgKeyHasScope(ctx.key.scopes, tool.requiredScope))
        .map(serializeTool);
      return ok(
        modern
          ? { tools: allowedTools, ttlMs: 0, cacheScope: "private" }
          : { tools: allowedTools },
      );
    }

    case "tools/call": {
      if (typeof params.name !== "string" || !params.name.trim()) {
        return rpcError(
          modern ? 400 : 200,
          id,
          customerMcpRpcErrors.invalidParams,
          "params.name is required",
        );
      }
      if (params.arguments !== undefined && !isObject(params.arguments)) {
        return rpcError(
          modern ? 400 : 200,
          id,
          customerMcpRpcErrors.invalidParams,
          "params.arguments must be an object",
        );
      }

      const tool = registry.get(params.name);
      if (!tool) {
        return ok(toolErrorResult("NOT_FOUND", `Unknown tool: ${params.name}`));
      }

      if (!orgKeyHasScope(ctx.key.scopes, tool.requiredScope)) {
        return ok(
          toolErrorResult(
            "INSUFFICIENT_SCOPE",
            `This API key lacks the required "${tool.requiredScope}" scope for tool "${tool.name}"`,
          ),
        );
      }

      const parsed = tool.inputSchema.safeParse(params.arguments ?? {});
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const path = (issue?.path ?? []).map((part) => String(part)).join(".");
        const prefix = path ? `${path}: ` : "";
        const message = issue?.message ?? "Invalid tool input";
        return ok(toolErrorResult("INVALID_INPUT", `${prefix}${message}`));
      }

      try {
        const result = await tool.handler(parsed.data, ctx);
        return ok(toolSuccessResult(result));
      } catch (error) {
        if (error instanceof HTTPException) {
          const cause = error.cause as { code?: string } | undefined;
          const code = errorCodeFromHttpStatus(error.status, cause?.code);
          return ok(toolErrorResult(code, error.message));
        }
        return ok(
          toolErrorResult(
            "INTERNAL_ERROR",
            "Tool execution failed unexpectedly",
          ),
        );
      }
    }

    default:
      return rpcError(
        modern ? 404 : 200,
        id,
        customerMcpRpcErrors.methodNotFound,
        "Method not found",
      );
  }
}
