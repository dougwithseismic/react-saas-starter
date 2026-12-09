import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { shortLinks } from "./links.js";
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// A/B and multi-armed tests on site pages (PRD 22). A page experiment swaps
// the whole page tree; a block experiment is a SplitTest block on the page.
export const experiments = pgTable(
  "experiments",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    hypothesis: text("hypothesis").default("").notNull(),
    // page or block.
    kind: text("kind").notNull(),
    // draft, running, paused or completed.
    status: text("status").notNull(),
    // split or bandit.
    allocation: text("allocation").notNull(),
    // What a bandit rewards (PRD 53): conversions, or revenue from first
    // paid invoices. Split tests are always conversions.
    reward: text("reward").default("conversions").notNull(),
    // A bandit that learns a best arm per audience (PRD 53): device,
    // source or country (PRD 61); null learns one for everyone.
    context: text("context"),
    // Validated by experimentGoalSchema.
    goal: jsonb("goal").$type<Record<string, unknown>>().notNull(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    // A test of one product's page (PRD 93, part D2): the store's product
    // page as it shows that product only. Null: every visit to the page.
    productId: text("product_id"),
    winnerVariantId: text("winner_variant_id"),
    startedAt: at("started_at"),
    endedAt: at("ended_at"),
    // A draft starts by itself at starts_at; a running test pauses at
    // ends_at (PRD 43).
    startsAt: at("starts_at"),
    endsAt: at("ends_at"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("experiments_page_idx").on(t.pageId),
    index("experiments_status_idx").on(t.status),
    // One started page test per page: two would fight over the whole tree.
    uniqueIndex("experiments_live_page_unique")
      .on(t.pageId, sql`coalesce(${t.productId}, '')`)
      .where(sql`${t.kind} = 'page' and ${t.status} in ('running', 'paused')`),
  ],
);

// Variants are keyed a, b, c... in order; a is the control. Only page
// experiments' non-control variants carry a tree.
export const experimentVariants = pgTable(
  "experiment_variants",
  {
    id: text("id").primaryKey(),
    experimentId: text("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    weight: integer("weight").notNull(),
    content: jsonb("content").$type<Record<string, unknown>>(),
    // The page tree `content` was copied from. The variant's own edits are
    // the difference between the two, and a page changed since is told by
    // comparing it with what visitors see now.
    base: jsonb("base").$type<Record<string, unknown>>(),
    position: integer("position").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [unique("experiment_variants_key_unique").on(t.experimentId, t.key)],
);

// One per experiment and visitor, so a visitor never changes variant. The
// visitor is the anonymous exp_vid cookie; the user is linked on sign-up or
// sign-in, so server-side goals can credit it.
export const experimentAssignments = pgTable(
  "experiment_assignments",
  {
    id: text("id").primaryKey(),
    experimentId: text("experiment_id")
      .notNull()
      .references(() => experiments.id, { onDelete: "cascade" }),
    variantId: text("variant_id")
      .notNull()
      .references(() => experimentVariants.id, { onDelete: "cascade" }),
    visitorId: text("visitor_id").notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // desktop, phone or tablet, from the user agent at assignment (PRD 44);
    // null for visitors assigned before it was recorded.
    device: text("device"),
    // search, social, direct or other: the visitor's first touch, or the
    // browser's referrer on a first visit (PRD 53); null before it was
    // recorded.
    source: text("source"),
    // ISO 3166-1 alpha-2, from the proxy's country header named in Site
    // settings (PRD 61); null without the header or before it was recorded.
    country: text("country"),
    // The organisation's first paid invoice net of tax, in the currency's
    // smallest unit, for revenue bandits (PRD 53). bigint, so a large
    // invoice in a zero-decimal currency fits.
    // Refunds and lost chargebacks take it back out (PRD 62), floored at
    // zero; a fully refunded payment leaves 0, which no longer counts as a
    // payer but keeps the test from booking another.
    revenue: bigint("revenue", { mode: "number" }),
    currency: text("currency"),
    // The invoice that paid it (PRD 62), so a refund finds what it booked;
    // null before PRD 62 and for assignments that never paid.
    revenueInvoiceId: text("revenue_invoice_id"),
    // The short link that brought the visitor (PRD 149): set at assignment,
    // or later if empty, from the signed token /go/ adds.
    linkId: text("link_id").references(() => shortLinks.id, {
      onDelete: "set null",
    }),
    // The link chose the variant, not the test: kept out of the test's
    // results, allocation, bandits and winner, though it still converts.
    pinned: boolean("pinned").default(false).notNull(),
    assignedAt: at("assigned_at").defaultNow().notNull(),
    convertedAt: at("converted_at"),
  },
  (t) => [
    unique("experiment_assignments_visitor_unique").on(
      t.experimentId,
      t.visitorId,
    ),
    index("experiment_assignments_assigned_idx").on(
      t.experimentId,
      t.assignedAt,
    ),
    index("experiment_assignments_converted_idx").on(
      t.experimentId,
      t.convertedAt,
    ),
    index("experiment_assignments_user_idx").on(t.userId),
    // Linking a visitor's assignments to the account that signs in.
    index("experiment_assignments_visitor_idx")
      .on(t.visitorId)
      .where(sql`${t.userId} is null`),
    // A refund finding the assignments its invoice paid for.
    index("experiment_assignments_invoice_idx")
      .on(t.revenueInvoiceId)
      .where(sql`${t.revenueInvoiceId} is not null`),
    // Results by link, and a link's split by variant (PRD 149).
    index("experiment_assignments_link_idx")
      .on(t.linkId, t.experimentId)
      .where(sql`${t.linkId} is not null`),
  ],
);

// The first payments revenue tests booked, and what refunds and lost
// chargebacks have taken from each since (PRD 62), one row per invoice.
// Stripe reports a charge's refunds as a running total, so the largest seen
// wins and a redelivered or out-of-order event changes nothing. A refund
// heard before its payment is kept here (paid_at null) until the paid
// event books it. Amounts are in the currency's smallest unit; amount_paid
// includes tax and net is what the tests booked, so a refund takes back
// net × taken / amount_paid.
export const experimentPayments = pgTable("experiment_payments", {
  invoiceId: text("invoice_id").primaryKey(),
  amountPaid: bigint("amount_paid", { mode: "number" }).default(0).notNull(),
  net: bigint("net", { mode: "number" }).default(0).notNull(),
  currency: text("currency"),
  refunded: bigint("refunded", { mode: "number" }).default(0).notNull(),
  disputed: bigint("disputed", { mode: "number" }).default(0).notNull(),
  paidAt: at("paid_at"),
  refundedAt: at("refunded_at"),
});

// When each scheduled job last ran (PRD 26 part B), so a job that runs once a
// day claims its day with one conditional update, however many replicas or
// restarts there are.
export const jobRuns = pgTable("job_runs", {
  name: text("name").primaryKey(),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull(),
});
