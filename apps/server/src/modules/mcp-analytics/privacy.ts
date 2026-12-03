/*
 * MCP analytics as a read-only account reads it (PRD 114). Anyone can call
 * the MCP server, so what a call carries is a real caller's: a signed-in
 * caller is shown by their initials and masked email, and what they sent
 * (kept arguments and responses, and error messages, which can repeat
 * their input) reads "Hidden in the demo". A harness this app names reads
 * whole; a client's own name ("Other (…)") is the caller's text, so it
 * reads as its initials, and a version only when it looks like one.
 * A tool name reads whole only when the server registers that tool, and an
 * argument key only when it's in that tool's input; any other is a name a
 * caller made up ("Unknown tool", "Other keys (n)"). Counts, timings and
 * error types stay. The demo seed's calls and sessions (`sample_` ids and
 * keys) read whole.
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
  type McpToolUsage,
  type McpUsage,
  mcpInvalidName,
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

// ---------------------------------------------------------------- Tools

/** A registered tool's input keys, or undefined for a name no tool has. */
export type ToolKeys = (name: string) => ReadonlySet<string> | undefined;
const registered = new WeakMap<object, ToolKeys>();
/** The agent tools tell their MCP analytics which tools exist. */
export function registerToolKeys(analytics: object, keys: ToolKeys) {
  registered.set(analytics, keys);
}
/** Which tools exist, asked when needed; without the agent tools, none. */
export const toolKeysOf =
  (analytics: object): ToolKeys =>
  (name) =>
    registered.get(analytics)?.(name);

/** What a read-only account reads for a tool name no tool has. */
export const unknownTool = "Unknown tool";
/** What it reads for the argument keys a tool doesn't take. */
export const otherKeys = (count: number) => `Other keys (${count})`;
// The names this app gives a call: a name that didn't look like one, and
// those past the day's cap.
const ours = (name: string) => name === mcpInvalidName || name === mcpOtherName;
const toolShown = (name: string, tools: ToolKeys) =>
  ours(name) || tools(name) ? name : unknownTool;
/** A tool's argument keys: those it takes, then how many others. */
function keysShown(tool: string, keys: string[], tools: ToolKeys) {
  const takes = tools(tool);
  const kept = keys.filter((key) => ours(key) || takes?.has(key));
  return kept.length === keys.length
    ? keys
    : [...kept, otherKeys(keys.length - kept.length)];
}
/** The tools no tool has, as one row: their calls added up. */
function unknownToolsShown(rows: McpToolUsage[]): McpToolUsage | null {
  if (!rows.length) return null;
  const calls = rows.reduce((sum, row) => sum + row.calls, 0);
  const errors = rows.reduce((sum, row) => sum + row.errors, 0);
  const slowest = (pick: (row: McpToolUsage) => number | null) =>
    rows.reduce<number | null>((most, row) => {
      const value = pick(row);
      return value === null ? most : Math.max(most ?? value, value);
    }, null);
  const busiest = rows.reduce((most, row) =>
    row.calls > most.calls ? row : most,
  );
  const latest = rows
    .flatMap((row) => (row.lastError ? [row.lastError] : []))
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  return {
    tool: unknownTool,
    known: false,
    calls,
    errors,
    errorRate: calls ? errors / calls : 0,
    // Percentiles don't add up: the slowest of theirs.
    p50Ms: slowest((row) => row.p50Ms),
    p95Ms: slowest((row) => row.p95Ms),
    topHarness: busiest.topHarness,
    lastError: latest ?? null,
    series: busiest.series.map((_, index) =>
      rows.reduce((sum, row) => sum + (row.series[index] ?? 0), 0),
    ),
  };
}

const versionShown = (value: string | null) =>
  value === null || version.test(value) ? value : hiddenInDemo;
const hidden = (value: string | null) => (value === null ? null : hiddenInDemo);

// Matches nothing: what a filter on a caller's own name becomes.
const nothing = "(hidden in the demo)";

/**
 * The query a viewer may ask: filtering by a client's own name, or a tool
 * name no tool has, would confirm a caller exists, so it matches nothing.
 */
export function mcpQueryFor<Q extends { harness?: string; tool?: string }>(
  query: Q,
  privacy: Privacy,
  tools: ToolKeys,
): Q {
  if (!privacy.masks) return query;
  return {
    ...query,
    ...(query.harness && !named.has(query.harness) ? { harness: nothing } : {}),
    ...(query.tool && toolShown(query.tool, tools) !== query.tool
      ? { tool: nothing }
      : {}),
  };
}

/** The tool a viewer may open: one no tool has opens empty. */
export function mcpToolFor(name: string, privacy: Privacy, tools: ToolKeys) {
  return !privacy.masks || toolShown(name, tools) === name ? name : nothing;
}

/** A call log's tool name (Admin → Agents' too), except on the seed's calls. */
export function mcpToolNameShown(
  name: string,
  privacy: Privacy,
  tools: ToolKeys,
  callId?: string,
) {
  return !privacy.masks || isSampleData(callId) ? name : toolShown(name, tools);
}

export function mcpUsageShown(
  usage: McpUsage,
  privacy: Privacy,
  tools: ToolKeys,
): McpUsage {
  if (!privacy.masks) return usage;
  const rows = usage.tools.map((tool) => ({
    ...tool,
    topHarness: tool.topHarness && harnessShown(tool.topHarness),
    lastError: tool.lastError && {
      ...tool.lastError,
      message: hidden(tool.lastError.message),
    },
  }));
  const unknown = unknownToolsShown(
    rows.filter((row) => toolShown(row.tool, tools) !== row.tool),
  );
  return {
    ...usage,
    harness: usage.harness && harnessShown(usage.harness),
    tools: [
      ...rows.filter((row) => toolShown(row.tool, tools) === row.tool),
      ...(unknown ? [unknown] : []),
    ],
    clients: usage.clients.map((client) => ({
      ...client,
      harness: harnessShown(client.harness),
      clientVersion: versionShown(client.clientVersion),
      failingTool: client.failingTool && {
        ...client.failingTool,
        tool: toolShown(client.failingTool.tool, tools),
      },
    })),
    harnesses: usage.harnesses.map(harnessShown),
  };
}

function callShown(call: McpCall, privacy: Privacy, tools: ToolKeys): McpCall {
  if (!privacy.masks || isSampleData(call.id) || isSampleData(call.sessionKey))
    return call;
  return {
    ...call,
    tool: toolShown(call.tool, tools),
    argKeys: keysShown(call.tool, call.argKeys, tools),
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
  tools: ToolKeys,
): McpToolDetail {
  if (!privacy.masks) return detail;
  const takes = tools(detail.tool);
  const kept = detail.parameters.filter(
    (each) => ours(each.key) || takes?.has(each.key),
  );
  const others = detail.parameters.filter((each) => !kept.includes(each));
  return {
    ...detail,
    tool: toolShown(detail.tool, tools),
    errors: detail.errors.map((error) => ({
      ...error,
      lastMessage: hidden(error.lastMessage),
    })),
    slowest: detail.slowest.map((call) => callShown(call, privacy, tools)),
    harnesses: detail.harnesses.map((each) => ({
      ...each,
      harness: harnessShown(each.harness),
    })),
    // A call can send several: at most every call.
    parameters: others.length
      ? [
          ...kept,
          {
            key: otherKeys(others.length),
            calls: Math.min(
              detail.calls,
              others.reduce((sum, each) => sum + each.calls, 0),
            ),
          },
        ]
      : kept,
    samples: detail.samples.map((call) => callShown(call, privacy, tools)),
  };
}

function sessionShown(
  session: McpSession,
  privacy: Privacy,
  tools: ToolKeys,
): McpSession {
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
    tools: [...new Set(session.tools.map((tool) => toolShown(tool, tools)))],
  };
}

export function mcpSessionsShown(
  list: McpSessionList,
  privacy: Privacy,
  tools: ToolKeys,
): McpSessionList {
  if (!privacy.masks) return list;
  return {
    ...list,
    sessions: list.sessions.map((session) =>
      sessionShown(session, privacy, tools),
    ),
  };
}

export function mcpSessionShown(
  detail: McpSessionDetail,
  privacy: Privacy,
  tools: ToolKeys,
): McpSessionDetail {
  if (!privacy.masks) return detail;
  return {
    session: sessionShown(detail.session, privacy, tools),
    calls: detail.calls.map((call) => callShown(call, privacy, tools)),
  };
}
