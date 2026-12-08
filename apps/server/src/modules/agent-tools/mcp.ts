/*
 * A stateless MCP server over Streamable HTTP, answering with JSON (no SSE,
 * no sessions). It speaks both the current revision (2026-07-28: no
 * initialize, a protocol version on every request, server/discover) and the
 * initialize handshake of 2025-11-25 and earlier, which most clients still
 * use. Framing lives here, apart from the routes, so it can be unit-tested.
 */
import type { AgentToolDescriptor } from "@repo/contracts";
import type { CallOutcome } from "./service.js";
import { imagesOf } from "./tool-images.js";

export const modernVersion = "2026-07-28";
export const legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26"];
export const supportedVersions = [modernVersion, ...legacyVersions];
const metaKey = {
  version: "io.modelcontextprotocol/protocolVersion",
  capabilities: "io.modelcontextprotocol/clientCapabilities",
  serverInfo: "io.modelcontextprotocol/serverInfo",
  clientInfo: "io.modelcontextprotocol/clientInfo",
} as const;
export const serverInfo = {
  name: "react-saas-starter",
  title: "WithSeismic Starter",
  version: "1.0.0",
};
const instructions =
  "Tools for this app, scoped to the signed-in session: public tools for anyone, account tools for signed-in users and admin tools for admins.";

export const rpcErrors = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
  // Ours, in JSON-RPC's range for servers: over the rate limit.
  rateLimited: -32029,
} as const;

type Id = string | number | null;
/** What one MCP request says about its client, for MCP analytics (PRD 113). */
export type McpRequestInfo = {
  method: string;
  // The revision it spoke: the header, or what initialize asked for.
  protocolVersion: string | null;
  // `{ name, version }` from `_meta` (2026-07-28) or initialize's params.
  clientInfo: unknown;
  meta: Record<string, unknown> | null;
};
export type McpReply = {
  status: 200 | 202 | 400 | 404 | 429;
  body: Record<string, unknown> | null;
  // Seconds, when over the rate limit.
  retryAfter?: number;
};
export type McpHandlers = {
  list(): Promise<AgentToolDescriptor[]>;
  call(
    name: string,
    input: unknown,
    request: McpRequestInfo,
  ): Promise<CallOutcome>;
  // Told about each initialize, server/discover and tools/list, for MCP
  // analytics (PRD 113) to count. Returns at once.
  listed?(request: McpRequestInfo): void;
  // Counts a handshake (or a signed-out listing) against the caller's
  // tool-call limit: seconds to wait when over it, else null.
  throttle?(): number | null;
  // Lets clients cache a signed-out listing across callers.
  signedIn: boolean;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function error(
  status: McpReply["status"],
  id: Id,
  code: number,
  message: string,
  data?: unknown,
): McpReply {
  return {
    status,
    body: {
      jsonrpc: "2.0",
      id,
      error: { code, message, ...(data === undefined ? {} : { data }) },
    },
  };
}

function tool(descriptor: AgentToolDescriptor) {
  return {
    name: descriptor.name,
    title: descriptor.title,
    description: descriptor.description,
    inputSchema: descriptor.inputSchema,
    annotations: {
      title: descriptor.title,
      readOnlyHint: descriptor.annotations.readOnlyHint,
      destructiveHint: descriptor.annotations.destructiveHint,
      idempotentHint:
        descriptor.annotations.idempotentHint ??
        descriptor.annotations.readOnlyHint,
      // The tools only reach this app's own data.
      openWorldHint: descriptor.annotations.openWorldHint ?? false,
    },
  };
}

/** A tool's outcome as a CallToolResult: errors are results with isError. */
export function callResult(outcome: CallOutcome) {
  if (!outcome.ok)
    return {
      content: [{ type: "text", text: outcome.message }],
      structuredContent: {
        error: { code: outcome.code, message: outcome.message },
      },
      isError: true,
    };
  const structured = isObject(outcome.result)
    ? outcome.result
    : { result: outcome.result };
  return {
    content: [
      { type: "text", text: JSON.stringify(outcome.result) },
      // Screenshots and reference images (PRD 109), which JSON leaves out.
      ...imagesOf(outcome.result).map((image) => ({ type: "image", ...image })),
    ],
    structuredContent: structured,
    isError: false,
  };
}

/**
 * Answers one POSTed body. headers are the request's; the routes have
 * already checked the Origin.
 */
export async function handleMcp(
  raw: string,
  headers: Headers,
  handlers: McpHandlers,
): Promise<McpReply> {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return error(400, null, rpcErrors.parse, "Parse error");
  }
  if (Array.isArray(message))
    return error(
      400,
      null,
      rpcErrors.invalidRequest,
      "Send one JSON-RPC message per request",
    );
  if (!isObject(message) || message.jsonrpc !== "2.0")
    return error(400, null, rpcErrors.invalidRequest, "Invalid request");
  // A response from the client (to a request we never send): accept it.
  if (
    message.method === undefined &&
    "id" in message &&
    ("result" in message || "error" in message)
  )
    return { status: 202, body: null };
  if (typeof message.method !== "string")
    return error(400, null, rpcErrors.invalidRequest, "Invalid request");
  // Notifications (no id) get 202 with no body.
  if (!("id" in message)) return { status: 202, body: null };
  const id = message.id;
  if (typeof id !== "string" && typeof id !== "number")
    return error(400, null, rpcErrors.invalidRequest, "Invalid request id");
  const method = message.method;
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : undefined;
  const headerVersion = headers.get("mcp-protocol-version");

  // Which revision this request speaks.
  let modern = false;
  if (method !== "initialize") {
    if (headerVersion) {
      if (!supportedVersions.includes(headerVersion))
        return error(
          400,
          id,
          rpcErrors.unsupportedVersion,
          "Unsupported protocol version",
          { supported: supportedVersions, requested: headerVersion },
        );
      modern = headerVersion === modernVersion;
    } else if (meta?.[metaKey.version] !== undefined)
      return error(
        400,
        id,
        rpcErrors.headerMismatch,
        "Send the MCP-Protocol-Version header",
      );
  }
  if (modern) {
    if (
      typeof meta?.[metaKey.version] !== "string" ||
      !isObject(meta[metaKey.capabilities])
    )
      return error(
        400,
        id,
        rpcErrors.invalidParams,
        "params._meta needs the protocol version and client capabilities",
      );
    if (meta[metaKey.version] !== headerVersion)
      return error(
        400,
        id,
        rpcErrors.headerMismatch,
        "MCP-Protocol-Version doesn't match params._meta",
      );
    if (headers.get("mcp-method") !== method)
      return error(
        400,
        id,
        rpcErrors.headerMismatch,
        "Mcp-Method doesn't match the method",
      );
    if (method === "tools/call" && headers.get("mcp-name") !== params.name)
      return error(
        400,
        id,
        rpcErrors.headerMismatch,
        "Mcp-Name doesn't match the tool name",
      );
  }
  // What the request says about its client (PRD 113): initialize carries
  // it in params, the current revision in _meta.
  const request: McpRequestInfo = {
    method,
    protocolVersion:
      method === "initialize"
        ? typeof params.protocolVersion === "string"
          ? params.protocolVersion
          : null
        : headerVersion,
    clientInfo:
      method === "initialize" ? params.clientInfo : meta?.[metaKey.clientInfo],
    meta: meta ?? null,
  };
  const complete = modern ? { resultType: "complete" } : {};
  const ok = (result: Record<string, unknown>): McpReply => ({
    status: 200,
    body: { jsonrpc: "2.0", id, result: { ...complete, ...result } },
  });

  // Handshakes share the caller's tool-call limit, and so does a signed-out
  // caller's tools/list, so one address can't flood the server with them.
  // They're counted in memory and reach PostHog as those counts (MCP
  // analytics' listings.ts), never one event each.
  if (
    method === "initialize" ||
    method === "server/discover" ||
    (method === "tools/list" && !handlers.signedIn)
  ) {
    const wait = handlers.throttle?.() ?? null;
    if (wait !== null)
      return {
        ...error(
          429,
          id,
          rpcErrors.rateLimited,
          "Too many requests; try again shortly",
          { retryAfter: wait },
        ),
        retryAfter: wait,
      };
  }

  switch (method) {
    case "initialize": {
      handlers.listed?.(request);
      const requested = params.protocolVersion;
      return ok({
        protocolVersion:
          typeof requested === "string" && legacyVersions.includes(requested)
            ? requested
            : legacyVersions[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo,
        instructions,
      });
    }
    case "ping":
      return ok({});
    case "server/discover":
      handlers.listed?.(request);
      return ok({
        supportedVersions,
        capabilities: { tools: { listChanged: false } },
        ttlMs: 0,
        cacheScope: "private",
        instructions,
        _meta: { [metaKey.serverInfo]: serverInfo },
      });
    case "tools/list": {
      const tools = (await handlers.list()).map(tool);
      handlers.listed?.(request);
      return ok(
        modern
          ? {
              tools,
              // Admins can change the set at any time.
              ttlMs: 0,
              cacheScope: handlers.signedIn ? "private" : "public",
            }
          : { tools },
      );
    }
    case "tools/call": {
      if (typeof params.name !== "string")
        return error(
          modern ? 400 : 200,
          id,
          rpcErrors.invalidParams,
          "params.name is required",
        );
      if (params.arguments !== undefined && !isObject(params.arguments))
        return error(
          modern ? 400 : 200,
          id,
          rpcErrors.invalidParams,
          "params.arguments must be an object",
        );
      const outcome = await handlers.call(
        params.name,
        params.arguments ?? {},
        request,
      );
      if (!outcome.ok && outcome.missing)
        return error(
          200,
          id,
          rpcErrors.invalidParams,
          `Unknown tool: ${params.name}`,
        );
      return ok(callResult(outcome));
    }
    default:
      // The current revision answers 404; older clients expect a 200 body.
      return error(
        modern ? 404 : 200,
        id,
        rpcErrors.methodNotFound,
        "Method not found",
      );
  }
}
