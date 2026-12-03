/*
 * MCP analytics (PRD 113): writes each agent tool call to the call log with
 * its client, harness, protocol, error type, agent session and argument key
 * names (and, with full capture on, its redacted arguments and response);
 * counts tools/list, server/discover and initialize (listings.ts); rolls
 * finished days up before the 30-day prune, from the server's hourly upkeep
 * (modules/agent-tools/prune.ts); reads the numbers back for Agents →
 * Analytics and get_mcp_usage; and, with PostHog set up and allowed, sends
 * each call there too, after the log is written, and the listing counts as
 * each flush writes them. The agent tools' service
 * calls record() at the one place it logged calls before
 * (modules/agent-tools/service.ts).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type AgentToolAudience,
  type AgentToolDescriptor,
  type CapabilityRequest,
  capabilityRequestEmpty,
  capabilityTool,
  cutText,
  errorTypeOf,
  listedToolName,
  type McpAnalyticsSettings,
  type McpAnalyticsSettingsUpdate,
  type McpCapabilityUpdate,
  type McpUsageQuery,
  mcpAnalyticsLimits,
  safeToolName,
  toolOfListedName,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gte,
  inArray,
  like,
  lt,
  schema,
} from "@repo/db";
import { addressBlock } from "../../lib/client-ip.js";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { type McpRequestInfo, serverInfo } from "../agent-tools/mcp.js";
import {
  type AgentCaller,
  AgentToolFailure,
  audienceOf,
} from "../agent-tools/registry.js";
import type { AgentToolSource, CallOutcome } from "../agent-tools/service.js";
import type { AppAnalytics, PostHogEvent } from "../hooks/define.js";
import { createCapabilities } from "./capabilities.js";
import { type CallClient, callerKeyOf, clientOf, scrubbed } from "./client.js";
import { createListingCounts, type ListingRow } from "./listings.js";
import {
  createPostHogSender,
  mcpEvents,
  type PostHogClient,
  postHogClient,
} from "./posthog.js";
import { argKeysOf, captureJson, redactMessage } from "./redact.js";
import { createReport } from "./report.js";
import { dayMs, pruneRollups, rollUp } from "./rollups.js";
import { removeSampleActivity } from "./samples.js";
import { createSessions, derivedStart } from "./sessions.js";
import { closestTools } from "./wording.js";

// Calls deleted a statement at a time, so the prune never holds a long lock.
const deleteBatch = 5000;

/**
 * A time-ordered (version 7) UUID, as RFC 9562 lays it out, with `ms` as
 * its 48-bit time and its other bits from a hash of `name`, so it's the
 * same wherever it's made.
 */
export function uuidV7(ms: number, name: string) {
  const bytes = createHash("sha256").update(name).digest().subarray(0, 16);
  bytes.writeUIntBE(Math.max(0, Math.floor(ms)), 0, 6);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * PostHog's $session_id for an event at `at` in the session that started
 * at `startedAt`. PostHog wants a UUIDv7 whose time is at or before the
 * session's first event and counts its events for 24 hours from then, so a
 * session longer than a day takes a new id each day.
 */
export function sessionUuid(sessionKey: string, startedAt: number, at: number) {
  const days = Math.max(0, Math.floor((at - startedAt) / dayMs));
  return uuidV7(startedAt + days * dayMs, sessionKey);
}

/**
 * When a session started, as its PostHog id has it, from nothing but its
 * key and the event's time, so every server and every restart agree. A
 * derived session (d:) carries its start in its key. One a client names
 * (c:) takes the start of the event's UTC day: at or before any of its
 * events that day, so it changes id at midnight.
 */
export function sessionStartOf(sessionKey: string, at: number) {
  return derivedStart(sessionKey) ?? Math.floor(at / dayMs) * dayMs;
}

/** One finished call, as the agent tools' service reports it. */
export type CallRecord = {
  tool: string;
  caller: AgentCaller;
  source: AgentToolSource;
  durationMs: number;
  outcome: CallOutcome;
  // What the agent sent, for its key names (and full capture).
  input?: unknown;
  // The `context` argument it sent alongside (part B), not yet cleaned.
  intent?: string | null;
  // The tool's own audience; null when no tool has the name.
  toolAudience?: AgentToolAudience | null;
};

export type McpAnalyticsOptions = {
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
  // Keys the hash of a visitor's address (BETTER_AUTH_SECRET).
  secret?: string;
  // PostHog's client; tests pass a fake. Null or missing sends nothing.
  posthog?: PostHogClient | null;
  // defineApp({ analytics: { beforeSend } }) from the buyer's code.
  beforeSend?: AppAnalytics["beforeSend"];
  // How long a settings read is trusted, so a call doesn't read them each time.
  settingsTtlMs?: number;
};

const settingsId = "mcp";
type Stored = {
  captureArguments: boolean;
  sendToPostHog: boolean;
  contextParameter: boolean;
  updatedAt: Date | null;
};
const defaults: Stored = {
  captureArguments: false,
  sendToPostHog: true,
  contextParameter: true,
  updatedAt: null,
};

/** The tools a caller can use, as they're listed to them. */
type ListTools = (caller: AgentCaller) => Promise<AgentToolDescriptor[]>;

export type McpAnalytics = ReturnType<typeof createMcpAnalytics>;

/** MCP analytics from the environment: PostHog when its key is set. */
export function mcpAnalyticsFromEnv(
  db: Database,
  env: {
    BETTER_AUTH_SECRET: string;
    POSTHOG_PROJECT_KEY?: string;
    POSTHOG_HOST?: string;
  },
  options: Omit<McpAnalyticsOptions, "secret" | "posthog"> = {},
) {
  return createMcpAnalytics(db, {
    ...options,
    secret: env.BETTER_AUTH_SECRET,
    posthog: postHogClient(env, options.logger),
  });
}

export function createMcpAnalytics(
  db: Database,
  options: McpAnalyticsOptions = {},
) {
  const now = options.now ?? (() => new Date());
  // Without the app's secret (tests), a key of this process's own.
  const secret = options.secret ?? randomBytes(32).toString("hex");
  const { agentToolCalls: calls, mcpAnalyticsSettings } = schema;
  const posthog = createPostHogSender({
    client: options.posthog ?? null,
    beforeSend: options.beforeSend,
    logger: options.logger,
  });
  /** Whether calls go to PostHog: set up, and allowed in the settings. */
  const sendsToPostHog = (settings: Stored) =>
    posthog.enabled && settings.sendToPostHog;
  let isTool: (name: string) => boolean = () => true;
  let listTools: ListTools = async () => [];
  const report = createReport(db, { now, isTool: (name) => isTool(name) });
  const capabilities = createCapabilities(db, {
    now,
    isTool: (name) => isTool(name),
  });
  // The earliest derived session in the log since `since`: what every
  // server reads alike (sessions.ts).
  const sessionFor = createSessions(async (callerKey, harness, since) => {
    const [row] = await db
      .select({ key: calls.sessionKey })
      .from(calls)
      .where(
        and(
          eq(calls.callerKey, callerKey),
          eq(calls.harness, harness),
          gte(calls.createdAt, since),
          like(calls.sessionKey, "d:%"),
        ),
      )
      .orderBy(asc(calls.createdAt))
      .limit(1);
    return row?.key ?? null;
  });

  const ttl = options.settingsTtlMs ?? 10_000;
  // Calls made at once share one read.
  let cached: { at: number; value: Promise<Stored> } | null = null;
  function stored(): Promise<Stored> {
    const at = Date.now();
    if (cached && at - cached.at < ttl) return cached.value;
    const value = db
      .select()
      .from(mcpAnalyticsSettings)
      .where(eq(mcpAnalyticsSettings.id, settingsId))
      .limit(1)
      .then(([row]) => row ?? defaults);
    const entry = { at, value };
    cached = entry;
    value.catch(() => {
      if (cached === entry) cached = null;
    });
    return value;
  }
  const settingsOf = (value: Stored): McpAnalyticsSettings => ({
    captureArguments: value.captureArguments,
    sendToPostHog: value.sendToPostHog,
    contextParameter: value.contextParameter,
    posthogConfigured: posthog.enabled,
    updatedAt: value.updatedAt?.toISOString() ?? null,
  });

  /** The properties every $mcp_* event carries. */
  function common(client: CallClient, sessionKey: string) {
    const at = now().getTime();
    const startedAt = sessionStartOf(sessionKey, at);
    return {
      $mcp_interface: "mcp",
      $mcp_server_name: serverInfo.name,
      $mcp_server_version: serverInfo.version,
      $mcp_client_name: client.clientName ?? undefined,
      $mcp_client_version: client.clientVersion ?? undefined,
      $mcp_client_user_agent: client.userAgent ?? undefined,
      $mcp_vendor_client: client.vendorClient ?? undefined,
      $mcp_protocol_version: client.protocolVersion ?? undefined,
      $session_id: sessionUuid(sessionKey, startedAt, at),
      $mcp_session_source: client.conversationSource ?? "generated",
      // Ours, beside PostHog's: the harness the client matched.
      harness: client.harness,
    };
  }

  function distinctIdOf(callerKey: string, session: Session | null) {
    return session ? session.user.id : callerKey;
  }

  function send(event: PostHogEvent, session: Session | null) {
    posthog.send({
      ...event,
      properties: {
        ...event.properties,
        // A visitor's hashed key isn't a person.
        ...(session ? {} : { $process_person_profile: false }),
      },
    });
  }

  /** Queues an event with the properties every one carries. */
  function sendWith(
    client: CallClient,
    sessionKey: string,
    session: Session | null,
    event: PostHogEvent,
  ) {
    send(
      {
        ...event,
        properties: { ...common(client, sessionKey), ...event.properties },
      },
      session,
    );
  }

  /**
   * What a flush of the listing counts wrote, to PostHog: an event per
   * client and method with how many there were (`count`), about no one, so
   * listings cost PostHog an event per client every few seconds at most,
   * however many are made.
   */
  async function sendListings(rows: ListingRow[]) {
    if (!sendsToPostHog(await stored())) return;
    for (const row of rows)
      posthog.send({
        event:
          row.method === "tools/list"
            ? mcpEvents.toolsList
            : mcpEvents.initialize,
        distinctId: `mcp-server:${serverInfo.name}`,
        properties: {
          $mcp_interface: "mcp",
          $mcp_server_name: serverInfo.name,
          $mcp_server_version: serverInfo.version,
          $mcp_client_version: row.clientVersion || undefined,
          $mcp_method: row.method,
          harness: row.harness,
          count: row.count,
          day: row.day,
          $process_person_profile: false,
        },
      });
  }

  const listings = createListingCounts(db, {
    now,
    logger: options.logger,
    onWritten: sendListings,
  });

  return {
    report,
    posthog,
    /**
     * Lets the report tell a tool from a name no tool has, and
     * request_capability point agents to the tools they can use.
     */
    useTools(tools: { has: (name: string) => boolean; list: ListTools }) {
      isTool = tools.has;
      listTools = tools.list;
    },

    /**
     * What tools/list offers (part B): the `context` argument while the
     * setting's on, and request_capability as get_more_tools while calls
     * go to PostHog.
     */
    async offer() {
      const settings = await stored();
      return {
        context: settings.contextParameter,
        postHog: sendsToPostHog(settings),
      };
    },

    /** Writes one call to the log, then (maybe) to PostHog. Never throws. */
    async record(entry: CallRecord) {
      try {
        const { caller, outcome } = entry;
        const client = clientOf(caller.headers, caller.request, caller.client);
        const callerKey = callerKeyOf(caller.session, caller.ip, secret);
        const at = now();
        const [settings, sessionKey] = await Promise.all([
          stored(),
          sessionFor(
            callerKey,
            client.harness,
            client.conversationId,
            at.getTime(),
          ),
        ]);
        const failed = outcome.ok ? null : outcome;
        const errorType = failed ? errorTypeOf(failed) : null;
        const errorMessage = failed ? redactMessage(failed.message) : null;
        // Never for admin tools, nor for a name no tool has.
        const capture =
          settings.captureArguments &&
          entry.toolAudience != null &&
          entry.toolAudience !== "admin";
        const argKeys = argKeysOf(entry.input);
        const parameters = capture ? captureJson(entry.input ?? {}) : null;
        const response =
          capture && outcome.ok ? captureJson(outcome.result) : null;
        // A name no tool has is the caller's text: kept only if it looks
        // like a tool's name.
        const tool = safeToolName(entry.tool);
        // Kept only while the setting's on; never inferred.
        const intent = settings.contextParameter
          ? scrubbed(entry.intent, mcpAnalyticsLimits.intentMax)
          : null;
        await db.insert(calls).values({
          id: randomUUID(),
          tool,
          userId: caller.session?.user.id ?? null,
          audience: audienceOf(caller.session),
          source: entry.source,
          ok: outcome.ok,
          durationMs: entry.durationMs,
          errorCode: failed?.code ?? null,
          clientName: client.clientName,
          clientVersion: client.clientVersion,
          harness: client.harness,
          protocolVersion: client.protocolVersion,
          errorType,
          errorMessage,
          callerKey,
          sessionKey,
          argKeys,
          arguments: parameters,
          response,
          intent,
          intentSource: intent ? "context_parameter" : null,
          createdAt: at,
        });
        if (!sendsToPostHog(settings)) return;
        sendWith(client, sessionKey, caller.session, {
          event:
            errorType === "unknown_tool"
              ? mcpEvents.unknownTool
              : mcpEvents.toolCall,
          distinctId: distinctIdOf(callerKey, caller.session),
          properties: {
            // The name it was listed by there.
            $mcp_tool_name: listedToolName(tool, true),
            $mcp_duration_ms: entry.durationMs,
            $mcp_is_error: !outcome.ok,
            ...(failed
              ? {
                  $mcp_error_type: errorType,
                  $mcp_error_message: errorMessage,
                  $mcp_error_status: failed.status,
                }
              : {}),
            $mcp_input_keys: argKeys,
            ...(parameters ? { $mcp_parameters: parameters } : {}),
            ...(response ? { $mcp_response: response } : {}),
            ...(intent
              ? { $mcp_intent: intent, $mcp_intent_source: "context_parameter" }
              : {}),
            source: entry.source,
          },
        });
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Recording an agent tool call failed",
        );
      }
    },

    /**
     * request_capability (part B): stores what the agent asked for (or its
     * rating) in the group of requests worded alike, sends it to PostHog,
     * and answers with the tools closest to it that this caller can use.
     * Twenty an hour from one caller.
     */
    async requestCapability(caller: AgentCaller, input: CapabilityRequest) {
      const client = clientOf(caller.headers, caller.request, caller.client);
      const callerKey = callerKeyOf(caller.session, caller.ip, secret);
      const at = now();
      const { capabilityTextMax, feedbackMax } = mcpAnalyticsLimits;
      const goal = scrubbed(input.goal, capabilityTextMax);
      const wanted = scrubbed(input.wanted, capabilityTextMax);
      const feedback = scrubbed(input.feedback, feedbackMax);
      const rating = input.rating ?? null;
      // Text of nothing but control characters cleans away.
      if (!goal && !wanted && !feedback && rating === null)
        throw new AgentToolFailure(
          "INVALID_INPUT",
          capabilityRequestEmpty,
          400,
        );
      const asked = [goal, wanted].filter(Boolean).join(" ");
      const [recent, tools, sessionKey, settings] = await Promise.all([
        capabilities.recentFrom(callerKey, at),
        asked ? listTools(caller) : [],
        sessionFor(
          callerKey,
          client.harness,
          client.conversationId,
          at.getTime(),
        ),
        stored(),
      ]);
      if (recent >= mcpAnalyticsLimits.capabilityRequestsPerHour)
        throw new AgentToolFailure(
          "RATE_LIMITED",
          `This tool takes ${mcpAnalyticsLimits.capabilityRequestsPerHour} requests an hour from each caller; try again later`,
          429,
        );
      const closest = closestTools(
        tools.filter(
          (tool) => toolOfListedName(tool.name) !== capabilityTool.name,
        ),
        asked,
        mcpAnalyticsLimits.closestTools,
      );
      const id = randomUUID();
      await capabilities.store(
        {
          id,
          goal,
          wanted,
          rating,
          feedback,
          suggested: closest.map((tool) => tool.name),
          userId: caller.session?.user.id ?? null,
          callerKey,
          harness: client.harness,
          clientVersion: client.clientVersion,
          sessionKey,
        },
        at,
      );
      if (sendsToPostHog(settings)) {
        const distinctId = distinctIdOf(callerKey, caller.session);
        // Property names past the events' are ours (PRD 113).
        if (asked)
          sendWith(client, sessionKey, caller.session, {
            event: mcpEvents.missingCapability,
            distinctId,
            properties: {
              $mcp_tool_name: capabilityTool.postHogName,
              goal: goal ?? undefined,
              wanted: wanted ?? undefined,
              suggested_tools: closest.map((tool) => tool.name),
            },
          });
        if (rating !== null || feedback)
          sendWith(client, sessionKey, caller.session, {
            event: mcpEvents.feedback,
            distinctId,
            properties: {
              rating: rating ?? undefined,
              feedback: feedback ?? undefined,
            },
          });
      }
      return {
        received: true,
        closestTools: closest.map((tool) => ({
          name: tool.name,
          title: tool.title,
          description: cutText(tool.description, 240),
        })),
        note: asked
          ? closest.length
            ? "Thanks: the site's owner will see this request. These tools are the closest this server has, and may still help."
            : "Thanks: the site's owner will see this request. No tool here is close to it."
          : "Thanks: the site's owner will see your rating.",
      };
    },

    /** Agents → Analytics → Missing (part B). */
    missing: (query: McpUsageQuery) => capabilities.missing(query),
    /** Marks a group in Missing; null when there's no such group. */
    async updateCapability(
      key: string,
      change: McpCapabilityUpdate,
      adminId: string,
    ) {
      if (
        change.status === "built" &&
        change.builtTool &&
        !isTool(change.builtTool)
      )
        throw new AgentToolFailure(
          "INVALID_INPUT",
          "No tool has that name",
          400,
        );
      return capabilities.update(key, change, adminId);
    },

    /**
     * Counts a tools/list, server/discover or initialize, without the
     * caller waiting; the counts reach PostHog as they're written. Never
     * throws.
     */
    listed(caller: AgentCaller & { request: McpRequestInfo }) {
      try {
        const client = clientOf(caller.headers, caller.request);
        listings.count(
          client.harness,
          client.clientVersion ?? "",
          caller.request.method,
          addressBlock(caller.ip),
        );
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Counting an MCP listing failed",
        );
      }
    },

    /**
     * Resolves once the listings counted so far are written, and every
     * event so far is in PostHog's queue.
     */
    async idle() {
      await listings.flush();
    },

    /** Writes what's counted and hands PostHog what's queued (shutdown). */
    async shutdown() {
      await this.idle();
      await posthog.shutdown();
    },

    /**
     * The log's upkeep, from the server's hourly job and never a request:
     * rolls finished days up, then deletes calls older than 30 days a few
     * thousand at a time, and rollups older than 13 months.
     */
    async prune(at = now()) {
      const cutoff = new Date(
        at.getTime() - mcpAnalyticsLimits.rawDays * dayMs,
      );
      await rollUp(db, at, { isTool: (name) => isTool(name) });
      for (;;) {
        const old = db
          .select({ id: calls.id })
          .from(calls)
          .where(lt(calls.createdAt, cutoff))
          .limit(deleteBatch);
        const gone = await db.delete(calls).where(inArray(calls.id, old));
        if ((gone.rowCount ?? 0) < deleteBatch) break;
      }
      await pruneRollups(db, at);
      await capabilities.prune(at);
    },

    /**
     * Removes the sample activity (PRD 113, part A2), with nothing to undo
     * in the rollups; the request's audit rule records it. How many calls.
     */
    removeSamples: () => removeSampleActivity(db, { at: now(), actor: null }),

    async settings(): Promise<McpAnalyticsSettings> {
      cached = null;
      return settingsOf(await stored());
    },

    async updateSettings(
      change: McpAnalyticsSettingsUpdate,
      adminId: string,
    ): Promise<McpAnalyticsSettings> {
      cached = null;
      const current = await stored();
      const values = {
        captureArguments: change.captureArguments ?? current.captureArguments,
        sendToPostHog: change.sendToPostHog ?? current.sendToPostHog,
        contextParameter: change.contextParameter ?? current.contextParameter,
        updatedBy: adminId,
        updatedAt: now(),
      };
      const [row] = await db
        .insert(mcpAnalyticsSettings)
        .values({ id: settingsId, ...values })
        .onConflictDoUpdate({ target: mcpAnalyticsSettings.id, set: values })
        .returning();
      const saved = row ?? { ...values };
      cached = { at: Date.now(), value: Promise.resolve(saved) };
      // Events still queued here don't go either. Other servers see the
      // change within the settings' 10 seconds.
      if (!saved.sendToPostHog) posthog.clear();
      return settingsOf(saved);
    },
  };
}
