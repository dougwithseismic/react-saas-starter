/*
 * Who is calling (PRD 113): the client as it names itself, the harness that
 * matches it, the protocol revision, any conversation id it sends, and a
 * caller key that is the user's id or a hash of their address, never the
 * address itself. Read from the MCP request where there is one, else from
 * the headers. It's the caller's text, so it's cleaned and has contact
 * details and secrets taken out here, once, before anything stores or
 * sends it.
 */
import { createHmac } from "node:crypto";
import {
  cleanClientText,
  conversationKeyFor,
  detectHarness,
  mcpAnalyticsLimits,
  productOf,
} from "@repo/contracts";
import type { Session } from "../../lib/context.js";
import type { McpRequestInfo } from "../agent-tools/mcp.js";
import { redactText } from "./redact.js";

export type CallClient = {
  clientName: string | null;
  clientVersion: string | null;
  harness: string;
  protocolVersion: string | null;
  // The client's own id for the conversation, and where it came from.
  conversationId: string | null;
  conversationSource: "transport" | "client_metadata" | null;
  // The headers, scrubbed: bots often put a contact address in theirs.
  userAgent: string | null;
  vendorClient: string | null;
};

/** Caller text cleaned, then redacted. */
const scrubbed = (value: unknown, max: number) => {
  const text = cleanClientText(value, max);
  return text ? redactText(text, max) : null;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Printable ASCII, at most 128 characters, as clients send them.
const conversationText = (value: unknown) =>
  typeof value === "string" && /^[\x20-\x7e]{1,128}$/.test(value)
    ? value
    : null;

/**
 * `own` is which of the site's own clients made a REST call (admin or
 * webmcp, from X-Agent-Client); MCP calls never have one. Names are 64
 * characters at most and redacted; versions 50, and only cleaned, since
 * they're read as sent (redaction would take 131.0.0.0 for an address).
 */
export function clientOf(
  headers: Headers,
  request?: McpRequestInfo | null,
  own?: string | null,
): CallClient {
  const info = isObject(request?.clientInfo) ? request.clientInfo : null;
  const { clientNameMax, clientVersionMax } = mcpAnalyticsLimits;
  const named = scrubbed(info?.name, clientNameMax);
  const sentAgent = headers.get("user-agent");
  const userAgent = scrubbed(sentAgent, 500);
  const product = named ? null : productOf(sentAgent);
  const signals = {
    clientName: named,
    userAgent,
    agentClient: own,
  };
  const transport = conversationText(headers.get("mcp-session-id"));
  const metaKey = request?.meta ? conversationKeyFor(signals) : null;
  const fromMeta = metaKey ? conversationText(request?.meta?.[metaKey]) : null;
  return {
    clientName: named ?? scrubbed(product?.name, clientNameMax),
    clientVersion: named
      ? cleanClientText(info?.version, clientVersionMax)
      : (product?.version ?? null),
    harness: detectHarness(signals),
    protocolVersion: cleanClientText(
      request?.protocolVersion,
      clientVersionMax,
    ),
    conversationId: transport ?? fromMeta,
    conversationSource: transport
      ? "transport"
      : fromMeta
        ? "client_metadata"
        : null,
    userAgent,
    vendorClient: scrubbed(headers.get("x-anthropic-client"), 200),
  };
}

/** The caller key of a signed-in user. */
export const userCallerKey = (userId: string) => `u:${userId}`;

/** u:<user id> for a signed-in caller; n:<keyed hash of the address> else. */
export function callerKeyOf(
  session: Session | null,
  ip: string,
  secret: string,
) {
  if (session) return userCallerKey(session.user.id);
  const hash = createHmac("sha256", secret)
    .update(`mcp-caller:${ip}`)
    .digest("hex")
    .slice(0, 24);
  return `n:${hash}`;
}
