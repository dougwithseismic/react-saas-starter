import {
  controlKey,
  dashboardLimits,
  type ExperimentAudience,
  type ExperimentDashboard,
  type ExperimentDay,
  type ExperimentFlag,
  type ExperimentInsight,
  type ExperimentLinkResults,
  type ExperimentResults,
  type ExperimentReward,
  type ExperimentSegmentResults,
  type ExperimentStatus,
  experimentLimits,
  experimentSegmentValues,
  referrerSource,
} from "@repo/contracts";
import { and, asc, count, desc, eq, inArray, schema, sql } from "@repo/db";
import { groupCountries, rankByVisitors } from "./country.js";
import {
  assignments,
  counted,
  dayMs,
  dayOf,
  type ExperimentsRuntime,
  experiments,
  firstTouches,
  inTest,
  lateStartMs,
  payments,
  type Sum,
  summary,
  toArms,
  type VariantRow,
} from "./service-shared.js";
import { type Arm, armResults, sampleRatioPValue } from "./stats.js";

function variantResults(
  arms: ReturnType<typeof armResults>["arms"],
  list: VariantRow[],
): ExperimentResults["variants"] {
  return arms.map((arm, index) => {
    const variant = list[index] as VariantRow;
    return {
      variantId: arm.id,
      key: variant.key,
      name: variant.name,
      visitors: arm.visitors,
      conversions: arm.conversions,
      rate: arm.rate,
      low: arm.low,
      high: arm.high,
      uplift: arm.uplift,
      beatControl: arm.beatControl,
      best: arm.best,
      share: arm.share,
      ...(arm.revenuePerVisitor === undefined
        ? {}
        : {
            payers: arm.payers,
            revenue: arm.revenue,
            revenuePerVisitor: arm.revenuePerVisitor,
          }),
    };
  });
}

export function createExperimentResults(runtime: ExperimentsRuntime) {
  const { db, now, random, findRow, variantsOf, sumsOf, armsOf } = runtime;

  // What refunds and lost chargebacks took back out of a revenue test's
  // booked payments (PRD 62), in the currency its revenue counts in.
  async function refundsOf(id: string, currency: string | null) {
    if (!currency) return { payments: 0, amount: 0 };
    const [row] = await db
      .select({
        payments: count(),
        amount:
          sql<number>`coalesce(sum(${payments.net} - ${assignments.revenue}), 0)`.mapWith(
            Number,
          ),
      })
      .from(assignments)
      .innerJoin(payments, eq(payments.invoiceId, assignments.revenueInvoiceId))
      .where(
        and(
          inTest(id),
          eq(assignments.currency, currency),
          sql`${assignments.revenue} < ${payments.net}`,
        ),
      );
    return { payments: row?.payments ?? 0, amount: row?.amount ?? 0 };
  }

  async function results(id: string): Promise<ExperimentResults> {
    const { experiment } = await findRow(id);
    const list = (await variantsOf([id])).get(id) ?? [];
    const { arms: inputs, currency } = await armsOf(experiment, list);
    const { arms, suggestedWinnerId } = armResults(inputs, {
      allocation: experiment.allocation as "split" | "bandit",
      running: experiment.status === "running",
      random,
      reward: experiment.reward as ExperimentReward,
    });
    const visitorDays = await db
      .select({
        date: dayOf(assignments.assignedAt),
        variantId: assignments.variantId,
        count: count(),
      })
      .from(assignments)
      .where(inTest(id))
      .groupBy(dayOf(assignments.assignedAt), assignments.variantId);
    const conversionDays = await db
      .select({
        date: dayOf(assignments.convertedAt),
        variantId: assignments.variantId,
        count: count(),
      })
      .from(assignments)
      .where(and(inTest(id), sql`${assignments.convertedAt} is not null`))
      .groupBy(dayOf(assignments.convertedAt), assignments.variantId);
    const days = new Map<string, ExperimentDay>();
    const day = (date: string, variantId: string) => {
      const key = `${date} ${variantId}`;
      let entry = days.get(key);
      if (!entry) {
        entry = { date, variantId, visitors: 0, conversions: 0 };
        days.set(key, entry);
      }
      return entry;
    };
    for (const row of visitorDays)
      day(row.date, row.variantId).visitors += row.count;
    for (const row of conversionDays)
      day(row.date, row.variantId).conversions += row.count;
    const position = new Map(list.map((variant, index) => [variant.id, index]));
    const daily = [...days.values()].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (position.get(a.variantId) ?? 0) - (position.get(b.variantId) ?? 0),
    );
    return {
      experimentId: id,
      variants: variantResults(arms, list),
      daily,
      suggestedWinnerId,
      ...(experiment.reward === "revenue"
        ? { currency, refunds: await refundsOf(id, currency) }
        : {}),
    };
  }

  // Results by link (PRD 149): the visitors each short link brought into
  // the test and how they did, per variant; and apart, the ones a link
  // pinned to a variant, who never count in the test's results.
  async function linkResults(id: string): Promise<ExperimentLinkResults> {
    // findRow 404s for an unknown test.
    const [, variants, rows, [all]] = await Promise.all([
      findRow(id),
      variantsOf([id]),
      db
        .select({
          linkId: schema.shortLinks.id,
          key: schema.shortLinks.key,
          title: schema.shortLinks.title,
          variantId: assignments.variantId,
          pinned: assignments.pinned,
          visitors: count(),
          conversions: count(assignments.convertedAt),
        })
        .from(assignments)
        .innerJoin(
          schema.shortLinks,
          eq(schema.shortLinks.id, assignments.linkId),
        )
        .where(eq(assignments.experimentId, id))
        .groupBy(
          schema.shortLinks.id,
          assignments.variantId,
          assignments.pinned,
        ),
      db
        .select({
          assignments: count(),
          pinned:
            sql<number>`count(*) filter (where ${assignments.pinned})`.mapWith(
              Number,
            ),
        })
        .from(assignments)
        .where(eq(assignments.experimentId, id)),
    ]);
    const list = variants.get(id) ?? [];
    const byVariant = new Map(list.map((variant) => [variant.id, variant]));
    const links = new Map<string, ExperimentLinkResults["links"][number]>();
    const pinnedLinks: ExperimentLinkResults["pinnedLinks"] = [];
    for (const row of rows) {
      const variant = byVariant.get(row.variantId);
      if (!variant) continue;
      if (row.pinned) {
        pinnedLinks.push({
          linkId: row.linkId,
          key: row.key,
          title: row.title,
          variantId: variant.id,
          variantKey: variant.key,
          variantName: variant.name,
          visitors: row.visitors,
          conversions: row.conversions,
        });
        continue;
      }
      const link = links.get(row.linkId) ?? {
        linkId: row.linkId,
        key: row.key,
        title: row.title,
        visitors: 0,
        conversions: 0,
        variants: list.map((each) => ({
          variantId: each.id,
          key: each.key,
          name: each.name,
          visitors: 0,
          conversions: 0,
          rate: 0,
        })),
      };
      link.visitors += row.visitors;
      link.conversions += row.conversions;
      const entry = link.variants.find((each) => each.variantId === variant.id);
      if (entry) {
        entry.visitors = row.visitors;
        entry.conversions = row.conversions;
        entry.rate = row.visitors ? row.conversions / row.visitors : 0;
      }
      links.set(row.linkId, link);
    }
    const byVisitors = (a: { visitors: number; key: string }, b: typeof a) =>
      b.visitors - a.visitors || a.key.localeCompare(b.key);
    return {
      experimentId: id,
      assignments: all?.assignments ?? 0,
      pinned: all?.pinned ?? 0,
      links: [...links.values()].sort(byVisitors),
      pinnedLinks: pinnedLinks.sort(byVisitors),
    };
  }

  // Results split by device, by where visitors first came from (PRD 44),
  // by country (PRD 61) or by the short link that brought them (PRD 149
  // part B), each group computed the same way as the whole test.
  async function segments(
    id: string,
    segment: ExperimentAudience,
  ): Promise<ExperimentSegmentResults> {
    const { experiment } = await findRow(id); // 404 for an unknown test
    const list = (await variantsOf([id])).get(id) ?? [];
    const reward = experiment.reward as ExperimentReward;
    const currency =
      reward === "revenue"
        ? ((await sumsOf([id])).get(id)?.currency ?? null)
        : null;
    const paid = sql`${assignments.revenue} > 0 and ${assignments.currency} = ${currency ?? ""}`;
    const counts = {
      visitors: count(),
      conversions: count(assignments.convertedAt),
      payers: sql<number>`count(*) filter (where ${paid})`.mapWith(Number),
      revenue:
        sql<number>`coalesce(sum(${assignments.revenue}) filter (where ${paid}), 0)`.mapWith(
          Number,
        ),
    };
    // Device, country and link (PRD 149 part B) group on one column; a
    // visitor without a value is "unknown".
    const byColumn = async (
      column:
        | typeof assignments.device
        | typeof assignments.country
        | typeof assignments.linkId,
    ) =>
      (
        await db
          .select({
            variantId: assignments.variantId,
            value: column,
            ...counts,
          })
          .from(assignments)
          .where(inTest(id))
          .groupBy(assignments.variantId, column)
      ).map((row) => ({ ...row, value: row.value ?? "unknown" }));
    const rows =
      segment === "device"
        ? await byColumn(assignments.device)
        : segment === "country"
          ? await byColumn(assignments.country)
          : segment === "link"
            ? await byColumn(assignments.linkId)
            : // The first touch (PRD 44), else the source stored at assignment
              // from the browser's referrer (PRD 53). Both read the same
              // referrer, so they agree once the first touch is stored.
              (
                await db
                  .select({
                    variantId: assignments.variantId,
                    source: assignments.source,
                    touched: sql<boolean>`${firstTouches.visitorId} is not null`,
                    referrer: firstTouches.referrer,
                    ...counts,
                  })
                  .from(assignments)
                  .leftJoin(
                    firstTouches,
                    eq(firstTouches.visitorId, assignments.visitorId),
                  )
                  .where(inTest(id))
                  .groupBy(
                    assignments.variantId,
                    assignments.source,
                    sql`${firstTouches.visitorId} is not null`,
                    firstTouches.referrer,
                  )
              ).map((row) => ({
                ...row,
                value: row.touched
                  ? referrerSource(row.referrer)
                  : (row.source ?? "unknown"),
              }));
    // By link, each group is named by its link: its title, else its address.
    const linkIds = [
      ...new Set(rows.map((row) => row.value).filter((v) => v !== "unknown")),
    ];
    const labels = new Map(
      segment === "link" && linkIds.length
        ? (
            await db
              .select({
                id: schema.shortLinks.id,
                key: schema.shortLinks.key,
                title: schema.shortLinks.title,
              })
              .from(schema.shortLinks)
              .where(inArray(schema.shortLinks.id, linkIds))
          ).map((row) => [row.id, row.title || `/go/${row.key}`])
        : [],
    );
    const totals = new Map<string, Map<string, Sum>>();
    for (const row of rows) {
      const group = totals.get(row.value) ?? new Map<string, Sum>();
      const sum = group.get(row.variantId) ?? {
        visitors: 0,
        conversions: 0,
        payers: 0,
        revenue: 0,
      };
      sum.visitors += row.visitors;
      sum.conversions += row.conversions;
      sum.payers += row.payers;
      sum.revenue += row.revenue;
      group.set(row.variantId, sum);
      totals.set(row.value, group);
    }
    // Countries come largest first, the small ones added up (PRD 61);
    // links most visitors first, and those no link brought last.
    const values: readonly string[] =
      segment === "country"
        ? groupCountries(totals)
        : segment === "link"
          ? [
              ...rankByVisitors(totals, ["unknown"]),
              ...(totals.has("unknown") ? ["unknown"] : []),
            ]
          : experimentSegmentValues[segment];
    const groups = values.flatMap((value) => {
      const group = totals.get(value);
      if (!group) return [];
      const inputs = toArms(list, group, reward);
      // Shares are the whole test's business; a group only compares arms.
      const { arms } = armResults(inputs, {
        allocation: "split",
        running: false,
        random,
        reward,
      });
      const live = inputs.filter((arm) => arm.weight > 0);
      const readable = live.every(
        (arm) => arm.visitors >= experimentLimits.minVisitors,
      );
      const leader = readable
        ? arms.reduce<(typeof arms)[number] | undefined>(
            (found, arm, index) =>
              (inputs[index]?.weight ?? 0) > 0 &&
              (!found || arm.best > found.best)
                ? arm
                : found,
            undefined,
          )
        : undefined;
      const label = labels.get(value);
      return [
        {
          value,
          ...(label === undefined ? {} : { label }),
          visitors: inputs.reduce((sum, arm) => sum + arm.visitors, 0),
          conversions: inputs.reduce((sum, arm) => sum + arm.conversions, 0),
          readable,
          variants: variantResults(arms, list),
          leaderId: leader?.id ?? null,
          ...(reward === "revenue"
            ? {
                revenue: inputs.reduce(
                  (sum, arm) => sum + (arm.revenue ?? 0),
                  0,
                ),
              }
            : {}),
        },
      ];
    });
    return {
      experimentId: id,
      segment,
      groups,
      ...(reward === "revenue" ? { currency } : {}),
    };
  }

  // The last `days` UTC dates, oldest first.
  function window(days: number) {
    const today = Date.UTC(
      now().getUTCFullYear(),
      now().getUTCMonth(),
      now().getUTCDate(),
    );
    return Array.from({ length: days }, (_, index) =>
      new Date(today - (days - 1 - index) * dayMs).toISOString().slice(0, 10),
    );
  }

  /**
   * Every test with its leader, progress and flags, plus activity across
   * tests over the window. The statistics are the results page's, so the
   * two always agree.
   */
  async function dashboard(): Promise<ExperimentDashboard> {
    const days = window(dashboardLimits.days);
    const since = new Date(`${days[0]}T00:00:00Z`);
    const rows = await db
      .select({ experiment: experiments, page: schema.pages })
      .from(experiments)
      .innerJoin(schema.pages, eq(schema.pages.id, experiments.pageId))
      .orderBy(desc(experiments.updatedAt), asc(experiments.id));
    const ids = rows.map((row) => row.experiment.id);
    const [lists, armRows, entered, converted] = await Promise.all([
      variantsOf(ids),
      db
        .select({
          variantId: assignments.variantId,
          visitors: count(),
          conversions: count(assignments.convertedAt),
        })
        .from(assignments)
        .where(counted)
        .groupBy(assignments.variantId),
      db
        .select({
          experimentId: assignments.experimentId,
          date: dayOf(assignments.assignedAt),
          count: count(),
        })
        .from(assignments)
        .where(and(counted, sql`${assignments.assignedAt} >= ${since}`))
        .groupBy(assignments.experimentId, dayOf(assignments.assignedAt)),
      db
        .select({ date: dayOf(assignments.convertedAt), count: count() })
        .from(assignments)
        .where(and(counted, sql`${assignments.convertedAt} >= ${since}`))
        .groupBy(dayOf(assignments.convertedAt)),
    ]);
    const arms = new Map(armRows.map((row) => [row.variantId, row]));
    // Revenue bandits compare revenue per visitor (PRD 53).
    const money = await sumsOf(
      rows
        .filter((row) => row.experiment.reward === "revenue")
        .map((row) => row.experiment.id),
    );
    const position = new Map(days.map((day, index) => [day, index]));
    const trends = new Map<string, number[]>();
    const activity = days.map((date) => ({
      date,
      visitors: 0,
      conversions: 0,
    }));
    for (const row of entered) {
      const index = position.get(row.date);
      if (index === undefined) continue;
      let trend = trends.get(row.experimentId);
      if (!trend) {
        trend = days.map(() => 0);
        trends.set(row.experimentId, trend);
      }
      trend[index] = row.count;
      (activity[index] as { visitors: number }).visitors += row.count;
    }
    for (const row of converted) {
      const index = position.get(row.date);
      if (index !== undefined)
        (activity[index] as { conversions: number }).conversions = row.count;
    }

    const counts: Record<ExperimentStatus, number> = {
      draft: 0,
      running: 0,
      paused: 0,
      completed: 0,
    };
    const record = { completed: 0, shipped: 0 };
    const insights = rows.map(({ experiment, page }): ExperimentInsight => {
      const status = experiment.status as ExperimentStatus;
      const list = lists.get(experiment.id) ?? [];
      counts[status] += 1;
      const winnerKey = list.find(
        (variant) => variant.id === experiment.winnerVariantId,
      )?.key;
      if (status === "completed") {
        record.completed += 1;
        if (winnerKey && winnerKey !== controlKey) record.shipped += 1;
      }
      const reward = experiment.reward as ExperimentReward;
      const inputs: Arm[] =
        reward === "revenue"
          ? toArms(list, money.get(experiment.id)?.all, reward)
          : list.map((variant) => ({
              id: variant.id,
              weight: variant.weight,
              visitors: arms.get(variant.id)?.visitors ?? 0,
              conversions: arms.get(variant.id)?.conversions ?? 0,
            }));
      const visitors = inputs.reduce((sum, arm) => sum + arm.visitors, 0);
      const conversions = inputs.reduce((sum, arm) => sum + arm.conversions, 0);
      const { arms: computed, suggestedWinnerId } = armResults(inputs, {
        allocation: experiment.allocation as "split" | "bandit",
        running: status === "running",
        random,
        reward,
      });
      const isLive = status === "running" || status === "paused";
      const taking = inputs.filter((arm) => arm.weight > 0);
      const smallest = taking.length
        ? Math.min(...taking.map((arm) => arm.visitors))
        : 0;
      // A finished test shows its winner; others the arm most likely best,
      // once every arm taking traffic has a visitor (before that the chances
      // only reflect the prior).
      const leaderIndex =
        status === "completed" && experiment.winnerVariantId
          ? computed.findIndex((arm) => arm.id === experiment.winnerVariantId)
          : smallest === 0
            ? -1
            : computed.reduce(
                (found, arm, index) =>
                  (inputs[index]?.weight ?? 0) > 0 &&
                  (found < 0 || arm.best > (computed[found]?.best ?? 0))
                    ? index
                    : found,
                -1,
              );
      const leaderArm = computed[leaderIndex];
      const leaderVariant = list[leaderIndex];
      const srmPValue =
        isLive &&
        experiment.allocation === "split" &&
        visitors >= dashboardLimits.srmMinVisitors
          ? sampleRatioPValue(inputs)
          : null;
      const elapsed = (from: Date | null) =>
        from ? (now().getTime() - from.getTime()) / dayMs : 0;
      const flags: ExperimentFlag[] = [];
      if (isLive && suggestedWinnerId) flags.push("winner");
      if (srmPValue !== null && srmPValue < dashboardLimits.srmPValue)
        flags.push("srm");
      if (
        status === "running" &&
        !suggestedWinnerId &&
        elapsed(experiment.startedAt) >= dashboardLimits.staleDays
      )
        flags.push("stale");
      const startsAt = experiment.startsAt?.getTime();
      if (
        status === "draft" &&
        startsAt !== undefined &&
        startsAt <= now().getTime() - lateStartMs
      )
        flags.push("late");
      // Paused at or after its stop, not by hand before it.
      if (
        status === "paused" &&
        experiment.endsAt &&
        experiment.endsAt <= now() &&
        experiment.endsAt <= experiment.updatedAt
      )
        flags.push("ended");
      if (
        status === "draft" &&
        startsAt === undefined &&
        elapsed(experiment.updatedAt) >= dashboardLimits.idleDraftDays
      )
        flags.push("idle");
      return {
        ...summary(experiment, page, list.length, { visitors, conversions }),
        leader:
          leaderArm && leaderVariant
            ? {
                variantId: leaderArm.id,
                key: leaderVariant.key,
                name: leaderVariant.name,
                rate: leaderArm.rate,
                uplift: leaderArm.uplift,
                best: leaderArm.best,
              }
            : null,
        controlRate: computed[0]?.rate ?? 0,
        suggestedWinnerId: isLive ? suggestedWinnerId : null,
        progress: Math.min(1, smallest / experimentLimits.minVisitors),
        srmPValue,
        flags,
        trend: trends.get(experiment.id) ?? days.map(() => 0),
      };
    });
    return { days, activity, counts, record, experiments: insights };
  }

  return {
    results,
    linkResults,
    segments,
    dashboard,
  };
}
