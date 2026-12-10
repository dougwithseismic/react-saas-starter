import { z } from "zod";

/**
 * Jobs for your agent (PRD 152, part A): work an automation's "Ask your
 * agent" step or a schedule leaves for the site's own agent, which claims it
 * over MCP the next time it checks in. There's no model key on the server:
 * a job waits until an agent claims it, and whatever the agent does for it
 * goes through each tool's own Off / Approval / On mode.
 */
export const agentJobLimits = {
  /** An automation step's or a schedule's instructions. */
  instructionsMax: 2000,
  /** A schedule's name. */
  nameMax: 80,
  /** What the agent says it did. */
  summaryMax: 2000,
  schedules: 20,
  /** Jobs waiting at once; an automation step past it is skipped. */
  waiting: 500,
  /** How long a claim holds before another agent may take the job. */
  leaseMinutes: 30,
  /** Claims without a finish before the job fails. */
  claims: 3,
  /** A job nobody finishes this long after it was left expires. */
  waitDays: 14,
  /** Finished jobs are kept this long. */
  keepDays: 90,
  /** One page of the run log. */
  page: 50,
} as const;

export const agentJobStatuses = [
  "waiting",
  "claimed",
  "done",
  "failed",
  "cancelled",
  "expired",
] as const;
export const agentJobStatusSchema = z.enum(agentJobStatuses);
export type AgentJobStatus = z.infer<typeof agentJobStatusSchema>;
export const agentJobStatusLabels: Record<AgentJobStatus, string> = {
  waiting: "Waiting",
  claimed: "Claimed",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
  expired: "Expired",
};
/** Still to do: an admin may cancel these. */
export const openAgentJobStatuses = [
  "waiting",
  "claimed",
] as const satisfies readonly AgentJobStatus[];

export const agentJobSourceSchema = z.enum(["automation", "schedule"]);
export type AgentJobSource = z.infer<typeof agentJobSourceSchema>;

export const agentJobCadenceSchema = z.enum(["daily", "weekly"]);
export type AgentJobCadence = z.infer<typeof agentJobCadenceSchema>;

export const agentJobInstructionsSchema = z
  .string()
  .trim()
  .min(1, "Say what your agent should do")
  .max(
    agentJobLimits.instructionsMax,
    `At most ${agentJobLimits.instructionsMax.toLocaleString("en-GB")} characters`,
  );

export const agentJobScheduleInputSchema = z.object({
  name: z.string().trim().min(1, "Give it a name").max(agentJobLimits.nameMax),
  instructions: agentJobInstructionsSchema,
  cadence: agentJobCadenceSchema,
  /** 0 is Sunday … 6 Saturday; read only when weekly. */
  weekday: z.number().int().min(0).max(6),
  /** The hour in UTC: the site has no time zone setting. */
  hour: z.number().int().min(0).max(23),
  enabled: z.boolean(),
});
export type AgentJobScheduleInput = z.infer<typeof agentJobScheduleInputSchema>;
export const agentJobScheduleUpdateSchema =
  agentJobScheduleInputSchema.partial();
export type AgentJobScheduleUpdate = z.infer<
  typeof agentJobScheduleUpdateSchema
>;

export const agentJobScheduleSchema = agentJobScheduleInputSchema.extend({
  id: z.string(),
  /** When it next leaves a job; null while it's off. */
  nextDueAt: z.string().nullable(),
  /** Its newest job, to see whether the last one was done. */
  lastJob: z
    .object({
      id: z.string(),
      status: agentJobStatusSchema,
      createdAt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentJobSchedule = z.infer<typeof agentJobScheduleSchema>;
export const agentJobScheduleListSchema = z.object({
  schedules: z.array(agentJobScheduleSchema),
  limit: z.number().int(),
});
export type AgentJobScheduleList = z.infer<typeof agentJobScheduleListSchema>;

export const agentJobSchema = z.object({
  id: z.string(),
  status: agentJobStatusSchema,
  source: agentJobSourceSchema,
  /** The schedule's name, or the automation's, as it was when it was left. */
  title: z.string(),
  scheduleId: z.string().nullable(),
  flowId: z.string().nullable(),
  /** The automation step that left it. */
  stepId: z.string().nullable(),
  instructions: z.string(),
  /** Who an automation's job is about; null for a schedule's. */
  person: z
    .object({
      id: z.string().nullable(),
      name: z.string().nullable(),
      email: z.string(),
    })
    .nullable(),
  /** When it came due: when it was left, or the schedule's time. */
  dueAt: z.string(),
  claims: z.number().int(),
  /** Whose token claimed it last. */
  claimedBy: z
    .object({ id: z.string(), name: z.string(), email: z.string() })
    .nullable(),
  claimedAt: z.string().nullable(),
  leaseUntil: z.string().nullable(),
  finishedAt: z.string().nullable(),
  /** What the agent said it did, or why it ended. */
  summary: z.string().nullable(),
  createdAt: z.string(),
});
export type AgentJob = z.infer<typeof agentJobSchema>;

export const agentJobListQuerySchema = z.object({
  status: agentJobStatusSchema.optional(),
  /** The last job of the page before: the next page starts after it. */
  after: z.string().min(1).max(200).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(agentJobLimits.page)
    .default(agentJobLimits.page),
});
export type AgentJobListQuery = z.infer<typeof agentJobListQuerySchema>;
export const agentJobListSchema = z.object({
  jobs: z.array(agentJobSchema),
  /** How many jobs have each status now. */
  counts: z.record(agentJobStatusSchema, z.number().int()),
  /** Pass as `after` for the next page; null on the last. */
  next: z.string().nullable(),
});
export type AgentJobList = z.infer<typeof agentJobListSchema>;

/** "Daily at 08:00 UTC", "Mondays at 08:00 UTC". */
export function agentJobScheduleText(
  schedule: Pick<AgentJobScheduleInput, "cadence" | "weekday" | "hour">,
) {
  const at = `${String(schedule.hour).padStart(2, "0")}:00 UTC`;
  if (schedule.cadence === "daily") return `Daily at ${at}`;
  const days = [
    "Sundays",
    "Mondays",
    "Tuesdays",
    "Wednesdays",
    "Thursdays",
    "Fridays",
    "Saturdays",
  ];
  return `${days[schedule.weekday] ?? "Mondays"} at ${at}`;
}

/**
 * The first time after `after` the schedule comes due: on the hour, in UTC,
 * any day or its weekday.
 */
export function nextAgentJobDue(
  schedule: Pick<AgentJobScheduleInput, "cadence" | "weekday" | "hour">,
  after: Date,
): Date {
  const at = new Date(
    Date.UTC(
      after.getUTCFullYear(),
      after.getUTCMonth(),
      after.getUTCDate(),
      schedule.hour,
    ),
  );
  while (
    at.getTime() <= after.getTime() ||
    (schedule.cadence === "weekly" && at.getUTCDay() !== schedule.weekday)
  )
    at.setUTCDate(at.getUTCDate() + 1);
  return at;
}
