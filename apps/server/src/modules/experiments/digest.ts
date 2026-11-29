/*
 * The daily email to admins about experiments that need a decision (PRD 26
 * part B): the same flags the dashboard shows, once a day after `hour` UTC.
 * A row in `job_runs` claims the day with one conditional upsert, so restarts
 * and extra replicas don't send it twice.
 */
import { experimentFlagDigest } from "@repo/contracts";
import { type Database, eq, schema, sql } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { type createEmailSender, emailConfigured } from "../auth/email.js";
import type { Experiments } from "./service.js";

const jobName = "experiment-flags";

export type FlagDigestResult = "off" | "not-due" | "nothing" | "sent";

export function createFlagDigest(
  db: Database,
  env: Environment,
  deps: {
    experiments: Pick<Experiments, "dashboard">;
    sendEmail: ReturnType<typeof createEmailSender>;
    logger: Pick<Logger, "warn" | "info">;
    /** The UTC hour from which the day's email may go. */
    hour?: number;
  },
) {
  const hour = deps.hour ?? 8;

  /** Claims today's run, or says another run already has it. */
  async function claim(now: Date, due: Date) {
    const rows = await db
      .insert(schema.jobRuns)
      .values({ name: jobName, lastRunAt: now })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: now },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${due.toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    return rows.length > 0;
  }

  return {
    async run(now = new Date()): Promise<FlagDigestResult> {
      if (!emailConfigured(env, "notice")) return "off";
      const due = new Date(now);
      due.setUTCHours(hour, 0, 0, 0);
      if (now < due || !(await claim(now, due))) return "not-due";
      const { experiments } = await deps.experiments.dashboard();
      const digest = experimentFlagDigest(experiments);
      if (!digest) return "nothing";
      const admins = await db
        .select({ email: schema.user.email, name: schema.user.name })
        .from(schema.user)
        .where(eq(schema.user.role, "admin"));
      const url = new URL("/admin/experiments", env.APP_ORIGIN).toString();
      let sent = 0;
      for (const admin of admins) {
        try {
          await deps.sendEmail({
            kind: "notice",
            email: admin.email,
            name: admin.name,
            url,
            ...digest,
          });
          sent += 1;
        } catch (error) {
          deps.logger.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "Experiment flags email failed",
          );
        }
      }
      deps.logger.info(
        { admins: admins.length, sent },
        "Experiment flags sent",
      );
      return "sent";
    },
  };
}
