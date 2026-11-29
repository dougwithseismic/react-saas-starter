import { randomUUID } from "node:crypto";
import {
  type AdminAgentToolList,
  type AgentToolCallLogEntry,
  type AgentToolDescriptor,
  type AgentToolErrorCode,
  type AgentToolSettingUpdate,
  type AgentToolStats,
  agentToolAudienceSchema,
  agentToolLimits,
  agentToolSourceSchema,
  isReadOnly,
  readOnlyMessage,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gte,
  lt,
  max,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import {
  type AgentCaller,
  type AgentTool,
  AgentToolFailure,
  type AgentToolRegistry,
  audienceOf,
  canUse,
  createRegistry,
  describe,
} from "./registry.js";
import { type AgentToolServices, startingTools } from "./tools.js";

export type CallLimits = { limit: number; windowMs: number };
export type AgentToolsOptions = {
  logger?: Pick<Logger, "warn" | "error">;
  now?: () => Date;
  // Per signed-in user and per address; a call counts against both.
  userLimit?: CallLimits;
  ipLimit?: CallLimits;
  // Replaces the starting tools, for tests.
  tools?: AgentTool[];
  // The MCP endpoint's public address, when it has a host of its own.
  mcpUrl?: string;
  // Told about every successful call of a tool that writes, for the audit
  // log. Its failure never fails the call.
  onWrite?: (call: {
    tool: string;
    session: Session;
    input: unknown;
    source: AgentToolSource;
    headers: Headers;
  }) => Promise<void>;
};
export type AgentTools = ReturnType<typeof createAgentTools>;
export type AgentToolSource = "api" | "mcp";

export const defaultUserLimit: CallLimits = { limit: 60, windowMs: 60_000 };
export const defaultIpLimit: CallLimits = { limit: 120, windowMs: 60_000 };
const dayMs = 86_400_000;
const pruneEveryMs = 60 * 60 * 1000;

/** A fixed-window counter per key, in memory, like the rateLimit middleware. */
export function windowCounter(limits: CallLimits, now: () => number) {
  let windowStart = now();
  let counts = new Map<string, number>();
  return {
    // Counts the call; returns seconds to wait when over the limit.
    take(key: string): number | null {
      const at = now();
      if (at - windowStart >= limits.windowMs) {
        windowStart = at;
        counts = new Map();
      }
      const used = (counts.get(key) ?? 0) + 1;
      counts.set(key, used);
      return used > limits.limit
        ? Math.max(1, Math.ceil((windowStart + limits.windowMs - at) / 1000))
        : null;
    },
  };
}

const httpCodes: Partial<Record<number, AgentToolErrorCode>> = {
  400: "INVALID_INPUT",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
};

export type CallOutcome =
  | { ok: true; result: unknown }
  | {
      ok: false;
      code: AgentToolErrorCode;
      message: string;
      status: AgentToolFailure["status"];
      retryAfter?: number;
      // The tool doesn't exist or is disabled, as opposed to a 404 from it.
      missing?: true;
    };

export function createAgentTools(
  db: Database,
  services: AgentToolServices,
  options: AgentToolsOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const registry: AgentToolRegistry = createRegistry(
    options.tools ?? startingTools(services),
  );
  const userCounter = windowCounter(options.userLimit ?? defaultUserLimit, () =>
    now().getTime(),
  );
  const ipCounter = windowCounter(options.ipLimit ?? defaultIpLimit, () =>
    now().getTime(),
  );
  const { agentToolSettings: settings, agentToolCalls: calls } = schema;
  let lastPrune = 0;

  async function settingsByName() {
    const rows = await db.select().from(settings);
    return new Map(rows.map((row) => [row.name, row]));
  }
  // Read-only tools are on and tools that write are off until an admin says.
  const enabledByDefault = (tool: AgentTool) => tool.annotations.readOnlyHint;
  type SettingRow = typeof settings.$inferSelect;
  const isEnabled = (tool: AgentTool, row: SettingRow | undefined) =>
    row ? row.enabled : enabledByDefault(tool);

  async function prune() {
    const at = now().getTime();
    if (at - lastPrune < pruneEveryMs) return;
    lastPrune = at;
    await db
      .delete(calls)
      .where(lt(calls.createdAt, new Date(at - agentToolLimits.days * dayMs)));
  }

  // Never stores the input: it may hold personal data.
  async function record(entry: {
    tool: string;
    caller: AgentCaller;
    source: AgentToolSource;
    ok: boolean;
    durationMs: number;
    errorCode: string | null;
  }) {
    try {
      await db.insert(calls).values({
        id: randomUUID(),
        tool: entry.tool,
        userId: entry.caller.session?.user.id ?? null,
        audience: audienceOf(entry.caller.session),
        source: entry.source,
        ok: entry.ok,
        durationMs: entry.durationMs,
        errorCode: entry.errorCode,
        createdAt: now(),
      });
      await prune();
    } catch (error) {
      options.logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Recording an agent tool call failed",
      );
    }
  }

  function failure(
    code: AgentToolErrorCode,
    message: string,
    status: AgentToolFailure["status"],
  ): CallOutcome {
    return { ok: false, code, message, status };
  }

  function outcomeOf(error: unknown, tool: string): CallOutcome {
    if (error instanceof AgentToolFailure)
      return failure(error.code, error.message, error.status);
    if (error instanceof HTTPException) {
      const status = error.status;
      const code = httpCodes[status] ?? "TOOL_ERROR";
      if (status >= 500) {
        options.logger?.error(
          { tool, status, errorName: error.name },
          "Agent tool failed",
        );
        return failure(
          "TOOL_ERROR",
          "The service the tool needs is unavailable",
          503,
        );
      }
      return failure(
        code,
        error.message,
        code === "TOOL_ERROR"
          ? status >= 500
            ? 503
            : 400
          : (status as AgentToolFailure["status"]),
      );
    }
    options.logger?.error(
      { tool, errorName: error instanceof Error ? error.name : "Error" },
      "Agent tool failed",
    );
    return failure("INTERNAL_ERROR", "The tool could not complete", 500);
  }

  const missing: CallOutcome = {
    ok: false,
    code: "NOT_FOUND",
    message: "No such tool",
    status: 404,
    missing: true,
  };

  return {
    registry,
    // Where agents outside the browser connect (MCP_URL), when it's set.
    mcpUrl: options.mcpUrl ?? null,

    /** The tools this caller may use, with admins' description overrides. */
    async list(caller: AgentCaller): Promise<AgentToolDescriptor[]> {
      const audience = audienceOf(caller.session);
      const readOnly = isReadOnly(caller.session?.user.role);
      const rows = await settingsByName();
      return registry.all
        .filter(
          (tool) =>
            canUse(audience, tool.audience) &&
            !(readOnly && !tool.annotations.readOnlyHint) &&
            isEnabled(tool, rows.get(tool.name)),
        )
        .map((tool) =>
          describe(tool, rows.get(tool.name)?.description ?? null),
        );
    },

    /**
     * Calls a tool after checking, in order: the rate limits, that it exists
     * and is enabled (404 otherwise, as if it didn't), the caller's audience
     * (401 signed out, 403 not an admin) and the input. Logged without input.
     */
    async call(
      caller: AgentCaller,
      name: string,
      input: unknown,
      source: AgentToolSource,
    ): Promise<CallOutcome> {
      const userId = caller.session?.user.id;
      const wait =
        (userId ? userCounter.take(`user:${userId}`) : null) ??
        ipCounter.take(`ip:${caller.ip}`);
      if (wait !== null)
        return {
          ok: false,
          code: "RATE_LIMITED",
          message: "Too many tool calls; try again shortly",
          status: 429,
          retryAfter: wait,
        };

      const tool = registry.get(name);
      if (!tool) return missing;
      const started = performance.now();
      const finish = async (outcome: CallOutcome) => {
        await record({
          tool: tool.name,
          caller,
          source,
          ok: outcome.ok,
          durationMs: Math.round(performance.now() - started),
          errorCode: outcome.ok ? null : outcome.code,
        });
        return outcome;
      };

      const [row] = await db
        .select()
        .from(settings)
        .where(eq(settings.name, tool.name))
        .limit(1);
      if (!isEnabled(tool, row)) return finish(missing);
      const audience = audienceOf(caller.session);
      if (!canUse(audience, tool.audience))
        return finish(
          audience === "public"
            ? failure("UNAUTHORIZED", "Sign in to use this tool", 401)
            : failure("FORBIDDEN", "Only admins can use this tool", 403),
        );
      if (
        isReadOnly(caller.session?.user.role) &&
        !tool.annotations.readOnlyHint
      )
        return finish(failure("FORBIDDEN", readOnlyMessage, 403));
      const parsed = tool.input.safeParse(input ?? {});
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
        return finish(
          failure(
            "INVALID_INPUT",
            `${where}${issue?.message ?? "Check the input"}`,
            400,
          ),
        );
      }
      try {
        const result = await tool.handler(parsed.data, {
          session: caller.session as never,
          headers: caller.headers,
        });
        if (!tool.annotations.readOnlyHint && caller.session)
          await options
            .onWrite?.({
              tool: tool.name,
              session: caller.session,
              input: parsed.data,
              source,
              headers: caller.headers,
            })
            .catch(() => {});
        return finish({ ok: true, result: result ?? null });
      } catch (error) {
        return finish(outcomeOf(error, tool.name));
      }
    },

    /** Every tool with its setting and its calls over the last 30 days. */
    async adminList(): Promise<AdminAgentToolList> {
      const since = new Date(now().getTime() - agentToolLimits.days * dayMs);
      const [rows, totals] = await Promise.all([
        settingsByName(),
        db
          .select({
            tool: calls.tool,
            calls: count(),
            errors:
              sql<number>`count(*) filter (where not ${calls.ok})`.mapWith(
                Number,
              ),
            last: max(calls.createdAt),
          })
          .from(calls)
          .where(gte(calls.createdAt, since))
          .groupBy(calls.tool),
      ]);
      const byTool = new Map(totals.map((row) => [row.tool, row]));
      return {
        days: agentToolLimits.days,
        mcpPath: "/api/mcp",
        mcpUrl: options.mcpUrl ?? null,
        tools: registry.all.map((tool) => {
          const row = rows.get(tool.name);
          const total = byTool.get(tool.name);
          return {
            ...describe(tool, row?.description ?? null),
            enabled: isEnabled(tool, row),
            writes: !tool.annotations.readOnlyHint,
            defaultDescription: tool.description,
            descriptionOverride: row?.description ?? null,
            calls: total?.calls ?? 0,
            errors: total?.errors ?? 0,
            lastCalledAt: total?.last?.toISOString() ?? null,
            updatedAt: row?.updatedAt.toISOString() ?? null,
          };
        }),
      };
    },

    async update(
      name: string,
      change: AgentToolSettingUpdate,
      adminId: string,
    ) {
      const tool = registry.get(name);
      if (!tool) throw new HTTPException(404, { message: "No such tool" });
      const [row] = await db
        .select()
        .from(settings)
        .where(eq(settings.name, name))
        .limit(1);
      const description =
        change.description === undefined
          ? (row?.description ?? null)
          : change.description || null;
      const enabled = change.enabled ?? isEnabled(tool, row);
      await db
        .insert(settings)
        .values({
          name,
          enabled,
          description,
          updatedBy: adminId,
          updatedAt: now(),
        })
        .onConflictDoUpdate({
          target: settings.name,
          set: { enabled, description, updatedBy: adminId, updatedAt: now() },
        });
      const list = await this.adminList();
      const updated = list.tools.find((entry) => entry.name === name);
      if (!updated) throw new HTTPException(404, { message: "No such tool" });
      return updated;
    },

    /** The most recent calls, newest first. */
    async log(query: {
      tool?: string;
      limit: number;
    }): Promise<AgentToolCallLogEntry[]> {
      const since = new Date(now().getTime() - agentToolLimits.days * dayMs);
      const rows = await db
        .select({ call: calls, user: schema.user })
        .from(calls)
        .leftJoin(schema.user, eq(schema.user.id, calls.userId))
        .where(
          and(
            gte(calls.createdAt, since),
            query.tool ? eq(calls.tool, query.tool) : undefined,
          ),
        )
        .orderBy(desc(calls.createdAt), desc(calls.id))
        .limit(query.limit);
      return rows.map(({ call, user }) => ({
        id: call.id,
        tool: call.tool,
        user: user ? { id: user.id, name: user.name, email: user.email } : null,
        audience: agentToolAudienceSchema.catch("public").parse(call.audience),
        source: agentToolSourceSchema.catch("api").parse(call.source),
        ok: call.ok,
        durationMs: call.durationMs,
        errorCode: call.errorCode,
        createdAt: call.createdAt.toISOString(),
      }));
    },

    /** Calls per day over the last 30 days, and totals. */
    async stats(): Promise<AgentToolStats> {
      const today = now();
      const end = Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate(),
      );
      const days = Array.from({ length: agentToolLimits.days }, (_, index) =>
        new Date(end - (agentToolLimits.days - 1 - index) * dayMs)
          .toISOString()
          .slice(0, 10),
      );
      const since = new Date(`${days[0]}T00:00:00Z`);
      const day = sql<string>`to_char(${calls.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
      const errors =
        sql<number>`count(*) filter (where not ${calls.ok})`.mapWith(Number);
      const [daily, [totals]] = await Promise.all([
        db
          .select({ date: day, calls: count(), errors })
          .from(calls)
          .where(gte(calls.createdAt, since))
          .groupBy(day),
        db
          .select({
            calls: count(),
            errors,
            users: sql<number>`count(distinct ${calls.userId})`.mapWith(Number),
            mcp: sql<number>`count(*) filter (where ${calls.source} = 'mcp')`.mapWith(
              Number,
            ),
          })
          .from(calls)
          .where(gte(calls.createdAt, since)),
      ]);
      const byDay = new Map(daily.map((row) => [row.date, row]));
      return {
        days,
        activity: days.map((date) => ({
          date,
          calls: byDay.get(date)?.calls ?? 0,
          errors: byDay.get(date)?.errors ?? 0,
        })),
        totals: {
          calls: totals?.calls ?? 0,
          errors: totals?.errors ?? 0,
          users: totals?.users ?? 0,
          mcp: totals?.mcp ?? 0,
        },
      };
    },
  };
}
