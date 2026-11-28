import type {
  AgentToolAnnotations,
  AgentToolAudience,
  AgentToolDescriptor,
  AgentToolErrorCode,
} from "@repo/contracts";
import { agentToolNameSchema, opensAdmin } from "@repo/contracts";
import { z } from "zod";
import type { Session } from "../../lib/context.js";

/** Who is calling: the Better Auth session (or none) and the request's headers. */
export type AgentCaller = {
  session: Session | null;
  headers: Headers;
  ip: string;
};

export type AgentToolContext<A extends AgentToolAudience> = {
  // user and admin tools only run with a session.
  session: A extends "public" ? Session | null : Session;
  headers: Headers;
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
    readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503,
  ) {
    super(message);
    this.name = "AgentToolFailure";
  }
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

export function describe(
  tool: AgentTool,
  description: string | null,
): AgentToolDescriptor {
  return {
    name: tool.name,
    title: tool.title,
    description: description || tool.description,
    audience: tool.audience,
    inputSchema: inputJsonSchema(tool.input),
    annotations: tool.annotations,
  };
}

/** Checks the tools once at start-up: snake_case, unique, object input. */
export function createRegistry(tools: AgentTool[]) {
  const byName = new Map<string, AgentTool>();
  for (const tool of tools) {
    if (!agentToolNameSchema.safeParse(tool.name).success)
      throw new Error(`Agent tool ${tool.name} needs a snake_case name`);
    if (byName.has(tool.name))
      throw new Error(`Agent tool ${tool.name} is defined twice`);
    if (inputJsonSchema(tool.input).type !== "object")
      throw new Error(`Agent tool ${tool.name} needs an object input`);
    byName.set(tool.name, tool);
  }
  return {
    all: [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
    get: (name: string) => byName.get(name),
  };
}
export type AgentToolRegistry = ReturnType<typeof createRegistry>;
