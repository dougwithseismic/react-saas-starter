/*
 * MCP analytics as a read-only account reads it (PRD 114). Anyone can call
 * the MCP server, so what a call carries is a real caller's: a signed-in
 * caller is shown by their initials and masked email, and what they sent
 * (kept arguments and responses, and error messages, which can repeat
 * their input) reads "Hidden in the demo". A harness this app names reads
 * whole; a client's own name ("Other (…)") is the caller's text, so it
 * reads as its initials, and a version only when it looks like one.
 * Counts, timings, error types, tool names and argument key names stay
 * (names are kept only when they look like names). The demo seed's calls
 * and sessions (`sample_` ids and keys) read whole.
 */
import {
  adminHarness,
  harnessRules,
  isSampleData,
  type McpCall,
  type McpSession,
  type McpSessionDetail,
  type McpSessionList,
  type McpToolDetail,
  type McpUsage,
  type McpUsageQuery,
  mcpOtherName,
  unknownHarness,
  webMcpHarness,
} from "@repo/contracts";
import {
  hiddenInDemo,
  initials,
  type Privacy,
} from "../../lib/demo-privacy.js";

// The harness names this app gives; any other is a client's own.
const named = new Set([
  ...harnessRules.map((rule) => rule.harness),
  webMcpHarness,
  adminHarness,
  unknownHarness,
  mcpOtherName,
]);
const other = /^Other \((.*)\)$/s;
const version = /^v?\d[0-9A-Za-z.+_-]{0,31}$/;

function harnessShown(harness: string): string {
  if (named.has(harness)) return harness;
  const own = other.exec(harness)?.[1];
  return own === undefined
    ? initials(harness) || hiddenInDemo
    : `Other (${initials(own) || "…"})`;
}
/**
 * A call's harness for Admin → Agents' call log too: a client's own name
 * as its initials, except on the demo seed's calls.
 */
export function mcpHarnessShown(
  harness: string | null,
  privacy: Privacy,
  callId?: string,
): string | null {
  if (!privacy.masks || harness === null || isSampleData(callId))
    return harness;
  return harnessShown(harness);
}
const versionShown = (value: string | null) =>
  value === null || version.test(value) ? value : hiddenInDemo;
const hidden = (value: string | null) => (value === null ? null : hiddenInDemo);

/**
 * The query a viewer may ask: filtering by a client's own name would
 * confirm a caller exists, so one that isn't this app's matches nothing.
 */
export function mcpQueryFor<Q extends Pick<McpUsageQuery, "harness">>(
  query: Q,
  privacy: Privacy,
): Q {
  if (!privacy.masks || !query.harness || named.has(query.harness))
    return query;
  return { ...query, harness: "(hidden in the demo)" };
}

export function mcpUsageShown(usage: McpUsage, privacy: Privacy): McpUsage {
  if (!privacy.masks) return usage;
  return {
    ...usage,
    harness: usage.harness && harnessShown(usage.harness),
    tools: usage.tools.map((tool) => ({
      ...tool,
      topHarness: tool.topHarness && harnessShown(tool.topHarness),
      lastError: tool.lastError && {
        ...tool.lastError,
        message: hidden(tool.lastError.message),
      },
    })),
    clients: usage.clients.map((client) => ({
      ...client,
      harness: harnessShown(client.harness),
      clientVersion: versionShown(client.clientVersion),
    })),
    harnesses: usage.harnesses.map(harnessShown),
  };
}

function callShown(call: McpCall, privacy: Privacy): McpCall {
  if (!privacy.masks || isSampleData(call.id) || isSampleData(call.sessionKey))
    return call;
  return {
    ...call,
    errorMessage: hidden(call.errorMessage),
    harness: call.harness && harnessShown(call.harness),
    clientVersion: versionShown(call.clientVersion),
    arguments: hidden(call.arguments),
    response: hidden(call.response),
  };
}

export function mcpToolShown(
  detail: McpToolDetail,
  privacy: Privacy,
): McpToolDetail {
  if (!privacy.masks) return detail;
  return {
    ...detail,
    errors: detail.errors.map((error) => ({
      ...error,
      lastMessage: hidden(error.lastMessage),
    })),
    slowest: detail.slowest.map((call) => callShown(call, privacy)),
    harnesses: detail.harnesses.map((each) => ({
      ...each,
      harness: harnessShown(each.harness),
    })),
    samples: detail.samples.map((call) => callShown(call, privacy)),
  };
}

function sessionShown(session: McpSession, privacy: Privacy): McpSession {
  if (
    !privacy.masks ||
    isSampleData(session.key) ||
    privacy.shows(session.user?.id)
  )
    return session;
  return {
    ...session,
    harness: session.harness && harnessShown(session.harness),
    clientVersion: versionShown(session.clientVersion),
    user: privacy.person(session.user),
  };
}

export function mcpSessionsShown(
  list: McpSessionList,
  privacy: Privacy,
): McpSessionList {
  if (!privacy.masks) return list;
  return {
    ...list,
    sessions: list.sessions.map((session) => sessionShown(session, privacy)),
  };
}

export function mcpSessionShown(
  detail: McpSessionDetail,
  privacy: Privacy,
): McpSessionDetail {
  if (!privacy.masks) return detail;
  return {
    session: sessionShown(detail.session, privacy),
    calls: detail.calls.map((call) => callShown(call, privacy)),
  };
}
