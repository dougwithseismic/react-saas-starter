/*
 * Support's Reports (PRD 143, part B1): how the team is doing over the
 * last 7, 30 or 90 days. One function on the server builds these figures
 * and the CSV is written from them, so the two can't disagree.
 *
 * Routes (admins; the read-only demo reads):
 * - `GET /api/admin/support/reports?days=30`
 * - `GET /api/admin/support/reports.csv?days=30`
 *
 * Times are minutes counted in office hours (PRD 140 B1), every minute
 * when there are none. Medians and 90th percentiles are nearest-rank.
 */
import { z } from "zod";

export const supportReportDays = [7, 30, 90] as const;
export type SupportReportDays = (typeof supportReportDays)[number];
export const supportReportDefaultDays: SupportReportDays = 30;

/** `?days=` as a URL carries it: 7, 30 or 90, else 30. */
export const supportReportDaysSchema = z.coerce
  .number()
  .pipe(z.union([z.literal(7), z.literal(30), z.literal(90)]))
  .catch(supportReportDefaultDays);

/** The routes' query: the last 7, 30 or 90 days (30 by default). */
export const supportReportQuerySchema = z.object({
  days: z.enum(["7", "30", "90"]).optional(),
});

/** A spread of times in minutes; null when nothing was timed. */
export const supportReportTimesSchema = z.object({
  /** How many were timed. */
  count: z.number().int(),
  median: z.number().nullable(),
  p90: z.number().nullable(),
});
export type SupportReportTimes = z.infer<typeof supportReportTimesSchema>;

export const supportReportRatingsSchema = z.object({
  good: z.number().int(),
  okay: z.number().int(),
  bad: z.number().int(),
  /** Good out of all, 0 to 1; null with none. */
  goodShare: z.number().nullable(),
});
export type SupportReportRatings = z.infer<typeof supportReportRatingsSchema>;

export const supportReportDaySchema = z.object({
  /** The day on the office hours' clock (UTC with none), YYYY-MM-DD. */
  date: z.string(),
  /** Conversations started that day. */
  started: z.number().int(),
  /** Replies the team (the agent included) sent that day. */
  replies: z.number().int(),
  /** Conversations resolved that day. */
  resolved: z.number().int(),
});
export type SupportReportDay = z.infer<typeof supportReportDaySchema>;

export const supportReportPersonSchema = z.object({
  /** The teammate's id; null for the agent's row. */
  id: z.string().nullable(),
  name: z.string(),
  /** The agent (PRD 142): its replies, whoever's token it used. */
  agent: z.boolean(),
  /**
   * Conversations started in the range that they have now (the inbox
   * keeps no history of who had what); for the agent, those it replied in.
   */
  conversations: z.number().int(),
  /** Replies they wrote in the range. */
  replies: z.number().int(),
  /** The median first response where theirs was the first reply. */
  firstResponseMedian: z.number().nullable(),
  /** Ratings given in the range while they had the conversation. */
  ratings: supportReportRatingsSchema,
});
export type SupportReportPerson = z.infer<typeof supportReportPersonSchema>;

export const supportReportSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  /** The first and last day of the range, YYYY-MM-DD. */
  from: z.string(),
  to: z.string(),
  /** The clock the days and times are on: the office hours' zone, or UTC. */
  timezone: z.string(),
  /** Whether times count office hours only (false: every minute). */
  officeHours: z.boolean(),
  /** Conversations started in the range. */
  conversations: z.number().int(),
  /** Of those, the ones with a customer's message and no reply yet. */
  notAnswered: z.number().int(),
  /** From the customer's first message to the team's first reply after it. */
  firstResponse: supportReportTimesSchema,
  /** From the customer's first message to the first time it was resolved. */
  resolve: supportReportTimesSchema,
  /** Ratings given in the range. */
  ratings: supportReportRatingsSchema,
  /** Every day in the range, oldest first. */
  byDay: z.array(supportReportDaySchema),
  /** Each admin, anyone else with replies or conversations, then the agent. */
  people: z.array(supportReportPersonSchema),
});
export type SupportReport = z.infer<typeof supportReportSchema>;

/** The CSV's file name: `support-report-<from>-<to>.csv`. */
export const supportReportCsvName = (report: { from: string; to: string }) =>
  `support-report-${report.from}-${report.to}.csv`;

/**
 * Minutes as people read them: "under a minute", "12 min", "3 h 5 min",
 * "2 d 4 h"; "–" for none.
 */
export function supportReportMinutes(minutes: number | null) {
  if (minutes === null) return "–";
  if (minutes < 1) return "under a minute";
  const whole = Math.round(minutes);
  if (whole < 60) return `${whole} min`;
  const hours = Math.floor(whole / 60);
  if (hours < 24) {
    const rest = whole % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} d ${rest} h` : `${days} d`;
}
