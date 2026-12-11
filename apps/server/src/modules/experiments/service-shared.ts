import {
  controlKey,
  type EventExperimentGoal,
  type Experiment,
  type ExperimentContext,
  type ExperimentGoal,
  type ExperimentReward,
  type ExperimentSummary,
  type ExperimentVariant,
  type experimentCreateSchema,
  experimentLimits,
  type PageContent,
  variantChangesShown,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import { cleanHref } from "../analytics/store.js";
import type { BillingTransaction } from "../billing/hooks.js";
import type { Arm, Random } from "./stats.js";
import { sameTree, splitTestExperimentIds, treeChanges } from "./tree.js";

// Per-variant sums; payers and revenue only in the test's currency.
export type Sum = Required<
  Pick<Arm, "visitors" | "conversions" | "payers" | "revenue">
>;

export type ExperimentRow = typeof schema.experiments.$inferSelect;
export type VariantRow = typeof schema.experimentVariants.$inferSelect;
export type PageRow = typeof schema.pages.$inferSelect;
export type Executor = Database | BillingTransaction;

/** A paid store order, for revenue tests (PRD 93). */
export type OrderRevenue = {
  orderId: string;
  visitorId: string | null;
  userId: string | null;
  amountPaid: number;
  tax: number;
  currency: string;
  paidAt: Date;
};

export type ExperimentCreateInput = z.output<typeof experimentCreateSchema>;

export type ExperimentsOptions = {
  logger?: Pick<Logger, "warn">;
  now?: () => Date;
  random?: Random;
  /** The site's origin, to store button addresses as clicks are stored. */
  appOrigin?: string;
};

export const {
  experiments,
  experimentVariants: variants,
  experimentAssignments: assignments,
  experimentPayments: payments,
  firstTouches,
} = schema;

// Assignments the test made, not a short link's pin (PRD 149): only these
// count in its results, chance-to-win, bandits and winner. Pinned ones
// still convert and earn revenue, for the link's own numbers.
export const counted = eq(assignments.pinned, false);

/** One test's assignments that count for it. */
export const inTest = (id: string) =>
  and(eq(assignments.experimentId, id), counted);

/** A link's id as an assignment keeps it: null if the link is gone. */
export const linkRef = (id: string) =>
  sql<
    string | null
  >`(select ${schema.shortLinks.id} from ${schema.shortLinks} where ${schema.shortLinks.id} = ${id})`;

export const iso = (value: Date | null) => value?.toISOString() ?? null;
export const notFound = (message = "That experiment doesn't exist") =>
  new HTTPException(404, { message });
export const conflict = (message: string) =>
  new HTTPException(409, { message });
export const invalid = (message: string) => new HTTPException(400, { message });

// The schedule runs every few minutes (PRD 43); a start this late is flagged.
export const lateStartMs = 15 * 60_000;
export const toDate = (value: string | null) =>
  value ? new Date(value) : null;

/** A schedule must be ahead of the clock, with the stop after the start. */
export function checkSchedule(
  next: { startsAt: Date | null; endsAt: Date | null },
  changed: { start: boolean; end: boolean },
  at: Date,
) {
  if (changed.start && next.startsAt && next.startsAt <= at)
    throw invalid("Pick a start time in the future");
  if (changed.end && next.endsAt && next.endsAt <= at)
    throw invalid("Pick a stop time in the future");
  if (next.startsAt && next.endsAt && next.endsAt <= next.startsAt)
    throw invalid("The stop has to come after the start");
}

// Goals the browser reports; signup and subscribe are the server's.
// A button's address exactly as link_clicked stores it (`cleanHref`): a path
// on this site, an origin and path elsewhere, without query or hash.
export const linkGoal = (href: string, origin = "http://localhost") =>
  cleanHref(href, origin);

export const browserGoal = (goal: ExperimentGoal) =>
  goal.type === "click" || goal.type === "visit" ? goal : null;

export const dayMs = 24 * 60 * 60 * 1000;
export const dayOf = (
  column: typeof assignments.assignedAt | typeof assignments.convertedAt,
) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD')`;

// The tree a new page variant starts from: what visitors see, or the draft
// before the page is first published.
export const baseContent = (page: PageRow) =>
  (page.published?.content ?? page.content) as PageContent;

// `current` is the page visitors see now, for a page test's variants. A
// variant's edits are what it changed from the page it was copied from (or
// from the current page, for a variant that never recorded one); a draft's
// variant is stale once the current page is no longer that page.
export function variantDto(
  row: VariantRow,
  current?: PageContent,
  draft = false,
): ExperimentVariant {
  const content = (row.content as PageContent | null) ?? null;
  const dto: ExperimentVariant = {
    id: row.id,
    key: row.key,
    name: row.name,
    weight: row.weight,
    content,
  };
  if (!current || !content || row.key === controlKey) return dto;
  const recorded = (row.base as PageContent | null) ?? null;
  const base = recorded ?? current;
  const changes = treeChanges(base, content);
  return {
    ...dto,
    changed: !sameTree(content, base),
    changes: changes.slice(0, variantChangesShown),
    changeCount: changes.length,
    ...(draft ? { stale: !!recorded && !sameTree(recorded, current) } : {}),
  };
}

// "Hero test (copy)", kept within the name limit.
/** A copy's name: " (copy)" on the end, within the name's limit. */
export function copyName(name: string, limit: number = experimentLimits.name) {
  const suffix = " (copy)";
  return `${name.slice(0, limit - suffix.length).trimEnd()}${suffix}`;
}

// Started and not completed. A paused test still shows returning visitors
// their variant; it only stops assigning new ones.
export const live = ["running", "paused"];

// Two admins starting page tests on one page at once: the partial unique
// index on experiments(page_id) refuses the second.
export function isLivePageTaken(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  const target = cause ?? (error as { code?: string; constraint?: string });
  return (
    target?.code === "23505" &&
    target.constraint === "experiments_live_page_unique"
  );
}

export const pageTaken = () =>
  conflict(
    "Another page test is running or paused on this page; complete it first",
  );

// Assignments that belong to a visitor or an account: the account's own,
// and those of visitors it has been signed in on.
export function belongingTo(visitorId: string | null, userId: string | null) {
  const parts: SQL[] = [];
  if (visitorId) parts.push(sql`a.visitor_id = ${visitorId}`);
  if (userId)
    parts.push(
      sql`a.user_id = ${userId}`,
      sql`a.visitor_id in (
          select s.visitor_id from analytics_events s
          where s.user_id = ${userId} and s.visitor_id is not null
        )`,
    );
  return parts.length ? sql.join(parts, sql` or `) : null;
}

/**
 * Running and paused experiments that apply to a published page: page
 * experiments on it, and block experiments whose SplitTest block is in its
 * tree or in the shared header and footer. The store's product page shown
 * for one product (`productId`) has that product's own page test (PRD 93,
 * part D2) in place of one for every product, as two would fight over the
 * whole tree; any other page has only tests for every visit.
 */
export async function runningExperimentIds(
  db: Database,
  pageId: string,
  contents: unknown[],
  productId: string | null = null,
) {
  const blockIds = contents.flatMap(splitTestExperimentIds);
  const rows = await db
    .select({
      id: experiments.id,
      kind: experiments.kind,
      productId: experiments.productId,
    })
    .from(experiments)
    .where(
      and(
        inArray(experiments.status, live),
        or(
          and(
            eq(experiments.kind, "page"),
            eq(experiments.pageId, pageId),
            productId
              ? or(
                  isNull(experiments.productId),
                  eq(experiments.productId, productId),
                )
              : isNull(experiments.productId),
          ),
          blockIds.length
            ? and(
                eq(experiments.kind, "block"),
                inArray(experiments.id, blockIds),
              )
            : undefined,
        ),
      ),
    )
    .orderBy(asc(experiments.createdAt), asc(experiments.id))
    .limit(experimentLimits.perPage + 1);
  const own = rows.some((row) => row.productId);
  return rows
    .filter((row) => !own || row.kind !== "page" || row.productId)
    .slice(0, experimentLimits.perPage)
    .map((row) => row.id);
}

// The arms of a test, in variant order, with revenue for revenue tests.
export function toArms(
  list: VariantRow[],
  sums: Map<string, Sum> | undefined,
  reward: string,
): Arm[] {
  return list.map((variant) => {
    const sum = sums?.get(variant.id);
    return {
      id: variant.id,
      weight: variant.weight,
      visitors: sum?.visitors ?? 0,
      conversions: sum?.conversions ?? 0,
      ...(reward === "revenue"
        ? { payers: sum?.payers ?? 0, revenue: sum?.revenue ?? 0 }
        : {}),
    };
  });
}

export function summary(
  row: ExperimentRow,
  page: Pick<PageRow, "slug" | "title">,
  variantCount: number,
  total: { visitors: number; conversions: number } | undefined,
): ExperimentSummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as ExperimentSummary["kind"],
    status: row.status as ExperimentSummary["status"],
    allocation: row.allocation as ExperimentSummary["allocation"],
    reward: row.reward as ExperimentReward,
    context: row.context as ExperimentContext,
    goal: row.goal as ExperimentGoal,
    pageId: row.pageId,
    pageSlug: page.slug,
    pageTitle: page.title,
    productId: row.productId,
    variantCount,
    visitors: total?.visitors ?? 0,
    conversions: total?.conversions ?? 0,
    winnerVariantId: row.winnerVariantId,
    startedAt: iso(row.startedAt),
    endedAt: iso(row.endedAt),
    startsAt: iso(row.startsAt),
    endsAt: iso(row.endsAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createExperimentsRuntime(
  db: Database,
  options: ExperimentsOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? { warn() {} };
  const random = options.random ?? Math.random;

  async function findRow(id: string) {
    const [row] = await db
      .select({ experiment: experiments, page: schema.pages })
      .from(experiments)
      .innerJoin(schema.pages, eq(schema.pages.id, experiments.pageId))
      .where(eq(experiments.id, id));
    if (!row) throw notFound();
    return row;
  }

  async function variantsOf(ids: string[]) {
    const byExperiment = new Map<string, VariantRow[]>();
    if (!ids.length) return byExperiment;
    const rows = await db
      .select()
      .from(variants)
      .where(inArray(variants.experimentId, ids))
      .orderBy(asc(variants.position));
    for (const row of rows) {
      const list = byExperiment.get(row.experimentId) ?? [];
      list.push(row);
      byExperiment.set(row.experimentId, list);
    }
    return byExperiment;
  }

  async function totals(ids: string[]) {
    const byExperiment = new Map<
      string,
      { visitors: number; conversions: number }
    >();
    if (!ids.length) return byExperiment;
    const rows = await db
      .select({
        experimentId: assignments.experimentId,
        visitors: count(),
        conversions: count(assignments.convertedAt),
      })
      .from(assignments)
      .where(and(inArray(assignments.experimentId, ids), counted))
      .groupBy(assignments.experimentId);
    for (const row of rows) byExperiment.set(row.experimentId, row);
    return byExperiment;
  }

  // Visitors, conversions and (for revenue bandits, PRD 53) payers and
  // revenue per variant, in one query. Revenue counts in one currency per
  // test: the one most of its payers paid in (ties alphabetically). Payers
  // in another currency still convert, but add no revenue. A payer is an
  // assignment with revenue left: one whose payment was fully refunded
  // (PRD 62) keeps 0 and counts as a visitor who didn't pay, though its
  // payment still counts towards the currency, so refunds never switch it.
  // With `segment`, the same sums for that audience come back too, in the same
  // query.
  async function sumsOf(ids: string[], segment?: SQL) {
    const byExperiment = new Map<
      string,
      {
        currency: string | null;
        all: Map<string, Sum>;
        segment: Map<string, Sum>;
      }
    >();
    if (!ids.length) return byExperiment;
    const paid = gt(assignments.revenue, 0);
    const where = (filter: SQL | undefined) =>
      filter ? sql`filter (where ${filter})` : sql``;
    const sums = (filter?: SQL) => ({
      visitors: sql<number>`count(*) ${where(filter)}`.mapWith(Number),
      conversions:
        sql<number>`count(${assignments.convertedAt}) ${where(filter)}`.mapWith(
          Number,
        ),
      payers: sql<number>`count(*) ${where(and(paid, filter))}`.mapWith(Number),
      revenue:
        sql<number>`coalesce(sum(${assignments.revenue}) ${where(filter)}, 0)`.mapWith(
          Number,
        ),
    });
    const rows = await db
      .select({
        experimentId: assignments.experimentId,
        variantId: assignments.variantId,
        currency: assignments.currency,
        booked:
          sql<number>`count(*) filter (where ${isNotNull(assignments.revenue)})`.mapWith(
            Number,
          ),
        all: sums(),
        segment: sums(segment ?? sql`false`),
      })
      .from(assignments)
      .where(and(inArray(assignments.experimentId, ids), counted))
      .groupBy(
        assignments.experimentId,
        assignments.variantId,
        assignments.currency,
      );
    const payersIn = new Map<string, Map<string, number>>();
    for (const row of rows) {
      if (!row.currency || !row.booked) continue;
      const byCurrency = payersIn.get(row.experimentId) ?? new Map();
      byCurrency.set(
        row.currency,
        (byCurrency.get(row.currency) ?? 0) + row.booked,
      );
      payersIn.set(row.experimentId, byCurrency);
    }
    for (const id of ids) {
      const ranked = [...(payersIn.get(id) ?? [])].sort(
        ([a, x], [b, y]) => y - x || a.localeCompare(b),
      );
      byExperiment.set(id, {
        currency: ranked[0]?.[0] ?? null,
        all: new Map(),
        segment: new Map(),
      });
    }
    const add = (
      into: Map<string, Sum>,
      row: (typeof rows)[number],
      part: Sum,
      inCurrency: boolean,
    ) => {
      const sum = into.get(row.variantId) ?? {
        visitors: 0,
        conversions: 0,
        payers: 0,
        revenue: 0,
      };
      sum.visitors += part.visitors;
      sum.conversions += part.conversions;
      if (inCurrency) {
        sum.payers += part.payers;
        sum.revenue += part.revenue;
      }
      into.set(row.variantId, sum);
    };
    for (const row of rows) {
      const found = byExperiment.get(row.experimentId);
      if (!found) continue;
      const inCurrency =
        row.currency !== null && row.currency === found.currency;
      add(found.all, row, row.all, inCurrency);
      add(found.segment, row, row.segment, inCurrency);
    }
    return byExperiment;
  }

  async function armsOf(
    experiment: Pick<ExperimentRow, "id" | "reward">,
    list: VariantRow[],
    segment?: SQL,
  ) {
    const sums = (await sumsOf([experiment.id], segment)).get(experiment.id);
    return {
      currency: sums?.currency ?? null,
      arms: toArms(list, sums?.all, experiment.reward),
      segment: toArms(list, sums?.segment, experiment.reward),
    };
  }

  async function get(id: string): Promise<Experiment> {
    const { experiment, page } = await findRow(id);
    const list = (await variantsOf([id])).get(id) ?? [];
    const total = (await totals([id])).get(id);
    const current = experiment.kind === "page" ? baseContent(page) : undefined;
    const draft = experiment.status === "draft";
    return {
      ...summary(experiment, page, list.length, total),
      hypothesis: experiment.hypothesis,
      variants: list.map((row) => variantDto(row, current, draft)),
    };
  }

  // Event goals (PRD 32). Running tests with an events goal, kept a few
  // seconds so each stored event doesn't query them; any change to a test
  // clears it.
  let eventTests: {
    at: number;
    rows: Promise<{ id: string; goal: EventExperimentGoal }[]>;
  } | null = null;

  function runningEventTests(fresh = false) {
    if (fresh || !eventTests || Date.now() - eventTests.at > 5000) {
      const rows = db
        .select({ id: experiments.id, goal: experiments.goal })
        .from(experiments)
        .where(
          and(
            eq(experiments.status, "running"),
            sql`${experiments.goal}->>'type' = 'events'`,
          ),
        )
        .then((found) =>
          found.map((row) => ({
            id: row.id,
            goal: row.goal as EventExperimentGoal,
          })),
        );
      eventTests = { at: Date.now(), rows };
      rows.catch(() => {
        eventTests = null;
      });
    }
    return eventTests.rows;
  }

  const changed =
    <A extends unknown[], R>(action: (...args: A) => Promise<R>) =>
    async (...args: A) => {
      try {
        return await action(...args);
      } finally {
        eventTests = null;
      }
    };

  return {
    db,
    options,
    now,
    logger,
    random,
    findRow,
    variantsOf,
    totals,
    sumsOf,
    armsOf,
    get,
    runningEventTests,
    changed,
  };
}

export type ExperimentsRuntime = ReturnType<typeof createExperimentsRuntime>;
