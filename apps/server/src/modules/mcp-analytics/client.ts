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
  mcpInvalidName,
  mcpOtherName,
  productOf,
} from "@repo/contracts";
import { addressBlock } from "../../lib/client-ip.js";
import type { Session } from "../../lib/context.js";
import type { McpRequestInfo } from "../agent-tools/mcp.js";
import { margin, redactText, redactVersion } from "./redact.js";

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

// Caller text is cleaned well past its limit and redaction cuts it, so an
// email or key that straddles the limit goes whole rather than leaving its
// head.
/** Caller text cleaned, redacted, then cut to `max`. */
export const scrubbed = (value: unknown, max: number) => {
  const text = cleanClientText(value, 2 * (max + margin));
  return text ? redactText(text, max) : null;
};
/** A version cleaned, with keys, emails and phone numbers out (not addresses). */
const versionText = (value: unknown) => {
  const max = mcpAnalyticsLimits.clientVersionMax;
  const text = cleanClientText(value, 2 * (max + margin));
  return text ? redactVersion(text, max) : null;
};
// "(other)" is the rollups' name for the clients past a day's 100, so a
// client can't call itself that.
const ownName = (text: string | null) =>
  text === mcpOtherName ? mcpInvalidName : text;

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
 * characters at most and redacted; versions 50, with keys, emails and phone
 * numbers taken out but not addresses, since 131.0.0.0 is a version. Both
 * are redacted before they're cut.
 */
export function clientOf(
  headers: Headers,
  request?: McpRequestInfo | null,
  own?: string | null,
): CallClient {
  const info = isObject(request?.clientInfo) ? request.clientInfo : null;
  const { clientNameMax, clientVersionMax } = mcpAnalyticsLimits;
  const named = ownName(scrubbed(info?.name, clientNameMax));
  const sentAgent = headers.get("user-agent");
  const userAgent = scrubbed(sentAgent, 500);
  // Uncut, so it's redacted before it's cut.
  const product = named
    ? null
    : productOf(sentAgent, {
        name: 2 * (clientNameMax + margin),
        version: 2 * (clientVersionMax + margin),
      });
  const productName = ownName(scrubbed(product?.name, clientNameMax));
  const signals = {
    clientName: named,
    userAgent,
    productName,
    agentClient: own,
  };
  const transport = conversationText(headers.get("mcp-session-id"));
  const metaKey = request?.meta ? conversationKeyFor(signals) : null;
  const fromMeta = metaKey ? conversationText(request?.meta?.[metaKey]) : null;
  return {
    clientName: named ?? productName,
    clientVersion: ownName(
      versionText(named ? info?.version : product?.version),
    ),
    harness: detectHarness(signals),
    protocolVersion: versionText(request?.protocolVersion),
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

/**
 * u:<user id> for a signed-in caller; n:<keyed hash of the address> else,
 * with an IPv6 address by its /64, so stepping through one doesn't make a
 * new caller each time.
 */
export function callerKeyOf(
  session: Session | null,
  ip: string,
  secret: string,
) {
  if (session) return userCallerKey(session.user.id);
  const hash = createHmac("sha256", secret)
    .update(`mcp-caller:${addressBlock(ip)}`)
    .digest("hex")
    .slice(0, 24);
  return `n:${hash}`;
}
