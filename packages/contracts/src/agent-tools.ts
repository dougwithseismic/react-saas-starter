import { z } from "zod";

// Agent tools (PRD 29): one registry on the server, exposed to browser agents
// through WebMCP and to remote agents through the MCP endpoint.

export const agentToolAudiences = ["public", "user", "admin"] as const;
export const agentToolAudienceSchema = z.enum(agentToolAudiences);
export type AgentToolAudience = (typeof agentToolAudiences)[number];

export const agentToolNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,63}$/, "Use a snake_case tool name");

export const agentToolLimits = {
  // Calls are counted and listed over this many days, then pruned.
  days: 30,
  descriptionMax: 1000,
  logPageSize: 100,
} as const;

// MCP tool annotations. WebMCP has readOnlyHint and consequentialHint; the
// browser marks every tool that isn't read-only as consequential.
export const agentToolAnnotationsSchema = z.object({
  readOnlyHint: z.boolean(),
  destructiveHint: z.boolean(),
  idempotentHint: z.boolean().optional(),
  openWorldHint: z.boolean().optional(),
});
export type AgentToolAnnotations = z.infer<typeof agentToolAnnotationsSchema>;

export const agentToolDescriptorSchema = z.object({
  name: agentToolNameSchema,
  title: z.string(),
  description: z.string(),
  audience: agentToolAudienceSchema,
  // JSON Schema (draft 2020-12) for the tool's input object.
  inputSchema: z.record(z.string(), z.unknown()),
  annotations: agentToolAnnotationsSchema,
});
export type AgentToolDescriptor = z.infer<typeof agentToolDescriptorSchema>;
export const agentToolListSchema = z.object({
  tools: z.array(agentToolDescriptorSchema),
  // Where agents outside the browser connect: the MCP host when one is set,
  // else this path on the API.
  mcpPath: z.string().optional(),
  mcpUrl: z.string().nullable().optional(),
});

export const agentToolCallInputSchema = z.object({
  input: z.record(z.string(), z.unknown()).default({}),
});

export const agentToolErrorCodes = [
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "INVALID_INPUT",
  "CONFLICT",
  "RATE_LIMITED",
  "TOOL_ERROR",
  "INTERNAL_ERROR",
] as const;
export const agentToolErrorCodeSchema = z.enum(agentToolErrorCodes);
export type AgentToolErrorCode = (typeof agentToolErrorCodes)[number];
export const agentToolErrorSchema = z.object({
  code: agentToolErrorCodeSchema,
  message: z.string(),
  requestId: z.string().optional(),
});
export type AgentToolError = z.infer<typeof agentToolErrorSchema>;

export const agentToolCallResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), result: z.unknown() }),
  z.object({ ok: z.literal(false), error: agentToolErrorSchema }),
]);
export type AgentToolCallResult = z.infer<typeof agentToolCallResultSchema>;

// Where a call came in: the REST call route (browser agents and the admin's
// runner) or the MCP endpoint.
export const agentToolSources = ["api", "mcp"] as const;
export const agentToolSourceSchema = z.enum(agentToolSources);

export const adminAgentToolSchema = agentToolDescriptorSchema.extend({
  enabled: z.boolean(),
  // Tools that write start disabled until an admin turns them on.
  writes: z.boolean(),
  defaultDescription: z.string(),
  descriptionOverride: z.string().nullable(),
  calls: z.number().int(),
  errors: z.number().int(),
  lastCalledAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type AdminAgentTool = z.infer<typeof adminAgentToolSchema>;
export const adminAgentToolListSchema = z.object({
  tools: z.array(adminAgentToolSchema),
  days: z.number().int(),
  mcpPath: z.string(),
  // The endpoint's own address, when it has a host of its own.
  mcpUrl: z.url().nullable(),
});
export type AdminAgentToolList = z.infer<typeof adminAgentToolListSchema>;

export const agentToolSettingUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    // null or "" goes back to the description in code.
    description: z
      .string()
      .trim()
      .max(agentToolLimits.descriptionMax)
      .nullable()
      .optional(),
  })
  .refine(
    (value) => value.enabled !== undefined || value.description !== undefined,
    "Change enabled or the description",
  );
export type AgentToolSettingUpdate = z.infer<
  typeof agentToolSettingUpdateSchema
>;

export const agentToolCallLogEntrySchema = z.object({
  id: z.string(),
  tool: z.string(),
  user: z
    .object({ id: z.string(), name: z.string(), email: z.string() })
    .nullable(),
  audience: agentToolAudienceSchema,
  source: agentToolSourceSchema,
  ok: z.boolean(),
  durationMs: z.number().int(),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
});
export type AgentToolCallLogEntry = z.infer<typeof agentToolCallLogEntrySchema>;
export const agentToolCallLogSchema = z.object({
  calls: z.array(agentToolCallLogEntrySchema),
});
export const agentToolCallLogQuerySchema = z.object({
  tool: agentToolNameSchema.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(agentToolLimits.logPageSize)
    .default(50),
});

export const agentToolStatsSchema = z.object({
  days: z.array(z.string()),
  activity: z.array(
    z.object({
      date: z.string(),
      calls: z.number().int(),
      errors: z.number().int(),
    }),
  ),
  totals: z.object({
    calls: z.number().int(),
    errors: z.number().int(),
    users: z.number().int(),
    mcp: z.number().int(),
  }),
});
export type AgentToolStats = z.infer<typeof agentToolStatsSchema>;
