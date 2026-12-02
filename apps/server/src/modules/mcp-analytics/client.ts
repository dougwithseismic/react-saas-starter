/*
 * Who is calling (PRD 113): the client as it names itself, the harness that
 * matches it, the protocol revision, any conversation id it sends, and a
 * caller key that is the user's id or a hash of their address, never the
 * address itself. Read from the MCP request where there is one, else from
 * the headers.
 */
import { createHmac } from "node:crypto";
import {
  cleanClientText,
  conversationKeyFor,
  detectHarness,
  productOf,
} from "@repo/contracts";
import type { Session } from "../../lib/context.js";

/** What one MCP request says about its client, read by mcp.ts. */
export type McpRequestInfo = {
  method: string;
  // The revision it spoke: the header, or what initialize asked for.
  protocolVersion: string | null;
  // `{ name, version }` from `_meta` (2026-07-28) or initialize's params.
  clientInfo: unknown;
  meta: Record<string, unknown> | null;
};

export type CallClient = {
  clientName: string | null;
  clientVersion: string | null;
  harness: string;
  protocolVersion: string | null;
  // The client's own id for the conversation, and where it came from.
  conversationId: string | null;
  conversationSource: "transport" | "client_metadata" | null;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Printable ASCII, at most 128 characters, as clients send them.
const conversationText = (value: unknown) =>
  typeof value === "string" && /^[\x20-\x7e]{1,128}$/.test(value)
    ? value
    : null;

export function clientOf(
  headers: Headers,
  request?: McpRequestInfo | null,
): CallClient {
  const info = isObject(request?.clientInfo) ? request.clientInfo : null;
  const named = cleanClientText(info?.name);
  const userAgent = headers.get("user-agent");
  const product = named ? null : productOf(userAgent);
  const signals = {
    clientName: named,
    userAgent,
    agentClient: headers.get("x-agent-client"),
  };
  const transport = conversationText(headers.get("mcp-session-id"));
  const metaKey = request?.meta ? conversationKeyFor(signals) : null;
  const fromMeta = metaKey ? conversationText(request?.meta?.[metaKey]) : null;
  return {
    clientName: named ?? product?.name ?? null,
    clientVersion: named
      ? cleanClientText(info?.version, 50)
      : (product?.version ?? null),
    harness: detectHarness(signals),
    protocolVersion: cleanClientText(request?.protocolVersion, 50),
    conversationId: transport ?? fromMeta,
    conversationSource: transport
      ? "transport"
      : fromMeta
        ? "client_metadata"
        : null,
  };
}

/** u:<user id> for a signed-in caller; n:<keyed hash of the address> else. */
export function callerKeyOf(
  session: Session | null,
  ip: string,
  secret: string,
) {
  if (session) return `u:${session.user.id}`;
  const hash = createHmac("sha256", secret)
    .update(`mcp-caller:${ip}`)
    .digest("hex")
    .slice(0, 24);
  return `n:${hash}`;
}
