import { randomBytes, randomUUID } from "node:crypto";
import {
  type AdminAffiliate,
  type AdminAffiliateDetail,
  type AdminCommission,
  type AffiliateApplication,
  type AffiliateDashboard,
  type AffiliateDecision,
  type AffiliateOverview,
  type AffiliateTerms,
  affiliateCodeSchema,
  affiliateStatusSchema,
  affiliateTerms,
  type Commission,
  type CommissionRate,
  type CreateGroup,
  type CreateLink,
  commissionStatusSchema,
  decimalAmount,
  type FlagAction,
  growthDays,
  isSampleData,
  type JoinQuery,
  monthBounds,
  type NotificationSettings,
  nextPayoutDate,
  type Payout,
  type ProgramOverview,
  type PublicProgram,
  parseCampaignTag,
  payoutMethodSchema,
  payoutMinimum,
  type RecordPayout,
  type Statement,
  type StatementRow,
  type UpdateGroup,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  ne,
  notInArray,
  type SQL,
  schema,
  sum,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { type AnalyticsSink, noopAnalytics } from "../analytics/analytics.js";
import { createEmailSender } from "../auth/email.js";
import { missingBillingSettings } from "../billing/config.js";
import type { BillingHooks } from "../billing/hooks.js";
import {
  createStripeClient,
  createStripePromotions,
  type PromotionGateway,
} from "../billing/stripe.js";
import { approveDueCommissions, commissionHooks } from "./commissions.js";
import { createCoupons } from "./coupons.js";
import { createFlags } from "./flags.js";
import { createGroups, type GroupRow, groupNotFound } from "./groups.js";
import { createInvites } from "./invites.js";
import { createLinks, isBot, isUniqueViolation } from "./links.js";
import {
  type AffiliateNotice,
  createNotifier,
  type SendEmail,
} from "./notify.js";
import {
  createReferrals,
  referralCode,
  referralCookieValue,
} from "./referrals.js";
import { createStats, dayWindow, share } from "./stats.js";

export type AffiliatesOptions = {
  terms?: AffiliateTerms;
  analytics?: AnalyticsSink;
  logger?: Pick<Logger, "warn" | "error"> & Partial<Pick<Logger, "info">>;
  now?: () => Date;
  // Delivers the program's emails; the auth module's Loops sender by default.
  sendEmail?: SendEmail;
  // Stripe promotion codes for coupon codes (PRD 45). By default the Stripe
  // client when billing is configured; null turns codes off.
  promotions?: PromotionGateway | null;
  // Told about each application that waits for a decision (admin alerts).
  onApplication?: (application: { affiliateId: string; name: string }) => void;
};
export type Affiliates = ReturnType<typeof createAffiliates>;

const quiet: Pick<Logger, "warn" | "error"> = { warn() {}, error() {} };
const iso = (value: Date | null) => value?.toISOString() ?? null;
// The affiliate's own account, joined next to the payout recorder's. It is
// missing once they delete their account; their records stay, under this.
const affiliateUser = alias(schema.user, "affiliate_user");
const deletedName = "Deleted account";
const notFound = () =>
  new HTTPException(404, { message: "That affiliate doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });

type AffiliateRow = typeof schema.affiliates.$inferSelect;
type CommissionRow = typeof schema.affiliateCommissions.$inferSelect;

// A readable code from the name plus a random tail, so it can't be guessed
// and two people called Sam don't collide.
function newCode(name: string) {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/, "");
  const tail = randomBytes(4).toString("hex").slice(0, 6);
  return slug.length >= 2 ? `${slug}-${tail}` : `ref-${tail}`;
}

// A CSV cell. Text a spreadsheet would run as a formula is prefixed with an
// apostrophe, since names and websites come from applicants.
export function csvCell(value: string | number | boolean | null) {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const transitions: Record<
  AffiliateDecision,
  { from: string[]; to: "approved" | "rejected" | "suspended" }
> = {
  approve: { from: ["applied", "rejected"], to: "approved" },
  reject: { from: ["applied"], to: "rejected" },
  suspend: { from: ["approved"], to: "suspended" },
  reinstate: { from: ["suspended"], to: "approved" },
};

/** An approved application, as listeners hear it. */
export type AffiliateApproved = {
  id: string;
  userId: string | null;
  name: string | null;
  email: string | null;
  code: string | null;
  groupId: string | null;
  approvedAt: Date;
};

export function createAffiliates(
  db: Database,
  env: Environment,
  options: AffiliatesOptions = {},
) {
  const terms = options.terms ?? affiliateTerms;
  const analytics = options.analytics ?? noopAnalytics;
  const logger = options.logger ?? quiet;
  const now = options.now ?? (() => new Date());
  const flags = createFlags(db, now);
  const growth = createStats(db);
  const notifier = createNotifier(
    db,
    env,
    options.sendEmail ?? createEmailSender(env),
    logger,
  );
  // Emails go out after the work that caused them and never fail it. They
  // are tracked so tests (and a graceful shutdown) can wait for them.
  const pending = new Set<Promise<unknown>>();
  function background(task: () => Promise<unknown>) {
    const run = task()
      .catch((error) =>
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Affiliate notification failed",
        ),
      )
      .finally(() => pending.delete(run));
    pending.add(run);
  }
  const notify = (affiliateId: string, notice: AffiliateNotice) =>
    background(() => notifier.affiliate(affiliateId, notice));
  const referrals = createReferrals(db, {
    analytics,
    logger,
    now,
    checkReferral: flags.checkReferral,
  });
  const coupons = createCoupons(db, {
    promotions:
      options.promotions !== undefined
        ? options.promotions
        : missingBillingSettings(env).length === 0 && env.STRIPE_SECRET_KEY
          ? createStripePromotions(createStripeClient(env.STRIPE_SECRET_KEY))
          : null,
    logger,
    now,
    checkReferral: (affiliateId, organizationId, referredUserId) =>
      background(() =>
        flags.checkReferral(affiliateId, organizationId, referredUserId),
      ),
  });
  const hooks: BillingHooks = commissionHooks({
    terms,
    analytics,
    logger,
    onEarned: (affiliateId, amount, currency) =>
      notify(affiliateId, { kind: "commission", amount, currency }),
    checkRefundRate: flags.checkRefundRate,
    attributeCoupon: coupons.attribute,
  });
  const linkFor = (code: string | null) =>
    code ? `${env.APP_ORIGIN}/?ref=${encodeURIComponent(code)}` : null;
  const groups = createGroups(db, { terms, now, appOrigin: env.APP_ORIGIN });
  const links = createLinks(db, { appOrigin: env.APP_ORIGIN });
  const invites = createInvites(db, {
    appOrigin: env.APP_ORIGIN,
    groups,
    now,
  });
  const groupOf = (affiliate: Pick<AffiliateRow, "groupId">) =>
    groups.of(affiliate.groupId);
  const approveDue = () => approveDueCommissions(db, now());

  async function statsFor(affiliateIds: string[]) {
    const stats = new Map(
      affiliateIds.map((id) => [
        id,
        {
          visits: 0,
          signups: 0,
          customers: 0,
          earnings: new Map<
            string,
            {
              currency: string;
              pending: number;
              approved: number;
              paid: number;
            }
          >(),
          lastEarnedAt: null as Date | null,
        },
      ]),
    );
    if (affiliateIds.length === 0) return stats;
    const [visits, signups, customers, earnings] = await Promise.all([
      db
        .select({
          affiliateId: schema.affiliateVisits.affiliateId,
          total: sum(schema.affiliateVisits.visits).mapWith(Number),
        })
        .from(schema.affiliateVisits)
        .where(inArray(schema.affiliateVisits.affiliateId, affiliateIds))
        .groupBy(schema.affiliateVisits.affiliateId),
      db
        .select({
          affiliateId: schema.affiliateSignups.affiliateId,
          total: count(),
        })
        .from(schema.affiliateSignups)
        .where(inArray(schema.affiliateSignups.affiliateId, affiliateIds))
        .groupBy(schema.affiliateSignups.affiliateId),
      db
        .select({
          affiliateId: schema.affiliateReferrals.affiliateId,
          total: count(),
        })
        .from(schema.affiliateReferrals)
        .where(
          and(
            inArray(schema.affiliateReferrals.affiliateId, affiliateIds),
            isNotNull(schema.affiliateReferrals.firstPaidAt),
          ),
        )
        .groupBy(schema.affiliateReferrals.affiliateId),
      db
        .select({
          affiliateId: schema.affiliateCommissions.affiliateId,
          currency: schema.affiliateCommissions.currency,
          status: schema.affiliateCommissions.status,
          total: sum(schema.affiliateCommissions.amount).mapWith(Number),
          last: max(schema.affiliateCommissions.earnedAt),
        })
        .from(schema.affiliateCommissions)
        .where(
          and(
            inArray(schema.affiliateCommissions.affiliateId, affiliateIds),
            ne(schema.affiliateCommissions.status, "reversed"),
          ),
        )
        .groupBy(
          schema.affiliateCommissions.affiliateId,
          schema.affiliateCommissions.currency,
          schema.affiliateCommissions.status,
        ),
    ]);
    for (const row of visits) {
      const entry = stats.get(row.affiliateId);
      if (entry) entry.visits = row.total;
    }
    for (const row of signups) {
      const entry = stats.get(row.affiliateId);
      if (entry) entry.signups = row.total;
    }
    for (const row of customers) {
      const entry = stats.get(row.affiliateId);
      if (entry) entry.customers = row.total;
    }
    for (const row of earnings) {
      const entry = stats.get(row.affiliateId);
      if (!entry) continue;
      const money = entry.earnings.get(row.currency) ?? {
        currency: row.currency,
        pending: 0,
        approved: 0,
        paid: 0,
      };
      if (
        row.status === "pending" ||
        row.status === "approved" ||
        row.status === "paid"
      )
        money[row.status] += row.total;
      entry.earnings.set(row.currency, money);
      if (row.last && (!entry.lastEarnedAt || row.last > entry.lastEarnedAt))
        entry.lastEarnedAt = row.last;
    }
    return stats;
  }
  const statsDto = (
    entry: Awaited<ReturnType<typeof statsFor>> extends Map<string, infer V>
      ? V
      : never,
  ) => ({
    visits: entry.visits,
    signups: entry.signups,
    customers: entry.customers,
    earnings: [...entry.earnings.values()].sort((a, b) =>
      a.currency.localeCompare(b.currency),
    ),
    lastEarnedAt: iso(entry.lastEarnedAt),
  });

  // Commissions with who recorded the payout that paid them.
  const commissionColumns = {
    commission: schema.affiliateCommissions,
    payerId: schema.user.id,
    payerName: schema.user.name,
    affiliateName: affiliateUser.name,
  };
  function commissionQuery() {
    return db
      .select(commissionColumns)
      .from(schema.affiliateCommissions)
      .leftJoin(
        schema.affiliatePayouts,
        eq(schema.affiliatePayouts.id, schema.affiliateCommissions.payoutId),
      )
      .leftJoin(
        schema.user,
        eq(schema.user.id, schema.affiliatePayouts.recordedBy),
      )
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateCommissions.affiliateId),
      )
      .leftJoin(affiliateUser, eq(affiliateUser.id, schema.affiliates.userId));
  }
  type CommissionResult = {
    commission: CommissionRow;
    payerId: string | null;
    payerName: string | null;
    affiliateName: string | null;
  };
  function commissionDto(row: CommissionResult): Commission {
    const c = row.commission;
    return {
      id: c.id,
      affiliateId: c.affiliateId,
      organizationId: c.organizationId,
      invoiceId: c.invoiceId,
      currency: c.currency,
      amountPaid: c.amountPaid,
      tax: c.tax,
      base: c.base,
      rateBasisPoints: c.rateBasisPoints,
      earned: c.earned,
      amount: c.amount,
      refunded: Math.min(c.amountPaid, c.refunded + c.disputed),
      status: commissionStatusSchema.parse(c.status),
      tag: c.tag,
      earnedAt: c.earnedAt.toISOString(),
      approvesAt: c.approvesAt.toISOString(),
      approvedAt: iso(c.approvedAt),
      reversedAt: iso(c.reversedAt),
      payoutId: c.payoutId,
      paidAt: iso(c.paidAt),
      paidBy:
        c.payoutId && row.payerId
          ? { id: row.payerId, name: row.payerName ?? "" }
          : null,
    };
  }
  const adminCommissionDto = (row: CommissionResult): AdminCommission => ({
    ...commissionDto(row),
    affiliate: {
      id: row.commission.affiliateId,
      name: row.affiliateName ?? deletedName,
    },
  });

  function ownDto(row: AffiliateRow, group: GroupRow) {
    return {
      id: row.id,
      status: affiliateStatusSchema.parse(row.status),
      code: row.code,
      link: linkFor(row.code),
      website: row.website,
      pitch: row.pitch,
      payoutMethod: payoutMethodSchema.parse(row.payoutMethod),
      payoutDetails: row.payoutDetails,
      appliedAt: row.appliedAt.toISOString(),
      decidedAt: iso(row.decidedAt),
      group: groups.ref(group),
      shortLink: row.code ? links.url(row.code) : null,
    };
  }

  async function listAffiliates(
    where: SQL | undefined,
  ): Promise<AdminAffiliate[]> {
    const rows = await db
      .select({
        affiliate: schema.affiliates,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.affiliates)
      .leftJoin(schema.user, eq(schema.user.id, schema.affiliates.userId))
      .where(where)
      .orderBy(desc(schema.affiliates.appliedAt));
    const ids = rows.map((row) => row.affiliate.id);
    const [stats, rates, openFlags, groupFor] = await Promise.all([
      statsFor(ids),
      currentRates(ids),
      ids.length
        ? db
            .select({
              affiliateId: schema.affiliateFlags.affiliateId,
              total: count(),
            })
            .from(schema.affiliateFlags)
            .where(
              and(
                inArray(schema.affiliateFlags.affiliateId, ids),
                eq(schema.affiliateFlags.status, "open"),
              ),
            )
            .groupBy(schema.affiliateFlags.affiliateId)
        : [],
      groups.resolve(rows.map((row) => row.affiliate.groupId)),
    ]);
    const flagCount = new Map(
      openFlags.map((row) => [row.affiliateId, row.total]),
    );
    return rows.map(({ affiliate, name, email }) => {
      const entry = stats.get(affiliate.id);
      if (!entry) throw new Error("Missing affiliate stats");
      const custom = rates.get(affiliate.id) ?? null;
      const group = groupFor(affiliate.groupId);
      return {
        id: affiliate.id,
        userId: affiliate.userId,
        name: name ?? deletedName,
        email,
        status: affiliateStatusSchema.parse(affiliate.status),
        code: affiliate.code,
        link: linkFor(affiliate.code),
        website: affiliate.website,
        pitch: affiliate.pitch,
        payoutMethod: payoutMethodSchema.parse(affiliate.payoutMethod),
        appliedAt: affiliate.appliedAt.toISOString(),
        decidedAt: iso(affiliate.decidedAt),
        group: groups.ref(group),
        stats: statsDto(entry),
        commissionPercent: (custom ?? group.rate ?? terms).commissionPercent,
        customRate: custom !== null,
        openFlags: flagCount.get(affiliate.id) ?? 0,
      };
    });
  }

  // The rate each affiliate earns now, for those an admin set one for. An
  // affiliate whose latest change went back to the terms isn't listed.
  async function currentRates(ids: string[]) {
    const rates = new Map<string, CommissionRate>();
    if (ids.length === 0) return rates;
    const rows = await db
      .selectDistinctOn([schema.affiliateRateChanges.affiliateId], {
        affiliateId: schema.affiliateRateChanges.affiliateId,
        rate: schema.affiliateRateChanges.rate,
      })
      .from(schema.affiliateRateChanges)
      .where(
        and(
          inArray(schema.affiliateRateChanges.affiliateId, ids),
          lte(schema.affiliateRateChanges.changedAt, now()),
        ),
      )
      .orderBy(
        schema.affiliateRateChanges.affiliateId,
        desc(schema.affiliateRateChanges.changedAt),
      );
    for (const row of rows) if (row.rate) rates.set(row.affiliateId, row.rate);
    return rates;
  }

  // Every rate change for an affiliate, newest first, with who made it.
  async function rateHistory(affiliateId: string) {
    const rows = await db
      .select({
        change: schema.affiliateRateChanges,
        name: schema.user.name,
      })
      .from(schema.affiliateRateChanges)
      .leftJoin(
        schema.user,
        eq(schema.user.id, schema.affiliateRateChanges.changedBy),
      )
      .where(eq(schema.affiliateRateChanges.affiliateId, affiliateId))
      .orderBy(desc(schema.affiliateRateChanges.changedAt));
    return rows.map(({ change, name }) => ({
      id: change.id,
      rate: change.rate,
      changedAt: change.changedAt.toISOString(),
      changedBy: change.changedBy
        ? { id: change.changedBy, name: name ?? "" }
        : null,
    }));
  }
  // The rate an affiliate earns now: their own, their group's or the terms.
  async function rateFor(affiliateId: string, group: GroupRow) {
    const history = await rateHistory(affiliateId);
    const latest = history.find(
      (change) => change.changedAt <= now().toISOString(),
    );
    const rate = latest?.rate ?? group.rate ?? terms;
    return {
      rate: {
        commissionPercent: rate.commissionPercent,
        commissionMonths: rate.commissionMonths,
        custom: Boolean(latest?.rate),
        source: latest?.rate
          ? ("affiliate" as const)
          : group.rate
            ? ("group" as const)
            : ("program" as const),
        changedAt: latest?.changedAt ?? null,
        changedBy: latest?.changedBy ?? null,
      },
      history,
    };
  }

  async function ownAffiliate(userId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliates)
      .where(eq(schema.affiliates.userId, userId))
      .limit(1);
    return row ?? null;
  }

  async function adminAffiliate(affiliateId: string) {
    const [row] = await listAffiliates(eq(schema.affiliates.id, affiliateId));
    if (!row) throw notFound();
    return row;
  }

  async function statement(month: string): Promise<Statement> {
    await approveDue();
    const { start, end } = monthBounds(month);
    const [owed, payouts, pending] = await Promise.all([
      commissionQuery()
        .where(
          and(
            eq(schema.affiliateCommissions.status, "approved"),
            isNull(schema.affiliateCommissions.payoutId),
            lt(schema.affiliateCommissions.approvedAt, end),
          ),
        )
        .orderBy(schema.affiliateCommissions.approvedAt),
      db
        .select({ id: schema.affiliatePayouts.id })
        .from(schema.affiliatePayouts)
        .where(eq(schema.affiliatePayouts.month, month)),
      db
        .select({
          affiliateId: schema.affiliateCommissions.affiliateId,
          currency: schema.affiliateCommissions.currency,
          total: sum(schema.affiliateCommissions.amount).mapWith(Number),
        })
        .from(schema.affiliateCommissions)
        .where(
          and(
            eq(schema.affiliateCommissions.status, "pending"),
            lt(schema.affiliateCommissions.earnedAt, end),
          ),
        )
        .groupBy(
          schema.affiliateCommissions.affiliateId,
          schema.affiliateCommissions.currency,
        ),
    ]);
    const paid = payouts.length
      ? await commissionQuery()
          .where(
            inArray(
              schema.affiliateCommissions.payoutId,
              payouts.map((payout) => payout.id),
            ),
          )
          .orderBy(schema.affiliateCommissions.approvedAt)
      : [];
    const keyOf = (affiliateId: string, currency: string) =>
      `${affiliateId}:${currency}`;
    const groups = new Map<
      string,
      {
        affiliateId: string;
        currency: string;
        owed: number;
        paid: number;
        pending: number;
        commissions: Commission[];
      }
    >();
    const group = (affiliateId: string, currency: string) => {
      const key = keyOf(affiliateId, currency);
      let entry = groups.get(key);
      if (!entry) {
        entry = {
          affiliateId,
          currency,
          owed: 0,
          paid: 0,
          pending: 0,
          commissions: [],
        };
        groups.set(key, entry);
      }
      return entry;
    };
    for (const row of owed) {
      const entry = group(row.commission.affiliateId, row.commission.currency);
      entry.owed += row.commission.amount;
      entry.commissions.push(commissionDto(row));
    }
    for (const row of paid) {
      const entry = group(row.commission.affiliateId, row.commission.currency);
      entry.paid += row.commission.amount;
      entry.commissions.push(commissionDto(row));
    }
    for (const row of pending)
      group(row.affiliateId, row.currency).pending += row.total;
    const affiliateIds = [
      ...new Set([...groups.values()].map((g) => g.affiliateId)),
    ];
    const people = affiliateIds.length
      ? await db
          .select({
            id: schema.affiliates.id,
            code: schema.affiliates.code,
            status: schema.affiliates.status,
            payoutMethod: schema.affiliates.payoutMethod,
            name: schema.user.name,
            email: schema.user.email,
          })
          .from(schema.affiliates)
          .leftJoin(schema.user, eq(schema.user.id, schema.affiliates.userId))
          .where(inArray(schema.affiliates.id, affiliateIds))
      : [];
    const byId = new Map(people.map((person) => [person.id, person]));
    const rows: StatementRow[] = [];
    for (const entry of groups.values()) {
      const person = byId.get(entry.affiliateId);
      if (!person) continue;
      const minimum = payoutMinimum(terms, entry.currency);
      rows.push({
        affiliate: {
          id: person.id,
          name: person.name ?? deletedName,
          email: person.email,
          code: person.code,
          status: affiliateStatusSchema.parse(person.status),
          payoutMethod: payoutMethodSchema.parse(person.payoutMethod),
        },
        currency: entry.currency,
        owed: entry.owed,
        paid: entry.paid,
        pending: entry.pending,
        minimum,
        payable: entry.owed > 0 && entry.owed >= minimum,
        commissions: entry.commissions,
      });
    }
    rows.sort(
      (a, b) =>
        a.affiliate.name.localeCompare(b.affiliate.name) ||
        a.affiliate.id.localeCompare(b.affiliate.id) ||
        a.currency.localeCompare(b.currency),
    );
    const totals = new Map<
      string,
      { currency: string; owed: number; paid: number; pending: number }
    >();
    for (const row of rows) {
      const total = totals.get(row.currency) ?? {
        currency: row.currency,
        owed: 0,
        paid: 0,
        pending: 0,
      };
      total.owed += row.owed;
      total.paid += row.paid;
      total.pending += row.pending;
      totals.set(row.currency, total);
    }
    return {
      month,
      closed: end.getTime() <= now().getTime() && start < end,
      terms,
      rows,
      totals: [...totals.values()].sort((a, b) =>
        a.currency.localeCompare(b.currency),
      ),
    };
  }

  async function payoutList(month?: string): Promise<Payout[]> {
    const rows = await db
      .select({
        payout: schema.affiliatePayouts,
        affiliateName: affiliateUser.name,
        recorderName: schema.user.name,
      })
      .from(schema.affiliatePayouts)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliatePayouts.affiliateId),
      )
      .leftJoin(affiliateUser, eq(affiliateUser.id, schema.affiliates.userId))
      .leftJoin(
        schema.user,
        eq(schema.user.id, schema.affiliatePayouts.recordedBy),
      )
      .where(month ? eq(schema.affiliatePayouts.month, month) : undefined)
      .orderBy(desc(schema.affiliatePayouts.paidAt))
      .limit(200);
    const ids = rows.map((row) => row.payout.id);
    const covered = ids.length
      ? await db
          .select({
            id: schema.affiliateCommissions.id,
            payoutId: schema.affiliateCommissions.payoutId,
          })
          .from(schema.affiliateCommissions)
          .where(inArray(schema.affiliateCommissions.payoutId, ids))
      : [];
    return rows.map(({ payout, affiliateName, recorderName }) => ({
      id: payout.id,
      affiliate: { id: payout.affiliateId, name: affiliateName ?? deletedName },
      month: payout.month,
      currency: payout.currency,
      amount: payout.amount,
      method: payoutMethodSchema.parse(payout.method),
      reference: payout.reference,
      paidAt: payout.paidAt.toISOString(),
      recordedBy: payout.recordedBy
        ? { id: payout.recordedBy, name: recorderName ?? "" }
        : null,
      commissionIds: covered
        .filter((row) => row.payoutId === payout.id)
        .map((row) => row.id),
    }));
  }

  // Counts a visit for an affiliate's code and works out the cookie: set
  // only when no live one is, for the affiliate's group's cookie days.
  // Counts a visit through an approved affiliate's link, and the cookie to
  // set: none when a live one is there already, so the first link a visitor
  // followed keeps them. The cookie carries the link's campaign tag.
  async function visit(
    target: {
      affiliateId: string;
      code: string;
      tag: string | null;
      cookieDays: number | null;
    },
    cookieHeader: string | undefined,
  ) {
    // The demo seed's affiliate (PRD 85) is made up: its link counts nothing
    // and refers nobody.
    if (isSampleData(target.affiliateId)) return null;
    const existing = referralCode(cookieHeader);
    const [, keep] = await Promise.all([
      referrals.countVisit(target.affiliateId, target.tag),
      existing ? referrals.liveAffiliate(existing) : null,
    ]);
    return keep
      ? null
      : {
          value: referralCookieValue(target),
          days: target.cookieDays ?? terms.cookieDays,
        };
  }

  // The affiliates in a group, for list filters; no filter without one.
  async function inGroup(filter: { groupId?: string }) {
    if (!filter.groupId) return undefined;
    const group = await groups.byId(filter.groupId);
    if (!group) throw groupNotFound();
    return eq(schema.affiliates.groupId, group.id);
  }

  // A code no affiliate or short link uses yet.
  async function freshCode(name: string) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newCode(name);
      if (!(await links.keyTaken(code))) return code;
    }
    throw new Error("Couldn't find a free affiliate code");
  }

  // Told when an application is approved (outbound webhooks, PRD 67); must
  // not throw.
  const approvedListeners: Array<(affiliate: AffiliateApproved) => unknown> =
    [];

  // Decides on an application or an affiliate. adminId is null when the
  // program decided itself (an invite, or a group that approves on its
  // own). On approve, groupId moves them to that group.
  async function settle(
    affiliateId: string,
    decision: AffiliateDecision,
    adminId: string | null,
    groupId?: string,
  ) {
    const rule = transitions[decision];
    const target =
      groupId && decision === "approve" ? await groups.open(groupId) : null;
    const [row] = await db
      .select()
      .from(schema.affiliates)
      .leftJoin(schema.user, eq(schema.user.id, schema.affiliates.userId))
      .where(eq(schema.affiliates.id, affiliateId))
      .limit(1);
    if (!row) throw notFound();
    if (!rule.from.includes(row.affiliates.status))
      throw conflict(
        `An affiliate who is ${row.affiliates.status} can't be given that decision`,
      );
    let code = row.affiliates.code;
    for (let attempt = 0; ; attempt++) {
      code =
        rule.to === "approved" && !row.affiliates.code
          ? await freshCode(row.user?.name ?? "")
          : row.affiliates.code;
      try {
        await db.transaction(async (tx) => {
          const [updated] = await tx
            .update(schema.affiliates)
            .set({
              status: rule.to,
              code,
              decidedAt: now(),
              decidedBy: adminId,
            })
            .where(
              and(
                eq(schema.affiliates.id, affiliateId),
                eq(schema.affiliates.status, row.affiliates.status),
              ),
            )
            .returning({ id: schema.affiliates.id });
          if (!updated) throw conflict("Someone else decided first; reload");
          if (target && target.id !== row.affiliates.groupId)
            await groups.move(tx, affiliateId, target.id, adminId);
        });
        break;
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= 4) throw error;
      }
    }
    // A suspended affiliate's coupon codes stop working.
    if (rule.to !== "approved") background(() => coupons.sweep());
    if (decision === "approve") {
      const approved: AffiliateApproved = {
        id: affiliateId,
        userId: row.affiliates.userId,
        name: row.user?.name ?? null,
        email: row.user?.email ?? null,
        code,
        groupId: target?.id ?? row.affiliates.groupId,
        approvedAt: now(),
      };
      for (const listener of approvedListeners) void listener(approved);
    }
    // An application's outcome is emailed; pausing and reinstating aren't.
    if (decision === "approve" || decision === "reject")
      notify(affiliateId, {
        kind: decision === "approve" ? "approved" : "rejected",
      });
  }
  async function decide(
    affiliateId: string,
    decision: AffiliateDecision,
    adminId: string | null,
    groupId?: string,
  ) {
    await settle(affiliateId, decision, adminId, groupId);
    return adminAffiliate(affiliateId);
  }

  // The group someone joins through: an invite's, a join link's or the
  // default. An unknown invite, or a missing or closed group, is a 404.
  async function joinTarget(query: JoinQuery) {
    if (query.invite) {
      const invite = await invites.lookup(query.invite);
      if (!invite)
        throw new HTTPException(404, { message: "That invite doesn't exist" });
      return { group: invite.group, invite };
    }
    const group = query.group
      ? await groups.bySlug(query.group)
      : await groups.defaultGroup();
    if (!group || group.archivedAt) throw groupNotFound();
    return { group, invite: null };
  }

  async function affiliateRow(affiliateId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliates)
      .where(eq(schema.affiliates.id, affiliateId))
      .limit(1);
    if (!row) throw notFound();
    return row;
  }
  // An affiliate who may make links: approved, or paused (whose links
  // count again once they're reinstated).
  async function linkOwner(userId: string) {
    const affiliate = await ownAffiliate(userId);
    if (!affiliate)
      throw new HTTPException(404, { message: "Apply to the program first" });
    if (affiliate.status !== "approved")
      throw new HTTPException(403, {
        message: "Links are for approved affiliates",
      });
    return affiliate;
  }
  async function linkList(
    affiliate: AffiliateRow,
    group: GroupRow | Promise<GroupRow> = groupOf(affiliate),
  ) {
    const [list, { maxLinks }] = await Promise.all([
      links.list(affiliate.id, growth.tags(affiliate.id)),
      group,
    ]);
    return { links: list, maxLinks };
  }

  return {
    terms,
    referrals,
    hooks,
    approveDue,
    onApproved(listener: (affiliate: AffiliateApproved) => unknown) {
      approvedListeners.push(listener);
    },
    // Counts a visit through a link with ?ref=<code>, under the campaign tag
    // from ?via=.
    async recordVisit(
      code: string,
      via: string | undefined,
      cookieHeader: string | undefined,
    ) {
      const parsed = affiliateCodeSchema.safeParse(code);
      const target = parsed.success ? await links.byCode(parsed.data) : null;
      if (!target) return { accepted: false, cookie: null };
      const cookie = await visit(
        { ...target, tag: parseCampaignTag(via) },
        cookieHeader,
      );
      return { accepted: true, cookie };
    },
    // A short link, /r/<key>: where to send the visitor, and the cookie to
    // set. A link that doesn't resolve goes to the home page. Crawlers are
    // sent on without counting or a cookie.
    async shortLink(
      key: string,
      cookieHeader: string | undefined,
      userAgent: string | undefined,
    ) {
      const target = await links.resolve(key);
      if (!target) return { location: `${env.APP_ORIGIN}/`, cookie: null };
      const location = `${env.APP_ORIGIN}${target.destination}`;
      if (isBot(userAgent)) return { location, cookie: null };
      return { location, cookie: await visit(target, cookieHeader) };
    },
    // The program as someone about to apply sees it: the default group's
    // terms, or a join link's or an invite's group.
    async program(query: JoinQuery): Promise<PublicProgram> {
      const { group, invite } = await joinTarget(query);
      return {
        terms: groups.termsFor(group),
        group: {
          slug: group.slug,
          name: group.name,
          description: group.description,
          applications: group.applications,
        },
        invite: invite
          ? {
              status: invite.status,
              expiresAt: invite.invite.expiresAt.toISOString(),
            }
          : null,
      };
    },
    async overview(userId: string): Promise<AffiliateOverview> {
      await approveDue();
      const affiliate = await ownAffiliate(userId);
      if (!affiliate)
        return {
          terms: groups.termsFor(await groups.defaultGroup()),
          affiliate: null,
          stats: null,
          commissions: [],
        };
      const group = await groupOf(affiliate);
      const [stats, rate, commissions] = await Promise.all([
        statsFor([affiliate.id]),
        rateFor(affiliate.id, group),
        commissionQuery()
          .where(eq(schema.affiliateCommissions.affiliateId, affiliate.id))
          .orderBy(desc(schema.affiliateCommissions.earnedAt))
          .limit(50),
      ]);
      const entry = stats.get(affiliate.id);
      return {
        terms: groups.termsFor(group, {
          commissionPercent: rate.rate.commissionPercent,
          commissionMonths: rate.rate.commissionMonths,
        }),
        affiliate: ownDto(affiliate, group),
        stats: entry ? statsDto(entry) : null,
        commissions: commissions.map(commissionDto),
      };
    },
    // Applies to the program: to the default group, a join link's group, or
    // an invite's. An invite, or a group that approves automatically, makes
    // the person an affiliate at once; otherwise the admins are told.
    async apply(userId: string, input: AffiliateApplication) {
      const [[person], { group, invite: found }, existing] = await Promise.all([
        db
          .select({ name: schema.user.name, email: schema.user.email })
          .from(schema.user)
          .where(eq(schema.user.id, userId))
          .limit(1),
        joinTarget(input),
        ownAffiliate(userId),
      ]);
      if (!person) throw new HTTPException(401, { message: "Sign in first" });
      if (found) {
        if (found.status !== "pending")
          throw conflict(
            found.status === "accepted"
              ? "That invite was already used"
              : found.status === "expired"
                ? "That invite has expired. Ask for a new one."
                : "That invite was withdrawn",
          );
        if (found.invite.email !== person.email.toLowerCase())
          throw new HTTPException(403, {
            message:
              "That invite was sent to another email address. Sign in with that address to use it.",
          });
        if (group.archivedAt)
          throw conflict("The group in that invite is closed");
      }
      const invite = found?.invite ?? null;
      if (!invite && group.applications === "invite")
        throw new HTTPException(403, {
          message: "Joining is by invitation only",
        });
      const values = {
        website: input.website || null,
        pitch: input.pitch,
        payoutMethod: input.payoutMethod,
        payoutDetails: input.payoutDetails,
      };
      // An invite also lifts an application that is still waiting.
      const again =
        existing &&
        (existing.status === "rejected" ||
          (invite !== null && existing.status === "applied"));
      if (existing && !again) throw conflict("You have already applied");
      const written = await db.transaction(async (tx) => {
        const rows = existing
          ? await tx
              .update(schema.affiliates)
              .set({
                ...values,
                status: "applied",
                appliedAt: now(),
                decidedAt: null,
                decidedBy: null,
              })
              .where(
                and(
                  eq(schema.affiliates.id, existing.id),
                  eq(schema.affiliates.status, existing.status),
                ),
              )
              .returning({ id: schema.affiliates.id })
          : await tx
              .insert(schema.affiliates)
              .values({
                id: randomUUID(),
                userId,
                status: "applied",
                groupId: group.id,
                ...values,
              })
              .onConflictDoNothing({ target: schema.affiliates.userId })
              .returning({ id: schema.affiliates.id });
        const [row] = rows;
        if (!row) return null;
        await groups.move(tx, row.id, group.id, null);
        if (invite && !(await invites.accept(tx, invite.id, row.id)))
          throw conflict("That invite was already used");
        return row.id;
      });
      // Only an application this call wrote is news; a double submit isn't.
      if (written) {
        if (invite || group.applications === "auto")
          await settle(written, "approve", null);
        else {
          background(() => notifier.newApplication(person.name || "Someone"));
          options.onApplication?.({
            affiliateId: written,
            name: person.name || "Someone",
          });
        }
      }
      return this.overview(userId);
    },
    async updatePayout(
      userId: string,
      input: Pick<AffiliateApplication, "payoutMethod" | "payoutDetails">,
    ) {
      const existing = await ownAffiliate(userId);
      if (!existing)
        throw new HTTPException(404, { message: "Apply to the program first" });
      await db
        .update(schema.affiliates)
        .set({
          payoutMethod: input.payoutMethod,
          payoutDetails: input.payoutDetails,
        })
        .where(eq(schema.affiliates.id, existing.id));
      return this.overview(userId);
    },
    async affiliates(filter: { groupId?: string } = {}) {
      await approveDue();
      return listAffiliates(
        and(ne(schema.affiliates.status, "applied"), await inGroup(filter)),
      );
    },
    async applications(filter: { groupId?: string } = {}) {
      return listAffiliates(
        and(eq(schema.affiliates.status, "applied"), await inGroup(filter)),
      );
    },
    decide,
    async payoutDetails(affiliateId: string) {
      const [row] = await db
        .select({
          payoutMethod: schema.affiliates.payoutMethod,
          payoutDetails: schema.affiliates.payoutDetails,
        })
        .from(schema.affiliates)
        .where(eq(schema.affiliates.id, affiliateId))
        .limit(1);
      if (!row) throw notFound();
      return {
        payoutMethod: payoutMethodSchema.parse(row.payoutMethod),
        payoutDetails: row.payoutDetails,
      };
    },
    async commissions(filter: { status?: string; affiliateId?: string }) {
      await approveDue();
      const rows = await commissionQuery()
        .where(
          and(
            filter.status
              ? eq(schema.affiliateCommissions.status, filter.status)
              : undefined,
            filter.affiliateId
              ? eq(schema.affiliateCommissions.affiliateId, filter.affiliateId)
              : undefined,
          ),
        )
        .orderBy(desc(schema.affiliateCommissions.earnedAt))
        .limit(200);
      return rows.map(adminCommissionDto);
    },
    statement,
    // The month's statement as CSV, one line per commission owed or paid.
    async statementCsv(month: string) {
      const result = await statement(month);
      const header = [
        "month",
        "affiliate_id",
        "affiliate_name",
        "affiliate_email",
        "affiliate_code",
        "payout_method",
        "currency",
        "affiliate_owed",
        "payable",
        "commission_id",
        "invoice_id",
        "status",
        "earned_at",
        "approved_at",
        "amount",
        "payout_id",
        "paid_at",
      ];
      const lines = [header.join(",")];
      for (const row of result.rows)
        for (const commission of row.commissions)
          lines.push(
            [
              result.month,
              row.affiliate.id,
              row.affiliate.name,
              row.affiliate.email,
              row.affiliate.code,
              row.affiliate.payoutMethod,
              row.currency.toUpperCase(),
              decimalAmount(row.owed, row.currency),
              row.payable,
              commission.id,
              commission.invoiceId,
              commission.status,
              commission.earnedAt,
              commission.approvedAt,
              decimalAmount(commission.amount, commission.currency),
              commission.payoutId,
              commission.paidAt,
            ]
              .map(csvCell)
              .join(","),
          );
      return `${lines.join("\r\n")}\r\n`;
    },
    payouts: payoutList,
    // Records a payout a person has made. It pays every approved, unpaid
    // commission up to the end of the month in that currency, and the amount
    // must match what they add up to, so a refund that lands meanwhile is
    // caught rather than paid.
    async recordPayout(input: RecordPayout, adminId: string) {
      await approveDue();
      const { start, end } = monthBounds(input.month);
      const at = now();
      if (start > at)
        throw new HTTPException(400, {
          message: "That month hasn't started yet",
        });
      const payoutId = await db.transaction(async (tx) => {
        const [affiliate] = await tx
          .select({ id: schema.affiliates.id })
          .from(schema.affiliates)
          .where(eq(schema.affiliates.id, input.affiliateId))
          .limit(1);
        if (!affiliate) throw notFound();
        const due = await tx
          .select({
            id: schema.affiliateCommissions.id,
            amount: schema.affiliateCommissions.amount,
          })
          .from(schema.affiliateCommissions)
          .where(
            and(
              eq(schema.affiliateCommissions.affiliateId, input.affiliateId),
              eq(schema.affiliateCommissions.currency, input.currency),
              eq(schema.affiliateCommissions.status, "approved"),
              isNull(schema.affiliateCommissions.payoutId),
              lt(schema.affiliateCommissions.approvedAt, end),
            ),
          )
          .for("update");
        const owed = due.reduce((total, row) => total + row.amount, 0);
        if (owed === 0)
          throw conflict("Nothing is owed to this affiliate in that currency");
        if (owed !== input.amount)
          throw conflict(
            `The statement now says ${decimalAmount(owed, input.currency)} ${input.currency.toUpperCase()} is owed. Check it and record that amount.`,
          );
        const id = randomUUID();
        await tx.insert(schema.affiliatePayouts).values({
          id,
          affiliateId: input.affiliateId,
          month: input.month,
          currency: input.currency,
          amount: owed,
          method: input.method,
          reference: input.reference || null,
          paidAt: at,
          recordedBy: adminId,
        });
        await tx
          .update(schema.affiliateCommissions)
          .set({ status: "paid", payoutId: id, paidAt: at })
          .where(
            inArray(
              schema.affiliateCommissions.id,
              due.map((row) => row.id),
            ),
          );
        return id;
      });
      const [payout] = (await payoutList(input.month)).filter(
        (row) => row.id === payoutId,
      );
      if (!payout) throw new Error("The recorded payout is missing");
      notify(input.affiliateId, {
        kind: "payout",
        amount: payout.amount,
        currency: payout.currency,
        month: payout.month,
      });
      return payout;
    },
    // Resolves once every email started so far has been sent or has failed.
    async idle() {
      await Promise.allSettled([...pending]);
    },
    // The affiliate's own dashboard: the last 30 days, balances, the rate,
    // campaign tags, the pages to link to and their email settings.
    async dashboard(userId: string): Promise<AffiliateDashboard> {
      await approveDue();
      const affiliate = await ownAffiliate(userId);
      if (!affiliate)
        throw new HTTPException(404, { message: "Apply to the program first" });
      const days = dayWindow(now(), growthDays);
      const group = await groupOf(affiliate);
      const tagsLoading = growth.tags(affiliate.id);
      const [daily, balances, tags, pages, rate, linkRows] = await Promise.all([
        growth.daily(days, affiliate.id),
        statsFor([affiliate.id]),
        tagsLoading,
        growth.landingPages(),
        rateFor(affiliate.id, group),
        links.list(affiliate.id, tagsLoading),
      ]);
      const entry = balances.get(affiliate.id);
      return {
        days,
        visits: daily.visits,
        signups: daily.signups,
        customers: daily.customers,
        earnings: daily.earnings,
        conversion: {
          visitToSignup: share(daily.signups.total, daily.visits.total),
          signupToPaid: share(daily.customers.total, daily.signups.total),
        },
        balances: entry ? statsDto(entry).earnings : [],
        nextPayoutAt: nextPayoutDate(now()),
        rate: rate.rate,
        tags,
        pages,
        notifications: {
          decisions: affiliate.notifyDecisions,
          commissions: affiliate.notifyCommissions,
          payouts: affiliate.notifyPayouts,
        },
        group: groups.ref(group),
        links: linkRows,
        maxLinks: group.maxLinks,
      };
    },
    async updateNotifications(userId: string, input: NotificationSettings) {
      const affiliate = await ownAffiliate(userId);
      if (!affiliate)
        throw new HTTPException(404, { message: "Apply to the program first" });
      await db
        .update(schema.affiliates)
        .set({
          notifyDecisions: input.decisions,
          notifyCommissions: input.commissions,
          notifyPayouts: input.payouts,
        })
        .where(eq(schema.affiliates.id, affiliate.id));
      return input;
    },
    // The program at a glance for admins.
    async programOverview(): Promise<ProgramOverview> {
      await approveDue();
      const days = dayWindow(now(), growthDays);
      const [daily, top, [waiting], openFlags, [flagTotal]] = await Promise.all(
        [
          growth.daily(days),
          growth.top(days),
          db
            .select({ total: count() })
            .from(schema.affiliates)
            .where(eq(schema.affiliates.status, "applied")),
          flags.list({ status: "open", limit: 50 }),
          db
            .select({ total: count() })
            .from(schema.affiliateFlags)
            .where(eq(schema.affiliateFlags.status, "open")),
        ],
      );
      return {
        days,
        visits: daily.visits,
        signups: daily.signups,
        revenue: daily.revenue,
        commissions: daily.earnings,
        top,
        applications: waiting?.total ?? 0,
        openFlags: flagTotal?.total ?? 0,
        flags: openFlags,
        terms,
      };
    },
    async affiliateDetail(affiliateId: string): Promise<AdminAffiliateDetail> {
      await approveDue();
      const affiliate = await adminAffiliate(affiliateId);
      const tagsLoading = growth.tags(affiliateId);
      const [rate, raised, tags, linkRows] = await Promise.all([
        groups
          .of(affiliate.group.id)
          .then((group) => rateFor(affiliateId, group)),
        flags.list({ affiliateId }),
        tagsLoading,
        links.list(affiliateId, tagsLoading),
      ]);
      return {
        affiliate,
        rate: rate.rate,
        rateHistory: rate.history,
        flags: raised,
        tags,
        links: linkRows,
      };
    },
    // Sets an affiliate's own rate, or goes back to the terms with null. It
    // applies to invoices paid from now on.
    async setRate(
      affiliateId: string,
      rate: CommissionRate | null,
      adminId: string,
    ) {
      const [row] = await db
        .select({ id: schema.affiliates.id })
        .from(schema.affiliates)
        .where(eq(schema.affiliates.id, affiliateId))
        .limit(1);
      if (!row) throw notFound();
      await db.insert(schema.affiliateRateChanges).values({
        id: randomUUID(),
        affiliateId,
        rate,
        changedBy: adminId,
        changedAt: now(),
      });
      return this.affiliateDetail(affiliateId);
    },
    // Groups.
    groups: () => groups.list(),
    async groupDetail(groupId: string) {
      const [group, rateHistory, members] = await Promise.all([
        groups.get(groupId),
        groups.rateHistory(groupId),
        listAffiliates(
          and(
            eq(schema.affiliates.groupId, groupId),
            notInArray(schema.affiliates.status, ["closed"]),
          ),
        ),
      ]);
      return { group, rateHistory, members };
    },
    async createGroup(input: CreateGroup, adminId: string) {
      return this.groupDetail(await groups.create(input, adminId));
    },
    async updateGroup(groupId: string, input: UpdateGroup, adminId: string) {
      await groups.update(groupId, input, adminId);
      return this.groupDetail(groupId);
    },
    async makeDefaultGroup(groupId: string) {
      await groups.makeDefault(groupId);
      return this.groupDetail(groupId);
    },
    async archiveGroup(groupId: string, archived: boolean) {
      await groups.archive(groupId, archived);
      return this.groupDetail(groupId);
    },
    // Moves an affiliate to another group, from now on.
    async setGroup(affiliateId: string, groupId: string, adminId: string) {
      const target = await groups.open(groupId);
      const affiliate = await affiliateRow(affiliateId);
      if (affiliate.status === "closed")
        throw conflict("That affiliate closed their account");
      if (affiliate.groupId !== target.id)
        await db.transaction((tx) =>
          groups.move(tx, affiliateId, target.id, adminId),
        );
      return this.affiliateDetail(affiliateId);
    },

    // Short links, the affiliate's own.
    async ownLinks(userId: string) {
      const affiliate = await ownAffiliate(userId);
      if (!affiliate)
        throw new HTTPException(404, { message: "Apply to the program first" });
      return linkList(affiliate);
    },
    async createOwnLink(userId: string, input: CreateLink) {
      const affiliate = await linkOwner(userId);
      const group = await groupOf(affiliate);
      await links.create(affiliate.id, input, {
        userId,
        max: group.maxLinks,
      });
      return linkList(affiliate, group);
    },
    async updateOwnLink(userId: string, linkId: string, destination: string) {
      const affiliate = await linkOwner(userId);
      await links.update(affiliate.id, linkId, destination);
      return linkList(affiliate);
    },
    async deleteOwnLink(userId: string, linkId: string) {
      const affiliate = await linkOwner(userId);
      await links.remove(affiliate.id, linkId, now());
      return linkList(affiliate);
    },
    // Coupon codes (PRD 45), the affiliate's own. Each change answers with
    // the whole list.
    async ownCoupons(userId: string) {
      const affiliate = await ownAffiliate(userId);
      if (!affiliate)
        throw new HTTPException(404, { message: "Apply to the program first" });
      return coupons.list(affiliate.id);
    },
    async createOwnCoupon(userId: string, code: string) {
      const affiliate = await linkOwner(userId);
      await coupons.create(affiliate.id, code, userId);
      return coupons.list(affiliate.id);
    },
    async updateOwnCoupon(userId: string, couponId: string, active: boolean) {
      const affiliate = await linkOwner(userId);
      await coupons.setActive(affiliate.id, couponId, active);
      return coupons.list(affiliate.id);
    },
    // Coupon codes an admin manages for an affiliate.
    async adminCoupons(affiliateId: string) {
      await affiliateRow(affiliateId);
      return coupons.list(affiliateId);
    },
    async createAdminCoupon(
      affiliateId: string,
      code: string,
      adminId: string,
    ) {
      await affiliateRow(affiliateId);
      await coupons.create(affiliateId, code, adminId);
      return coupons.list(affiliateId);
    },
    async updateAdminCoupon(
      affiliateId: string,
      couponId: string,
      active: boolean,
    ) {
      await affiliateRow(affiliateId);
      await coupons.setActive(affiliateId, couponId, active);
      return coupons.list(affiliateId);
    },
    // Turns off codes of affiliates no longer approved; run on a timer.
    sweepCoupons: coupons.sweep,

    // Short links an admin manages for an affiliate. No limit applies.
    async adminLinks(affiliateId: string) {
      return linkList(await affiliateRow(affiliateId));
    },
    async createAdminLink(
      affiliateId: string,
      input: CreateLink,
      adminId: string,
    ) {
      const affiliate = await affiliateRow(affiliateId);
      if (affiliate.status === "closed")
        throw conflict("That affiliate closed their account");
      await links.create(affiliateId, input, { userId: adminId, max: null });
      return linkList(affiliate);
    },
    async updateAdminLink(
      affiliateId: string,
      linkId: string,
      destination: string,
    ) {
      const affiliate = await affiliateRow(affiliateId);
      await links.update(affiliateId, linkId, destination);
      return linkList(affiliate);
    },
    async deleteAdminLink(affiliateId: string, linkId: string) {
      const affiliate = await affiliateRow(affiliateId);
      await links.remove(affiliateId, linkId, now());
      return linkList(affiliate);
    },

    // Invites.
    invites: () => invites.list(),
    async invite(email: string, groupId: string | undefined, adminId: string) {
      const group = groupId
        ? await groups.open(groupId)
        : await groups.defaultGroup();
      const invite = await invites.create(email, group.id, adminId);
      background(() => notifier.invite(invite.email, group.name, invite.link));
      return invite;
    },
    revokeInvite: (inviteId: string) => invites.revoke(inviteId),

    flags: (filter: { status?: string; affiliateId?: string }) =>
      flags.list(filter),
    resolveFlag: (flagId: string, action: FlagAction, adminId: string) =>
      flags.resolve(flagId, action, adminId),
  };
}
