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

// What a tool that writes does when an agent calls it (PRD 51): nothing (off),
// queue the call for an admin to approve (approval), or run it (on).
export const agentToolModes = ["off", "approval", "on"] as const;
export const agentToolModeSchema = z.enum(agentToolModes);
export type AgentToolMode = (typeof agentToolModes)[number];

export const agentProposalLimits = {
  // A proposal nobody decided within this many days expires.
  days: 7,
  reasonMax: 500,
  pageSize: 100,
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
  // A tool that writes ran past its time limit and may still finish: check
  // before calling it again (PRD 105, part C1).
  "OUTCOME_UNKNOWN",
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
  // off, approval or on; read-only tools are only ever off or on.
  mode: agentToolModeSchema,
  // Tools that write start disabled until an admin turns them on.
  writes: z.boolean(),
  // A write that always waits for approval: never "on" (PRD 72).
  approvalOnly: z.boolean().optional(),
  // A write that never waits for approval: only off or on (PRD 152).
  noApproval: z.boolean().optional(),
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
    // Takes precedence over enabled. approval is for tools that write.
    mode: agentToolModeSchema.optional(),
    // null or "" goes back to the description in code.
    description: z
      .string()
      .trim()
      .max(agentToolLimits.descriptionMax)
      .nullable()
      .optional(),
  })
  .refine(
    (value) =>
      value.enabled !== undefined ||
      value.mode !== undefined ||
      value.description !== undefined,
    "Change the mode or the description",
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
  // The harness it came from and its agent session (PRD 113).
  harness: z.string().nullable(),
  sessionKey: z.string().nullable(),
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

// Proposals (PRD 51): a call to a tool in approval mode, waiting for an admin.
export const agentProposalStatuses = [
  "pending",
  "approved",
  "declined",
  "failed",
  "expired",
  // Approved, but the tool ran past its time limit: it may have finished.
  "unknown",
] as const;
export const agentProposalStatusSchema = z.enum(agentProposalStatuses);
export type AgentProposalStatus = (typeof agentProposalStatuses)[number];

const proposalPerson = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
});
export const agentProposalSchema = z.object({
  id: z.string(),
  tool: z.string(),
  toolTitle: z.string(),
  input: z.record(z.string(), z.unknown()),
  // Who asked: the user the agent acts for.
  user: proposalPerson.nullable(),
  source: agentToolSourceSchema,
  status: agentProposalStatusSchema,
  // The tool's result once approved, or why it failed.
  result: z.unknown().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  reason: z.string().nullable(),
  decidedBy: proposalPerson.nullable(),
  decidedAt: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
});
export type AgentProposal = z.infer<typeof agentProposalSchema>;
export const agentProposalListSchema = z.object({
  proposals: z.array(agentProposalSchema),
  // Waiting for a decision, whatever the filter.
  pending: z.number().int(),
});
export type AgentProposalList = z.infer<typeof agentProposalListSchema>;
export const agentProposalQuerySchema = z.object({
  status: z.enum(["pending", "decided"]).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(agentProposalLimits.pageSize)
    .default(50),
});
export const agentProposalDeclineSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(agentProposalLimits.reasonMax)
    .nullable()
    .optional(),
});
// What an agent gets back when its call waits for approval.
export const agentProposalPendingSchema = z.object({
  status: z.literal("pending"),
  proposalId: z.string(),
  message: z.string(),
});
