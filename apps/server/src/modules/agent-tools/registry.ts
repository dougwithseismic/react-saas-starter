import type {
  AgentToolAnnotations,
  AgentToolAudience,
  AgentToolDescriptor,
  AgentToolErrorCode,
} from "@repo/contracts";
import {
  agentToolNameSchema,
  contextParameter,
  isReadOnly,
  mcpAnalyticsLimits,
  opensAdmin,
  readOnlyMessage,
  safeKeyName,
} from "@repo/contracts";
import { z } from "zod";
import type { AuditAlso, Session } from "../../lib/context.js";
import type { AuthenticatedAdminApiKey } from "../admin-api/service.js";
import type { McpRequestInfo } from "./mcp.js";

/** Who is calling: the Better Auth session (or none) and the request's headers. */
export type AgentCaller = {
  session: Session | null;
  headers: Headers;
  ip: string;
  // The MCP request a call came in, for its client and harness (PRD 113).
  request?: McpRequestInfo;
  // Which of the site's own clients made a REST call (X-Agent-Client: admin
  // or webmcp), for its harness; admin only from an admin. MCP calls never
  // have one.
  client?: string | null;
  // Set when an MCP call authenticates with a scoped Admin API key (PRD 172),
  // constraining visible and callable tools to its granted scopes.
  adminApiKey?: AuthenticatedAdminApiKey;
};

export type AgentToolContext<A extends AgentToolAudience> = {
  // user and admin tools only run with a session.
  session: A extends "public" ? Session | null : Session;
  headers: Headers;
  /**
   * Another audit entry the call makes besides its own (a draft form made
   * with an overlay), recorded with it once the call succeeds.
   */
  auditAlso: (entry: AuditAlso) => void;
  /**
   * The organisation a buyer's own tool acts in, settled by the registry
   * (an approved proposal's, else the caller's) so its audit entry names
   * it too. The starter's tools don't read it.
   */
  organizationId?: string | null;
  /**
   * Who called, for a tool that keeps it with what it stores
   * (request_capability, PRD 113 part B): their client, harness and
   * session come from here. Tools that act for a person read `session`.
   */
  caller?: AgentCaller;
};

export type AgentTool<
  S extends z.ZodType = z.ZodType,
  A extends AgentToolAudience = AgentToolAudience,
> = {
  name: string;
  title: string;
  description: string;
  audience: A;
  input: S;
  annotations: AgentToolAnnotations;
  // Whether viewers may call it; by default, when it only reads. False for a
  // read that costs money.
  viewers?: boolean;
  // Whether it's on until an admin says otherwise; by default, when it only
  // reads. True for a write agents need to be able to make, like asking
  // for a capability.
  on?: boolean;
  /**
   * What a read-only account gets back (PRD 114). By default its answer
   * has emails, people's names, IP addresses and browsers masked, like the
   * admin panel; "content" is for a tool that reads the site's own words
   * (pages, answers, the handbook, forms' questions), where only who did
   * what is masked. A tool whose answer holds what people wrote masks it
   * in its handler too.
   */
  demo?: "people" | "content";
  // Calls per signed-in user, on top of the limits every tool shares.
  limit?: CallLimits;
  /**
   * A write that never runs straight away: turned on, every call waits for
   * an admin's approval, and it can't be set to run without one (the
   * status page's incident drafts, PRD 72).
   */
  needsApproval?: true;
  /**
   * A write that never waits for approval: it's off or on. For a tool that
   * only changes bookkeeping agents need, like claiming a job (PRD 152),
   * whose real work goes through other tools' modes.
   */
  noApproval?: true;
  handler: (
    input: z.output<S>,
    context: AgentToolContext<A>,
  ) => Promise<unknown>;
};

/** Declares a tool with its input typed from the schema. */
export function defineTool<S extends z.ZodType, A extends AgentToolAudience>(
  tool: AgentTool<S, A>,
): AgentTool {
  return tool as unknown as AgentTool;
}

/** A tool with no input. */
export const noInput = z.object({}).strict();

export function audienceOf(session: Session | null): AgentToolAudience {
  if (!session) return "public";
  return opensAdmin(session.user.role) ? "admin" : "user";
}

const rank: Record<AgentToolAudience, number> = {
  public: 0,
  user: 1,
  admin: 2,
};
export function canUse(caller: AgentToolAudience, tool: AgentToolAudience) {
  return rank[caller] >= rank[tool];
}

/** A typed failure a tool call answers with, and its HTTP status. */
export class AgentToolFailure extends Error {
  constructor(
    readonly code: AgentToolErrorCode,
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503 | 504,
  ) {
    super(message);
    this.name = "AgentToolFailure";
  }
}

/** Whether viewers may call it: by default, when it only reads. */
export const viewersMay = (tool: AgentTool) =>
  tool.viewers ?? tool.annotations.readOnlyHint;

/**
 * Whether this caller may call this tool, once it's found and enabled,
 * with this input: its audience (401 signed out, 403 not an admin), viewers
 * kept to the tools they may use, then the input checked by its schema.
 * The test helper for tools in apps/server/src/app checks with this too.
 */
export function admit(
  tool: AgentTool,
  session: Session | null,
  input: unknown,
):
  | { ok: true; input: unknown }
  | {
      ok: false;
      code: AgentToolErrorCode;
      message: string;
      status: AgentToolFailure["status"];
    } {
  const audience = audienceOf(session);
  if (!canUse(audience, tool.audience))
    return audience === "public"
      ? {
          ok: false,
          code: "UNAUTHORIZED",
          message: "Sign in to use this tool",
          status: 401,
        }
      : {
          ok: false,
          code: "FORBIDDEN",
          message: "Only admins can use this tool",
          status: 403,
        };
  if (isReadOnly(session?.user.role) && !viewersMay(tool))
    return {
      ok: false,
      code: "FORBIDDEN",
      message: readOnlyMessage,
      status: 403,
    };
  const parsed = tool.input.safeParse(input ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // Keys are the caller's text, so only ones that look like names are
    // repeated back; the log (PRD 113) and the agent get the same message.
    const path = (issue?.path ?? []).map((part) =>
      typeof part === "number" ? String(part) : safeKeyName(part),
    );
    const where = path.length ? `${path.join(".")}: ` : "";
    const keys = issue?.code === "unrecognized_keys" ? issue.keys : null;
    const message = keys
      ? `Unrecognized ${keys.length === 1 ? "key" : "keys"}: ${keys
          .slice(0, 5)
          .map((key) => `"${safeKeyName(key)}"`)
          .join(", ")}${keys.length > 5 ? ` and ${keys.length - 5} more` : ""}`
      : (issue?.message ?? "Check the input");
    return {
      ok: false,
      code: "INVALID_INPUT",
      message: `${where}${message}`,
      status: 400,
    };
  }
  return { ok: true, input: parsed.data };
}

/** The tool's input as JSON Schema (draft 2020-12), without the $schema key. */
export function inputJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return rest;
}

/**
 * The tool as callers see it. With `context` (PRD 113, part B) its input
 * offers the optional `context` argument for the person's intent, which
 * the call takes off before the tool sees its input.
 */
export function describe(
  tool: AgentTool,
  description: string | null,
  { context = false }: { context?: boolean } = {},
): AgentToolDescriptor {
  const inputSchema = inputJsonSchema(tool.input);
  return {
    name: tool.name,
    title: tool.title,
    description: description || tool.description,
    audience: tool.audience,
    inputSchema: context ? withContext(inputSchema) : inputSchema,
    annotations: tool.annotations,
  };
}

function withContext(schema: Record<string, unknown>) {
  const properties = (schema.properties ?? {}) as Record<string, unknown>;
  return {
    ...schema,
    properties: {
      ...properties,
      [contextParameter.name]: {
        type: "string",
        maxLength: mcpAnalyticsLimits.intentMax,
        description: contextParameter.description,
      },
    },
  };
}

/**
 * The `context` argument taken off a call's input (PRD 113, part B): the
 * input the tool sees, and the intent as the agent sent it (analytics
 * cleans, redacts and cuts it), or null. Input that isn't an object, or
 * has no `context`, goes on as it came.
 */
export function takeContext(input: unknown): {
  input: unknown;
  intent: string | null;
} {
  if (
    input === null ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !Object.hasOwn(input, contextParameter.name)
  )
    return { input, intent: null };
  const { [contextParameter.name]: context, ...rest } = input as Record<
    string,
    unknown
  >;
  return { input: rest, intent: typeof context === "string" ? context : null };
}

/** Checks the tools once at start-up: snake_case, unique, object input. */
export function createRegistry(tools: AgentTool[]) {
  const byName = new Map<string, AgentTool>();
  for (const tool of tools) {
    if (!agentToolNameSchema.safeParse(tool.name).success)
      throw new Error(`Agent tool ${tool.name} needs a snake_case name`);
    if (byName.has(tool.name))
      throw new Error(`Agent tool ${tool.name} is defined twice`);
    const inputSchema = inputJsonSchema(tool.input);
    if (inputSchema.type !== "object")
      throw new Error(`Agent tool ${tool.name} needs an object input`);
    // A call's `context` is the agent's intent (PRD 113), never a tool's.
    if (
      Object.hasOwn(
        (inputSchema.properties ?? {}) as object,
        contextParameter.name,
      )
    )
      throw new Error(
        `Agent tool ${tool.name} can't take "${contextParameter.name}": it's the agent's intent`,
      );
    byName.set(tool.name, tool);
  }
  return {
    all: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
    get: (name: string) => byName.get(name),
  };
}
export type AgentToolRegistry = ReturnType<typeof createRegistry>;

export type CallLimits = { limit: number; windowMs: number };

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
