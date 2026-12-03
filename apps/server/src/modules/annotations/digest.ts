/*
 * The daily notes email (PRD 111, part B): each admin's unread mentions (on
 * pages or components) and the notes ready to review, once a day after
 * `hour` UTC, through the same notice email as the experiment flags. An
 * admin gets it only when something moved since the last one went, so a
 * quiet day sends nothing. A row in `job_runs` claims the day with one
 * conditional upsert, so restarts and extra replicas don't send it twice.
 */
import { annotationDigest, type Inbox } from "@repo/contracts";
import { and, type Database, eq, schema, sql } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { type createEmailSender, emailConfigured } from "../auth/email.js";
import type { Annotations } from "./service.js";

const jobName = "annotation-digest";
const day = 24 * 60 * 60 * 1000;

export type NotesDigestResult = "off" | "not-due" | "nothing" | "sent";

export function createNotesDigest(
  db: Database,
  env: Environment,
  deps: {
    annotations: Pick<Annotations, "readyNotes" | "mentionsOf">;
    sendEmail: ReturnType<typeof createEmailSender>;
    logger: Pick<Logger, "warn" | "info">;
    /** The UTC hour from which the day's email may go. */
    hour?: number;
  },
) {
  const hour = deps.hour ?? 8;

  /**
   * Claims today's run: when the last one went (null the first time), or
   * false when another run already has today.
   */
  async function claim(now: Date, due: Date): Promise<Date | null | false> {
    return db.transaction(async (tx) => {
      const [before] = await tx
        .select({ at: schema.jobRuns.lastRunAt })
        .from(schema.jobRuns)
        .where(eq(schema.jobRuns.name, jobName))
        .for("update");
      const rows = await tx
        .insert(schema.jobRuns)
        .values({ name: jobName, lastRunAt: now })
        .onConflictDoUpdate({
          target: schema.jobRuns.name,
          set: { lastRunAt: now },
          setWhere: sql`${schema.jobRuns.lastRunAt} < ${due.toISOString()}`,
        })
        .returning({ name: schema.jobRuns.name });
      if (!rows.length) return false;
      return before?.at ?? null;
    });
  }

  return {
    async run(now = new Date()): Promise<NotesDigestResult> {
      if (!emailConfigured(env, "notice")) return "off";
      const due = new Date(now);
      due.setUTCHours(hour, 0, 0, 0);
      if (now < due) return "not-due";
      const last = await claim(now, due);
      if (last === false) return "not-due";
      // What moved since the last email; the first one looks back a day.
      const since = last ?? new Date(now.getTime() - day);
      const moved = (items: Inbox["items"]) =>
        items.some((item) => new Date(item.at) > since);
      const ready = await deps.annotations.readyNotes();
      const admins = await db
        .select({
          id: schema.user.id,
          email: schema.user.email,
          name: schema.user.name,
        })
        .from(schema.user)
        .where(
          and(eq(schema.user.role, "admin"), eq(schema.user.banned, false)),
        );
      const url = new URL("/admin/design", env.APP_ORIGIN).toString();
      let sent = 0;
      for (const admin of admins) {
        try {
          const mentions = await deps.annotations.mentionsOf(admin.id);
          if (!moved(mentions) && !moved(ready)) continue;
          const digest = annotationDigest({ mentions, ready }, env.APP_ORIGIN);
          if (!digest) continue;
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
            "A notes email failed",
          );
        }
      }
      deps.logger.info({ admins: admins.length, sent }, "Notes emails sent");
      return sent ? "sent" : "nothing";
    },
  };
}
