import { randomUUID } from "node:crypto";
import {
  type AdminAgentToolList,
  type AgentProposal,
  type AgentProposalList,
  type AgentToolCallLogEntry,
  type AgentToolDescriptor,
  type AgentToolErrorCode,
  type AgentToolMode,
  type AgentToolSettingUpdate,
  type AgentToolStats,
  agentProposalLimits,
  agentToolAudienceSchema,
  agentToolLimits,
  agentToolSourceSchema,
  isReadOnly,
  isSampleData,
  listedToolName,
  moduleForToolName,
  type ResolvedPlatformModules,
  sampleDataCopy,
  toolOfListedName,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  type Database,
  desc,
  eq,
  gte,
  max,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { addressBlock, CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AuditAlso, Session } from "../../lib/context.js";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { adminKeyCanUseTool } from "../admin-api/scopes.js";
import type { ApiSecurityService } from "../api-security/service.js";
import {
  type CallRecord,
  createMcpAnalytics,
  type McpAnalytics,
} from "../mcp-analytics/index.js";
import { registerToolKeys, type ToolKeys } from "../mcp-analytics/privacy.js";
import { sampleCallerOf } from "../mcp-analytics/samples.js";
import { appTools, callerOrganization, UnsettledWrite } from "./app-tools.js";
import { proposalShown } from "./privacy.js";
import {
  type AgentCaller,
  type AgentTool,
  AgentToolFailure,
  type AgentToolRegistry,
  admit,
  audienceOf,
  type CallLimits,
  canUse,
  createRegistry,
  defineTool,
  describe,
  inputJsonSchema,
  takeContext,
  viewersMay,
  windowCounter,
} from "./registry.js";
import { sanitizeMcpToolResult } from "./safety.js";
import { type AgentToolServices, startingTools } from "./tools.js";

export type AgentToolsOptions = {
  logger?: Logger;
  now?: () => Date;
  // Per signed-in user and per address; a call counts against both.
  userLimit?: CallLimits;
  ipLimit?: CallLimits;
  // Replaces the starting tools, for tests.
  tools?: AgentTool[];
  // The MCP endpoint's public address, when it has a host of its own.
  mcpUrl?: string;
  // Where each call is logged (PRD 113); without it, the log alone.
  analytics?: McpAnalytics;
  // Persisted API & MCP security policy and telemetry (PRD 175).
  security?: ApiSecurityService;
  // Declarative platform module manifest (PRD 182): hides tools for disabled modules.
  modules?: ResolvedPlatformModules;
  // Told about every successful call of a tool that writes, for the audit
  // log. Its failure never fails the call.
  onWrite?: (call: {
    tool: string;
    session: Session;
    input: unknown;
    source: AgentToolSource;
    headers: Headers;
    // The call's other entries, from its handler's auditAlso.
    also: AuditAlso[];
    // The admin who approved it, when it waited for approval and runs as
    // the person who asked (the buyer's tools).
    approvedBy?: { id: string; email: string };
    // The organisation a buyer's tool acted in.
    organizationId?: string | null;
  }) => Promise<void>;
  // Told about each new proposal, to alert admins. Its failure never fails
  // the call.
  onProposal?: (proposal: {
    id: string;
    tool: string;
    toolTitle: string;
    session: Session | null;
    source: AgentToolSource;
  }) => Promise<void>;
};
export type AgentTools = ReturnType<typeof createAgentTools>;
export type AgentToolSource = "api" | "mcp";

export const defaultUserLimit: CallLimits = { limit: 60, windowMs: 60_000 };
export const defaultIpLimit: CallLimits = { limit: 120, windowMs: 60_000 };
const dayMs = 86_400_000;

const httpCodes: Partial<Record<number, AgentToolErrorCode>> = {
  400: "INVALID_INPUT",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
};

const approvalNote =
  "Needs an admin's approval: a call is queued, nothing changes until it is approved, and get_proposal reports the outcome.";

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
  const { agentToolProposals: proposals } = schema;
  // Agents read the outcome of a call that waited for approval (PRD 51).
  const getProposalTool = defineTool({
    name: "get_proposal",
    title: "Get proposal",
    description:
      "Reports what happened to a call that waited for an admin's approval: pending, approved (with the tool's result), declined (with any reason) or expired.",
    audience: "user",
    input: z
      .object({
        proposalId: z
          .string()
          .min(1)
          .max(200)
          .describe("The proposalId the queued call returned"),
      })
      .strict(),
    annotations: { readOnlyHint: true, destructiveHint: false },
    async handler(input, { session }) {
      const found = await readProposal(input.proposalId);
      const proposal = found && proposalShown(found, privacyFor(session.user));
      // Admins see every proposal; anyone else only their own.
      if (
        !proposal ||
        (audienceOf(session) !== "admin" &&
          proposal.user?.id !== session.user.id)
      )
        throw new AgentToolFailure("NOT_FOUND", "No such proposal", 404);
      const {
        id,
        tool,
        status,
        result,
        error,
        reason,
        decidedAt,
        createdAt,
        expiresAt,
      } = proposal;
      return {
        id,
        tool,
        status,
        result,
        error,
        reason,
        decidedAt,
        createdAt,
        expiresAt,
      };
    },
  });
  const activeModules = options.modules;
  const builtIn = [
    ...(options.tools ?? startingTools(services)),
    getProposalTool,
  ].filter((tool) => {
    if (!activeModules) return true;
    const owner = moduleForToolName(tool.name);
    return owner === null || activeModules.enabled.has(owner);
  });
  // The buyer's own tools, from apps/server/src/app (PRD 105, part C1).
  const buyers = services.appEvents
    ? appTools(
        services.appEvents.app,
        {
          db,
          logger: options.logger,
          entitlements: services.billing
            ? (organizationId) => services.billing.entitlements(organizationId)
            : undefined,
          credits: services.credits?.client,
        },
        builtIn,
      )
    : [];
  const buyersTools = new Set(buyers.map((tool) => tool.name));
  const registry: AgentToolRegistry = createRegistry([...builtIn, ...buyers]);
  const userCounter = windowCounter(options.userLimit ?? defaultUserLimit, () =>
    now().getTime(),
  );
  const ipCounter = windowCounter(options.ipLimit ?? defaultIpLimit, () =>
    now().getTime(),
  );
  // Tools with a limit of their own, counted per user.
  const toolCounters = new Map(
    registry.all.flatMap((tool) =>
      tool.limit
        ? [[tool.name, windowCounter(tool.limit, () => now().getTime())]]
        : [],
    ),
  );
  /**
   * Counts one call (or MCP handshake): seconds to wait when over. A
   * signed-out caller is counted by address, an IPv6 one by its /64.
   */
  const throttle = (caller: AgentCaller) => {
    const userId = caller.session?.user.id;
    return (
      (userId ? userCounter.take(`user:${userId}`) : null) ??
      ipCounter.take(`ip:${addressBlock(caller.ip)}`)
    );
  };
  const { agentToolSettings: settings, agentToolCalls: calls } = schema;
  const analytics =
    options.analytics ??
    createMcpAnalytics(db, { logger: options.logger, now });
  analytics.useTools({
    has: (name) => registry.get(name) !== undefined,
    list: (caller) => listTools(caller),
  });
  // Each tool's input keys: the demo login reads only these, and only the
  // names of tools that exist (PRD 114).
  const inputKeys = new Map(
    registry.all.map((tool) => [
      tool.name,
      new Set(
        Object.keys(
          (inputJsonSchema(tool.input).properties ?? {}) as Record<
            string,
            unknown
          >,
        ),
      ),
    ]),
  );
  const toolKeys: ToolKeys = (name) => inputKeys.get(name);
  registerToolKeys(analytics, toolKeys);

  async function settingsByName() {
    const rows = await db.select().from(settings);
    return new Map(rows.map((row) => [row.name, row]));
  }
  // Read-only tools are on and tools that write are off until an admin
  // says, unless the tool says otherwise.
  const enabledByDefault = (tool: AgentTool) =>
    tool.on ?? tool.annotations.readOnlyHint;
  type SettingRow = typeof settings.$inferSelect;
  const isEnabled = (tool: AgentTool, row: SettingRow | undefined) =>
    row ? row.enabled : enabledByDefault(tool);
  // Only tools that write wait for approval; some always do.
  const modeOf = (
    tool: AgentTool,
    row: SettingRow | undefined,
  ): AgentToolMode =>
    !isEnabled(tool, row)
      ? "off"
      : !tool.annotations.readOnlyHint &&
          !tool.noApproval &&
          (tool.needsApproval || row?.requiresApproval)
        ? "approval"
        : "on";
  const listedDescription = (tool: AgentTool, row: SettingRow | undefined) => {
    const text = row?.description || tool.description;
    return modeOf(tool, row) === "approval" ? `${text} ${approvalNote}` : text;
  };

  /** The tools this caller may use, with admins' description overrides. */
  async function listTools(
    caller: AgentCaller,
  ): Promise<AgentToolDescriptor[]> {
    const audience = audienceOf(caller.session);
    const readOnly = isReadOnly(caller.session?.user.role);
    const [rows, offer] = await Promise.all([
      settingsByName(),
      analytics.offer(),
    ]);
    return registry.all
      .filter(
        (tool) =>
          canUse(audience, tool.audience) &&
          !(readOnly && !viewersMay(tool)) &&
          !(
            caller.adminApiKey &&
            !adminKeyCanUseTool(caller.adminApiKey.scopes, tool).ok
          ) &&
          isEnabled(tool, rows.get(tool.name)),
      )
      .map((tool) => ({
        ...describe(tool, listedDescription(tool, rows.get(tool.name)), {
          context: offer.context,
        }),
        name: listedToolName(tool.name, offer.postHog),
      }));
  }

  // Keeps the input's key names, and the input itself only with full
  // capture on, redacted (PRD 113). Never throws. Old calls and proposals
  // go in the server's hourly upkeep (./prune.ts), never in a call.
  const record = (entry: CallRecord) => analytics.record(entry);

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

  /** Runs a tool's handler, auditing a successful write. */
  async function run(
    tool: AgentTool,
    input: unknown,
    caller: AgentCaller,
    source: AgentToolSource,
    // An approved proposal of a buyer's tool: the admin who approved it and
    // the organisation it was asked from.
    approval?: {
      by: { id: string; email: string };
      organizationId: string | null;
    },
  ): Promise<CallOutcome> {
    const also: AuditAlso[] = [];
    const session = caller.session;
    // A buyer's tool acts in one organisation, settled before it runs so
    // its audit entry names the same one.
    let organizationId: string | null | undefined;
    const audit = async () => {
      if (tool.annotations.readOnlyHint || !session) return;
      await options
        .onWrite?.({
          tool: tool.name,
          session,
          input,
          source,
          headers: caller.headers,
          also,
          approvedBy: approval?.by,
          organizationId,
        })
        .catch(() => {});
    };
    try {
      if (session && buyersTools.has(tool.name))
        organizationId = approval
          ? approval.organizationId
          : await callerOrganization(db, session);
      const result = await tool.handler(input, {
        session: session as never,
        headers: caller.headers,
        auditAlso: (entry) => also.push(entry),
        organizationId,
        caller,
      });
      await audit();
      // The shared demo login sees sample people, never real ones.
      const privacy = privacyFor(session?.user);
      const shown = !privacy.masks
        ? result
        : tool.demo === "content"
          ? privacy.who(result)
          : privacy.people(result);
      if (source === "mcp") {
        const sanitized = sanitizeMcpToolResult(tool.name, shown ?? null);
        if (sanitized.flagged) {
          options.security?.recordEvent({
            surface: "admin_mcp",
            eventType: "prompt_injection_flagged",
            keyPrefix: caller.adminApiKey?.prefix ?? null,
            clientIp: caller.ip,
            pathOrTool: tool.name,
            detail: `Flagged suspicious prompt-injection pattern in UGC tool output (stripped ${sanitized.strippedChars} control chars)`,
          });
        }
        return { ok: true, result: sanitized.result };
      }
      return { ok: true, result: shown ?? null };
    } catch (error) {
      // A buyer's tool past its time limit may still write: audited if so.
      if (error instanceof UnsettledWrite)
        void error.wrote.then((wrote) => (wrote ? audit() : undefined));
      return outcomeOf(error, tool.name);
    }
  }

  /**
   * The person who asked for a proposal, as a session to run it as, in the
   * organisation they asked from: null once their account is gone or
   * banned.
   */
  async function proposer(
    userId: string | null,
    organizationId: string | null,
  ): Promise<Session | null> {
    if (!userId) return null;
    const [user] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1);
    const at = now();
    if (!user || (user.banned && (!user.banExpires || user.banExpires > at)))
      return null;
    return {
      user,
      session: {
        id: `proposal_${userId}`,
        userId,
        activeOrganizationId: organizationId,
        expiresAt: at,
        ipAddress: null,
        userAgent: null,
        createdAt: at,
        updatedAt: at,
      },
    } as unknown as Session;
  }

  /** Whether someone is still a member of an organisation; none is none. */
  async function stillIn(userId: string, organizationId: string | null) {
    if (!organizationId) return true;
    const [row] = await db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.userId, userId),
          eq(schema.member.organizationId, organizationId),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  /** Queues a call to a tool in approval mode. */
  async function propose(
    tool: AgentTool,
    input: unknown,
    caller: AgentCaller,
    source: AgentToolSource,
  ) {
    const id = randomUUID();
    const session = caller.session;
    // A buyer's tool runs as the person who asked, so where they asked from
    // is kept for it: their organisation, and their address and browser
    // for the audit entry. The starter's tools run as the admin.
    const askedFrom =
      session && buyersTools.has(tool.name)
        ? {
            organizationId: await callerOrganization(db, session),
            ipAddress: caller.headers.get(CLIENT_IP_HEADER),
            userAgent: caller.headers.get("user-agent")?.slice(0, 500) ?? null,
          }
        : {};
    await db.insert(proposals).values({
      id,
      tool: tool.name,
      input: input as Record<string, unknown>,
      userId: session?.user.id ?? null,
      source,
      ...askedFrom,
      status: "pending",
      createdAt: now(),
    });
    await options
      .onProposal?.({
        id,
        tool: tool.name,
        toolTitle: tool.title,
        session,
        source,
      })
      .catch(() => {});
    return {
      status: "pending" as const,
      proposalId: id,
      message:
        "Queued for an admin's approval. Nothing has changed yet; check the outcome with get_proposal.",
    };
  }

  const expiresAt = (created: Date) =>
    new Date(created.getTime() + agentProposalLimits.days * dayMs);

  async function proposalRows(where: SQL | undefined, limit: number) {
    const decider = alias(schema.user, "decider");
    const rows = await db
      .select({ proposal: proposals, user: schema.user, decider })
      .from(proposals)
      .leftJoin(schema.user, eq(schema.user.id, proposals.userId))
      .leftJoin(decider, eq(decider.id, proposals.decidedBy))
      .where(where)
      .orderBy(desc(proposals.createdAt), desc(proposals.id))
      .limit(limit);
    const person = (row: typeof schema.user.$inferSelect | null) =>
      row ? { id: row.id, name: row.name, email: row.email } : null;
    return rows.map(({ proposal, user, decider }): AgentProposal => {
      const expires = expiresAt(proposal.createdAt);
      const status =
        proposal.status === "pending" && expires <= now()
          ? "expired"
          : (proposal.status as AgentProposal["status"]);
      return {
        id: proposal.id,
        tool: proposal.tool,
        toolTitle: registry.get(proposal.tool)?.title ?? proposal.tool,
        input: proposal.input,
        user: person(user),
        source: agentToolSourceSchema.catch("api").parse(proposal.source),
        status,
        result: proposal.result ?? null,
        error:
          proposal.errorCode && proposal.errorMessage
            ? { code: proposal.errorCode, message: proposal.errorMessage }
            : null,
        reason: proposal.reason,
        decidedBy: person(decider),
        decidedAt: proposal.decidedAt?.toISOString() ?? null,
        createdAt: proposal.createdAt.toISOString(),
        expiresAt: expires.toISOString(),
      };
    });
  }
  async function readProposal(id: string) {
    const [proposal] = await proposalRows(eq(proposals.id, id), 1);
    return proposal ?? null;
  }
  /** Marks a pending, unexpired proposal decided; null when it wasn't. */
  async function claim(
    id: string,
    status: "approved" | "declined",
    adminId: string,
    reason: string | null,
  ) {
    // The demo tour's sample proposal (PRD 56) stays pending for the tour.
    if (isSampleData(id))
      throw new HTTPException(409, { message: sampleDataCopy.refused });
    const at = now();
    const [row] = await db
      .update(proposals)
      .set({ status, decidedBy: adminId, decidedAt: at, reason })
      .where(
        and(
          eq(proposals.id, id),
          eq(proposals.status, "pending"),
          gte(
            proposals.createdAt,
            new Date(at.getTime() - agentProposalLimits.days * dayMs),
          ),
        ),
      )
      .returning();
    if (row) return row;
    const proposal = await readProposal(id);
    if (!proposal)
      throw new HTTPException(404, { message: "No such proposal" });
    throw new HTTPException(409, {
      message:
        proposal.status === "expired"
          ? "This proposal has expired. Ask the agent to try again."
          : `This proposal was already ${proposal.status}.`,
    });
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
    toolKeys,
    analytics,
    // Where agents outside the browser connect (MCP_URL), when it's set.
    mcpUrl: options.mcpUrl ?? null,

    throttle,

    list: listTools,

    /**
     * Calls a tool after checking, in order: the rate limits, that it exists
     * and is enabled (404 otherwise, as if it didn't), the caller's audience
     * (401 signed out, 403 not an admin) and the input. Every call past the
     * rate limits is logged, a tool that doesn't exist too (PRD 113).
     */
    async call(
      caller: AgentCaller,
      name: string,
      input: unknown,
      source: AgentToolSource,
    ): Promise<CallOutcome> {
      const userId = caller.session?.user.id;
      const wait = throttle(caller);
      if (wait !== null)
        return {
          ok: false,
          code: "RATE_LIMITED",
          message: "Too many tool calls; try again shortly",
          status: 429,
          retryAfter: wait,
        };

      const started = performance.now();
      const tool = registry.get(toolOfListedName(name));
      // The agent's intent (PRD 113, part B) never reaches the tool.
      const taken = takeContext(input);
      const finish = async (outcome: CallOutcome) => {
        await record({
          tool: tool?.name ?? name,
          caller,
          source,
          durationMs: Math.round(performance.now() - started),
          outcome,
          input: taken.input,
          intent: taken.intent,
          toolAudience: tool?.audience ?? null,
        });
        return outcome;
      };
      if (!tool) return finish(missing);

      const [row] = await db
        .select()
        .from(settings)
        .where(eq(settings.name, tool.name))
        .limit(1);
      if (!isEnabled(tool, row)) return finish(missing);
      if (caller.adminApiKey) {
        const scopeCheck = adminKeyCanUseTool(caller.adminApiKey.scopes, tool);
        if (!scopeCheck.ok) {
          options.security?.recordEvent({
            surface: "admin_mcp",
            eventType:
              scopeCheck.missing === "admin:destructive"
                ? "destructive_blocked"
                : "insufficient_scope",
            keyPrefix: caller.adminApiKey.prefix,
            clientIp: caller.ip,
            pathOrTool: tool.name,
            detail: `Missing required scope "${scopeCheck.missing}"`,
          });
          return finish(
            failure(
              "FORBIDDEN",
              `This admin API key lacks the required "${scopeCheck.missing}" scope for ${tool.name}`,
              403,
            ),
          );
        }
      }
      const admitted = admit(tool, caller.session, taken.input);
      if (!admitted.ok) return finish(admitted);
      const toolWait =
        userId === undefined ? null : toolCounters.get(tool.name)?.take(userId);
      if (toolWait != null)
        return finish({
          ok: false,
          code: "RATE_LIMITED",
          message: `This tool allows ${tool.limit?.limit} calls per user every ${Math.round((tool.limit?.windowMs ?? 0) / 60_000)} minutes; try again later`,
          status: 429,
          retryAfter: toolWait,
        });
      const destructiveNeedsApproval =
        Boolean(caller.adminApiKey) &&
        tool.annotations.destructiveHint &&
        !tool.noApproval &&
        ((await options.security?.getPolicy())
          ?.requireApprovalForDestructiveMcp ??
          false);
      if (modeOf(tool, row) === "approval" || destructiveNeedsApproval)
        return finish({
          ok: true,
          result: await propose(tool, admitted.input, caller, source),
        });
      return finish(await run(tool, admitted.input, caller, source));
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
            mode: modeOf(tool, row),
            writes: !tool.annotations.readOnlyHint,
            ...(tool.needsApproval ? { approvalOnly: true } : {}),
            ...(tool.noApproval ? { noApproval: true } : {}),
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
      let mode =
        change.mode ??
        (change.enabled === undefined
          ? modeOf(tool, row)
          : change.enabled
            ? "on"
            : "off");
      if (mode === "approval" && tool.annotations.readOnlyHint)
        throw new HTTPException(400, {
          message: "Only tools that write can wait for approval",
        });
      if (mode === "approval" && tool.noApproval)
        throw new HTTPException(400, {
          message:
            "This tool only changes the job queue, so it's off or on: what the agent does for a job waits for approval under each tool's own mode",
        });
      if (mode === "on" && tool.needsApproval) {
        if (change.mode === "on")
          throw new HTTPException(400, {
            message: "This tool always waits for an admin's approval",
          });
        mode = "approval";
      }
      const values = {
        enabled: mode !== "off",
        requiresApproval: mode === "approval",
        description,
        updatedBy: adminId,
        updatedAt: now(),
      };
      await db
        .insert(settings)
        .values({ name, ...values })
        .onConflictDoUpdate({ target: settings.name, set: values });
      const list = await this.adminList();
      const updated = list.tools.find((entry) => entry.name === name);
      if (!updated) throw new HTTPException(404, { message: "No such tool" });
      return updated;
    },

    /** Proposals, newest first, and how many wait for a decision. */
    async proposals(query: {
      status?: "pending" | "decided";
      limit: number;
    }): Promise<AgentProposalList> {
      const fresh = gte(
        proposals.createdAt,
        new Date(now().getTime() - agentProposalLimits.days * dayMs),
      );
      const waiting = and(eq(proposals.status, "pending"), fresh);
      const where =
        query.status === "pending"
          ? waiting
          : query.status === "decided"
            ? sql`not (${waiting})`
            : undefined;
      const [list, [pending]] = await Promise.all([
        proposalRows(where, query.limit),
        db.select({ count: count() }).from(proposals).where(waiting),
      ]);
      return { proposals: list, pending: pending?.count ?? 0 };
    },

    /**
     * Runs a pending proposal's tool with the input the agent sent, and
     * stores the outcome. A starter tool runs as the approving admin. A
     * buyer's tool runs as the person who asked, in the organisation they
     * asked from, checked again now (still here, not banned, still allowed
     * the tool, still a member there); its audit entry names the approving
     * admin beside them, with the address and browser they asked from.
     */
    async approve(id: string, caller: AgentCaller): Promise<AgentProposal> {
      const session = caller.session;
      if (!session) throw new HTTPException(401, { message: "Sign in" });
      const row = await claim(id, "approved", session.user.id, null);
      const tool = registry.get(row.tool);
      const parsed = tool?.input.safeParse(row.input);
      const started = performance.now();
      let runner = caller;
      let outcome: CallOutcome;
      if (!tool)
        outcome = failure("NOT_FOUND", "This tool no longer exists", 404);
      else if (!parsed?.success)
        outcome = failure(
          "INVALID_INPUT",
          "The input no longer fits the tool",
          400,
        );
      else if (!buyersTools.has(tool.name))
        outcome = await run(tool, parsed.data, caller, "api");
      else {
        const asker = await proposer(row.userId, row.organizationId);
        // Only what was kept when they asked; nothing stands in for it.
        const headers = new Headers();
        if (row.ipAddress) headers.set(CLIENT_IP_HEADER, row.ipAddress);
        if (row.userAgent) headers.set("user-agent", row.userAgent);
        runner = { session: asker, headers, ip: caller.ip };
        const admitted = asker ? admit(tool, asker, row.input) : null;
        if (!asker || !admitted)
          outcome = failure(
            "FORBIDDEN",
            "The person who asked no longer has access, so it didn't run",
            403,
          );
        else if (!admitted.ok)
          outcome = failure(
            admitted.code,
            `The person who asked can't use this tool any more (${admitted.message}), so it didn't run`,
            admitted.status,
          );
        else if (!(await stillIn(asker.user.id, row.organizationId)))
          outcome = failure(
            "FORBIDDEN",
            "The person who asked is no longer a member of the organisation they asked from, so it didn't run",
            403,
          );
        else
          outcome = await run(tool, admitted.input, runner, "api", {
            by: { id: session.user.id, email: session.user.email },
            organizationId: row.organizationId,
          });
      }
      // Logged as run from Admin → Agents (PRD 113).
      if (tool)
        await record({
          tool: tool.name,
          caller: { ...runner, client: "admin" },
          source: "api",
          durationMs: Math.round(performance.now() - started),
          outcome,
        });
      await db
        .update(proposals)
        .set(
          outcome.ok
            ? { result: outcome.result ?? null }
            : {
                // Past its time limit, a write may still have landed.
                status:
                  outcome.code === "OUTCOME_UNKNOWN" ? "unknown" : "failed",
                errorCode: outcome.code,
                errorMessage: outcome.message,
              },
        )
        .where(eq(proposals.id, id));
      const proposal = await readProposal(id);
      if (!proposal)
        throw new HTTPException(404, { message: "No such proposal" });
      return proposal;
    },

    async decline(id: string, adminId: string, reason: string | null) {
      await claim(id, "declined", adminId, reason || null);
      const proposal = await readProposal(id);
      if (!proposal)
        throw new HTTPException(404, { message: "No such proposal" });
      return proposal;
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
        // A sample call's caller is a sample person (PRD 113, part A2).
        user: user
          ? { id: user.id, name: user.name, email: user.email }
          : sampleCallerOf(call.callerKey),
        audience: agentToolAudienceSchema.catch("public").parse(call.audience),
        source: agentToolSourceSchema.catch("api").parse(call.source),
        ok: call.ok,
        durationMs: call.durationMs,
        errorCode: call.errorCode,
        harness: call.harness,
        sessionKey: call.sessionKey,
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
