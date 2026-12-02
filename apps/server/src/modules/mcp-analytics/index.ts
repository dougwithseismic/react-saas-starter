/*
 * MCP analytics (PRD 113): writes each agent tool call to the call log with
 * its client, harness, protocol, error type, agent session and argument key
 * names (and, with full capture on, its redacted arguments and response);
 * counts tools/list, server/discover and initialize (listings.ts); rolls
 * finished days up before the 30-day prune, from the server's hourly upkeep
 * (modules/agent-tools/prune.ts); reads the numbers back for Agents →
 * Analytics and get_mcp_usage; and, with PostHog set up and allowed, sends
 * each call there too, after the log is written. The agent tools' service
 * calls record() at the one place it logged calls before
 * (modules/agent-tools/service.ts).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  type AgentToolAudience,
  errorTypeOf,
  type McpAnalyticsSettings,
  type McpAnalyticsSettingsUpdate,
  mcpAnalyticsLimits,
  safeToolName,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  like,
  lt,
  min,
  schema,
} from "@repo/db";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { type McpRequestInfo, serverInfo } from "../agent-tools/mcp.js";
import { type AgentCaller, audienceOf } from "../agent-tools/registry.js";
import type { AgentToolSource, CallOutcome } from "../agent-tools/service.js";
import type { AppAnalytics, PostHogEvent } from "../hooks/define.js";
import { type CallClient, callerKeyOf, clientOf } from "./client.js";
import { createListingCounts } from "./listings.js";
import {
  createPostHogSender,
  mcpEvents,
  type PostHogClient,
  postHogClient,
} from "./posthog.js";
import { argKeysOf, captureJson, redactMessage } from "./redact.js";
import { createReport } from "./report.js";
import { dayMs, pruneRollups, rollUp } from "./rollups.js";
import { createSessions, derivedStart } from "./sessions.js";

// Calls deleted a statement at a time, so the prune never holds a long lock.
const deleteBatch = 5000;
// Listing events on their way to PostHog at once; past it, more aren't sent.
const sendingMax = 100;
// Client-named sessions whose start is remembered.
const startsKept = 5000;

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

/** One finished call, as the agent tools' service reports it. */
export type CallRecord = {
  tool: string;
  caller: AgentCaller;
  source: AgentToolSource;
  durationMs: number;
  outcome: CallOutcome;
  // What the agent sent, for its key names (and full capture).
  input?: unknown;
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
  updatedAt: Date | null;
};
const defaults: Stored = {
  captureArguments: false,
  sendToPostHog: true,
  updatedAt: null,
};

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
  let isTool: (name: string) => boolean = () => true;
  const report = createReport(db, { now, isTool: (name) => isTool(name) });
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
      .orderBy(desc(calls.createdAt))
      .limit(1);
    return row?.key ?? null;
  }, now);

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
    posthogConfigured: posthog.enabled,
    updatedAt: value.updatedAt?.toISOString() ?? null,
  });

  // When each client-named session (c:) started: its first call in the
  // log, or when this server first saw it. A derived one says in its key.
  const starts = new Map<string, Promise<number>>();
  function startOf(sessionKey: string, at: number): Promise<number> {
    const derived = derivedStart(sessionKey);
    if (derived !== null) return Promise.resolve(derived);
    let known = starts.get(sessionKey);
    if (!known) {
      known = db
        .select({ first: min(calls.createdAt) })
        .from(calls)
        .where(eq(calls.sessionKey, sessionKey))
        .then(
          ([row]) => Math.min(row?.first?.getTime() ?? at, at),
          () => at,
        );
      starts.set(sessionKey, known);
      if (starts.size > startsKept) {
        const oldest = starts.keys().next().value;
        if (oldest !== undefined) starts.delete(oldest);
      }
    }
    return known;
  }

  /** The properties every $mcp_* event carries. */
  async function common(client: CallClient, sessionKey: string) {
    const at = now().getTime();
    const startedAt = await startOf(sessionKey, at);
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

  // Events waiting on the settings or their session's start, before
  // PostHog's queue: no call or listing waits for them.
  const sending = new Set<Promise<void>>();
  const track = (done: Promise<void>) => {
    sending.add(done);
    void done.finally(() => sending.delete(done));
  };
  /** Sends an event with the properties every one carries, in the background. */
  function sendWith(
    client: CallClient,
    sessionKey: string,
    session: Session | null,
    event: PostHogEvent,
  ) {
    track(
      common(client, sessionKey).then((base) =>
        send(
          { ...event, properties: { ...base, ...event.properties } },
          session,
        ),
      ),
    );
  }

  const listings = createListingCounts(db, { now, logger: options.logger });

  async function sendListing(
    caller: AgentCaller & { request: McpRequestInfo },
    client: CallClient,
    tools?: string[],
  ) {
    try {
      const settings = await stored();
      if (!settings.sendToPostHog) return;
      const callerKey = callerKeyOf(caller.session, caller.ip, secret);
      const sessionKey = await sessionFor(
        callerKey,
        client.harness,
        client.conversationId,
      );
      sendWith(client, sessionKey, caller.session, {
        event:
          caller.request.method === "tools/list"
            ? mcpEvents.toolsList
            : mcpEvents.initialize,
        distinctId: distinctIdOf(callerKey, caller.session),
        properties: tools ? { $mcp_listed_tool_names: tools } : {},
      });
    } catch (error) {
      options.logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Sending an MCP listing failed",
      );
    }
  }

  return {
    report,
    posthog,
    /** Lets the report tell a tool from a name no tool has. */
    useTools(check: (name: string) => boolean) {
      isTool = check;
    },

    /** Writes one call to the log, then (maybe) to PostHog. Never throws. */
    async record(entry: CallRecord) {
      try {
        const { caller, outcome } = entry;
        const client = clientOf(caller.headers, caller.request, caller.client);
        const callerKey = callerKeyOf(caller.session, caller.ip, secret);
        const [settings, sessionKey] = await Promise.all([
          stored(),
          sessionFor(callerKey, client.harness, client.conversationId),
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
          createdAt: now(),
        });
        if (!posthog.enabled || !settings.sendToPostHog) return;
        sendWith(client, sessionKey, caller.session, {
          event:
            errorType === "unknown_tool"
              ? mcpEvents.unknownTool
              : mcpEvents.toolCall,
          distinctId: distinctIdOf(callerKey, caller.session),
          properties: {
            $mcp_tool_name: tool,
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
     * Counts a tools/list, server/discover or initialize, and sends it to
     * PostHog, without the caller waiting for either. Never throws.
     */
    listed(
      caller: AgentCaller & { request: McpRequestInfo },
      tools?: string[],
    ) {
      try {
        const client = clientOf(caller.headers, caller.request);
        listings.count(
          client.harness,
          client.clientVersion ?? "",
          caller.request.method,
        );
        if (!posthog.enabled || sending.size >= sendingMax) return;
        const done = sendListing(caller, client, tools);
        sending.add(done);
        void done.finally(() => sending.delete(done));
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
      while (sending.size) await Promise.all(sending);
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
    },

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
