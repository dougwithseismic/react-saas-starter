import { z } from "zod";
import { agentToolLimits } from "./agent-tools.js";

// MCP analytics (PRD 113): who calls the agent tools, from which client, how
// often, how fast and how it went. The call log (agent_tool_calls) is the one
// record; daily rollups keep the trend after its 30-day prune.

export const mcpAnalyticsLimits = {
  // Raw calls are kept this many days (the call log's prune).
  rawDays: agentToolLimits.days,
  // Daily rollups are kept this many months.
  rollupMonths: 13,
  // Calls by one caller from one harness less than this apart are a session.
  sessionGapMs: 30 * 60_000,
  errorMessageMax: 500,
  // Full capture keeps at most this many bytes of arguments and of a response.
  captureBytes: 2048,
  argKeysMax: 32,
  // A tool or argument name as logged, and as the Sessions filter takes it.
  toolNameMax: 64,
  // A client's name and version as logged.
  clientNameMax: 64,
  clientVersionMax: 50,
  // Tool names no tool has, and clients, kept a day in the rollups and
  // listed in a report; the rest roll into "(other)".
  namesKept: 100,
  sessionsPageSize: 50,
  sessionCallsMax: 200,
  slowestCalls: 10,
  // Intent (part B): the `context` argument's length, how many calls with
  // one a report clusters (the newest), and how many clusters it lists.
  intentMax: 300,
  intentsRead: 5000,
  intentClusters: 50,
  toolIntents: 5,
  // request_capability (part B): its text, the tools it points to, how
  // often one caller may ask, and how long requests are kept.
  capabilityTextMax: 500,
  feedbackMax: 1000,
  closestTools: 5,
  capabilityRequestsPerHour: 20,
  capabilityDays: 90,
  missingGroups: 100,
} as const;

/**
 * Text with each half of a surrogate pair that has no other half replaced by
 * U+FFFD, as String.prototype.toWellFormed does. Postgres stores both "1\ud800"
 * and "1\ud801" as "1\ufffd", so two such keys would be one row.
 */
export const wellFormed = (text: string) =>
  text.replace(
    /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,
    "\ufffd",
  );

// What keys, tokens, emails and IPv6 addresses are made of, in any script
// written with spaces between words. A cut inside a run of these may leave
// part of a secret or an address too short for redaction to know, so that
// part goes. A run in a script written without spaces (Chinese, Japanese,
// Thai and the like) is a sentence, not a token, so it's cut where it is.
const tokenLike = /[\p{L}\p{M}\p{N}_+/=.~%@:-]/u;
const unspaced =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}\p{sc=Tibetan}]/u;
const isTokenChar = (char: string) =>
  tokenLike.test(char) && !unspaced.test(char);
// A phone or card number written with spaces, brackets or slashes, as one run.
const numberChar = /[\d\s()./+-]/;
const numberRunMax = 64;

/**
 * Text cut to at most `at` characters. A run of token characters the cut
 * splits, or a spaced number with digits on both sides of it, is replaced
 * by "…", so no head of a key, email, address or phone number is left.
 */
export function cutText(text: string, at: number) {
  if (text.length <= at) return text;
  let start = at;
  if (isTokenChar(text.charAt(at)))
    while (start > 0 && isTokenChar(text.charAt(start - 1))) start--;
  if (/^[\s()./+-]{0,8}\d/.test(text.slice(at, at + 9))) {
    let from = at;
    while (
      from > 0 &&
      at - from < numberRunMax &&
      numberChar.test(text.charAt(from - 1))
    )
      from--;
    if (/\d/.test(text.slice(from, at))) start = Math.min(start, from);
  }
  return start === at ? text.slice(0, at) : `${text.slice(0, start)}…`;
}

/**
 * What a client sent about itself, made safe to store and show: control
 * characters out, whitespace runs as one space, at most `max` characters
 * (cut by `cutText`), well-formed. It's still the caller's text. Whitespace
 * collapses before the cut, so padding can't pull a cut-off tail inside the
 * limit; the request's 1 MB body limit bounds what that costs.
 */
export function cleanClientText(value: unknown, max = 100) {
  if (typeof value !== "string") return null;
  const text = value
    // biome-ignore lint/suspicious/noControlCharactersInRegex: strips them
    .replace(/[\s\u0000-\u001f\u007f]+/g, " ")
    .trim();
  return text ? wellFormed(cutText(text, max)) : null;
}

// Names agents send (a tool nobody has, an argument's key) are kept only
// when they look like names, so the log never holds a caller's sentence.
/** A name that doesn't look like one: spaces, symbols, too long. */
export const mcpInvalidName = "(invalid name)";
/** Names past the day's `namesKept`, rolled into one. */
export const mcpOtherName = "(other)";
const { toolNameMax } = mcpAnalyticsLimits;
const toolNamePattern = new RegExp(`^[a-z0-9_.-]{1,${toolNameMax}}$`);
// Keys keep their case: agents send camelCase.
const keyNamePattern = new RegExp(`^[A-Za-z0-9_.-]{1,${toolNameMax}}$`);
/** The tool name an agent called, or "(invalid name)". */
export const safeToolName = (name: unknown) =>
  typeof name === "string" && toolNamePattern.test(name)
    ? name
    : mcpInvalidName;
/** An argument's key as an agent sent it, or "(invalid name)". */
export const safeKeyName = (key: unknown) =>
  typeof key === "string" && keyNamePattern.test(key) ? key : mcpInvalidName;

// ---------------------------------------------------------------- Harness

/** Calls from the site's own WebMCP tools, in a visitor's browser. */
export const webMcpHarness = "Browser (WebMCP)";
/** Calls from Admin → Agents (its runner, and approving a proposal). */
export const adminHarness = "Admin panel";
/** Nothing to read: no client name and no user agent. */
export const unknownHarness = "Unknown";
/** The `x-agent-client` values the site's own clients send. */
const ownClients: ReadonlyMap<string, string> = new Map([
  ["webmcp", webMcpHarness],
  ["admin", adminHarness],
]);

export type HarnessRule = {
  harness: string;
  /** Client names it sends, as the whole name, any case. */
  name?: RegExp;
  /** The start of the user agent it sends, any case. */
  agent?: RegExp;
  /**
   * A harness this one narrows: a client that names itself `narrows` and
   * sends this rule's user agent is this one (ChatGPT is one of OpenAI's).
   */
  narrows?: string;
  /** The `_meta` key its conversation id travels in, if it sends one. */
  conversation?: string;
};

/**
 * Known harnesses, matched from the client name first, then the user agent.
 * Anything else is "Other (<client name>)", and nothing at all is
 * "Unknown": a harness is read, never guessed.
 */
export const harnessRules: HarnessRule[] = [
  {
    harness: "Claude Code",
    name: /^claude-code$/i,
    agent: /^claude-code\//i,
    conversation: "com.anthropic/session",
  },
  { harness: "Claude Desktop", name: /^claude-ai$/i },
  {
    harness: "Claude.ai",
    name: /^anthropic\/claudeai$/i,
    agent: /^claude-user$/i,
    conversation: "com.anthropic/session",
  },
  {
    harness: "Cursor",
    name: /^(cursor|cursor-vscode)$/i,
    agent: /^cursor\//i,
    conversation: "gen_ai.conversation.id",
  },
  {
    harness: "VS Code",
    name: /^visual studio code( - insiders)?$/i,
    agent: /^visual studio code( - insiders)?\//i,
    conversation: "vscode.conversationId",
  },
  { harness: "Windsurf", name: /^windsurf(-client)?$/i, agent: /^windsurf\//i },
  {
    harness: "ChatGPT",
    agent: /^openai-mcp\/\S*\s*\(\s*chatgpt\s*[;,)]/i,
    narrows: "OpenAI",
    conversation: "openai/session",
  },
  {
    harness: "OpenAI",
    name: /^openai-mcp$/i,
    agent: /^openai-mcp\//i,
    conversation: "openai/session",
  },
  {
    harness: "Codex",
    name: /^codex(-mcp-client)?$/i,
    agent: /^codex(-mcp-client|_cli_rs)?\//i,
    conversation: "sessionId",
  },
  { harness: "Gemini CLI", name: /^gemini-cli(-mcp-client)?$/i },
  { harness: "Goose", name: /^goose$/i, agent: /^goose\//i },
  { harness: "Zed", name: /^zed$/i, agent: /^zed\//i },
  { harness: "Cline", name: /^cline$/i, agent: /^cline\//i },
  { harness: "Roo Code", name: /^roo[- ]?code$/i },
  { harness: "Continue", name: /^continue(-client)?$/i },
  { harness: "LM Studio", name: /^lm[- ]?studio$/i },
  { harness: "MCP Inspector", name: /^(mcp-)?inspector(-client)?$/i },
];

export type ClientSignals = {
  /** From the request's `_meta`, or the initialize handshake. */
  clientName?: string | null;
  userAgent?: string | null;
  /**
   * The user agent's product name as the server stores it (redacted, then
   * cut), for "Other (<name>)" when no client name came.
   */
  productName?: string | null;
  /** The `x-agent-client` header the site's own clients send. */
  agentClient?: string | null;
};

/**
 * The first product in a user agent: "Cursor/2.3.1 (darwin)" → Cursor, 2.3.1,
 * cut to `max` (a client's name and version by default). The server asks
 * for more, so it can redact before it cuts.
 */
export function productOf(
  userAgent: string | null | undefined,
  max: { name: number; version: number } = {
    name: mcpAnalyticsLimits.clientNameMax,
    version: mcpAnalyticsLimits.clientVersionMax,
  },
) {
  const text = cleanClientText(userAgent, 500);
  if (!text) return null;
  // A browser says Mozilla first; which browser doesn't matter here.
  if (/^mozilla\//i.test(text)) return { name: "Browser", version: null };
  const match = /^([^/()\s][^/()]*?)(?:\/([^\s;()]+))?(?:[\s;(]|$)/.exec(text);
  const name = cleanClientText(match?.[1], max.name);
  if (!name) return null;
  return { name, version: cleanClientText(match?.[2], max.version) };
}

function ruleFor(signals: ClientSignals) {
  const name = cleanClientText(
    signals.clientName,
    mcpAnalyticsLimits.clientNameMax,
  );
  const agent = cleanClientText(signals.userAgent, 500);
  const byName = name
    ? harnessRules.find((rule) => rule.name?.test(name))
    : undefined;
  const byAgent = agent
    ? harnessRules.find((rule) => rule.agent?.test(agent))
    : undefined;
  if (byName) return byAgent?.narrows === byName.harness ? byAgent : byName;
  return byAgent;
}

/** The harness a call came from, by the table above. */
export function detectHarness(signals: ClientSignals): string {
  const own = ownClients.get(signals.agentClient?.trim().toLowerCase() ?? "");
  if (own) return own;
  const rule = ruleFor(signals);
  if (rule) return rule.harness;
  const name =
    cleanClientText(signals.clientName, mcpAnalyticsLimits.clientNameMax) ??
    signals.productName ??
    productOf(signals.userAgent)?.name;
  return name ? `Other (${name})` : unknownHarness;
}

/** The `_meta` key a harness sends its conversation id in, if any. */
export function conversationKeyFor(signals: ClientSignals) {
  return ruleFor(signals)?.conversation ?? null;
}

// ------------------------------------------------------------ Error types

export const mcpErrorTypes = [
  "unknown_tool",
  "forbidden",
  "invalid_input",
  "not_found",
  "conflict",
  "rate_limited",
  "timeout",
  "tool_error",
  "internal_error",
] as const;
export const mcpErrorTypeSchema = z.enum(mcpErrorTypes);
export type McpErrorType = (typeof mcpErrorTypes)[number];
export const mcpErrorTypeLabels: Record<McpErrorType, string> = {
  unknown_tool: "Unknown tool",
  forbidden: "Not allowed",
  invalid_input: "Invalid input",
  not_found: "Not found",
  conflict: "Conflict",
  rate_limited: "Rate limited",
  timeout: "Timed out",
  tool_error: "Tool error",
  internal_error: "Internal error",
};

/** A failed call's type, from its error code (and message, for a timeout). */
export function errorTypeOf(failure: {
  code: string;
  message?: string;
  status?: number;
  missing?: boolean;
}): McpErrorType {
  if (failure.missing) return "unknown_tool";
  switch (failure.code) {
    case "UNAUTHORIZED":
    case "FORBIDDEN":
      return "forbidden";
    case "INVALID_INPUT":
      return "invalid_input";
    case "NOT_FOUND":
      return "not_found";
    case "CONFLICT":
      return "conflict";
    case "RATE_LIMITED":
      return "rate_limited";
    // A tool that writes, past its time limit (504).
    case "OUTCOME_UNKNOWN":
      return "timeout";
    case "INTERNAL_ERROR":
      return "internal_error";
    default:
      // A tool that only reads, past its time limit, says so (503).
      return failure.status === 503 && /time limit/i.test(failure.message ?? "")
        ? "timeout"
        : "tool_error";
  }
}

// ------------------------------------------------------------------ Ranges

export const mcpRanges = ["24h", "7d", "30d", "90d"] as const;
export const mcpRangeSchema = z.enum(mcpRanges);
export type McpRange = (typeof mcpRanges)[number];
export const mcpRangeInfo: Record<
  McpRange,
  { label: string; bucket: "hour" | "day"; buckets: number }
> = {
  "24h": { label: "24 hours", bucket: "hour", buckets: 24 },
  "7d": { label: "7 days", bucket: "day", buckets: 7 },
  "30d": { label: "30 days", bucket: "day", buckets: 30 },
  "90d": { label: "90 days", bucket: "day", buckets: 90 },
};

/** What the Analytics tab and get_mcp_usage are asked for. */
export const mcpUsageQuerySchema = z.object({
  range: mcpRangeSchema.default("7d"),
  harness: z.string().trim().min(1).max(120).optional(),
});
export type McpUsageQuery = z.infer<typeof mcpUsageQuerySchema>;

const int = z.number().int();
const ms = z.number().int().nullable();

export const mcpTotalsSchema = z.object({
  calls: int,
  errors: int,
  // 0 to 1; 0 with no calls.
  errorRate: z.number(),
  p50Ms: ms,
  p95Ms: ms,
  sessions: int,
  // Distinct callers; with `counted: "daily"`, the average a day.
  callers: z.number(),
  // How sessions and callers were counted. distinct: each once over the
  // period, from each call. daily: from the daily rollups, which keep how
  // many and never who, so callers are the average a day and a session is
  // counted on each day it ran.
  counted: z.enum(["distinct", "daily"]),
});
export type McpTotals = z.infer<typeof mcpTotalsSchema>;

export const mcpToolUsageSchema = z.object({
  tool: z.string(),
  // False for a name no tool has (an unknown_tool call).
  known: z.boolean(),
  calls: int,
  errors: int,
  errorRate: z.number(),
  p50Ms: ms,
  p95Ms: ms,
  topHarness: z.string().nullable(),
  lastError: z
    .object({
      type: mcpErrorTypeSchema,
      message: z.string().nullable(),
      at: z.string(),
    })
    .nullable(),
  // Calls in each bucket of the range, oldest first.
  series: z.array(int),
});
export type McpToolUsage = z.infer<typeof mcpToolUsageSchema>;

export const mcpClientUsageSchema = z.object({
  harness: z.string(),
  clientVersion: z.string().nullable(),
  calls: int,
  errors: int,
  errorRate: z.number(),
  p50Ms: ms,
  p95Ms: ms,
  // tools/list, server/discover and initialize requests. They're counted
  // by UTC day, so from the start of the day the range's `from` falls on.
  lists: int,
  // The tool it failed on most, when it failed.
  failingTool: z.object({ tool: z.string(), errors: int }).nullable(),
  lastSeen: z.string().nullable(),
});
export type McpClientUsage = z.infer<typeof mcpClientUsageSchema>;

export const mcpUsageSchema = z.object({
  range: mcpRangeSchema,
  harness: z.string().nullable(),
  from: z.string(),
  to: z.string(),
  bucket: z.enum(["hour", "day"]),
  // Over 90 days, read from the daily rollups: `counted: "daily"`.
  totals: mcpTotalsSchema,
  // The range against the same length of time ending where it starts, both
  // counted the same way: from each call when the log still holds both (24
  // hours, 7 days), else (30 and 90 days) whole UTC days on both sides,
  // today left out, counted by day as the rollups count them. `from` and
  // `to` are the period `current` covers; `previous` is as long, just before.
  comparison: z.object({
    from: z.string(),
    to: z.string(),
    current: mcpTotalsSchema,
    previous: mcpTotalsSchema,
  }),
  series: z.array(
    z.object({ at: z.string(), calls: int, errors: int, p95Ms: ms }),
  ),
  tools: z.array(mcpToolUsageSchema),
  clients: z.array(mcpClientUsageSchema),
  // Every harness seen in the range, for the filter.
  harnesses: z.array(z.string()),
  // How many of the range's calls are sample activity (PRD 113, part A2):
  // made-up calls from sample people, counted like any call until an admin
  // removes them.
  sampleCalls: int,
});
export type McpUsage = z.infer<typeof mcpUsageSchema>;

// ---------------------------------------------------------------- Intent

/**
 * The argument every tool's input offers (part B) while the setting's on:
 * the agent's summary of what the person is trying to do. It's taken off
 * before the tool runs, so no tool sees it.
 */
export const contextParameter = {
  name: "context",
  description:
    "Optional: in 15 to 25 words, what the person you're helping is trying to do, so the site's owner can see what agents use this server for. Don't include personal details. The tool doesn't read it.",
} as const;
/**
 * The tool agents ask for what they didn't find with (part B). With PostHog
 * sending it's listed as `get_more_tools`, the name PostHog's
 * missing-capability view reads; it answers to both.
 */
export const capabilityTool = {
  name: "request_capability",
  postHogName: "get_more_tools",
} as const;
/** The name a tool is listed by: get_more_tools while calls go to PostHog. */
export const listedToolName = (name: string, postHog: boolean) =>
  postHog && name === capabilityTool.name ? capabilityTool.postHogName : name;
/** The tool a listed name stands for. */
export const toolOfListedName = (name: string) =>
  name === capabilityTool.postHogName ? capabilityTool.name : name;
/** Why a request_capability call that says nothing is refused. */
export const capabilityRequestEmpty =
  "Say what you were trying to do, what would have helped, or rate the server";

const capabilityText = (max: number, description: string) =>
  z.string().trim().min(1).max(max).optional().describe(description);
/** What request_capability takes: a request, a rating, or both. */
export const capabilityRequestSchema = z
  .object({
    goal: capabilityText(
      mcpAnalyticsLimits.capabilityTextMax,
      "What you were trying to do for the person, in a sentence. No personal details.",
    ),
    wanted: capabilityText(
      mcpAnalyticsLimits.capabilityTextMax,
      "What tool or data would have let you do it.",
    ),
    rating: z
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .describe(
        "Optional: how well this server's tools served you, from 1 (badly) to 5 (well).",
      ),
    feedback: capabilityText(
      mcpAnalyticsLimits.feedbackMax,
      "Optional: a note about this server's tools for the site's owner.",
    ),
  })
  .strict()
  .refine(
    (value) =>
      value.goal !== undefined ||
      value.wanted !== undefined ||
      value.rating !== undefined ||
      value.feedback !== undefined,
    { message: capabilityRequestEmpty },
  );
export type CapabilityRequest = z.infer<typeof capabilityRequestSchema>;

/**
 * Intents worded alike, counted together: `label` is the wording most
 * calls in it used, `wordings` a few others.
 */
export const mcpIntentClusterSchema = z.object({
  label: z.string(),
  calls: int,
  sessions: int,
  tools: z.array(z.object({ tool: z.string(), calls: int })),
  wordings: z.array(z.string()),
  // A few of its sessions, newest first, to open.
  sessionKeys: z.array(z.string()),
  lastAt: z.string(),
});
export type McpIntentCluster = z.infer<typeof mcpIntentClusterSchema>;

export const mcpIntentListSchema = z.object({
  range: mcpRangeSchema,
  // Intents are read from each call, so 90 days shows the 30 still kept.
  days: int,
  // Calls in the range, and how many of them gave an intent.
  calls: int,
  withIntent: int,
  // The newest calls with an intent are clustered, at most this many.
  read: int,
  clusters: z.array(mcpIntentClusterSchema),
});
export type McpIntentList = z.infer<typeof mcpIntentListSchema>;

// --------------------------------------------------------------- Missing

export const mcpCapabilityStatuses = [
  "open",
  "planned",
  "built",
  "wont_do",
] as const;
export const mcpCapabilityStatusSchema = z.enum(mcpCapabilityStatuses);
export type McpCapabilityStatus = (typeof mcpCapabilityStatuses)[number];
export const mcpCapabilityStatusLabels: Record<McpCapabilityStatus, string> = {
  open: "Open",
  planned: "Planned",
  built: "Built",
  wont_do: "Won't do",
};

/**
 * Something agents didn't find: requests worded alike (`request`), or a
 * name no tool has that agents called (`unknown_tool`).
 */
export const mcpMissingGroupSchema = z.object({
  key: z.string(),
  kind: z.enum(["request", "unknown_tool"]),
  // What would have helped, as most of its requests put it; or the name.
  label: z.string(),
  count: int,
  callers: int,
  lastAt: z.string(),
  // The newest few, with what they were trying to do.
  examples: z.array(
    z.object({
      goal: z.string().nullable(),
      wanted: z.string().nullable(),
      harness: z.string().nullable(),
      sessionKey: z.string().nullable(),
      at: z.string(),
    }),
  ),
  // The tools agents were pointed to, most often first.
  suggested: z.array(z.string()),
  status: mcpCapabilityStatusSchema,
  builtTool: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type McpMissingGroup = z.infer<typeof mcpMissingGroupSchema>;

export const mcpMissingListSchema = z.object({
  range: mcpRangeSchema,
  groups: z.array(mcpMissingGroupSchema),
  // Agents' ratings of the server (1 to 5) in the range, and their notes.
  feedback: z.object({
    ratings: int,
    average: z.number().nullable(),
    notes: z.array(
      z.object({
        rating: int.nullable(),
        note: z.string(),
        harness: z.string().nullable(),
        sessionKey: z.string().nullable(),
        at: z.string(),
      }),
    ),
  }),
});
export type McpMissingList = z.infer<typeof mcpMissingListSchema>;

export const mcpCapabilityUpdateSchema = z
  .object({
    status: mcpCapabilityStatusSchema,
    // The tool it became, with built.
    builtTool: z
      .string()
      .trim()
      .min(1)
      .max(mcpAnalyticsLimits.toolNameMax)
      .nullable()
      .optional(),
  })
  .strict()
  .refine((value) => value.status === "built" || !value.builtTool, {
    message: "Only a built one names its tool",
    path: ["builtTool"],
  });
export type McpCapabilityUpdate = z.infer<typeof mcpCapabilityUpdateSchema>;
/** A group's mark, as marking it answers. */
export const mcpCapabilityMarkSchema = mcpMissingGroupSchema.pick({
  status: true,
  builtTool: true,
  updatedAt: true,
});
export type McpCapabilityMark = z.infer<typeof mcpCapabilityMarkSchema>;

// ------------------------------------------------------------ Tool drawer

export const mcpCallSchema = z.object({
  id: z.string(),
  tool: z.string(),
  at: z.string(),
  ok: z.boolean(),
  durationMs: int,
  errorType: mcpErrorTypeSchema.nullable(),
  errorMessage: z.string().nullable(),
  harness: z.string().nullable(),
  clientVersion: z.string().nullable(),
  source: z.string(),
  sessionKey: z.string().nullable(),
  argKeys: z.array(z.string()),
  // Only with full capture on, redacted and cut to 2 KB.
  arguments: z.string().nullable(),
  response: z.string().nullable(),
  // What the person was trying to do, as the agent said (part B).
  intent: z.string().nullable(),
});
export type McpCall = z.infer<typeof mcpCallSchema>;

export const mcpToolDetailSchema = z.object({
  tool: z.string(),
  known: z.boolean(),
  range: mcpRangeSchema,
  // Drawers read each call, so 90 days shows the 30 still kept.
  days: int,
  calls: int,
  errors: z.array(
    z.object({
      type: mcpErrorTypeSchema,
      count: int,
      lastMessage: z.string().nullable(),
      lastAt: z.string(),
    }),
  ),
  slowest: z.array(mcpCallSchema),
  harnesses: z.array(z.object({ harness: z.string(), calls: int })),
  parameters: z.array(z.object({ key: z.string(), calls: int })),
  // Calls with their arguments, when full capture was on.
  samples: z.array(mcpCallSchema),
  // What agents were doing when they called it (part B), most calls first.
  intents: z.array(mcpIntentClusterSchema),
});
export type McpToolDetail = z.infer<typeof mcpToolDetailSchema>;

// -------------------------------------------------------------- Sessions

export const mcpSessionQuerySchema = mcpUsageQuerySchema.extend({
  // Sessions that called this name, which may not be a tool.
  tool: z.string().trim().min(1).max(mcpAnalyticsLimits.toolNameMax).optional(),
});
export type McpSessionQuery = z.infer<typeof mcpSessionQuerySchema>;

export const mcpSessionSchema = z.object({
  key: z.string(),
  harness: z.string().nullable(),
  clientVersion: z.string().nullable(),
  // A signed-in caller; null for a visitor, known only by a hashed key.
  user: z
    .object({ id: z.string(), name: z.string(), email: z.string() })
    .nullable(),
  // Named by the client (a conversation id) rather than the 30-minute gap.
  explicit: z.boolean(),
  startedAt: z.string(),
  endedAt: z.string(),
  calls: int,
  errors: int,
  tools: z.array(z.string()),
  // The first intent the agent gave in it (part B).
  intent: z.string().nullable(),
});
export type McpSession = z.infer<typeof mcpSessionSchema>;
export const mcpSessionListSchema = z.object({
  days: int,
  sessions: z.array(mcpSessionSchema),
});
export type McpSessionList = z.infer<typeof mcpSessionListSchema>;
export const mcpSessionDetailSchema = z.object({
  session: mcpSessionSchema,
  calls: z.array(mcpCallSchema),
});
export type McpSessionDetail = z.infer<typeof mcpSessionDetailSchema>;

// -------------------------------------------------------------- Settings

export const mcpAnalyticsSettingsSchema = z.object({
  // Store arguments and responses (redacted, 2 KB), never for admin tools.
  captureArguments: z.boolean(),
  // Send each call to PostHog too, when POSTHOG_PROJECT_KEY is set.
  sendToPostHog: z.boolean(),
  // Offer every tool the `context` argument for the person's intent.
  contextParameter: z.boolean(),
  posthogConfigured: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type McpAnalyticsSettings = z.infer<typeof mcpAnalyticsSettingsSchema>;
export const mcpAnalyticsSettingsUpdateSchema = z
  .object({
    captureArguments: z.boolean().optional(),
    sendToPostHog: z.boolean().optional(),
    contextParameter: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "Change a setting",
  });
export type McpAnalyticsSettingsUpdate = z.infer<
  typeof mcpAnalyticsSettingsUpdateSchema
>;

/** Removing the sample activity: how many sample calls went. */
export const mcpSamplesRemovedSchema = z.object({ removed: int });
export type McpSamplesRemoved = z.infer<typeof mcpSamplesRemovedSchema>;
