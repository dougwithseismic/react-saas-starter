/*
 * Scheduled publishing (PRD 81, part B). A page can have one publish and
 * one unpublish scheduled. The server checks every minute; each due one is
 * claimed with a row lock on it and its page (`skip locked`), so one server
 * runs it however many check, and runs through the publish button's own
 * function inside the same transaction: a version is stored and today's
 * checks apply. It runs as the admin who scheduled it and is audited as
 * theirs. A refused one is kept, failed, with the reason: today's checks,
 * or a form on the page that's still a draft (PRD 88). A publish takes the
 * components (PRD 78) its scheduler chose to publish with it, as Publish
 * asks, and publishes them in the same transaction. One that hits an
 * error (the database, a bug) is tried again the next minute, and fails
 * after `errorAttempts` tries; either way the rest of the check goes on.
 */
import {
  componentIdsIn,
  formIdsIn,
  type PageContent,
  type PageSchedule,
  type PageScheduleAction,
  type PageScheduleInput,
  type PageSchedules,
  pagePath,
  scheduleProblem,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNull,
  lte,
  notInArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { Audit } from "../audit/service.js";
import type { Components } from "../components/service.js";
import { dataOf } from "../components/settle.js";
import type { Pages } from "./service.js";

const { forms, pages, pageSchedules, siteComponents, user } = schema;

/** Runs that hit an error before a schedule is kept as failed. */
export const errorAttempts = 3;

const columns = {
  action: pageSchedules.action,
  runAt: pageSchedules.runAt,
  failedAt: pageSchedules.failedAt,
  failure: pageSchedules.failure,
  components: pageSchedules.components,
  scheduledById: pageSchedules.createdBy,
  scheduledByName: user.name,
};
type Row = {
  action: PageScheduleAction;
  runAt: Date;
  failedAt: Date | null;
  failure: string | null;
  components: string[];
  scheduledById: string | null;
  scheduledByName: string | null;
};

function scheduleOf(row: Row): PageSchedule {
  return {
    action: row.action,
    at: row.runAt.toISOString(),
    scheduledBy:
      row.scheduledById && row.scheduledByName !== null
        ? { id: row.scheduledById, name: row.scheduledByName }
        : null,
    failedAt: row.failedAt?.toISOString() ?? null,
    failure: row.failure,
    components: row.components,
  };
}

/** Whether a ban is in force: Better Auth's admin plugin keeps both. */
const bannedNow = (
  actor: { banned: boolean | null; banExpires: Date | null },
  at: Date,
) =>
  !!actor.banned &&
  (!actor.banExpires || actor.banExpires.getTime() > at.getTime());

/**
 * A scheduled publish can't ask whether to publish the draft forms on the
 * page with it, as Publish does (PRD 88, part A), so it's refused while
 * one is a draft or gone: its Form block would have nothing to fill in.
 * A form inside a component the page shows counts: in its draft for one
 * publishing with it, in its published copy for the rest.
 */
async function assertFormsLive(
  tx: Transaction,
  content: PageContent,
  publishing: ReadonlySet<string>,
) {
  const used = [...componentIdsIn(content)];
  const parts = used.length
    ? await tx
        .select({
          id: siteComponents.id,
          draft: siteComponents.draft,
          published: siteComponents.published,
        })
        .from(siteComponents)
        .where(inArray(siteComponents.id, used))
    : [];
  const trees = parts.flatMap((part) => {
    const data = dataOf(publishing.has(part.id) ? part.draft : part.published);
    return data?.tree ? [data.tree] : [];
  });
  const ids = [...formIdsIn([content, ...trees])];
  if (!ids.length) return;
  const found = await tx
    .select({ id: forms.id, name: forms.name, status: forms.status })
    .from(forms)
    .where(inArray(forms.id, ids));
  for (const id of ids) {
    const form = found.find((row) => row.id === id);
    if (!form)
      throw new HTTPException(409, {
        message:
          "A form on it was deleted. Choose another in its Form block, then schedule it again.",
      });
    if (form.status === "draft")
      throw new HTTPException(409, {
        message: `Its form “${form.name}” is still a draft. Publish the form, then schedule it again.`,
      });
  }
}

/** What one check did. */
export type ScheduleRun = {
  published: number;
  unpublished: number;
  // Refused, or out of tries: kept as failed with the reason.
  failed: number;
  // Hit an error and left for the next check.
  errors: number;
};

const errorName = (error: unknown) =>
  error instanceof Error ? error.name : "Error";

export function createPageSchedules(
  db: Database,
  {
    pages: pagesService,
    components,
    audit,
    logger,
    now = () => new Date(),
  }: {
    pages: Pick<Pages, "publish" | "unpublish">;
    /** Publishes the components a scheduled publish chose (PRD 78). */
    components?: Pick<Components, "publishWithin" | "usedOn">;
    audit?: Pick<Audit, "record">;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const listeners = new Set<() => void>();

  /** The page, with its draft's content only for `set`, which checks it. */
  async function findPage(pageId: string, withContent = false) {
    const [page] = await db
      .select({
        id: pages.id,
        publishedAt: pages.publishedAt,
        content: withContent ? pages.content : sql<null>`null`,
      })
      .from(pages)
      .where(eq(pages.id, pageId));
    if (!page)
      throw new HTTPException(404, { message: "That page doesn't exist" });
    return page;
  }

  async function read(pageId: string): Promise<PageSchedules> {
    const rows = await db
      .select(columns)
      .from(pageSchedules)
      .leftJoin(user, eq(user.id, pageSchedules.createdBy))
      .where(eq(pageSchedules.pageId, pageId));
    const of = (action: PageScheduleAction) => {
      const row = rows.find((item) => item.action === action);
      return row ? scheduleOf(row) : null;
    };
    return { publish: of("publish"), unpublish: of("unpublish") };
  }

  /**
   * Runs one due schedule, oldest first, leaving out `skip`, in a
   * transaction that holds its row and its page's until it's done. Returns
   * null when none is due. An error after the claim comes back as an
   * `error` outcome naming the schedule, so the check can go on without it.
   */
  async function runOne(skip: ReadonlySet<string>) {
    // Set inside the transaction, read after it fails.
    const claim: {
      schedule: {
        id: string;
        pageId: string;
        action: PageScheduleAction;
      } | null;
    } = { schedule: null };
    try {
      return await db.transaction(async (tx) => {
        const at = now();
        const [due] = await tx
          .select({ schedule: pageSchedules, page: pages })
          .from(pageSchedules)
          .innerJoin(pages, eq(pages.id, pageSchedules.pageId))
          .where(
            and(
              lte(pageSchedules.runAt, at),
              isNull(pageSchedules.failedAt),
              notInArray(pageSchedules.id, [...skip]),
            ),
          )
          .orderBy(pageSchedules.runAt, pageSchedules.id)
          .limit(1)
          // Both rows, in the order a page delete can't invert: a page
          // being deleted or saved is skipped this time, never waited on.
          .for("update", { of: [pageSchedules, pages], skipLocked: true });
        if (!due) return null;
        const { schedule, page } = due;
        claim.schedule = {
          id: schedule.id,
          pageId: page.id,
          action: schedule.action,
        };
        const fail = async (reason: string) => {
          await tx
            .update(pageSchedules)
            .set({ failedAt: now(), failure: reason })
            .where(eq(pageSchedules.id, schedule.id));
          logger?.warn(
            { pageId: page.id, action: schedule.action, reason },
            "A scheduled page change was refused",
          );
          return { outcome: "failed" as const };
        };
        const [actor] = schedule.createdBy
          ? await tx
              .select({
                id: user.id,
                email: user.email,
                role: user.role,
                banned: user.banned,
                banExpires: user.banExpires,
              })
              .from(user)
              .where(eq(user.id, schedule.createdBy))
          : [];
        // Scheduling is an admin's act; a schedule outlives no one's role,
        // and a banned admin publishes nothing.
        if (actor?.role !== "admin")
          return fail(
            "Whoever scheduled it is no longer an admin. Schedule it again.",
          );
        if (bannedNow(actor, at))
          return fail("Whoever scheduled it is banned. Schedule it again.");
        let changed = true;
        const shared: { id: string; name: string }[] = [];
        try {
          if (schedule.action === "publish")
            await pagesService.publish(actor.id, page.id, {
              within: tx,
              // Locked for writing before anything reads them, as a
              // publish someone clicks locks them (PRD 78).
              components: components ? schedule.components : [],
              alongside: async (tx, content) => {
                // The chosen components still on the page and not deleted,
                // each with the draft variants its instances there show.
                // Inside its components too (PRD 78 part B2).
                const on =
                  components && schedule.components.length
                    ? await components.usedOn(content, tx)
                    : null;
                const chosen = on
                  ? schedule.components.filter((id) => on.used.has(id))
                  : [];
                const ready = chosen.length
                  ? await tx
                      .select({ id: siteComponents.id })
                      .from(siteComponents)
                      .where(
                        and(
                          inArray(siteComponents.id, chosen),
                          isNull(siteComponents.deletedAt),
                        ),
                      )
                  : [];
                const publishing = new Set(ready.map((row) => row.id));
                await assertFormsLive(tx, content, publishing);
                // Nobody sees this publish happen, so props and overrides
                // whose layer is gone stay in the draft (an undo in the
                // editor can still bring them back); a publish someone
                // clicks drops them and says so.
                if (components && on && publishing.size)
                  shared.push(
                    ...(await components.publishWithin(
                      tx,
                      actor.id,
                      on.parts(publishing),
                      { tidy: false },
                    )),
                  );
              },
            });
          // A page already taken down has nothing to unpublish.
          else if (page.publishedAt)
            await pagesService.unpublish(actor.id, page.id, { within: tx });
          else changed = false;
        } catch (error) {
          // Refused by the page's checks: kept, failed, with the reason. A
          // savepoint undid the publish's own writes.
          if (error instanceof HTTPException && error.status < 500)
            return fail(error.message);
          throw error;
        }
        await tx.delete(pageSchedules).where(eq(pageSchedules.id, schedule.id));
        return {
          outcome: schedule.action,
          changed,
          actor,
          page: { id: page.id, slug: page.slug },
          runAt: schedule.runAt,
          components: shared,
        };
      });
    } catch (error) {
      // The claim itself failed (the database is away): the check ends.
      const schedule = claim.schedule;
      if (!schedule) throw error;
      return { outcome: "error" as const, schedule, error };
    }
  }

  /**
   * Counts an error against a schedule, outside its rolled-back
   * transaction, and keeps it as failed once it's out of tries.
   */
  async function noteError(
    schedule: { id: string; pageId: string; action: PageScheduleAction },
    error: unknown,
  ) {
    const [row] = await db
      .update(pageSchedules)
      .set({ attempts: sql`${pageSchedules.attempts} + 1` })
      .where(
        and(eq(pageSchedules.id, schedule.id), isNull(pageSchedules.failedAt)),
      )
      .returning({ attempts: pageSchedules.attempts });
    const attempts = row?.attempts ?? 0;
    const given = { ...schedule, attempts, errorName: errorName(error) };
    if (attempts < errorAttempts) {
      logger?.warn(given, "A scheduled page change hit an error; it's retried");
      return false;
    }
    await db
      .update(pageSchedules)
      .set({
        failedAt: now(),
        failure: `It hit an error on the server ${errorAttempts} times in a row. Schedule it again.`,
      })
      .where(eq(pageSchedules.id, schedule.id));
    logger?.warn(given, "A scheduled page change failed after its retries");
    return true;
  }

  return {
    /** Called after a check that published or unpublished something. */
    onRun(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The page's scheduled publish and unpublish. */
    async get(pageId: string) {
      await findPage(pageId);
      return read(pageId);
    },
    /**
     * Schedules a publish or unpublish, moving one already there. It runs as
     * `actorId`, with the draft as it is at the time, and a publish with
     * the components in `components` (on the page now) published too.
     * Without `components`, or as an unpublish, it publishes the page
     * alone: a publish moved without them drops the ones it had.
     */
    async set(
      actorId: string,
      pageId: string,
      input: PageScheduleInput,
    ): Promise<PageSchedule> {
      const page = await findPage(pageId, true);
      const current = await read(pageId);
      const pending = (item: PageSchedule | null) =>
        item && !item.failedAt ? item.at : null;
      const problem = scheduleProblem(input, {
        now: now().getTime(),
        live: page.publishedAt !== null,
        publishAt: pending(current.publish),
        unpublishAt: pending(current.unpublish),
      });
      if (problem) throw new HTTPException(400, { message: problem });
      const chosen =
        input.action === "publish" ? [...new Set(input.components ?? [])] : [];
      const used = componentIdsIn(page.content as PageContent);
      if (chosen.some((id) => !used.has(id)))
        throw new HTTPException(400, {
          message:
            "A component to publish with it isn't on the page. Reload, then schedule it again.",
        });
      const at = now();
      const runAt = new Date(input.at);
      await db
        .insert(pageSchedules)
        .values({
          id: crypto.randomUUID(),
          pageId,
          action: input.action,
          runAt,
          components: chosen,
          createdBy: actorId,
          createdAt: at,
        })
        .onConflictDoUpdate({
          target: [pageSchedules.pageId, pageSchedules.action],
          set: {
            runAt,
            components: chosen,
            createdBy: actorId,
            createdAt: at,
            failedAt: null,
            failure: null,
            attempts: 0,
          },
        });
      const saved = (await read(pageId))[input.action];
      if (!saved) throw new Error("The schedule was not saved");
      return saved;
    },
    /**
     * Cancels a scheduled publish or unpublish, or dismisses a failed one.
     * 404 when there's none, so nothing is audited for nothing.
     */
    async cancel(pageId: string, action: PageScheduleAction) {
      await findPage(pageId);
      const gone = await db
        .delete(pageSchedules)
        .where(
          and(
            eq(pageSchedules.pageId, pageId),
            eq(pageSchedules.action, action),
          ),
        )
        .returning({ id: pageSchedules.id });
      if (!gone.length)
        throw new HTTPException(404, {
          message: `This page has no ${action} scheduled. It may have just run.`,
        });
    },
    /**
     * Publishes and unpublishes what's due, up to `limit` in one check. A
     * schedule that hits an error is left out for the rest of the check, so
     * the ones after it still run; the listeners hear of every change made,
     * however the check ends.
     */
    async run({ limit = 50 }: { limit?: number } = {}): Promise<ScheduleRun> {
      const done: ScheduleRun = {
        published: 0,
        unpublished: 0,
        failed: 0,
        errors: 0,
      };
      const skip = new Set<string>();
      try {
        for (let i = 0; i < limit; i += 1) {
          const result = await runOne(skip);
          if (!result) break;
          if (result.outcome === "error") {
            skip.add(result.schedule.id);
            if (await noteError(result.schedule, result.error))
              done.failed += 1;
            else done.errors += 1;
            continue;
          }
          if (result.outcome === "failed") {
            done.failed += 1;
            continue;
          }
          done[result.outcome === "publish" ? "published" : "unpublished"] += 1;
          if (!result.changed) continue;
          try {
            await audit?.record({
              actorId: result.actor.id,
              actorEmail: result.actor.email,
              action:
                result.outcome === "publish"
                  ? "page.published"
                  : "page.unpublished",
              targetType: "page",
              targetId: result.page.id,
              targetLabel: pagePath(result.page.slug),
              details: {
                scheduled: true,
                scheduledFor: result.runAt.toISOString(),
              },
            });
            // Each component's own entry, as the page's Publish writes.
            for (const part of result.components)
              await audit?.record({
                actorId: result.actor.id,
                actorEmail: result.actor.email,
                action: "component.published",
                targetType: "component",
                targetId: part.id,
                targetLabel: part.name,
                details: { with: result.page.id, scheduled: true },
              });
          } catch (error) {
            // The change is made; the log entry alone is lost.
            logger?.warn(
              {
                pageId: result.page.id,
                action: result.outcome,
                errorName: errorName(error),
              },
              "A scheduled page change ran but wasn't audited",
            );
          }
        }
      } finally {
        if (done.published || done.unpublished)
          for (const listener of listeners) listener();
      }
      return done;
    },
  };
}
export type PageSchedulesService = ReturnType<typeof createPageSchedules>;
