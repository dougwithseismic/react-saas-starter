import { randomUUID } from "node:crypto";
import {
  controlKey,
  type EventExperimentGoal,
  type ExperimentAssignment,
  type ExperimentContext,
  type ExperimentGoal,
  type ExperimentReward,
  type LinkPin,
  type PageContent,
  stepMatches,
} from "@repo/contracts";
import { and, eq, inArray, isNull, type SQL, sql } from "@repo/db";
import { visitorSource } from "../analytics/attribution.js";
import { stepCondition } from "../analytics/metrics.js";
import type { StoredEvent } from "../analytics/store.js";
import {
  assignments,
  belongingTo,
  browserGoal,
  type Executor,
  type ExperimentsRuntime,
  experiments,
  linkRef,
  live,
  toArms,
  type VariantRow,
} from "./service-shared.js";
import { chooseInContext } from "./stats.js";

export function createExperimentAssign(runtime: ExperimentsRuntime) {
  const { db, now, random, variantsOf, armsOf, runningEventTests } = runtime;

  // Server-side goals: convert the users' assignments in running
  // experiments with this goal, once each.
  async function convertUsers(
    executor: Executor,
    userIds: string[],
    goal: "signup" | "subscribe",
  ) {
    if (!userIds.length) return 0;
    const converted = await executor
      .update(assignments)
      .set({ convertedAt: now() })
      .where(
        and(
          inArray(assignments.userId, userIds),
          isNull(assignments.convertedAt),
          inArray(
            assignments.experimentId,
            executor
              .select({ id: experiments.id })
              .from(experiments)
              .where(
                and(
                  eq(experiments.status, "running"),
                  sql`${experiments.goal}->>'type' = ${goal}`,
                ),
              ),
          ),
        ),
      )
      .returning({ id: assignments.id });
    return converted.length;
  }

  // Converts the chosen unconverted assignments of a test whose goal their
  // own events now meet, from assignment on. An assignment's events are its
  // visitor's, its account's, and those of accounts its visitor signed in as.
  async function settle(
    test: { id: string; goal: EventExperimentGoal },
    who: SQL,
  ) {
    const reached = test.goal.events.map(
      (step) => sql`exists (
        select 1 from analytics_events e
        where ${stepCondition(step)}
          and e.occurred_at >= a.assigned_at
          and (e.visitor_id = a.visitor_id or e.user_id = a.user_id
            or e.user_id in (
              select l.user_id from analytics_events l
              where l.visitor_id = a.visitor_id and l.user_id is not null
            ))
      )`,
    );
    const goal = sql.join(
      reached,
      test.goal.match === "all" ? sql` and ` : sql` or `,
    );
    const result = await db.execute(sql`
      update experiment_assignments a set converted_at = ${now()}
      where a.experiment_id = ${test.id} and a.converted_at is null
        and (${who}) and (${goal})`);
    return result.rowCount ?? 0;
  }

  /** A stored event: settle the tests whose goal it can complete. */
  async function recordEvent(event: StoredEvent) {
    const who = belongingTo(event.visitorId, event.userId);
    if (!who) return 0;
    const tests = (await runningEventTests()).filter((test) =>
      test.goal.events.some((step) => stepMatches(step, event)),
    );
    let converted = 0;
    for (const test of tests) converted += await settle(test, who);
    return converted;
  }

  // An account just linked to a visitor can complete a goal from events
  // stored before the link (account.created lands before sign-up links).
  async function settleAccount(userId: string) {
    const who = belongingTo(null, userId);
    if (!who) return 0;
    let converted = 0;
    // Uncached: another instance (the auth plugin's) may have started a test.
    for (const test of await runningEventTests(true))
      converted += await settle(test, who);
    return converted;
  }

  async function linkVisitorRow(userId: string, visitorId: string) {
    await db
      .update(assignments)
      .set({ userId })
      .where(
        and(eq(assignments.visitorId, visitorId), isNull(assignments.userId)),
      );
  }

  /**
   * The variants a visitor sees. Bots and admins are shown a variant but
   * never stored; admins may preview any variant by key. Running
   * experiments assign; a paused one shows returning visitors their
   * variant but assigns nobody new; a completed one shows its winner. A
   * signed-in visitor's assignments are linked to their account, so
   * server-side goals can credit them.
   *
   * A visitor a short link sent (PRD 149) has their assignments keep the
   * link. A new visitor to a running test the link pins sees the pinned
   * variant, kept as pinned (out of the test's numbers); someone the
   * test already assigned keeps their variant, and gains the link only
   * if they had none. A pin whose variant is gone opens the page as
   * published, not stored.
   */
  async function assign(input: {
    experimentIds: string[];
    preview?: Record<string, string>;
    visitorId: string;
    userId?: string | null;
    bot: boolean;
    admin: boolean;
    /** desktop, phone or tablet, from the user agent (PRD 44). */
    device?: string | null;
    /** The browser's referrer, for a first visit with no first touch yet. */
    referrer?: string | null;
    /** ISO code from the proxy's country header (PRD 61); null without it. */
    country?: string | null;
    /** The short link that sent them, from its verified token (PRD 149). */
    link?: { linkId: string; pin: LinkPin | null } | null;
  }): Promise<ExperimentAssignment[]> {
    const ids = [...new Set(input.experimentIds)];
    if (!ids.length) return [];
    const counting = !input.bot && !input.admin;
    const userId = counting ? (input.userId ?? null) : null;
    if (userId) await linkVisitorRow(userId, input.visitorId);
    const rows = await db
      .select()
      .from(experiments)
      .where(inArray(experiments.id, ids));
    const lists = await variantsOf(rows.map((row) => row.id));
    const started = rows
      .filter((row) => live.includes(row.status))
      .map((row) => row.id);
    const existing =
      counting && started.length
        ? await db
            .select()
            .from(assignments)
            .where(
              and(
                inArray(assignments.experimentId, started),
                eq(assignments.visitorId, input.visitorId),
              ),
            )
        : [];
    // Where the visitor came from (PRD 53), looked up once and only for a
    // new assignment: the first touch, or on a first visit (the first
    // touch is stored after this) the referrer the browser sent, as
    // personalisation decides it.
    let source: string | undefined;
    const sourceOf = async () =>
      (source ??= await visitorSource(db, input.visitorId, input.referrer));
    const result: ExperimentAssignment[] = [];
    for (const id of ids) {
      const experiment = rows.find((row) => row.id === id);
      const list = lists.get(id);
      if (!experiment || !list?.length) continue;
      const control =
        list.find((variant) => variant.key === controlKey) ??
        (list[0] as VariantRow);
      const byId = (variantId: string | null | undefined) =>
        list.find((variant) => variant.id === variantId);
      const answer = (
        variant: VariantRow | undefined,
        goal: ExperimentGoal | null,
      ) => {
        const chosen = variant ?? control;
        result.push({
          experimentId: id,
          kind: experiment.kind as ExperimentAssignment["kind"],
          variantId: chosen.id,
          key: chosen.key,
          content:
            experiment.kind === "page" && chosen.key !== controlKey
              ? ((chosen.content as PageContent | null) ?? null)
              : null,
          goal,
        });
      };
      if (input.bot) {
        answer(control, null);
        continue;
      }
      if (input.admin) {
        const key = input.preview?.[id];
        answer(
          list.find((variant) => variant.key === key),
          null,
        );
        continue;
      }
      const stored = existing.find((row) => row.experimentId === id);
      const link = input.link ?? null;
      // Already assigned: they keep their variant, and gain the link only
      // if no link brought them before.
      if (stored && link && !stored.linkId)
        await db
          .update(assignments)
          .set({ linkId: linkRef(link.linkId) })
          .where(
            and(eq(assignments.id, stored.id), isNull(assignments.linkId)),
          );
      if (experiment.status === "paused") {
        answer(byId(stored?.variantId), null);
        continue;
      }
      if (experiment.status !== "running") {
        // A cached page list can still name a test that just completed.
        answer(
          experiment.status === "completed"
            ? byId(experiment.winnerVariantId)
            : undefined,
          null,
        );
        continue;
      }
      const goal = browserGoal(experiment.goal as ExperimentGoal);
      if (stored) {
        answer(byId(stored.variantId), goal);
        continue;
      }
      const pin = link?.pin?.experimentId === id ? link.pin : null;
      const pinned = pin
        ? list.find((variant) => variant.key === pin.variantKey)
        : undefined;
      // A pin whose variant is gone: the page as published, unstored.
      if (pin && !pinned) {
        answer(control, null);
        continue;
      }
      const assignedSource = await sourceOf();
      const allocation = experiment.allocation as "split" | "bandit";
      const bandit = allocation === "bandit";
      // A contextual bandit learns from the visitor's own audience once it
      // has enough data, and from everyone until then (PRD 53).
      const context = bandit ? (experiment.context as ExperimentContext) : null;
      // The visitor's audience: its column and their value in it. Per link
      // (PRD 149 part B), someone no link brought learns from everyone,
      // as a visitor with no device or country does.
      const [column, value] = context
        ? {
            device: [assignments.device, input.device ?? null] as const,
            source: [assignments.source, assignedSource] as const,
            country: [assignments.country, input.country ?? null] as const,
            link: [assignments.linkId, link?.linkId ?? null] as const,
          }[context]
        : [];
      // One query for everyone and, when learning per audience, the
      // visitor's own audience; a split test needs no numbers.
      const audience = column && value ? eq(column, value) : undefined;
      // The link's pinned variant, or the test's pick.
      let pick = pinned;
      if (!pick) {
        const sums = bandit
          ? await armsOf(experiment, list, audience)
          : { arms: toArms(list, undefined, "conversions"), segment: null };
        const { arm } = chooseInContext(
          sums.arms,
          audience ? sums.segment : null,
          allocation,
          random,
          {
            reward: experiment.reward as ExperimentReward,
          },
        );
        pick = byId(arm?.id) ?? control;
      }
      await db
        .insert(assignments)
        .values({
          id: randomUUID(),
          experimentId: id,
          variantId: pick.id,
          visitorId: input.visitorId,
          userId,
          device: input.device ?? null,
          source: assignedSource,
          country: input.country ?? null,
          linkId: link ? linkRef(link.linkId) : null,
          pinned: Boolean(pinned),
          assignedAt: now(),
        })
        .onConflictDoNothing({
          target: [assignments.experimentId, assignments.visitorId],
        });
      // Another request may have assigned this visitor first; theirs wins.
      const [row] = await db
        .select({ variantId: assignments.variantId })
        .from(assignments)
        .where(
          and(
            eq(assignments.experimentId, id),
            eq(assignments.visitorId, input.visitorId),
          ),
        );
      answer(byId(row?.variantId) ?? pick, goal);
    }
    return result;
  }

  /** A browser-reported goal: counted once, for an assigned visitor. */
  async function convert(experimentId: string, visitorId: string) {
    const [experiment] = await db
      .select({ status: experiments.status, goal: experiments.goal })
      .from(experiments)
      .where(eq(experiments.id, experimentId));
    if (
      experiment?.status !== "running" ||
      !browserGoal(experiment.goal as ExperimentGoal)
    )
      return false;
    const [row] = await db
      .update(assignments)
      .set({ convertedAt: now() })
      .where(
        and(
          eq(assignments.experimentId, experimentId),
          eq(assignments.visitorId, visitorId),
          isNull(assignments.convertedAt),
        ),
      )
      .returning({ id: assignments.id });
    return Boolean(row);
  }

  /** Links a visitor's assignments to the account that signed in. */
  async function linkVisitor(userId: string, visitorId: string) {
    await linkVisitorRow(userId, visitorId);
    await settleAccount(userId);
  }

  /** A new account: link the visitor, then count the sign-up goals. */
  async function recordSignup(userId: string, visitorId: string | null) {
    if (visitorId) await linkVisitorRow(userId, visitorId);
    const converted = await convertUsers(db, [userId], "signup");
    return converted + (await settleAccount(userId));
  }

  return {
    convertUsers,
    assign,
    convert,
    linkVisitor,
    recordSignup,
    recordEvent,
  };
}
