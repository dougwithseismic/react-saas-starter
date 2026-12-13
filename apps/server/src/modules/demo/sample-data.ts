/*
 * Sample data for the demo tour (PRD 56): one finished headline test with
 * daily numbers on an existing page, and one agent proposal waiting for
 * approval. Since PRD 85 it also gives the demo account an organisation and
 * an approved affiliate account with its history (see sample-affiliate.ts).
 * Since PRD 88, part B, three draft overlays with their rules, two with a
 * draft form (see sample-overlays.ts). Since PRD 93, part C, eight orders
 * of the sample products (see sample-orders.ts). And replies by the sample
 * people on the template's sample community posts (see sample-community.ts).
 * Every row has a fixed id from `sampleTour` or starting `sample_`, which
 * makes a second run insert nothing and lets the screens label it.
 *
 * The numbers come from a seeded generator, so a dry run prints exactly what
 * an apply would write. Run it with apps/server/scripts/demo-sample-data.ts.
 * Once applied, a daily job keeps the proposal pending (see
 * createSampleProposalRefresh); it never inserts anything.
 */
import {
  applyExperimentTemplate,
  isReadOnly,
  type PageContent,
  pagePath,
  sampleTour,
  sitePartSlugs,
} from "@repo/contracts";
import { and, type Database, eq, inArray, schema, sql } from "@repo/db";
import type { Environment } from "../../config/env.js";
import {
  installSampleActivity,
  removeSampleActivity,
} from "../mcp-analytics/samples.js";
import {
  applySampleAffiliate,
  describeSampleAffiliate,
  planSampleAffiliate,
  removeSampleAffiliate,
  type SampleAffiliatePlan,
  type SampleAffiliateResult,
} from "./sample-affiliate.js";
import {
  applySampleCommunity,
  describeSampleCommunity,
  planSampleCommunity,
  removeSampleCommunity,
  type SampleCommunityPlan,
  type SampleCommunityResult,
} from "./sample-community.js";
import {
  applySampleOrders,
  describeSampleOrders,
  planSampleOrders,
  removeSampleOrders,
  type SampleOrdersPlan,
  type SampleOrdersResult,
} from "./sample-orders.js";
import {
  applySampleOverlays,
  describeSampleOverlays,
  planSampleOverlays,
  removeSampleOverlays,
  type SampleOverlaysPlan,
  type SampleOverlaysResult,
} from "./sample-overlays.js";
import {
  applySampleShowcase,
  removeSampleShowcase,
  type SampleShowcaseResult,
} from "./sample-showcase.js";

const dayMs = 24 * 60 * 60 * 1000;
const minuteMs = 60 * 1000;
/** How old the sample proposal looks: recent, and well inside 7 days. */
const proposalAgeMs = 40 * minuteMs;

/** How long the sample test ran, and how long ago it finished. */
export const sampleTestDays = 14;
const finishedDaysAgo = 3;

const headline = "Own your whole stack,\ndown to the code.";
const rates = { a: 0.031, b: 0.04 } as const;

export class SampleDataError extends Error {}
const sampleDataError = (message: string) => new SampleDataError(message);

export type SampleDataOptions = {
  /** DEMO_EMAIL: the shared read-only account the sign-in page offers. */
  demoEmail: string;
  /** The page the test ran on; the home page unless given. */
  pageSlug?: string;
  now?: Date;
  /** For billing's webhook code and the affiliates service (PRD 85). */
  env: Environment;
};

type ExperimentRow = typeof schema.experiments.$inferInsert;
type VariantRow = typeof schema.experimentVariants.$inferInsert;
type AssignmentRow = typeof schema.experimentAssignments.$inferInsert;
type ProposalRow = typeof schema.agentToolProposals.$inferInsert;

export type SampleDataPlan = {
  demoUser: { id: string; email: string };
  page: { id: string; slug: string; title: string };
  experiment: ExperimentRow;
  variants: VariantRow[];
  assignments: AssignmentRow[];
  proposal: ProposalRow;
  /** The demo organisation and affiliate account (PRD 85). */
  affiliate: SampleAffiliatePlan;
  /** Three draft overlays and their forms (PRD 88, part B). */
  overlays: SampleOverlaysPlan;
  /** Orders of the sample products (PRD 93, part C). */
  orders: SampleOrdersPlan;
  /** Replies on the template's sample community posts. */
  community: SampleCommunityPlan;
  /** For billing's webhook code, which pays the sample orders. */
  env: Environment;
  /** What is already stored under the sample ids. */
  existing: {
    experiment: boolean;
    variants: number;
    assignments: number;
    proposal: { status: string; createdAt: Date } | null;
  };
};

/** mulberry32: small, fast and the same on every run. */
function generator(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const utcDay = (date: Date) =>
  new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );

// Where the sample's visitors are (PRD 61), as cumulative shares, so the
// By audience table has big markets and a tail added up as Other.
const sampleCountries = [
  ["US", 0.36],
  ["GB", 0.5],
  ["DE", 0.61],
  ["CA", 0.69],
  ["FR", 0.76],
  ["AU", 0.81],
  ["NL", 0.85],
  ["IN", 0.88],
  ["SE", 0.9],
  ["ES", 0.92],
  ["BR", 0.94],
  ["JP", 0.96],
  ["IE", 0.98],
  ["NZ", 1],
] as const;
// Spread evenly by visitor number, so the random sequence (and every other
// number in the sample) stays as it was before countries were added.
const sampleCountry = (n: number) => {
  const share = (n * 0.618034) % 1;
  return (sampleCountries.find(([, upTo]) => share < upTo) ?? ["US"])[0];
};

/**
 * Visitors and sign-ups per day for the control (a) and the new headline
 * (b), then one assignment row per visitor. Weekends are quieter.
 */
export function sampleAssignments(firstDay: Date): AssignmentRow[] {
  const random = generator(56);
  const rows: AssignmentRow[] = [];
  const counters = { a: 0, b: 0 };
  for (let day = 0; day < sampleTestDays; day += 1) {
    const start = new Date(firstDay.getTime() + day * dayMs);
    const weekend = [0, 6].includes(start.getUTCDay());
    const traffic = (weekend ? 128 : 176) * (0.9 + random() * 0.2);
    for (const key of ["a", "b"] as const) {
      const visitors = Math.round((traffic / 2) * (0.95 + random() * 0.1));
      const conversions = Math.round(
        visitors * rates[key] * (0.7 + random() * 0.6),
      );
      for (let index = 0; index < visitors; index += 1) {
        counters[key] += 1;
        const n = String(counters[key]).padStart(5, "0");
        // Between 07:00 and 22:00 UTC, converting within 90 minutes.
        const assignedAt = new Date(
          start.getTime() + 7 * 60 * minuteMs + random() * 15 * 60 * minuteMs,
        );
        const roll = random();
        const where = random();
        rows.push({
          id: `sample_tour_asg_${key}_${n}`,
          experimentId: sampleTour.experimentId,
          variantId:
            key === "a" ? sampleTour.controlVariantId : sampleTour.variantId,
          visitorId: `sample-tour-visitor-${key}-${n}`,
          userId: null,
          device: roll < 0.6 ? "desktop" : roll < 0.94 ? "phone" : "tablet",
          source:
            where < 0.44
              ? "search"
              : where < 0.74
                ? "direct"
                : where < 0.88
                  ? "social"
                  : "other",
          country: sampleCountry(counters[key]),
          revenue: null,
          currency: null,
          assignedAt,
          convertedAt:
            index < conversions
              ? new Date(assignedAt.getTime() + (2 + random() * 88) * minuteMs)
              : null,
        });
      }
    }
  }
  return rows;
}

/** Reads what the seed needs and builds every row it would write. */
export async function planSampleData(
  db: Database,
  options: SampleDataOptions,
): Promise<SampleDataPlan> {
  const now = options.now ?? new Date();
  const slug = options.pageSlug ?? "home";
  const [demoUser] = await db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      role: schema.user.role,
    })
    .from(schema.user)
    .where(sql`lower(${schema.user.email}) = lower(${options.demoEmail})`)
    .limit(1);
  if (!demoUser)
    throw new SampleDataError(
      `No account with the email ${options.demoEmail}. Set DEMO_EMAIL to the demo login.`,
    );
  // The same check as GET /api/demo-account: only a read-only account.
  if (!isReadOnly(demoUser.role))
    throw new SampleDataError(
      `${demoUser.email} is not a viewer, so it isn't the demo account. Nothing was written.`,
    );
  const [page] = await db
    .select()
    .from(schema.pages)
    .where(eq(schema.pages.slug, slug))
    .limit(1);
  if (!page || sitePartSlugs.includes(page.slug))
    throw new SampleDataError(
      `There's no page at ${pagePath(slug)} to put the sample test on.`,
    );
  const base = (page.published?.content ?? page.content) as PageContent;
  const applied = applyExperimentTemplate(base, {
    id: "headline",
    text: headline,
  });
  if (!applied)
    throw new SampleDataError(
      `${pagePath(slug)} has no hero headline for the sample test. Pass --page with another page's address.`,
    );

  const firstDay = new Date(
    utcDay(now).getTime() - (sampleTestDays + finishedDaysAgo) * dayMs,
  );
  const startedAt = new Date(firstDay.getTime() + 7 * 60 * minuteMs);
  const endedAt = new Date(
    firstDay.getTime() + sampleTestDays * dayMs + 7 * 60 * minuteMs,
  );
  const experiment: ExperimentRow = {
    id: sampleTour.experimentId,
    name: "Sample: Shorter hero headline",
    hypothesis:
      "Sample data for the demo tour. A headline that says what you get in one line gets more visitors to create an account.",
    kind: "page",
    status: "completed",
    allocation: "split",
    reward: "conversions",
    context: null,
    goal: {
      type: "events",
      match: "any",
      events: [{ name: "account.created" }],
    },
    pageId: page.id,
    // No winner is chosen, so nothing can be applied to the page.
    winnerVariantId: null,
    startedAt,
    endedAt,
    createdBy: null,
    createdAt: new Date(startedAt.getTime() - 60 * minuteMs),
    updatedAt: endedAt,
  };
  const variants: VariantRow[] = [
    {
      id: sampleTour.controlVariantId,
      experimentId: sampleTour.experimentId,
      key: "a",
      name: "Control",
      weight: 50,
      content: null,
      base: null,
      position: 0,
      createdAt: experiment.createdAt,
      updatedAt: experiment.createdAt,
    },
    {
      id: sampleTour.variantId,
      experimentId: sampleTour.experimentId,
      key: "b",
      name: "New headline",
      weight: 50,
      content: applied.content,
      base,
      position: 1,
      createdAt: experiment.createdAt,
      updatedAt: experiment.createdAt,
    },
  ];
  const proposal: ProposalRow = {
    id: sampleTour.proposalId,
    tool: "create_experiment",
    input: {
      page: pagePath(page.slug),
      name: "Sample: Clearer call to action",
      hypothesis:
        "Naming what happens next on the main button gets more visitors to sign up.",
      change: "cta",
      text: "See it working",
      goal: "signup",
    },
    userId: demoUser.id,
    source: "mcp",
    status: "pending",
    createdAt: new Date(now.getTime() - proposalAgeMs),
  };

  const [storedExperiment] = await db
    .select({ id: schema.experiments.id })
    .from(schema.experiments)
    .where(eq(schema.experiments.id, sampleTour.experimentId));
  const [storedVariants] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(schema.experimentVariants)
    .where(eq(schema.experimentVariants.experimentId, sampleTour.experimentId));
  const [storedAssignments] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(schema.experimentAssignments)
    .where(
      eq(schema.experimentAssignments.experimentId, sampleTour.experimentId),
    );
  const [storedProposal] = await db
    .select({
      status: schema.agentToolProposals.status,
      createdAt: schema.agentToolProposals.createdAt,
    })
    .from(schema.agentToolProposals)
    .where(eq(schema.agentToolProposals.id, sampleTour.proposalId));

  const affiliate = await planSampleAffiliate(
    db,
    {
      demoUser: { id: demoUser.id, email: demoUser.email },
      now,
      env: options.env,
    },
    sampleDataError,
  );
  const overlays = await planSampleOverlays(db, { now });
  const orders = await planSampleOrders(db, { now });
  const community = await planSampleCommunity(db, { now });

  return {
    demoUser: { id: demoUser.id, email: demoUser.email },
    page: { id: page.id, slug: page.slug, title: page.title },
    experiment,
    variants,
    assignments: sampleAssignments(firstDay),
    proposal,
    affiliate,
    overlays,
    orders,
    community,
    env: options.env,
    existing: {
      experiment: Boolean(storedExperiment),
      variants: storedVariants?.count ?? 0,
      assignments: storedAssignments?.count ?? 0,
      proposal: storedProposal ?? null,
    },
  };
}

export type SampleDataResult = {
  inserted: {
    experiments: number;
    variants: number;
    assignments: number;
    proposals: number;
  };
  /** The pending proposal's clock was reset so it doesn't read as expired. */
  refreshedProposal: boolean;
  /** The demo organisation and affiliate account (PRD 85). */
  affiliate: SampleAffiliateResult;
  /** Draft overlays and forms written (PRD 88, part B). */
  overlays: SampleOverlaysResult;
  /** Sample orders written, paid, refunded, fulfilled and cancelled. */
  orders: SampleOrdersResult;
  /** Sample replies written on the template's community posts. */
  community: SampleCommunityResult;
  /** Sample agent calls written for MCP analytics (PRD 113, part A2). */
  agentCalls: number;
  /** Showcase sample data for Bookings, Roadmap, Flags, Health, Credits, Reviews, Comments, Gifts, Paywalls, Videos & Flows. */
  showcase: SampleShowcaseResult;
};

/**
 * Writes the plan. Every insert skips a row whose id is already stored, so
 * a second run inserts nothing. A pending sample proposal gets a fresh
 * created time instead, because proposals read as expired after 7 days.
 * The organisation and affiliate account follow, through billing's webhook
 * code and the affiliates service, each step skipping what is stored.
 */
export async function applySampleData(
  db: Database,
  plan: SampleDataPlan,
): Promise<SampleDataResult> {
  const tour = await db.transaction(async (tx) => {
    const experiments = await tx
      .insert(schema.experiments)
      .values(plan.experiment)
      .onConflictDoNothing({ target: schema.experiments.id })
      .returning({ id: schema.experiments.id });
    const variants = await tx
      .insert(schema.experimentVariants)
      .values(plan.variants)
      .onConflictDoNothing({ target: schema.experimentVariants.id })
      .returning({ id: schema.experimentVariants.id });
    let assignments = 0;
    for (let start = 0; start < plan.assignments.length; start += 1000) {
      const inserted = await tx
        .insert(schema.experimentAssignments)
        .values(plan.assignments.slice(start, start + 1000))
        .onConflictDoNothing({ target: schema.experimentAssignments.id })
        .returning({ id: schema.experimentAssignments.id });
      assignments += inserted.length;
    }
    const proposals = await tx
      .insert(schema.agentToolProposals)
      .values(plan.proposal)
      .onConflictDoNothing({ target: schema.agentToolProposals.id })
      .returning({ id: schema.agentToolProposals.id });
    const refreshedProposal =
      !proposals.length &&
      (await refreshSampleProposal(tx, plan.proposal.createdAt as Date));
    const overlays = await applySampleOverlays(tx, plan.overlays);
    return {
      inserted: {
        experiments: experiments.length,
        variants: variants.length,
        assignments,
        proposals: proposals.length,
      },
      refreshedProposal,
      overlays,
    };
  });
  const affiliate = await applySampleAffiliate(
    db,
    plan.affiliate,
    sampleDataError,
  );
  const orders = await applySampleOrders(db, plan.orders, plan.env);
  // After the affiliate's, which writes the sample people who reply.
  const community = await applySampleCommunity(db, plan.community);
  const agentCalls = await installSampleActivity(db);
  const showcase = await applySampleShowcase(db);
  return { ...tour, affiliate, orders, community, agentCalls, showcase };
}

/**
 * Resets the stored sample proposal's created time, only while it is still
 * pending. Updates the one row with the fixed sample id, so it changes
 * nothing when the seed was never applied or the proposal was decided.
 */
async function refreshSampleProposal(
  db: Pick<Database, "update">,
  createdAt: Date,
) {
  const refreshed = await db
    .update(schema.agentToolProposals)
    .set({ createdAt })
    .where(
      and(
        eq(schema.agentToolProposals.id, sampleTour.proposalId),
        eq(schema.agentToolProposals.status, "pending"),
      ),
    )
    .returning({ id: schema.agentToolProposals.id });
  return refreshed.length > 0;
}

const refreshJobName = "demo-sample-proposal";

export type SampleProposalRefreshResult = "nothing" | "not-due" | "refreshed";

/**
 * The daily step that keeps an applied sample proposal from reading as
 * expired, so nobody has to re-run the seed. Where the seed was never
 * applied it reads one row and stops: no `job_runs` row, no insert. Where
 * it was, a row in `job_runs` claims the UTC day (as the flags email does),
 * so restarts and extra replicas run it once.
 */
export function createSampleProposalRefresh(db: Database) {
  async function claim(now: Date, due: Date) {
    const rows = await db
      .insert(schema.jobRuns)
      .values({ name: refreshJobName, lastRunAt: now })
      .onConflictDoUpdate({
        target: schema.jobRuns.name,
        set: { lastRunAt: now },
        setWhere: sql`${schema.jobRuns.lastRunAt} < ${due.toISOString()}`,
      })
      .returning({ name: schema.jobRuns.name });
    return rows.length > 0;
  }

  return {
    async run(now = new Date()): Promise<SampleProposalRefreshResult> {
      const [stored] = await db
        .select({ id: schema.agentToolProposals.id })
        .from(schema.agentToolProposals)
        .where(
          and(
            eq(schema.agentToolProposals.id, sampleTour.proposalId),
            eq(schema.agentToolProposals.status, "pending"),
          ),
        );
      if (!stored) return "nothing";
      const due = new Date(now);
      due.setUTCHours(0, 0, 0, 0);
      if (!(await claim(now, due))) return "not-due";
      return (await refreshSampleProposal(
        db,
        new Date(now.getTime() - proposalAgeMs),
      ))
        ? "refreshed"
        : "nothing";
    },
  };
}

/**
 * Replaces ONLY the sample experiment (with its variants and assignments) from
 * the current live page, leaving the proposal, affiliate, overlays, orders,
 * community replies and agent calls untouched. Used when the home page
 * template changes and the demo tour's Variant B should mirror the live page.
 */
export async function refreshSampleExperiment(
  db: Database,
  plan: SampleDataPlan,
) {
  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(schema.experiments)
      .where(inArray(schema.experiments.id, [sampleTour.experimentId]))
      .returning({ id: schema.experiments.id });
    const experiments = await tx
      .insert(schema.experiments)
      .values(plan.experiment)
      .returning({ id: schema.experiments.id });
    const variants = await tx
      .insert(schema.experimentVariants)
      .values(plan.variants)
      .returning({ id: schema.experimentVariants.id });
    let assignments = 0;
    for (let start = 0; start < plan.assignments.length; start += 1000) {
      const inserted = await tx
        .insert(schema.experimentAssignments)
        .values(plan.assignments.slice(start, start + 1000))
        .returning({ id: schema.experimentAssignments.id });
      assignments += inserted.length;
    }
    return {
      deleted: deleted.length,
      inserted: {
        experiments: experiments.length,
        variants: variants.length,
        assignments,
      },
    };
  });
}

/** Deletes the sample rows (variants and assignments go with the test). */
export async function removeSampleData(db: Database) {
  return db.transaction(async (tx) => {
    const experiments = await tx
      .delete(schema.experiments)
      .where(inArray(schema.experiments.id, [sampleTour.experimentId]))
      .returning({ id: schema.experiments.id });
    const proposals = await tx
      .delete(schema.agentToolProposals)
      .where(inArray(schema.agentToolProposals.id, [sampleTour.proposalId]))
      .returning({ id: schema.agentToolProposals.id });
    const overlays = await removeSampleOverlays(tx);
    // Before the sample people, whose replies would stay as "Former member".
    const showcase = await removeSampleShowcase(tx);
    const community = await removeSampleCommunity(tx);
    const affiliate = await removeSampleAffiliate(tx);
    const orders = await removeSampleOrders(tx);
    const agentCalls = await removeSampleActivity(tx);
    return {
      experiments: experiments.length,
      proposals: proposals.length,
      overlays: overlays.overlays,
      overlayForms: overlays.forms,
      ...affiliate,
      storeOrders: orders.orders,
      communityReplies: community.replies,
      agentCalls,
      showcase,
    };
  });
}

/** What a run would write, for the dry run's output. */
export function describeSampleData(plan: SampleDataPlan) {
  const totals = { a: { v: 0, c: 0 }, b: { v: 0, c: 0 } };
  const byDay = new Map<string, { a: [number, number]; b: [number, number] }>();
  for (const row of plan.assignments) {
    const key = row.variantId === sampleTour.variantId ? "b" : "a";
    const date = (row.assignedAt as Date).toISOString().slice(0, 10);
    const day = byDay.get(date) ?? { a: [0, 0], b: [0, 0] };
    day[key][0] += 1;
    totals[key].v += 1;
    if (row.convertedAt) {
      day[key][1] += 1;
      totals[key].c += 1;
    }
    byDay.set(date, day);
  }
  const rate = (c: number, v: number) =>
    v ? `${((c / v) * 100).toFixed(1)}%` : "-";
  const lines = [
    `Demo account: ${plan.demoUser.email} (${plan.demoUser.id})`,
    `Page: ${plan.page.title} ${pagePath(plan.page.slug)} (${plan.page.id})`,
    "",
    `Experiment ${plan.experiment.id}: "${plan.experiment.name}", completed, no winner chosen`,
    `  ran ${(plan.experiment.startedAt as Date).toISOString()} to ${(plan.experiment.endedAt as Date).toISOString()}`,
    `  variants: ${plan.variants.map((variant) => `${variant.id} (${variant.name})`).join(", ")}`,
    `  goal: account created; no revenue is recorded`,
    `  assignments: ${plan.assignments.length} rows`,
    "",
    "  day          control           new headline",
    ...[...byDay].map(
      ([date, day]) =>
        `  ${date}   ${String(day.a[0]).padStart(4)} / ${String(day.a[1]).padStart(2)}         ${String(day.b[0]).padStart(4)} / ${String(day.b[1]).padStart(2)}`,
    ),
    `  total        ${String(totals.a.v).padStart(4)} / ${String(totals.a.c).padStart(2)} (${rate(totals.a.c, totals.a.v)})  ${String(totals.b.v).padStart(4)} / ${String(totals.b.c).padStart(2)} (${rate(totals.b.c, totals.b.v)})`,
    "",
    `Proposal ${plan.proposal.id}: ${plan.proposal.tool}, pending, from ${plan.demoUser.email} over MCP`,
    `  input: ${JSON.stringify(plan.proposal.input)}`,
    "",
    "Already stored:",
    `  experiment: ${plan.existing.experiment ? "yes" : "no"}, variants: ${plan.existing.variants}, assignments: ${plan.existing.assignments}`,
    `  proposal: ${plan.existing.proposal ? `${plan.existing.proposal.status}, created ${plan.existing.proposal.createdAt.toISOString()}` : "no"}`,
    "",
    describeSampleAffiliate(plan.affiliate),
    "",
    describeSampleOverlays(plan.overlays),
    "",
    describeSampleOrders(plan.orders),
    "",
    describeSampleCommunity(plan.community),
  ];
  return lines.join("\n");
}
