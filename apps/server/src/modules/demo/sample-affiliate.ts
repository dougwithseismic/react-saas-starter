/*
 * The demo account's organisation and affiliate account (PRD 85), part of
 * the demo sample data (see sample-data.ts).
 *
 * The organisation is Northwind Studio: the demo account as owner, three
 * made-up teammates and the Pro plan. The affiliate account is approved,
 * with five months of visits, eighteen referred sign-ups, ten paying
 * customers and their monthly invoices, one refund and the payouts an
 * admin would have recorded.
 *
 * Only billing's invoice listeners write commissions, so the invoices and
 * the refund go through the same code as Stripe's webhook (applyStripeEvent)
 * as sample events, and the payouts through the affiliates service's
 * recordPayout on a clock set back to the day each was made. Nothing calls
 * Stripe and no email is sent. The Pro plan comes the same way, from a
 * sample subscription event.
 *
 * Every row has an id starting `sample_` (sample events, customers and
 * invoices too), apart from the commissions and payouts the services write,
 * which belong to the sample affiliate. So a second run inserts nothing,
 * the screens can label it, and removing it finds all of it.
 */
import {
  type AffiliateTerms,
  affiliateTerms,
  commissionBasisPoints,
  commissionFor,
  monthBounds,
  monthOf,
  payoutMinimum,
  planCurrency,
  sampleTour,
  slugFrom,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNull,
  like,
  lt,
  ne,
  notLike,
  schema,
  sql,
} from "@repo/db";
import type Stripe from "stripe";
import type { Environment } from "../../config/env.js";
import { approveDueCommissions } from "../affiliates/commissions.js";
import { createAffiliates } from "../affiliates/service.js";
import { planPrices } from "../billing/config.js";
import { applyStripeEvent } from "../billing/webhook.js";
import { seeded } from "../experiments/stats.js";

const dayMs = 24 * 60 * 60 * 1000;
const currency = planCurrency.toLowerCase();
/** Referred customers pay after a 14-day trial, then every 30 days. */
const trialDays = 14;
const cycleDays = 30;
/** How far back the affiliate's visits go. */
const visitDays = 150;
/** Payouts are recorded on this day of the following month. */
const payoutDay = 5;

type UserRow = typeof schema.user.$inferInsert;
type OrganizationRow = typeof schema.organization.$inferInsert;
type MemberRow = typeof schema.member.$inferInsert;
type AffiliateRow = typeof schema.affiliates.$inferInsert;
type MembershipRow = typeof schema.affiliateGroupMemberships.$inferInsert;
type VisitRow = typeof schema.affiliateVisits.$inferInsert;
type SignupRow = typeof schema.affiliateSignups.$inferInsert;
type ReferralRow = typeof schema.affiliateReferrals.$inferInsert;

const organization = {
  name: "Northwind Studio",
  slug: "sample-northwind-studio",
  createdDaysAgo: 160,
};

const teammates = [
  { key: "priya", name: "Priya Shah", role: "admin", joinedDaysAgo: 152 },
  { key: "marcus", name: "Marcus Reed", role: "member", joinedDaysAgo: 96 },
  { key: "lena", name: "Lena Fischer", role: "member", joinedDaysAgo: 41 },
] as const;

/**
 * The people who signed up through the affiliate's link: their company
 * (null for one who never made an organisation), how many days ago they
 * signed up, the campaign tag they came through, what they pay a month in
 * pence before tax (null for one who never paid) and their tax rate.
 */
const referred: Array<{
  name: string;
  company: string | null;
  signedUpDaysAgo: number;
  tag: string;
  monthly: number | null;
  taxPercent: number;
}> = [
  {
    name: "Alex Morgan",
    company: "Brightloop",
    signedUpDaysAgo: 146,
    tag: "newsletter",
    monthly: 1500,
    taxPercent: 0,
  },
  {
    name: "Sofia Rossi",
    company: "Pastaio Labs",
    signedUpDaysAgo: 139,
    tag: "youtube",
    monthly: 4000,
    taxPercent: 22,
  },
  {
    name: "Daniel Kim",
    company: "Ledgerly",
    signedUpDaysAgo: 131,
    tag: "newsletter",
    monthly: 1500,
    taxPercent: 0,
  },
  {
    name: "Hannah Weber",
    company: null,
    signedUpDaysAgo: 124,
    tag: "",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Omar Haddad",
    company: "Quillstack",
    signedUpDaysAgo: 117,
    tag: "youtube",
    monthly: 1500,
    taxPercent: 0,
  },
  {
    name: "Chloe Martin",
    company: "Fable and Co",
    signedUpDaysAgo: 103,
    tag: "newsletter",
    monthly: 4000,
    taxPercent: 20,
  },
  {
    name: "Ravi Patel",
    company: null,
    signedUpDaysAgo: 95,
    tag: "youtube",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Emma Lindqvist",
    company: "Nordkit",
    signedUpDaysAgo: 88,
    tag: "",
    monthly: 1500,
    taxPercent: 25,
  },
  {
    name: "Jack Thompson",
    company: "Shipyard",
    signedUpDaysAgo: 74,
    tag: "newsletter",
    monthly: 1500,
    taxPercent: 20,
  },
  {
    name: "Mei Tanaka",
    company: null,
    signedUpDaysAgo: 66,
    tag: "youtube",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Lucas Silva",
    company: "Trilha",
    signedUpDaysAgo: 59,
    tag: "newsletter",
    monthly: 4000,
    taxPercent: 0,
  },
  {
    name: "Grace O'Neill",
    company: "Harbour Analytics",
    signedUpDaysAgo: 47,
    tag: "youtube",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Noah Becker",
    company: null,
    signedUpDaysAgo: 38,
    tag: "",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Isla Campbell",
    company: "Pebble CRM",
    signedUpDaysAgo: 31,
    tag: "newsletter",
    monthly: 1500,
    taxPercent: 20,
  },
  {
    name: "Mateo Garcia",
    company: null,
    signedUpDaysAgo: 22,
    tag: "youtube",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Zara Ahmed",
    company: "Lumen Forms",
    signedUpDaysAgo: 15,
    tag: "newsletter",
    monthly: 1500,
    taxPercent: 0,
  },
  {
    name: "Ben Carter",
    company: null,
    signedUpDaysAgo: 9,
    tag: "",
    monthly: null,
    taxPercent: 0,
  },
  {
    name: "Ava Nguyen",
    company: "Kitebase",
    signedUpDaysAgo: 4,
    tag: "youtube",
    monthly: null,
    taxPercent: 0,
  },
];
/** The invoice refunded in full three days after it was paid. */
const refunded = { key: "daniel-kim", invoice: 1, afterDays: 3 };

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);
export type SampleInvoice = {
  organizationId: string;
  invoiceId: string;
  paidAt: Date;
  amountPaid: number;
  tax: number;
  event: Stripe.Event;
};

export type SampleAffiliatePlan = {
  /** What it was planned with; applying uses the same. */
  options: SampleAffiliateOptions;
  /** The day the history counts back from: the first apply's. */
  anchor: Date;
  organization: OrganizationRow;
  users: UserRow[];
  organizations: OrganizationRow[];
  members: MemberRow[];
  /** The Pro plan, as a sample subscription event; null without a Pro price. */
  subscription: Stripe.Event | null;
  affiliate: AffiliateRow;
  membership: MembershipRow;
  visits: VisitRow[];
  signups: SignupRow[];
  referrals: ReferralRow[];
  invoices: SampleInvoice[];
  refund: { event: Stripe.Event; invoiceId: string };
  /** What the commissions should come to, at the program's terms. */
  expected: {
    commissions: Record<"pending" | "approved" | "paid" | "reversed", number>;
    payouts: Array<{ month: string; amount: number }>;
  };
  existing: {
    organization: boolean;
    affiliate: boolean;
    users: number;
    events: number;
    commissions: number;
    payouts: number;
  };
};

export type SampleAffiliateOptions = {
  demoUser: { id: string; email: string };
  now: Date;
  env: Environment;
  terms?: AffiliateTerms;
};

const ids = {
  user: (key: string) => `sample_user_${key}`,
  organization: (key: string) => `sample_org_${key}`,
  member: (key: string) => `sample_member_${key}`,
  customer: (key: string) => `sample_cus_${key}`,
  invoice: (key: string, n: number) => `sample_in_${key}_${n}`,
  invoiceEvent: (key: string, n: number) => `sample_evt_invoice_${key}_${n}`,
};

function invoiceEvent(input: {
  key: string;
  n: number;
  organizationId: string;
  paidAt: Date;
  amountPaid: number;
  tax: number;
}): Stripe.Event {
  const invoice = {
    id: ids.invoice(input.key, input.n),
    object: "invoice",
    customer: ids.customer(input.key),
    currency,
    amount_due: input.amountPaid,
    amount_paid: input.amountPaid,
    subtotal: input.amountPaid - input.tax,
    total: input.amountPaid,
    total_taxes: input.tax
      ? [
          {
            amount: input.tax,
            tax_behavior: "exclusive",
            tax_rate_details: null,
            taxability_reason: "standard_rated",
            taxable_amount: input.amountPaid - input.tax,
            type: "tax_rate_details",
          },
        ]
      : [],
    billing_reason:
      input.n === 0 ? "subscription_create" : "subscription_cycle",
    status: "paid",
    status_transitions: { paid_at: seconds(input.paidAt) },
    parent: {
      type: "subscription_details",
      subscription_details: {
        subscription: null,
        metadata: { organizationId: input.organizationId },
      },
    },
    discounts: [],
  };
  return {
    id: ids.invoiceEvent(input.key, input.n),
    object: "event",
    type: "invoice.paid",
    created: seconds(input.paidAt),
    livemode: false,
    data: { object: invoice },
  } as unknown as Stripe.Event;
}

/**
 * What an apply writes for the demo account's organisation and affiliate
 * account. Reads only: the default affiliate group and what is already
 * stored, and refuses when the demo account already has its own affiliate
 * account or another organisation took the sample's address.
 */
export async function planSampleAffiliate(
  db: Database,
  options: SampleAffiliateOptions,
  fail: (message: string) => Error,
): Promise<SampleAffiliatePlan> {
  const { demoUser } = options;
  const terms = options.terms ?? affiliateTerms;
  // Every date counts back from the first apply, read back from the stored
  // organisation, so a later run plans the same rows and inserts nothing.
  const [stored] = await db
    .select({ createdAt: schema.organization.createdAt })
    .from(schema.organization)
    .where(eq(schema.organization.id, sampleTour.organizationId))
    .limit(1);
  const now = stored
    ? new Date(stored.createdAt.getTime() + organization.createdDaysAgo * dayMs)
    : options.now;
  const daysAgo = (days: number, hour = 10) => {
    const date = new Date(now.getTime() - days * dayMs);
    date.setUTCHours(hour, 0, 0, 0);
    return date;
  };

  const [group] = await db
    .select({ id: schema.affiliateGroups.id })
    .from(schema.affiliateGroups)
    .where(eq(schema.affiliateGroups.isDefault, true))
    .limit(1);
  if (!group)
    throw fail(
      "There's no default affiliate group to put the sample affiliate in.",
    );
  const [ownAffiliate] = await db
    .select({ id: schema.affiliates.id })
    .from(schema.affiliates)
    .where(eq(schema.affiliates.userId, demoUser.id))
    .limit(1);
  if (ownAffiliate && ownAffiliate.id !== sampleTour.affiliateId)
    throw fail(
      `${demoUser.email} already has an affiliate account (${ownAffiliate.id}), so the sample one wasn't added. Nothing was written.`,
    );
  // Inserts skip stored ids, so stored sample rows left by another demo
  // account (or a closed sample affiliate) would be kept as they are.
  const [[storedAffiliate], [storedOwner]] = await Promise.all([
    db
      .select({
        userId: schema.affiliates.userId,
        status: schema.affiliates.status,
      })
      .from(schema.affiliates)
      .where(eq(schema.affiliates.id, sampleTour.affiliateId)),
    db
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(eq(schema.member.id, ids.member("demo_owner"))),
  ]);
  if (
    (storedAffiliate &&
      (storedAffiliate.userId !== demoUser.id ||
        storedAffiliate.status !== "approved")) ||
    (storedOwner && storedOwner.userId !== demoUser.id)
  )
    throw fail(
      `The stored sample data belongs to another account or was closed. Run --remove, then plan again. Nothing was written.`,
    );

  const orgId = sampleTour.organizationId;
  const orgCreatedAt = daysAgo(organization.createdDaysAgo);
  const users: UserRow[] = [];
  const organizations: OrganizationRow[] = [
    {
      id: orgId,
      name: organization.name,
      slug: organization.slug,
      createdAt: orgCreatedAt,
    },
  ];
  const members: MemberRow[] = [
    {
      id: ids.member("demo_owner"),
      organizationId: orgId,
      userId: demoUser.id,
      role: "owner",
      createdAt: orgCreatedAt,
    },
  ];
  for (const teammate of teammates) {
    const joined = daysAgo(teammate.joinedDaysAgo);
    users.push({
      id: ids.user(teammate.key),
      name: teammate.name,
      email: `${teammate.key}@northwind.example`,
      emailVerified: true,
      createdAt: joined,
      updatedAt: joined,
    });
    members.push({
      id: ids.member(teammate.key),
      organizationId: orgId,
      userId: ids.user(teammate.key),
      role: teammate.role,
      createdAt: joined,
    });
  }

  const proPrice = planPrices(options.env).pro.month[0];
  const subscription = proPrice
    ? ({
        id: "sample_evt_demo_subscription",
        object: "event",
        type: "customer.subscription.created",
        created: seconds(orgCreatedAt),
        livemode: false,
        data: {
          object: {
            id: "sample_sub_demo",
            object: "subscription",
            customer: ids.customer("demo"),
            status: "active",
            metadata: { organizationId: orgId },
            cancel_at_period_end: false,
            cancel_at: null,
            canceled_at: null,
            ended_at: null,
            cancellation_details: null,
            trial_start: null,
            trial_end: null,
            items: {
              data: [
                {
                  id: "sample_si_demo",
                  quantity: 1,
                  price: { id: proPrice },
                  current_period_start: seconds(daysAgo(10)),
                  // A year, so the plan reads as current for as long as the
                  // sample is up.
                  current_period_end: seconds(daysAgo(10 - 365)),
                },
              ],
            },
          },
        },
      } as unknown as Stripe.Event)
    : null;

  const appliedAt = daysAgo(visitDays + 2);
  const affiliate: AffiliateRow = {
    id: sampleTour.affiliateId,
    userId: demoUser.id,
    status: "approved",
    code: "northwind-demo",
    website: "https://northwind.example/newsletter",
    pitch:
      "I write Northwind's weekly newsletter for SaaS founders and post build videos on YouTube. Most of my readers are choosing a starter right now.",
    groupId: group.id,
    payoutMethod: "paypal",
    payoutDetails: "payouts@northwind.example",
    appliedAt,
    decidedAt: daysAgo(visitDays + 1),
    // Nothing the sample does should send the demo account email.
    notifyDecisions: false,
    notifyCommissions: false,
    notifyPayouts: false,
    createdAt: appliedAt,
    updatedAt: appliedAt,
  };
  const membership: MembershipRow = {
    id: "sample_demo_affiliate_group",
    affiliateId: sampleTour.affiliateId,
    groupId: group.id,
    changedAt: appliedAt,
  };

  // Visits per day and tag: the newsletter goes out on Tuesdays, the videos
  // bring a steady trickle, and links without a tag the rest. Grows over
  // the five months.
  const random = seeded(85);
  const visits: VisitRow[] = [];
  for (let back = visitDays; back >= 0; back -= 1) {
    const day = daysAgo(back, 0);
    const growth = 1 + (visitDays - back) / visitDays;
    const tuesday = day.getUTCDay() === 2;
    const counts = {
      newsletter: Math.round((tuesday ? 46 : 7) * growth + random() * 8),
      youtube: Math.round(11 * growth + random() * 9),
      "": Math.round(4 * growth + random() * 5),
    };
    for (const [tag, count] of Object.entries(counts))
      if (count > 0)
        visits.push({
          affiliateId: sampleTour.affiliateId,
          day: isoDay(day),
          tag,
          visits: count,
        });
  }

  const signups: SignupRow[] = [];
  const referrals: ReferralRow[] = [];
  const invoices: SampleInvoice[] = [];
  for (const person of referred) {
    const key = slugFrom(person.name);
    const userId = ids.user(key);
    const first = person.name.split(" ")[0]?.toLowerCase() ?? key;
    const signedUp = daysAgo(person.signedUpDaysAgo, 9 + (key.length % 8));
    users.push({
      id: userId,
      name: person.name,
      email: `${first}@${person.company ? slugFrom(person.company) : `${key}-mail`}.example`,
      emailVerified: true,
      createdAt: signedUp,
      updatedAt: signedUp,
    });
    signups.push({
      userId,
      affiliateId: sampleTour.affiliateId,
      tag: person.tag || null,
      createdAt: signedUp,
    });
    if (!person.company) continue;
    const organizationId = ids.organization(key);
    const created = new Date(signedUp.getTime() + 2 * 60 * 60 * 1000);
    organizations.push({
      id: organizationId,
      name: person.company,
      slug: `sample-${slugFrom(person.company)}`,
      createdAt: created,
    });
    members.push({
      id: ids.member(key),
      organizationId,
      userId,
      role: "owner",
      createdAt: created,
    });
    referrals.push({
      organizationId,
      affiliateId: sampleTour.affiliateId,
      referredUserId: userId,
      source: "signup",
      tag: person.tag || null,
      createdAt: created,
    });
    if (person.monthly === null) continue;
    const tax = Math.round((person.monthly * person.taxPercent) / 100);
    for (let n = 0; ; n += 1) {
      const back = person.signedUpDaysAgo - trialDays - n * cycleDays;
      if (back < 1) break;
      const paidAt = daysAgo(back, 12);
      const amountPaid = person.monthly + tax;
      invoices.push({
        organizationId,
        invoiceId: ids.invoice(key, n),
        paidAt,
        amountPaid,
        tax,
        event: invoiceEvent({
          key,
          n,
          organizationId,
          paidAt,
          amountPaid,
          tax,
        }),
      });
    }
  }

  const refundedInvoice = invoices.find(
    (invoice) =>
      invoice.invoiceId === ids.invoice(refunded.key, refunded.invoice),
  );
  if (!refundedInvoice)
    throw new Error("The sample's refunded invoice is missing");
  const refundAt = new Date(
    refundedInvoice.paidAt.getTime() + refunded.afterDays * dayMs,
  );
  const refund = {
    invoiceId: refundedInvoice.invoiceId,
    event: {
      id: `sample_evt_refund_${refunded.key}`,
      object: "event",
      type: "charge.refunded",
      created: seconds(refundAt),
      livemode: false,
      data: {
        object: {
          id: `sample_ch_${refunded.key}_${refunded.invoice}`,
          object: "charge",
          customer: ids.customer(refunded.key),
          currency,
          amount: refundedInvoice.amountPaid,
          amount_captured: refundedInvoice.amountPaid,
          amount_refunded: refundedInvoice.amountPaid,
          refunded: true,
        },
      },
    } as unknown as Stripe.Event,
  };

  const expected = expectedCommissions(invoices, refund.invoiceId, now, terms);
  const sampleUserIds = users.map((user) => user.id as string);
  // Real rows that would clash with a sample one stop the run before
  // anything is written, the tour's rows included.
  const [slugs, emails, codes, links] = await Promise.all([
    db
      .select({ value: schema.organization.slug })
      .from(schema.organization)
      .where(
        and(
          inArray(
            schema.organization.slug,
            organizations.map((row) => row.slug as string),
          ),
          notLike(schema.organization.id, "sample\\_%"),
        ),
      ),
    db
      .select({ value: schema.user.email })
      .from(schema.user)
      .where(
        and(
          inArray(
            schema.user.email,
            users.map((row) => row.email),
          ),
          notLike(schema.user.id, "sample\\_%"),
        ),
      ),
    db
      .select({ value: schema.affiliates.code })
      .from(schema.affiliates)
      .where(
        and(
          eq(schema.affiliates.code, affiliate.code as string),
          ne(schema.affiliates.id, sampleTour.affiliateId),
        ),
      ),
    db
      .select({ value: schema.affiliateLinks.key })
      .from(schema.affiliateLinks)
      .where(eq(schema.affiliateLinks.key, affiliate.code as string)),
  ]);
  const clashes = [...slugs, ...emails, ...codes, ...links].map(
    (row) => row.value,
  );
  if (clashes.length)
    throw fail(
      `Real rows already use ${clashes.join(", ")}, so the sample data wasn't added. Nothing was written.`,
    );
  const count = sql<number>`count(*)::int`;
  const [[storedUsers], [storedEvents], [storedCommissions], [storedPayouts]] =
    await Promise.all([
      db
        .select({ count })
        .from(schema.user)
        .where(inArray(schema.user.id, sampleUserIds)),
      db
        .select({ count })
        .from(schema.billingEvents)
        .where(like(schema.billingEvents.id, "sample\\_evt\\_%")),
      db
        .select({ count })
        .from(schema.affiliateCommissions)
        .where(
          eq(schema.affiliateCommissions.affiliateId, sampleTour.affiliateId),
        ),
      db
        .select({ count })
        .from(schema.affiliatePayouts)
        .where(eq(schema.affiliatePayouts.affiliateId, sampleTour.affiliateId)),
    ]);
  return {
    options,
    anchor: now,
    organization: organizations[0] as OrganizationRow,
    users,
    organizations,
    members,
    subscription,
    affiliate,
    membership,
    visits,
    signups,
    referrals,
    invoices,
    refund,
    expected,
    existing: {
      organization: Boolean(stored),
      affiliate: Boolean(storedAffiliate),
      users: storedUsers?.count ?? 0,
      events: storedEvents?.count ?? 0,
      commissions: storedCommissions?.count ?? 0,
      payouts: storedPayouts?.count ?? 0,
    },
  };
}

/**
 * The commissions the invoices earn at the program's terms, and the payouts
 * an admin would have recorded: on the 5th, for everything approved by the
 * end of the month before, once it reaches the payout minimum.
 */
function expectedCommissions(
  invoices: SampleInvoice[],
  refundedInvoiceId: string,
  now: Date,
  terms: AffiliateTerms,
) {
  const rate = commissionBasisPoints(terms);
  const earned = invoices
    .filter((invoice) => invoice.invoiceId !== refundedInvoiceId)
    .map((invoice) => ({
      amount: commissionFor(invoice.amountPaid - invoice.tax, rate),
      approvesAt: new Date(
        invoice.paidAt.getTime() + terms.refundWindowDays * dayMs,
      ),
      paid: false,
    }));
  const payouts: Array<{ month: string; amount: number }> = [];
  for (const month of payoutMonths(
    earned.map((row) => row.approvesAt),
    now,
  )) {
    const due = earned.filter(
      (row) => !row.paid && row.approvesAt < monthBounds(month).end,
    );
    const amount = due.reduce((total, row) => total + row.amount, 0);
    if (amount === 0 || amount < payoutMinimum(terms, currency)) continue;
    for (const row of due) row.paid = true;
    payouts.push({ month, amount });
  }
  return {
    commissions: {
      pending: earned.filter((row) => row.approvesAt > now).length,
      approved: earned.filter((row) => row.approvesAt <= now && !row.paid)
        .length,
      paid: earned.filter((row) => row.paid).length,
      reversed: invoices.length - earned.length,
    },
    payouts,
  };
}

/** Every month from the first approval whose payout day has come. */
function payoutMonths(approvals: Date[], now: Date) {
  const first = approvals.reduce<Date | null>(
    (min, at) => (min && min < at ? min : at),
    null,
  );
  const months: string[] = [];
  if (!first) return months;
  for (
    let month = monthOf(first);
    payoutDate(month) <= now;
    month = monthOf(monthBounds(month).end)
  )
    months.push(month);
  return months;
}
const payoutDate = (month: string) => {
  const date = monthBounds(month).end;
  date.setUTCDate(payoutDay);
  date.setUTCHours(10);
  return date;
};

export type SampleAffiliateResult = {
  users: number;
  organizations: number;
  members: number;
  visits: number;
  signups: number;
  referrals: number;
  events: number;
  commissions: number;
  payouts: number;
};

/**
 * Writes the plan. Rows go in first, skipping any already stored; then the
 * subscription, invoices and refund go through billing's webhook code, which
 * skips any event it has already applied; then the payouts, skipping any
 * month already paid. A second run inserts nothing.
 */
export async function applySampleAffiliate(
  db: Database,
  plan: SampleAffiliatePlan,
  fail: (message: string) => Error,
): Promise<SampleAffiliateResult> {
  const { options } = plan;
  const terms = options.terms ?? affiliateTerms;
  const rows = await db.transaction(async (tx) => {
    const users = await tx
      .insert(schema.user)
      .values(plan.users)
      .onConflictDoNothing({ target: schema.user.id })
      .returning({ id: schema.user.id });
    const organizations = await tx
      .insert(schema.organization)
      .values(plan.organizations)
      .onConflictDoNothing({ target: schema.organization.id })
      .returning({ id: schema.organization.id });
    const members = await tx
      .insert(schema.member)
      .values(plan.members)
      .onConflictDoNothing({ target: schema.member.id })
      .returning({ id: schema.member.id });
    const affiliates = await tx
      .insert(schema.affiliates)
      .values(plan.affiliate)
      .onConflictDoNothing({ target: schema.affiliates.id })
      .returning({ id: schema.affiliates.id });
    await tx
      .insert(schema.affiliateGroupMemberships)
      .values(plan.membership)
      .onConflictDoNothing({ target: schema.affiliateGroupMemberships.id });
    const visits = await tx
      .insert(schema.affiliateVisits)
      .values(plan.visits)
      .onConflictDoNothing()
      .returning({ day: schema.affiliateVisits.day });
    const signups = await tx
      .insert(schema.affiliateSignups)
      .values(plan.signups)
      .onConflictDoNothing({ target: schema.affiliateSignups.userId })
      .returning({ userId: schema.affiliateSignups.userId });
    const referrals = await tx
      .insert(schema.affiliateReferrals)
      .values(plan.referrals)
      .onConflictDoNothing({ target: schema.affiliateReferrals.organizationId })
      .returning({ id: schema.affiliateReferrals.organizationId });
    return {
      users: users.length,
      organizations: organizations.length,
      members: members.length,
      affiliates: affiliates.length,
      visits: visits.length,
      signups: signups.length,
      referrals: referrals.length,
    };
  });

  // Billing's own code, as Stripe's webhook runs it, with the affiliates
  // module's listeners and nothing else. Emails are dropped and the
  // after-commit tasks (analytics) are never run.
  let clock = options.now;
  const problems: string[] = [];
  const note = (fallback: string) => (_details: unknown, message?: string) => {
    problems.push(message ?? fallback);
  };
  const logger = { warn: note("warning"), error: note("error") };
  const affiliates = createAffiliates(db, options.env, {
    terms,
    logger,
    now: () => clock,
    sendEmail: async () => {},
    promotions: null,
  });
  const billing = {
    prices: planPrices(options.env),
    hooks: affiliates.hooks,
    logger,
  };
  const events = [
    ...(plan.subscription ? [{ event: plan.subscription }] : []),
    ...plan.invoices.map((invoice) => ({ event: invoice.event })),
    { event: plan.refund.event, refundedInvoiceId: plan.refund.invoiceId },
  ].sort((a, b) => a.event.created - b.event.created);
  let applied = 0;
  for (const { event, refundedInvoiceId } of events as Array<{
    event: Stripe.Event;
    refundedInvoiceId?: string;
  }>) {
    const result = await applyStripeEvent(db, event, {
      ...billing,
      refundedInvoiceId,
    });
    if (result.applied) applied += 1;
  }
  if (problems.length)
    throw fail(`Billing skipped part of the sample: ${problems.join("; ")}`);

  // The payouts, each on the day it was made. recordPayout approves what is
  // due by then, as the hourly job would have, and pays everything approved
  // by the end of the month.
  const affiliateId = sampleTour.affiliateId;
  const done = new Set(
    (
      await db
        .select({ month: schema.affiliatePayouts.month })
        .from(schema.affiliatePayouts)
        .where(eq(schema.affiliatePayouts.affiliateId, affiliateId))
    ).map((row) => row.month),
  );
  const commissions = await db
    .select({ approvesAt: schema.affiliateCommissions.approvesAt })
    .from(schema.affiliateCommissions)
    .where(eq(schema.affiliateCommissions.affiliateId, affiliateId));
  let payouts = 0;
  for (const month of payoutMonths(
    commissions.map((row) => row.approvesAt),
    plan.anchor,
  )) {
    if (done.has(month)) continue;
    clock = payoutDate(month);
    await approveDueCommissions(db, clock);
    const [owed] = await db
      .select({
        amount: sql<number>`coalesce(sum(${schema.affiliateCommissions.amount}), 0)::int`,
      })
      .from(schema.affiliateCommissions)
      .where(
        and(
          eq(schema.affiliateCommissions.affiliateId, affiliateId),
          eq(schema.affiliateCommissions.currency, currency),
          eq(schema.affiliateCommissions.status, "approved"),
          isNull(schema.affiliateCommissions.payoutId),
          lt(schema.affiliateCommissions.approvedAt, monthBounds(month).end),
        ),
      );
    const amount = owed?.amount ?? 0;
    if (amount === 0 || amount < payoutMinimum(terms, currency)) continue;
    await affiliates.recordPayout(
      {
        affiliateId,
        month,
        currency,
        amount,
        method: "paypal",
        reference: `Sample payout ${month}`,
      },
      options.demoUser.id,
    );
    payouts += 1;
  }
  // What the hourly job does, so the screens read right straight away.
  clock = options.now;
  await approveDueCommissions(db, options.now);
  if (problems.length)
    throw fail(
      `Recording the sample payouts went wrong: ${problems.join("; ")}`,
    );
  const [earned] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.affiliateCommissions)
    .where(eq(schema.affiliateCommissions.affiliateId, affiliateId));
  // billing records an event even when its commission listener failed, so a
  // run that stopped part-way would otherwise rerun as a quiet no-op.
  const stored = earned?.count ?? 0;
  const planned = Object.values(plan.expected.commissions).reduce(
    (sum, value) => sum + value,
    0,
  );
  if (stored !== planned)
    throw fail(
      `The sample affiliate has ${stored} of its ${planned} commissions, so an earlier run stopped part-way. Run --remove, then --apply.`,
    );
  return {
    users: rows.users,
    organizations: rows.organizations,
    members: rows.members,
    visits: rows.visits,
    signups: rows.signups,
    referrals: rows.referrals,
    events: applied,
    commissions: stored - plan.existing.commissions,
    payouts,
  };
}

/**
 * Removes the demo organisation, the sample affiliate account and everything
 * hanging off them: commissions and payouts first (they don't cascade), then
 * the affiliate, the sample organisations and people, and the sample events,
 * so the seed can be applied again.
 */
export async function removeSampleAffiliate(tx: Pick<Database, "delete">) {
  const affiliateId = sampleTour.affiliateId;
  const commissions = await tx
    .delete(schema.affiliateCommissions)
    .where(eq(schema.affiliateCommissions.affiliateId, affiliateId))
    .returning({ id: schema.affiliateCommissions.id });
  const payouts = await tx
    .delete(schema.affiliatePayouts)
    .where(eq(schema.affiliatePayouts.affiliateId, affiliateId))
    .returning({ id: schema.affiliatePayouts.id });
  const affiliates = await tx
    .delete(schema.affiliates)
    .where(eq(schema.affiliates.id, affiliateId))
    .returning({ id: schema.affiliates.id });
  const organizations = await tx
    .delete(schema.organization)
    .where(like(schema.organization.id, "sample\\_%"))
    .returning({ id: schema.organization.id });
  const users = await tx
    .delete(schema.user)
    .where(like(schema.user.id, "sample\\_%"))
    .returning({ id: schema.user.id });
  const events = await tx
    .delete(schema.billingEvents)
    .where(like(schema.billingEvents.id, "sample\\_%"))
    .returning({ id: schema.billingEvents.id });
  return {
    commissions: commissions.length,
    payouts: payouts.length,
    affiliates: affiliates.length,
    organizations: organizations.length,
    users: users.length,
    events: events.length,
  };
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The dry run's lines for the organisation and the affiliate account. */
export function describeSampleAffiliate(plan: SampleAffiliatePlan) {
  const visits = plan.visits.reduce(
    (total, row) => total + (row.visits ?? 0),
    0,
  );
  const paying = new Set(
    plan.invoices.map((invoice) => invoice.organizationId),
  );
  const total = plan.invoices.reduce(
    (sum, invoice) => sum + invoice.amountPaid,
    0,
  );
  const { commissions, payouts } = plan.expected;
  return [
    `Organisation ${plan.organization.id}: "${plan.organization.name}" (${plan.organization.slug})`,
    `  members: ${plan.members
      .filter((member) => member.organizationId === plan.organization.id)
      .map((member) => `${member.userId} (${member.role})`)
      .join(", ")}`,
    plan.subscription
      ? `  plan: Pro, from sample subscription event ${plan.subscription.id}`
      : "  plan: none (no Pro price is set, so no subscription event)",
    "",
    `Affiliate ${plan.affiliate.id}: approved, code ${plan.affiliate.code}`,
    `  visits: ${visits} over ${new Set(plan.visits.map((row) => row.day)).size} days, tagged newsletter, youtube or none`,
    `  sign-ups: ${plan.signups.length}; organisations: ${plan.referrals.length}; paying: ${paying.size}`,
    `  invoices: ${plan.invoices.length} sample invoice.paid events, ${money(total)} in all, through billing's webhook code`,
    `  refund: ${plan.refund.event.id} takes back ${plan.refund.invoiceId} in full`,
    `  commissions at the program's terms: ${commissions.pending} pending, ${commissions.approved} approved, ${commissions.paid} paid, ${commissions.reversed} reversed`,
    `  payouts through recordPayout: ${payouts.map((payout) => `${payout.month} ${money(payout.amount)}`).join(", ") || "none"}`,
    "",
    "Already stored:",
    `  organisation: ${plan.existing.organization ? "yes" : "no"}, affiliate: ${plan.existing.affiliate ? "yes" : "no"}, people: ${plan.existing.users}, sample events: ${plan.existing.events}, commissions: ${plan.existing.commissions}, payouts: ${plan.existing.payouts}`,
  ].join("\n");
}
