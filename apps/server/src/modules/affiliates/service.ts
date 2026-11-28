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
  affiliateStatusSchema,
  affiliateTerms,
  type Commission,
  type CommissionRate,
  commissionStatusSchema,
  decimalAmount,
  type FlagAction,
  growthDays,
  monthBounds,
  type NotificationSettings,
  nextPayoutDate,
  type Payout,
  type ProgramOverview,
  parseCampaignTag,
  payoutMethodSchema,
  payoutMinimum,
  type RecordPayout,
  type Statement,
  type StatementRow,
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
  schema,
  sum,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { type AnalyticsSink, noopAnalytics } from "../analytics/analytics.js";
import { createEmailSender } from "../auth/email.js";
import type { BillingHooks } from "../billing/hooks.js";
import { approveDueCommissions, commissionHooks } from "./commissions.js";
import { createFlags } from "./flags.js";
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
  const hooks: BillingHooks = commissionHooks({
    terms,
    analytics,
    logger,
    onEarned: (affiliateId, amount, currency) =>
      notify(affiliateId, { kind: "commission", amount, currency }),
    checkRefundRate: flags.checkRefundRate,
  });
  const linkFor = (code: string | null) =>
    code ? `${env.APP_ORIGIN}/?ref=${encodeURIComponent(code)}` : null;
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

  function ownDto(row: AffiliateRow) {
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
    };
  }

  async function listAffiliates(
    where: ReturnType<typeof eq> | undefined,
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
    const [stats, rates, openFlags] = await Promise.all([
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
    ]);
    const flagCount = new Map(
      openFlags.map((row) => [row.affiliateId, row.total]),
    );
    return rows.map(({ affiliate, name, email }) => {
      const entry = stats.get(affiliate.id);
      if (!entry) throw new Error("Missing affiliate stats");
      const custom = rates.get(affiliate.id) ?? null;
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
        stats: statsDto(entry),
        commissionPercent: (custom ?? terms).commissionPercent,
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
  async function rateFor(affiliateId: string) {
    const history = await rateHistory(affiliateId);
    const latest = history.find(
      (change) => change.changedAt <= now().toISOString(),
    );
    const rate = latest?.rate ?? terms;
    return {
      rate: {
        commissionPercent: rate.commissionPercent,
        commissionMonths: rate.commissionMonths,
        custom: Boolean(latest?.rate),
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

  return {
    terms,
    referrals,
    hooks,
    approveDue,
    // Counts a visit through a link. The cookie is set only when there is no
    // live one already, so the first link a visitor followed keeps them.
    // The cookie carries the link's campaign tag along with the code.
    async recordVisit(
      code: string,
      via: string | undefined,
      cookieHeader: string | undefined,
    ) {
      const tag = parseCampaignTag(via);
      const affiliate = await referrals.recordVisit(code, tag);
      if (!affiliate) return { accepted: false, cookie: null };
      const existing = referralCode(cookieHeader);
      const keep = existing && (await referrals.liveAffiliate(existing));
      const [normalised] = await db
        .select({ code: schema.affiliates.code })
        .from(schema.affiliates)
        .where(eq(schema.affiliates.id, affiliate.id))
        .limit(1);
      return {
        accepted: true,
        cookie:
          keep || !normalised?.code
            ? null
            : referralCookieValue({ code: normalised.code, tag }),
      };
    },
    async overview(userId: string): Promise<AffiliateOverview> {
      await approveDue();
      const affiliate = await ownAffiliate(userId);
      if (!affiliate)
        return { terms, affiliate: null, stats: null, commissions: [] };
      const stats = await statsFor([affiliate.id]);
      const entry = stats.get(affiliate.id);
      const commissions = await commissionQuery()
        .where(eq(schema.affiliateCommissions.affiliateId, affiliate.id))
        .orderBy(desc(schema.affiliateCommissions.earnedAt))
        .limit(50);
      return {
        terms,
        affiliate: ownDto(affiliate),
        stats: entry ? statsDto(entry) : null,
        commissions: commissions.map(commissionDto),
      };
    },
    async apply(userId: string, input: AffiliateApplication) {
      const values = {
        website: input.website || null,
        pitch: input.pitch,
        payoutMethod: input.payoutMethod,
        payoutDetails: input.payoutDetails,
      };
      const existing = await ownAffiliate(userId);
      if (existing && existing.status !== "rejected")
        throw conflict("You have already applied");
      const written = existing
        ? await db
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
                eq(schema.affiliates.status, "rejected"),
              ),
            )
            .returning({ id: schema.affiliates.id })
        : await db
            .insert(schema.affiliates)
            .values({
              id: randomUUID(),
              userId,
              status: "applied",
              ...values,
            })
            .onConflictDoNothing({ target: schema.affiliates.userId })
            .returning({ id: schema.affiliates.id });
      // Only an application this call wrote is news; a double submit isn't.
      if (written.length > 0)
        background(async () => {
          const [applicant] = await db
            .select({ name: schema.user.name })
            .from(schema.user)
            .where(eq(schema.user.id, userId))
            .limit(1);
          await notifier.newApplication(applicant?.name ?? "Someone");
        });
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
    async affiliates() {
      await approveDue();
      return listAffiliates(ne(schema.affiliates.status, "applied"));
    },
    async applications() {
      return listAffiliates(eq(schema.affiliates.status, "applied"));
    },
    async decide(
      affiliateId: string,
      decision: AffiliateDecision,
      adminId: string,
    ) {
      const rule = transitions[decision];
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
      for (let attempt = 0; ; attempt++) {
        const code =
          rule.to === "approved" && !row.affiliates.code
            ? newCode(row.user?.name ?? "")
            : row.affiliates.code;
        try {
          const [updated] = await db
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
          break;
        } catch (error) {
          const unique =
            typeof error === "object" &&
            error !== null &&
            "cause" in error &&
            typeof error.cause === "object" &&
            error.cause !== null &&
            "code" in error.cause &&
            error.cause.code === "23505";
          if (!unique || attempt >= 4) throw error;
        }
      }
      // An application's outcome is emailed; pausing and reinstating aren't.
      if (decision === "approve" || decision === "reject")
        notify(affiliateId, {
          kind: decision === "approve" ? "approved" : "rejected",
        });
      return adminAffiliate(affiliateId);
    },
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
      const [daily, balances, tags, pages, rate] = await Promise.all([
        growth.daily(days, affiliate.id),
        statsFor([affiliate.id]),
        growth.tags(affiliate.id),
        growth.landingPages(),
        rateFor(affiliate.id),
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
      const [rate, raised, tags] = await Promise.all([
        rateFor(affiliateId),
        flags.list({ affiliateId }),
        growth.tags(affiliateId),
      ]);
      return {
        affiliate,
        rate: rate.rate,
        rateHistory: rate.history,
        flags: raised,
        tags,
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
    flags: (filter: { status?: string; affiliateId?: string }) =>
      flags.list(filter),
    resolveFlag: (flagId: string, action: FlagAction, adminId: string) =>
      flags.resolve(flagId, action, adminId),
  };
}
