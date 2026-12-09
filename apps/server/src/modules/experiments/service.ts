import { randomUUID } from "node:crypto";
import {
  applyExperimentTemplate,
  banditOnlyProblem,
  controlKey,
  dashboardLimits,
  type EventExperimentGoal,
  type Experiment,
  type ExperimentAction,
  type ExperimentAssignment,
  type ExperimentAudience,
  type ExperimentContext,
  type ExperimentDashboard,
  type ExperimentDay,
  type ExperimentFlag,
  type ExperimentGoal,
  type ExperimentInsight,
  type ExperimentLinkResults,
  type ExperimentResults,
  type ExperimentReward,
  type ExperimentSegmentResults,
  type ExperimentStatus,
  type ExperimentSummary,
  type ExperimentUpdate,
  type ExperimentVariant,
  evenWeights,
  type experimentCreateSchema,
  experimentLimits,
  experimentSegmentValues,
  experimentTemplates,
  type LinkPin,
  type PageContent,
  type PageExperiment,
  referrerSource,
  sitePartSlugs,
  stepMatches,
  storePageSlugs,
  variantChangesShown,
  variantKeys,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { z } from "zod";
import type { Logger } from "../../lib/logger.js";
import { visitorSource } from "../analytics/attribution.js";
import { stepCondition } from "../analytics/metrics.js";
import { cleanHref, type StoredEvent } from "../analytics/store.js";
import type {
  BillingHooks,
  BillingTransaction,
  InvoicePaid,
  InvoiceRefunded,
} from "../billing/hooks.js";
import { refuseUnsafeInstanceLinks } from "../components/links.js";
import { settleDeleted } from "../components/settle.js";
import { keepOverlayPause } from "../overlays/site.js";
import { refuseUnsafeLinks } from "../pages/links.js";
import { groupCountries, rankByVisitors } from "./country.js";
import { afterRefund, netAfterRefunds, nothingTaken } from "./refunds.js";
import {
  type Arm,
  armResults,
  chooseInContext,
  type Random,
  sampleRatioPValue,
} from "./stats.js";
import {
  applySplitWinner,
  MergeError,
  mergeTrees,
  SplitTestError,
  sameTree,
  splitTestArmKeys,
  splitTestExperimentIds,
  treeChanges,
} from "./tree.js";

// Per-variant sums; payers and revenue only in the test's currency.
type Sum = Required<
  Pick<Arm, "visitors" | "conversions" | "payers" | "revenue">
>;

type ExperimentRow = typeof schema.experiments.$inferSelect;
type VariantRow = typeof schema.experimentVariants.$inferSelect;
type PageRow = typeof schema.pages.$inferSelect;
type Executor = Database | BillingTransaction;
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
export type Experiments = ReturnType<typeof createExperiments>;

const {
  experiments,
  experimentVariants: variants,
  experimentAssignments: assignments,
  experimentPayments: payments,
  firstTouches,
} = schema;
// Assignments the test made, not a short link's pin (PRD 149): only these
// count in its results, chance-to-win, bandits and winner. Pinned ones
// still convert and earn revenue, for the link's own numbers.
const counted = eq(assignments.pinned, false);
/** One test's assignments that count for it. */
const inTest = (id: string) => and(eq(assignments.experimentId, id), counted);
/** A link's id as an assignment keeps it: null if the link is gone. */
const linkRef = (id: string) =>
  sql<
    string | null
  >`(select ${schema.shortLinks.id} from ${schema.shortLinks} where ${schema.shortLinks.id} = ${id})`;
const iso = (value: Date | null) => value?.toISOString() ?? null;
const notFound = (message = "That experiment doesn't exist") =>
  new HTTPException(404, { message });
const conflict = (message: string) => new HTTPException(409, { message });
const invalid = (message: string) => new HTTPException(400, { message });

// The schedule runs every few minutes (PRD 43); a start this late is flagged.
const lateStartMs = 15 * 60_000;
const toDate = (value: string | null) => (value ? new Date(value) : null);

/** A schedule must be ahead of the clock, with the stop after the start. */
function checkSchedule(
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

const browserGoal = (goal: ExperimentGoal) =>
  goal.type === "click" || goal.type === "visit" ? goal : null;
const dayMs = 24 * 60 * 60 * 1000;
const dayOf = (
  column: typeof assignments.assignedAt | typeof assignments.convertedAt,
) => sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD')`;

// The tree a new page variant starts from: what visitors see, or the draft
// before the page is first published.
const baseContent = (page: PageRow) =>
  (page.published?.content ?? page.content) as PageContent;

// `current` is the page visitors see now, for a page test's variants. A
// variant's edits are what it changed from the page it was copied from (or
// from the current page, for a variant that never recorded one); a draft's
// variant is stale once the current page is no longer that page.
function variantDto(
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
const live = ["running", "paused"];

// Two admins starting page tests on one page at once: the partial unique
// index on experiments(page_id) refuses the second.
function isLivePageTaken(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } })
    ?.cause;
  const target = cause ?? (error as { code?: string; constraint?: string });
  return (
    target?.code === "23505" &&
    target.constraint === "experiments_live_page_unique"
  );
}
const pageTaken = () =>
  conflict(
    "Another page test is running or paused on this page; complete it first",
  );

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

export function createExperiments(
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
  // With
  // `segment`, the same sums for that audience come back too, in the same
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
      counted: boolean,
    ) => {
      const sum = into.get(row.variantId) ?? {
        visitors: 0,
        conversions: 0,
        payers: 0,
        revenue: 0,
      };
      sum.visitors += part.visitors;
      sum.conversions += part.conversions;
      if (counted) {
        sum.payers += part.payers;
        sum.revenue += part.revenue;
      }
      into.set(row.variantId, sum);
    };
    for (const row of rows) {
      const found = byExperiment.get(row.experimentId);
      if (!found) continue;
      const counted = row.currency !== null && row.currency === found.currency;
      add(found.all, row, row.all, counted);
      add(found.segment, row, row.segment, counted);
    }
    return byExperiment;
  }
  // The arms of a test, in variant order, with revenue for revenue tests.
  function toArms(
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

  function summary(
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

  // A page variant after the control, in a test that is still a draft.
  async function draftPageVariant(id: string, variantId: string) {
    const { experiment, page } = await findRow(id);
    const [variant] = await db
      .select()
      .from(variants)
      .where(and(eq(variants.experimentId, id), eq(variants.id, variantId)));
    if (!variant)
      throw new HTTPException(404, {
        message: "That variant doesn't exist",
      });
    if (experiment.kind !== "page")
      throw new HTTPException(400, {
        message:
          "A block test's variants are edited in the Split test on the page",
      });
    if (variant.key === controlKey)
      throw new HTTPException(400, {
        message: "The control is the published page; edit the page instead",
      });
    if (experiment.status !== "draft")
      throw conflict("Variants are locked once the test has started");
    return { experiment, page, variant };
  }

  // Writes a variant only while its test is still a draft: a start in the
  // meantime locks the variants.
  async function writeVariant(
    id: string,
    variantId: string,
    change: { content: PageContent; base?: PageContent },
    // Who sent the tree (the variant editor's autosave), when it came
    // from outside rather than from the stored variant.
    savedBy?: string,
  ) {
    refuseUnsafeLinks(change.content);
    await refuseUnsafeInstanceLinks(db, change.content);
    const at = now();
    await db.transaction(async (tx) => {
      const [still] = await tx
        .update(experiments)
        .set({ updatedAt: at })
        .where(and(eq(experiments.id, id), eq(experiments.status, "draft")))
        .returning({ id: experiments.id });
      if (!still)
        throw conflict("Variants are locked once the test has started");
      // An instance of a deleted component is kept as plain layers (PRD 78).
      await tx
        .update(variants)
        .set({
          ...(await settleDeleted(tx, change, { savedBy })),
          updatedAt: at,
        })
        .where(eq(variants.id, variantId));
    });
  }

  // Writes content as a normal draft save does, so the page shows unpublished
  // changes. An overlay keeps the paused state it has now (PRD 88, part C):
  // only Pause and Resume change it, so a variant copied before a pause
  // can't undo it.
  async function saveDraft(
    actorId: string,
    pageId: string,
    content: PageContent,
  ) {
    refuseUnsafeLinks(content);
    await refuseUnsafeInstanceLinks(db, content);
    await db.transaction(async (tx) => {
      const [stored] = await tx
        .select({
          slug: schema.pages.slug,
          overlay: sql<unknown>`${schema.pages.content} #> '{ROOT,props,overlay}'`,
        })
        .from(schema.pages)
        .where(eq(schema.pages.id, pageId))
        .for("update");
      if (!stored) return;
      await tx
        .update(schema.pages)
        .set({
          content: keepOverlayPause(
            stored.slug,
            stored.overlay,
            await settleDeleted(tx, content),
          ),
          updatedBy: actorId,
          updatedAt: now(),
        })
        .where(eq(schema.pages.id, pageId));
    });
  }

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

  // Assignments that belong to a visitor or an account: the account's own,
  // and those of visitors it has been signed in on.
  function belongingTo(visitorId: string | null, userId: string | null) {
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

  async function linkVisitor(userId: string, visitorId: string) {
    await db
      .update(assignments)
      .set({ userId })
      .where(
        and(eq(assignments.visitorId, visitorId), isNull(assignments.userId)),
      );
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
      const { arms: results, suggestedWinnerId } = armResults(inputs, {
        allocation: experiment.allocation as "split" | "bandit",
        running: status === "running",
        random,
        reward,
      });
      const live = status === "running" || status === "paused";
      const taking = inputs.filter((arm) => arm.weight > 0);
      const smallest = taking.length
        ? Math.min(...taking.map((arm) => arm.visitors))
        : 0;
      // A finished test shows its winner; others the arm most likely best,
      // once every arm taking traffic has a visitor (before that the chances
      // only reflect the prior).
      const leaderIndex =
        status === "completed" && experiment.winnerVariantId
          ? results.findIndex((arm) => arm.id === experiment.winnerVariantId)
          : smallest === 0
            ? -1
            : results.reduce(
                (found, arm, index) =>
                  (inputs[index]?.weight ?? 0) > 0 &&
                  (found < 0 || arm.best > (results[found]?.best ?? 0))
                    ? index
                    : found,
                -1,
              );
      const leaderArm = results[leaderIndex];
      const leaderVariant = list[leaderIndex];
      const srmPValue =
        live &&
        experiment.allocation === "split" &&
        visitors >= dashboardLimits.srmMinVisitors
          ? sampleRatioPValue(inputs)
          : null;
      const elapsed = (from: Date | null) =>
        from ? (now().getTime() - from.getTime()) / dayMs : 0;
      const flags: ExperimentFlag[] = [];
      if (live && suggestedWinnerId) flags.push("winner");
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
        controlRate: results[0]?.rate ?? 0,
        suggestedWinnerId: live ? suggestedWinnerId : null,
        progress: Math.min(1, smallest / experimentLimits.minVisitors),
        srmPValue,
        flags,
        trend: trends.get(experiment.id) ?? days.map(() => 0),
      };
    });
    return { days, activity, counts, record, experiments: insights };
  }

  // A new customer's first payment, booked on one assignment per running
  // revenue test (PRD 53): the earliest of its members' assignments made
  // before the organisation first subscribed, so a long-standing customer
  // who sees a test and then renews adds nothing, and a team or a visitor on
  // two devices is counted once. An organisation with no subscription
  // stored yet (Stripe sends events in any order) is new.
  // When an organisation first subscribed, as stored; null for one Stripe
  // hasn't told us about yet, which counts as new.
  const subscribedAtOf = (organizationId: string) =>
    sql`(select min(${schema.subscriptions.createdAt}) from ${schema.subscriptions} where ${schema.subscriptions.organizationId} = ${organizationId})`;
  // The assignments a first payment could still book: in a running revenue
  // test and made before the organisation first subscribed.
  const bookable = (organizationId: string) => {
    const subscribedAt = subscribedAtOf(organizationId);
    return and(
      eq(experiments.status, "running"),
      eq(experiments.reward, "revenue"),
      sql`(${subscribedAt} is null or ${assignments.assignedAt} <= ${subscribedAt})`,
    );
  };
  // A refund held for a payment that turned out to book nothing.
  async function dropHeld(executor: Executor, invoiceId: string) {
    await executor
      .delete(payments)
      .where(and(eq(payments.invoiceId, invoiceId), isNull(payments.paidAt)));
  }

  async function creditRevenue(
    executor: Executor,
    event: Pick<
      InvoicePaid,
      "organizationId" | "currency" | "invoiceId" | "amountPaid" | "paidAt"
    >,
    userIds: string[],
    net: number,
  ) {
    await lockPayment(executor, event.invoiceId);
    // A refund or chargeback Stripe delivered before this payment.
    const [early] = await executor
      .select()
      .from(payments)
      .where(eq(payments.invoiceId, event.invoiceId))
      .limit(1);
    const credited = executor
      .select({ id: assignments.experimentId })
      .from(assignments)
      .where(
        and(
          inArray(assignments.userId, userIds),
          isNotNull(assignments.revenue),
        ),
      );
    const firsts = await executor
      .selectDistinctOn([assignments.experimentId], { id: assignments.id })
      .from(assignments)
      .innerJoin(experiments, eq(experiments.id, assignments.experimentId))
      .where(
        and(
          inArray(assignments.userId, userIds),
          bookable(event.organizationId),
          notInArray(assignments.experimentId, credited),
        ),
      )
      .orderBy(
        assignments.experimentId,
        // One the test counts before a short link's pin (PRD 149), so a
        // pinned device doesn't take revenue the test would have booked.
        asc(assignments.pinned),
        asc(assignments.assignedAt),
        asc(assignments.id),
      );
    if (!firsts.length) return dropHeld(executor, event.invoiceId);
    const currency = event.currency.toLowerCase();
    // A held chargeback in another currency than the invoice counts as the
    // whole payment, as it would have once booked.
    const foreign = early?.currency != null && early.currency !== currency;
    const taken = early
      ? {
          refunded: Math.min(early.refunded, event.amountPaid),
          disputed:
            foreign && early.disputed > 0 ? event.amountPaid : early.disputed,
        }
      : nothingTaken;
    const booked = await executor
      .update(assignments)
      .set({
        revenue: netAfterRefunds(net, event.amountPaid, taken),
        currency,
        revenueInvoiceId: event.invoiceId,
      })
      .where(
        and(
          inArray(
            assignments.id,
            firsts.map((row) => row.id),
          ),
          isNull(assignments.revenue),
        ),
      )
      .returning({ id: assignments.id });
    if (!booked.length) return dropHeld(executor, event.invoiceId);
    const paid = {
      amountPaid: event.amountPaid,
      net,
      currency,
      ...taken,
      paidAt: event.paidAt,
    };
    await executor
      .insert(payments)
      .values({ invoiceId: event.invoiceId, ...paid })
      .onConflictDoUpdate({ target: payments.invoiceId, set: paid });
  }

  // The paid and refunded events for one invoice can arrive together. A
  // lock per invoice, held to the end of the webhook's transaction, makes
  // the second wait for the first, so neither misses the other.
  async function lockPayment(executor: Executor, invoiceId: string) {
    await executor.execute(
      sql`select pg_advisory_xact_lock(62, hashtext(${invoiceId}))`,
    );
  }

  // A refund or lost chargeback takes the same share of the net amount back
  // out of every assignment its payment was booked on (PRD 62), floored at
  // zero, in tests running or finished. One heard before its payment is
  // held until the paid event books it (or drops it, if it books nothing),
  // unless the organisation is known and none of its members has an
  // assignment a first payment could still book: then no test will count
  // the payment, and the refund changes nothing.
  async function refundRevenue(executor: Executor, event: InvoiceRefunded) {
    await lockPayment(executor, event.invoiceId);
    const [payment] = await executor
      .select()
      .from(payments)
      .where(eq(payments.invoiceId, event.invoiceId))
      .for("update")
      .limit(1);
    if (!payment) {
      if (event.organizationId) {
        const [open] = await executor
          .select({ id: assignments.id })
          .from(assignments)
          .innerJoin(
            schema.member,
            eq(schema.member.userId, assignments.userId),
          )
          .innerJoin(experiments, eq(experiments.id, assignments.experimentId))
          .where(
            and(
              eq(schema.member.organizationId, event.organizationId),
              bookable(event.organizationId),
              isNull(assignments.revenue),
            ),
          )
          .limit(1);
        if (!open) return;
      }
      await executor
        .insert(payments)
        .values({
          invoiceId: event.invoiceId,
          ...afterRefund(nothingTaken, event, event.amount),
          currency: event.currency.toLowerCase(),
          refundedAt: event.refundedAt,
        })
        .onConflictDoNothing();
      return;
    }
    const base = payment.paidAt ? payment.amountPaid : event.amount;
    // A chargeback in another currency than the payment can't be compared,
    // so it counts as the whole payment.
    const foreign =
      event.reason === "chargeback" &&
      payment.currency !== null &&
      event.currency.toLowerCase() !== payment.currency;
    const next = afterRefund(
      payment,
      foreign ? { ...event, amountRefunded: base } : event,
      base,
    );
    if (
      next.refunded === payment.refunded &&
      next.disputed === payment.disputed
    )
      return;
    await executor
      .update(payments)
      .set({ ...next, refundedAt: event.refundedAt })
      .where(eq(payments.invoiceId, event.invoiceId));
    if (!payment.paidAt) return;
    await executor
      .update(assignments)
      .set({
        revenue: netAfterRefunds(payment.net, payment.amountPaid, next),
      })
      .where(eq(assignments.revenueInvoiceId, event.invoiceId));
  }

  // A paid store order (PRD 93) books its total net of tax on the buyer's
  // earliest assignment, made before it was paid, in each running revenue
  // test where the buyer hasn't booked revenue yet: like a subscription's
  // first payment, a buyer counts once per test. The buyer is the visitor
  // who checked out and their account. Kept in the payments as
  // `order:<id>`, so a refund comes back out the same way. Runs in a
  // savepoint and never throws: experiments must not fail a Stripe webhook.
  async function creditOrder(tx: BillingTransaction, order: OrderRevenue) {
    const key = `order:${order.orderId}`;
    const net = Math.max(0, order.amountPaid - order.tax);
    try {
      await tx.transaction(async (executor) => {
        await lockPayment(executor, key);
        const who = belongingTo(order.visitorId, order.userId);
        if (!who || net <= 0) return dropHeld(executor, key);
        const [early] = await executor
          .select()
          .from(payments)
          .where(eq(payments.invoiceId, key))
          .limit(1);
        // One the test counts before a short link's pin (PRD 149), as
        // creditRevenue does, so a pinned device doesn't take the order.
        const found = await executor.execute(sql`
          select a.id, a.experiment_id, a.assigned_at, a.revenue
          from experiment_assignments a
          join experiments e on e.id = a.experiment_id
          where e.status = 'running' and e.reward = 'revenue' and (${who})
          order by a.experiment_id, a.pinned, a.assigned_at, a.id`);
        const rows = found.rows as {
          id: string;
          experiment_id: string;
          assigned_at: Date | string;
          revenue: number | string | null;
        }[];
        const booked = new Set(
          rows
            .filter((row) => row.revenue !== null)
            .map((row) => row.experiment_id),
        );
        const firsts = new Map<string, string>();
        for (const row of rows)
          if (
            !booked.has(row.experiment_id) &&
            !firsts.has(row.experiment_id) &&
            new Date(row.assigned_at) <= order.paidAt
          )
            firsts.set(row.experiment_id, row.id);
        if (!firsts.size) return dropHeld(executor, key);
        const currency = order.currency.toLowerCase();
        const taken = early
          ? {
              refunded: Math.min(early.refunded, order.amountPaid),
              disputed: Math.min(early.disputed, order.amountPaid),
            }
          : nothingTaken;
        const updated = await executor
          .update(assignments)
          .set({
            revenue: netAfterRefunds(net, order.amountPaid, taken),
            currency,
            revenueInvoiceId: key,
          })
          .where(
            and(
              inArray(assignments.id, [...firsts.values()]),
              isNull(assignments.revenue),
            ),
          )
          .returning({ id: assignments.id });
        if (!updated.length) return dropHeld(executor, key);
        const paid = {
          amountPaid: order.amountPaid,
          net,
          currency,
          ...taken,
          paidAt: order.paidAt,
        };
        await executor
          .insert(payments)
          .values({ invoiceId: key, ...paid })
          .onConflictDoUpdate({ target: payments.invoiceId, set: paid });
      });
    } catch (error) {
      logger.warn(
        {
          orderId: order.orderId,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Booking an order's revenue on tests failed; the order was recorded",
      );
    }
  }
  // A store order's refund or lost chargeback, as for an invoice's.
  async function refundOrder(
    tx: BillingTransaction,
    orderId: string,
    event: Omit<InvoiceRefunded, "invoiceId" | "organizationId" | "chargeId">,
  ) {
    try {
      await tx.transaction((savepoint) =>
        refundRevenue(savepoint, {
          ...event,
          invoiceId: `order:${orderId}`,
          organizationId: null,
          chargeId: "",
        }),
      );
    } catch (error) {
      logger.warn(
        { orderId, errorName: error instanceof Error ? error.name : "Error" },
        "Taking an order's refund out of test revenue failed; the refund was recorded",
      );
    }
  }

  const hooks: BillingHooks = {
    invoicePaid: [
      // An organisation's first payment credits its members' assignments,
      // once each. A trial's first invoice is for nothing, so any paid
      // invoice counts, whatever its billing reason. It runs in a savepoint
      // and never throws: experiments must not fail a Stripe webhook.
      // Revenue bandits (PRD 53) also book the payment net of tax, once per
      // organisation and test (see creditRevenue).
      async (event, tx) => {
        if (event.amountPaid <= 0) return;
        try {
          await tx.transaction(async (savepoint) => {
            const members = await savepoint
              .select({ userId: schema.member.userId })
              .from(schema.member)
              .where(eq(schema.member.organizationId, event.organizationId));
            const userIds = members.map((row) => row.userId);
            await convertUsers(savepoint, userIds, "subscribe");
            const net = Math.max(0, event.amountPaid - event.tax);
            if (userIds.length && net > 0)
              await creditRevenue(savepoint, event, userIds, net);
            else await dropHeld(savepoint, event.invoiceId);
          });
        } catch (error) {
          logger.warn(
            {
              eventId: event.eventId,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "Counting the subscribe goal failed; the payment was recorded",
          );
        }
      },
    ],
    invoiceRefunded: [
      // Refunds and lost chargebacks come back out of revenue tests (PRD
      // 62). In a savepoint and never throws, like the paid listener.
      async (event, tx) => {
        try {
          await tx.transaction((savepoint) => refundRevenue(savepoint, event));
        } catch (error) {
          logger.warn(
            {
              eventId: event.eventId,
              invoiceId: event.invoiceId,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "Taking a refund out of test revenue failed; the refund was recorded",
          );
        }
      },
    ],
  };

  // Told when a test is completed (outbound webhooks, PRD 67); must not throw.
  const finished: Array<(experiment: Experiment) => unknown> = [];

  const service = {
    hooks,
    creditOrder,
    refundOrder,
    get,
    onFinished(listener: (experiment: Experiment) => unknown) {
      finished.push(listener);
    },
    dashboard,
    async list(pageId?: string): Promise<ExperimentSummary[]> {
      const rows = await db
        .select({ experiment: experiments, page: schema.pages })
        .from(experiments)
        .innerJoin(schema.pages, eq(schema.pages.id, experiments.pageId))
        .where(pageId ? eq(experiments.pageId, pageId) : undefined)
        .orderBy(desc(experiments.updatedAt), asc(experiments.id));
      const ids = rows.map((row) => row.experiment.id);
      const [lists, sums] = await Promise.all([variantsOf(ids), totals(ids)]);
      return rows.map(({ experiment, page }) =>
        summary(
          experiment,
          page,
          lists.get(experiment.id)?.length ?? 0,
          sums.get(experiment.id),
        ),
      );
    },

    /**
     * The tests an admin can step through on a live page (PRD 84): running,
     * paused and draft ones, never completed ones, most recently changed
     * first. A page test runs only on its own page; a section test can sit
     * in the header or footer too.
     */
    async onPage(slug: string): Promise<PageExperiment[]> {
      const rows = await db
        .select({ experiment: experiments })
        .from(experiments)
        .innerJoin(schema.pages, eq(schema.pages.id, experiments.pageId))
        .where(
          and(
            notInArray(experiments.status, ["completed"]),
            or(
              eq(schema.pages.slug, slug),
              and(
                eq(experiments.kind, "block"),
                inArray(schema.pages.slug, [...sitePartSlugs]),
              ),
            ),
          ),
        )
        .orderBy(desc(experiments.updatedAt), asc(experiments.id));
      const lists = await variantsOf(rows.map((row) => row.experiment.id));
      return rows.map(({ experiment }) => ({
        id: experiment.id,
        name: experiment.name,
        kind: experiment.kind as PageExperiment["kind"],
        status: experiment.status as ExperimentStatus,
        variants: (lists.get(experiment.id) ?? []).map((variant) => ({
          key: variant.key,
          name: variant.name,
          content:
            experiment.kind === "page" && variant.key !== controlKey
              ? ((variant.content as PageContent | null) ?? null)
              : null,
        })),
      }));
    },

    async create(actorId: string, input: ExperimentCreateInput) {
      const [page] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, input.pageId));
      if (!page)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      // A template is a page test with Variant B already changed, built
      // from what visitors see now: the published version.
      if (input.arms && (input.kind !== "block" || input.template))
        throw new HTTPException(400, {
          message: "Named arms are for one-section tests",
        });
      let kind = input.kind;
      let goal = input.goal;
      let variantContent: PageContent | null =
        kind === "page" ? baseContent(page) : null;
      // What Variant B was copied from, to tell its own edits apart.
      const copiedFrom = baseContent(page);
      if (input.template) {
        const applied = applyExperimentTemplate(
          baseContent(page),
          input.template,
        );
        if (!applied)
          throw new HTTPException(422, {
            message: `This page has no ${experimentTemplates[input.template.id].missing} to test. Pick another page or start from a blank test.`,
          });
        kind = "page";
        variantContent = applied.content;
        // A button test counts clicks on that button, wherever it goes.
        if (input.template.id === "cta" && applied.target.href) {
          const href = linkGoal(applied.target.href, options.appOrigin);
          if (href)
            goal = {
              type: "events",
              match: "any",
              events: [
                {
                  name: "link_clicked",
                  filter: { op: "equals", value: href },
                },
              ],
            };
        }
      }
      // A test of one product's page (PRD 93, part D2): a page test of the
      // store's product page, for a product there is.
      const productId = input.productId ?? null;
      if (productId) {
        if (page.slug !== storePageSlugs.product || kind !== "page")
          throw new HTTPException(400, {
            message:
              "Only a page test of the store's Product page can be for one product",
          });
        const [product] = await db
          .select({ id: schema.storeProducts.id })
          .from(schema.storeProducts)
          .where(eq(schema.storeProducts.id, productId));
        if (!product)
          throw new HTTPException(404, {
            message: "That product doesn't exist",
          });
      }
      // Variant B is written as a page: the template's words in it, and the
      // page's own links, are checked as any save of the page would be.
      refuseUnsafeLinks(variantContent);
      await refuseUnsafeInstanceLinks(db, variantContent);
      const at = now();
      const id = randomUUID();
      const schedule = {
        startsAt: toDate(input.startsAt ?? null),
        endsAt: toDate(input.endsAt ?? null),
      };
      checkSchedule(schedule, { start: true, end: true }, at);
      await db.transaction(async (tx) => {
        await tx.insert(experiments).values({
          id,
          name: input.name,
          hypothesis: input.hypothesis,
          kind,
          status: "draft",
          allocation: input.allocation,
          reward: input.reward,
          context: input.context,
          goal,
          pageId: page.id,
          productId,
          ...schedule,
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        });
        const names = ["Control", ...(input.arms ?? ["Variant B"])];
        const weights = evenWeights(names.length);
        await tx.insert(variants).values(
          names.map((name, position) => ({
            id: randomUUID(),
            experimentId: id,
            key: variantKeys.charAt(position),
            name,
            weight: weights[position] ?? 0,
            content: position === 0 ? null : variantContent,
            base: position > 0 && variantContent ? copiedFrom : null,
            position,
            createdAt: at,
            updatedAt: at,
          })),
        );
      });
      return get(id);
    },

    async update(id: string, input: ExperimentUpdate, actorId?: string) {
      const { experiment, page } = await findRow(id);
      const draft = experiment.status === "draft";
      if (input.variants && !draft)
        throw conflict("Variants are locked once the test has started");
      for (const variant of input.variants ?? [])
        refuseUnsafeLinks(variant.content);
      await refuseUnsafeInstanceLinks(
        db,
        input.variants?.map((variant) => variant.content),
      );
      const banditSettings =
        input.reward !== undefined || input.context !== undefined;
      if ((input.goal || input.allocation || banditSettings) && !draft)
        throw conflict(
          "The goal and allocation are locked once the test has started",
        );
      // Switching a draft to a fixed split drops its bandit settings; asking
      // a split test to reward revenue or learn per audience is refused.
      const allocation = input.allocation ?? experiment.allocation;
      const bandit =
        allocation === "bandit"
          ? {
              reward: input.reward ?? (experiment.reward as ExperimentReward),
              context:
                input.context === undefined
                  ? (experiment.context as ExperimentContext)
                  : input.context,
            }
          : { reward: "conversions" as const, context: null };
      const problem = banditOnlyProblem({
        allocation: allocation as "split" | "bandit",
        reward: input.reward,
        context: input.context,
      });
      if (problem) throw invalid(problem);
      if (input.startsAt !== undefined && !draft)
        throw conflict("The test has started, so its start is fixed");
      if (input.endsAt !== undefined && experiment.status === "completed")
        throw conflict("A completed test has nothing left to stop");
      const at = now();
      const schedule = {
        startsAt:
          input.startsAt === undefined
            ? experiment.startsAt
            : toDate(input.startsAt),
        endsAt:
          input.endsAt === undefined ? experiment.endsAt : toDate(input.endsAt),
      };
      checkSchedule(
        // Once started, only the stop counts.
        draft ? schedule : { startsAt: null, endsAt: schedule.endsAt },
        {
          start: input.startsAt !== undefined,
          end: input.endsAt !== undefined,
        },
        at,
      );
      await db.transaction(async (tx) => {
        await tx
          .update(experiments)
          .set({
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.hypothesis === undefined
              ? {}
              : { hypothesis: input.hypothesis }),
            ...(input.goal ? { goal: input.goal } : {}),
            ...(input.allocation ? { allocation: input.allocation } : {}),
            ...(input.allocation || banditSettings ? bandit : {}),
            ...(input.startsAt === undefined
              ? {}
              : { startsAt: schedule.startsAt }),
            ...(input.endsAt === undefined ? {} : { endsAt: schedule.endsAt }),
            updatedAt: at,
          })
          .where(eq(experiments.id, id));
        const locked =
          input.variants || input.goal || input.allocation || banditSettings;
        if (locked) {
          // Still a draft: a start in the meantime locks these.
          const [row] = await tx
            .select({ status: experiments.status })
            .from(experiments)
            .where(eq(experiments.id, id))
            .for("update");
          if (row?.status !== "draft")
            throw conflict("The test has started, so that is locked");
        }
        if (!input.variants) return;
        const existing = await tx
          .select()
          .from(variants)
          .where(eq(variants.experimentId, id));
        const byId = new Map(existing.map((row) => [row.id, row]));
        const chosen = input.variants.map((variant, position) => {
          const previous = variant.id ? byId.get(variant.id) : undefined;
          const pageVariant =
            experiment.kind === "page" && variant.key !== controlKey;
          const content = pageVariant
            ? (variant.content ??
              (previous?.content as PageContent | null | undefined) ??
              baseContent(page))
            : null;
          // A variant keeps the page it was first copied from.
          const base = pageVariant
            ? ((previous?.content
                ? (previous.base as PageContent | null)
                : null) ?? baseContent(page))
            : null;
          return {
            id: previous?.id ?? randomUUID(),
            experimentId: id,
            key: variant.key,
            name: variant.name,
            weight: variant.weight,
            content,
            base,
            position,
            createdAt: previous?.createdAt ?? at,
            updatedAt: at,
          };
        });
        // An instance of a deleted component is kept as plain layers (PRD
        // 78). Its components are locked here, before any variant row: the
        // order a component's delete and an overlay's rename take them in.
        const trees = await settleDeleted(
          tx,
          chosen.map((row) => ({ content: row.content, base: row.base })),
          { savedBy: actorId },
        );
        // Replaced as a set, so keys can move between variants. A draft has
        // no assignments to lose.
        await tx.delete(variants).where(eq(variants.experimentId, id));
        await tx
          .insert(variants)
          .values(chosen.map((row, index) => ({ ...row, ...trees[index] })));
      });
      return get(id);
    },

    /**
     * A new draft with the same page, goal, allocation and variants (names,
     * weights and page trees). Nothing is counted yet. A block test's copy
     * needs its own Split test block on the page.
     */
    async duplicate(actorId: string, id: string) {
      const { experiment } = await findRow(id);
      const list = (await variantsOf([id])).get(id) ?? [];
      const at = now();
      const copyId = randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(experiments).values({
          id: copyId,
          name: copyName(experiment.name),
          hypothesis: experiment.hypothesis,
          kind: experiment.kind,
          status: "draft",
          allocation: experiment.allocation,
          reward: experiment.reward,
          context: experiment.context,
          goal: experiment.goal,
          pageId: experiment.pageId,
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        });
        if (list.length)
          await tx.insert(variants).values(
            list.map((variant) => ({
              id: randomUUID(),
              experimentId: copyId,
              key: variant.key,
              name: variant.name,
              weight: variant.weight,
              content: variant.content,
              base: variant.base,
              position: variant.position,
              createdAt: at,
              updatedAt: at,
            })),
          );
      });
      return get(copyId);
    },

    async remove(id: string) {
      const { experiment } = await findRow(id);
      if (experiment.status === "running" || experiment.status === "paused")
        throw conflict("Complete the test before deleting it");
      await db.delete(experiments).where(eq(experiments.id, id));
    },

    async act(id: string, action: ExperimentAction) {
      const { experiment, page } = await findRow(id);
      const at = now();
      const from = experiment.status;
      let change: Partial<ExperimentRow>;
      switch (action.action) {
        case "start":
          if (from !== "draft") throw conflict("Only a draft can start");
          if (!page.published || !page.publishedAt)
            throw conflict("Publish the page before starting the test");
          if (experiment.kind === "page") {
            // One per page, or per product on the store's product page
            // (PRD 93, part D2).
            const [other] = await db
              .select({ id: experiments.id })
              .from(experiments)
              .where(
                and(
                  eq(experiments.pageId, page.id),
                  eq(experiments.kind, "page"),
                  inArray(experiments.status, live),
                  experiment.productId
                    ? eq(experiments.productId, experiment.productId)
                    : isNull(experiments.productId),
                ),
              )
              .limit(1);
            if (other) throw pageTaken();
          } else {
            const arms = splitTestArmKeys(page.published.content, id);
            const keys = (
              await db
                .select({ key: variants.key })
                .from(variants)
                .where(eq(variants.experimentId, id))
            ).map((row) => row.key);
            if (!arms || keys.some((key) => !arms.has(key)))
              throw conflict(
                "Add every variant's arm to the Split test on the page and publish it",
              );
          }
          change = { status: "running", startedAt: at };
          break;
        case "pause":
          if (from !== "running")
            throw conflict("Only a running test can pause");
          change = { status: "paused" };
          break;
        case "resume":
          if (from !== "paused")
            throw conflict("Only a paused test can resume");
          // Resuming past the scheduled stop runs on with no stop.
          change =
            experiment.endsAt && experiment.endsAt <= at
              ? { status: "running", endsAt: null }
              : { status: "running" };
          break;
        case "complete": {
          if (from !== "running" && from !== "paused")
            throw conflict("Only a running or paused test can complete");
          if (action.winnerVariantId) {
            const [winner] = await db
              .select({ id: variants.id })
              .from(variants)
              .where(
                and(
                  eq(variants.experimentId, id),
                  eq(variants.id, action.winnerVariantId),
                ),
              );
            if (!winner)
              throw new HTTPException(400, {
                message: "The winner must be one of the test's variants",
              });
          }
          change = {
            status: "completed",
            endedAt: at,
            winnerVariantId: action.winnerVariantId,
          };
          break;
        }
      }
      // The status in the WHERE makes two admins acting at once safe.
      let updated: { id: string } | undefined;
      try {
        [updated] = await db
          .update(experiments)
          .set({ ...change, updatedAt: at })
          .where(and(eq(experiments.id, id), eq(experiments.status, from)))
          .returning({ id: experiments.id });
      } catch (error) {
        if (isLivePageTaken(error)) throw pageTaken();
        throw error;
      }
      if (!updated) throw conflict("The test changed; reload and try again");
      const result = await get(id);
      if (change.status === "completed")
        for (const listener of finished) void listener(result);
      return result;
    },

    results,

    segments,
    linkResults,

    /**
     * Applies the schedule (PRD 43): drafts past their start begin, running
     * tests past their stop pause. Each goes through `act`, so a start that
     * can't happen yet (an unpublished page, another test on it) waits and
     * shows as late on the dashboard; replicas racing each other are safe.
     */
    async runSchedule() {
      const at = now();
      const due = await db
        .select({
          id: experiments.id,
          name: experiments.name,
          status: experiments.status,
        })
        .from(experiments)
        .where(
          or(
            and(eq(experiments.status, "draft"), lte(experiments.startsAt, at)),
            and(eq(experiments.status, "running"), lte(experiments.endsAt, at)),
          ),
        );
      const done = {
        started: 0,
        stopped: 0,
        waiting: 0,
        // The tests paused at their end, for admin alerts (PRD 48).
        stoppedTests: [] as { id: string; name: string }[],
      };
      for (const row of due) {
        const starting = row.status === "draft";
        try {
          await this.act(row.id, { action: starting ? "start" : "pause" });
          done[starting ? "started" : "stopped"] += 1;
          if (!starting) done.stoppedTests.push({ id: row.id, name: row.name });
        } catch (error) {
          if (!(error instanceof HTTPException)) throw error;
          done.waiting += 1;
        }
      }
      return done;
    },

    /**
     * Writes a variant into the page's draft: a page variant's tree, or its
     * arm in place of the SplitTest block. Without a variant it's the
     * winner, and a running test applies the suggested winner; it needs
     * one. Naming a variant promotes it, winner or not, once the test is
     * completed.
     */
    async apply(actorId: string, id: string, variantId?: string) {
      const { experiment, page } = await findRow(id);
      if (experiment.status !== "completed" && experiment.status !== "running")
        throw conflict(
          "Only a running or completed test has a winner to apply",
        );
      if (variantId && experiment.status !== "completed")
        throw conflict("Complete the test before promoting a variant");
      let winnerId = variantId ?? experiment.winnerVariantId;
      if (!winnerId && experiment.status === "running")
        winnerId = (await results(id)).suggestedWinnerId;
      if (!winnerId) throw conflict("Choose a winner before applying it");
      const [winner] = await db
        .select()
        .from(variants)
        .where(and(eq(variants.experimentId, id), eq(variants.id, winnerId)));
      if (!winner)
        throw variantId
          ? notFound("No such variant in this test")
          : conflict("The winning variant no longer exists");
      if (experiment.kind === "page") {
        if (winner.key !== controlKey && winner.content)
          await saveDraft(actorId, page.id, winner.content as PageContent);
      } else {
        let content: PageContent;
        try {
          content = applySplitWinner(
            page.content as PageContent,
            id,
            winner.key,
          );
        } catch (error) {
          if (error instanceof SplitTestError) throw conflict(error.message);
          throw error;
        }
        await saveDraft(actorId, page.id, content);
      }
      return { pageId: page.id, pageSlug: page.slug };
    },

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
    async assign(input: {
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
      if (userId) await linkVisitor(userId, input.visitorId);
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
        const visitorSource = await sourceOf();
        const allocation = experiment.allocation as "split" | "bandit";
        const bandit = allocation === "bandit";
        // A contextual bandit learns from the visitor's own audience once it
        // has enough data, and from everyone until then (PRD 53).
        const context = bandit
          ? (experiment.context as ExperimentContext)
          : null;
        // The visitor's audience: its column and their value in it. Per link
        // (PRD 149 part B), someone no link brought learns from everyone,
        // as a visitor with no device or country does.
        const [column, value] = context
          ? {
              device: [assignments.device, input.device ?? null] as const,
              source: [assignments.source, visitorSource] as const,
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
            source: visitorSource,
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
    },

    /**
     * Saves one page variant's tree while the test is a draft; the variant
     * editor's autosave uses it.
     */
    async setVariantContent(
      id: string,
      variantId: string,
      content: PageContent,
      actorId?: string,
    ) {
      await draftPageVariant(id, variantId);
      await writeVariant(id, variantId, { content }, actorId);
      return get(id);
    },

    /**
     * Moves a draft page variant onto the page visitors see now: its own
     * edits replayed on top (keepChanges), or a fresh copy of the page.
     */
    async rebase(id: string, variantId: string, keepChanges: boolean) {
      const { page, variant } = await draftPageVariant(id, variantId);
      const current = baseContent(page);
      const content = (variant.content as PageContent | null) ?? current;
      const base = (variant.base as PageContent | null) ?? current;
      let next = { content: current, conflicts: 0 };
      if (keepChanges)
        try {
          next = mergeTrees(base, content, current);
        } catch (error) {
          if (!(error instanceof MergeError)) throw error;
          throw conflict(
            "Your edits couldn't be replayed on the page as it is now. Start over from the page instead.",
          );
        }
      await writeVariant(id, variantId, {
        content: next.content,
        base: current,
      });
      return { experiment: await get(id), conflicts: next.conflicts };
    },

    /** A browser-reported goal: counted once, for an assigned visitor. */
    async convert(experimentId: string, visitorId: string) {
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
    },

    /** Links a visitor's assignments to the account that signed in. */
    async linkVisitor(userId: string, visitorId: string) {
      await linkVisitor(userId, visitorId);
      await settleAccount(userId);
    },

    /** A new account: link the visitor, then count the sign-up goals. */
    async recordSignup(userId: string, visitorId: string | null) {
      if (visitorId) await linkVisitor(userId, visitorId);
      const converted = await convertUsers(db, [userId], "signup");
      return converted + (await settleAccount(userId));
    },

    /** Counts event goals; registered with the event store's onRecorded. */
    recordEvent,
  };
  return {
    ...service,
    create: changed(service.create),
    update: changed(service.update),
    remove: changed(service.remove),
    act: changed(service.act),
  };
}
