/*
 * MCP analytics (PRD 113): writes each agent tool call to the call log with
 * its client, harness, protocol, error type, agent session and argument key
 * names (and, with full capture on, its redacted arguments and response);
 * counts tools/list, server/discover and initialize; rolls finished days up
 * before the 30-day prune; reads the numbers back for Agents → Analytics and
 * get_mcp_usage; and, with PostHog set up and allowed, sends each call there
 * too, after the log is written. The agent tools' service calls record() at
 * the one place it logged calls before (modules/agent-tools/service.ts).
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
  type AgentToolAudience,
  cleanClientText,
  errorTypeOf,
  type McpAnalyticsSettings,
  type McpAnalyticsSettingsUpdate,
  mcpAnalyticsLimits,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gte,
  like,
  lt,
  schema,
  sql,
} from "@repo/db";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { type McpRequestInfo, serverInfo } from "../agent-tools/mcp.js";
import { type AgentCaller, audienceOf } from "../agent-tools/registry.js";
import type { AgentToolSource, CallOutcome } from "../agent-tools/service.js";
import type { AppAnalytics, PostHogEvent } from "../hooks/define.js";
import { type CallClient, callerKeyOf, clientOf } from "./client.js";
import {
  createPostHogSender,
  mcpEvents,
  type PostHogClient,
  postHogClient,
} from "./posthog.js";
import { argKeysOf, captureJson, redactMessage } from "./redact.js";
import { createReport } from "./report.js";
import { dayOf, pruneRollups, rollUp } from "./rollups.js";
import { createSessions } from "./sessions.js";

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
  const { agentToolCalls: calls, mcpAnalyticsSettings, mcpListCounts } = schema;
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

  /** The properties every $mcp_* event carries. */
  function common(client: CallClient, headers: Headers, sessionKey: string) {
    return {
      $mcp_interface: "mcp",
      $mcp_server_name: serverInfo.name,
      $mcp_server_version: serverInfo.version,
      $mcp_client_name: client.clientName ?? undefined,
      $mcp_client_version: client.clientVersion ?? undefined,
      $mcp_client_user_agent:
        cleanClientText(headers.get("user-agent"), 500) ?? undefined,
      $mcp_vendor_client:
        cleanClientText(headers.get("x-anthropic-client"), 200) ?? undefined,
      $mcp_protocol_version: client.protocolVersion ?? undefined,
      $session_id: sessionKey,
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
        const tool =
          cleanClientText(entry.tool, mcpAnalyticsLimits.toolNameMax) ??
          "(no name)";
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
        send(
          {
            event:
              errorType === "unknown_tool"
                ? mcpEvents.unknownTool
                : mcpEvents.toolCall,
            distinctId: distinctIdOf(callerKey, caller.session),
            properties: {
              ...common(client, caller.headers, sessionKey),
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
          },
          caller.session,
        );
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Recording an agent tool call failed",
        );
      }
    },

    /** Counts a tools/list, server/discover or initialize. Never throws. */
    async listed(
      caller: AgentCaller & { request: McpRequestInfo },
      tools?: string[],
    ) {
      const { request } = caller;
      try {
        const client = clientOf(caller.headers, request);
        const values = {
          day: dayOf(now()),
          harness: client.harness,
          clientVersion: client.clientVersion ?? "",
          method: request.method.slice(0, 40),
          count: 1,
        };
        await db
          .insert(mcpListCounts)
          .values(values)
          .onConflictDoUpdate({
            target: [
              mcpListCounts.day,
              mcpListCounts.harness,
              mcpListCounts.clientVersion,
              mcpListCounts.method,
            ],
            set: { count: sql`${mcpListCounts.count} + 1` },
          });
        const settings = await stored();
        if (!posthog.enabled || !settings.sendToPostHog) return;
        const callerKey = callerKeyOf(caller.session, caller.ip, secret);
        const sessionKey = await sessionFor(
          callerKey,
          client.harness,
          client.conversationId,
        );
        send(
          {
            event:
              request.method === "tools/list"
                ? mcpEvents.toolsList
                : mcpEvents.initialize,
            distinctId: distinctIdOf(callerKey, caller.session),
            properties: {
              ...common(client, caller.headers, sessionKey),
              ...(tools ? { $mcp_listed_tool_names: tools } : {}),
            },
          },
          caller.session,
        );
      } catch (error) {
        options.logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Counting an MCP listing failed",
        );
      }
    },

    /**
     * Rolls finished days up, then drops calls older than `cutoff` and
     * rollups older than 13 months.
     */
    async prune(cutoff: Date) {
      const at = now();
      await rollUp(db, at);
      await db.delete(calls).where(lt(calls.createdAt, cutoff));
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
      return settingsOf(saved);
    },
  };
}
