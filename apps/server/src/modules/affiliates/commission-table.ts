import {
  type AdminCommission,
  type AdminCommissionList,
  type Commission,
  type CommissionQuery,
  type CommissionSort,
  commissionStatusSchema,
  decimalAmount,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  type Database,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  lt,
  or,
  type SQL,
  type SQLWrapper,
  schema,
  sql,
  sum,
} from "@repo/db";
import { csvCell } from "../../lib/csv.js";
import { sampleRow } from "../../lib/demo-privacy.js";

/** A list's query; `sampleOnly` limits a read-only account's search to sample rows. */
export type CommissionFilter = CommissionQuery & { sampleOnly?: boolean };

type CommissionRow = typeof schema.affiliateCommissions.$inferSelect;
export type CommissionResult = {
  commission: CommissionRow;
  payerId: string | null;
  payerName: string | null;
  affiliateName: string | null;
};

const iso = (value: Date | null) => value?.toISOString() ?? null;
const deletedName = "Deleted account";

/** A commission as affiliates and admins see it. */
export function commissionDto(row: CommissionResult): Commission {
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
    cap:
      c.cap && c.uncapped !== null && c.capLimit !== null
        ? { kind: c.cap, limit: c.capLimit, uncapped: c.uncapped }
        : null,
  };
}

/**
 * The invoice in Stripe's dashboard, test or live by the key's mode; for a
 * course sale (PRD 99, part C1), its payment.
 */
export function stripeInvoiceUrl(
  secretKey: string | undefined,
  invoiceId: string,
) {
  const kind = /^in_[A-Za-z0-9]+$/.test(invoiceId)
    ? "invoices"
    : /^pi_[A-Za-z0-9]+$/.test(invoiceId)
      ? "payments"
      : null;
  if (!secretKey || !kind) return null;
  const test = /^(sk|rk)_test_/.test(secretKey);
  return `https://dashboard.stripe.com/${test ? "test/" : ""}${kind}/${invoiceId}`;
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");
const startOfDay = (day: string) => new Date(`${day}T00:00:00.000Z`);
const nextDay = (day: string) =>
  new Date(startOfDay(day).getTime() + 24 * 60 * 60 * 1000);

// Which way each column sorts when it's first picked.
export const defaultDirection: Record<CommissionSort, "asc" | "desc"> = {
  earned: "desc",
  amount: "desc",
  affiliate: "asc",
  status: "asc",
  approves: "asc",
  paid: "desc",
};
const defaultPageSize = 50;
// The export's ceiling: a program this size wants a database, not a CSV.
const exportLimit = 50_000;

const c = schema.affiliateCommissions;
const affiliateUser = alias(schema.user, "affiliate_user");
const statusOrder = sql`case ${c.status} when 'pending' then 0 when 'approved' then 1 when 'paid' then 2 else 3 end`;
const sortColumns: Record<CommissionSort, SQLWrapper> = {
  earned: c.earnedAt,
  amount: c.amount,
  affiliate: sql`lower(${affiliateUser.name})`,
  status: statusOrder,
  approves: c.approvesAt,
  paid: c.paidAt,
};

/**
 * The admin commissions table (PRD 86): filters, sorting, pages and totals
 * over every commission, and the same set as CSV. Reads only: commissions
 * are written by billing's invoice listeners and marked paid by payouts.
 */
export function createCommissionTable(
  db: Database,
  options: {
    stripeSecretKey?: string;
    // Approves commissions whose refund window has ended, so the table
    // never shows one as pending past its date.
    approveDue: () => Promise<unknown>;
  },
) {
  // Totals leave the status out, so each status's figure shows beside the
  // others and picking one doesn't zero the rest.
  function filters(query: CommissionFilter, byStatus = true): SQL | undefined {
    const like = query.q ? `%${escapeLike(query.q)}%` : null;
    return and(
      byStatus && query.status?.length
        ? inArray(c.status, query.status)
        : undefined,
      query.affiliateId ? eq(c.affiliateId, query.affiliateId) : undefined,
      query.groupId ? eq(schema.affiliates.groupId, query.groupId) : undefined,
      query.tag ? eq(c.tag, query.tag) : undefined,
      query.from ? gte(c.earnedAt, startOfDay(query.from)) : undefined,
      query.to ? lt(c.earnedAt, nextDay(query.to)) : undefined,
      query.sampleOnly ? sampleRow(c.affiliateId) : undefined,
      like
        ? or(
            ilike(affiliateUser.name, like),
            ilike(affiliateUser.email, like),
            ilike(schema.affiliates.code, like),
            ilike(schema.organization.name, like),
            ilike(c.invoiceId, like),
            eq(c.id, query.q ?? ""),
          )
        : undefined,
    );
  }

  function rows(query: CommissionFilter) {
    const sort = query.sort ?? "earned";
    const dir = query.dir ?? defaultDirection[sort];
    return db
      .select({
        commission: c,
        payerId: schema.user.id,
        payerName: schema.user.name,
        affiliateName: affiliateUser.name,
        affiliateEmail: affiliateUser.email,
        affiliateCode: schema.affiliates.code,
        groupId: schema.affiliateGroups.id,
        groupSlug: schema.affiliateGroups.slug,
        groupName: schema.affiliateGroups.name,
        organizationName: schema.organization.name,
        orderNumber: schema.storeOrders.number,
        payoutMonth: schema.affiliatePayouts.month,
        payoutMethod: schema.affiliatePayouts.method,
        payoutReference: schema.affiliatePayouts.reference,
      })
      .from(c)
      .innerJoin(schema.affiliates, eq(schema.affiliates.id, c.affiliateId))
      .leftJoin(affiliateUser, eq(affiliateUser.id, schema.affiliates.userId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, c.organizationId),
      )
      .leftJoin(schema.storeOrders, eq(schema.storeOrders.id, c.storeOrderId))
      .leftJoin(
        schema.affiliateGroups,
        eq(schema.affiliateGroups.id, schema.affiliates.groupId),
      )
      .leftJoin(
        schema.affiliatePayouts,
        eq(schema.affiliatePayouts.id, c.payoutId),
      )
      .leftJoin(
        schema.user,
        eq(schema.user.id, schema.affiliatePayouts.recordedBy),
      )
      .where(filters(query))
      .orderBy(
        sql`${sortColumns[sort]} ${sql.raw(dir)} nulls last`,
        sql`${c.earnedAt} desc`,
        sql`${c.id} desc`,
      );
  }

  type Row = Awaited<ReturnType<typeof rows>>[number];
  const toAdmin = (row: Row): AdminCommission => ({
    ...commissionDto(row),
    affiliate: {
      id: row.commission.affiliateId,
      name: row.affiliateName ?? deletedName,
      email: row.affiliateEmail,
      code: row.affiliateCode,
      group:
        row.groupId && row.groupSlug && row.groupName
          ? { id: row.groupId, slug: row.groupSlug, name: row.groupName }
          : null,
    },
    organization:
      row.commission.organizationId && row.organizationName !== null
        ? { id: row.commission.organizationId, name: row.organizationName }
        : null,
    order:
      row.commission.storeOrderId && row.orderNumber !== null
        ? { id: row.commission.storeOrderId, number: row.orderNumber }
        : null,
    payout:
      row.commission.payoutId && row.payoutMonth && row.payoutMethod
        ? {
            id: row.commission.payoutId,
            month: row.payoutMonth,
            method: row.payoutMethod,
            reference: row.payoutReference,
          }
        : null,
    invoiceUrl: stripeInvoiceUrl(
      options.stripeSecretKey,
      row.commission.invoiceId,
    ),
  });

  return {
    async list(query: CommissionFilter): Promise<AdminCommissionList> {
      await options.approveDue();
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? defaultPageSize;
      const [found, totals, tags] = await Promise.all([
        rows(query)
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        // The same joins as the rows, each to one row, so the filter matches
        // the same commissions and none is counted twice.
        db
          .select({
            currency: c.currency,
            status: c.status,
            count: count(),
            amount: sum(c.amount).mapWith(Number),
          })
          .from(c)
          .innerJoin(schema.affiliates, eq(schema.affiliates.id, c.affiliateId))
          .leftJoin(
            affiliateUser,
            eq(affiliateUser.id, schema.affiliates.userId),
          )
          .leftJoin(
            schema.organization,
            eq(schema.organization.id, c.organizationId),
          )
          .where(filters(query, false))
          .groupBy(c.currency, c.status)
          .orderBy(c.currency, statusOrder),
        db
          .selectDistinct({ tag: c.tag })
          .from(c)
          .where(isNotNull(c.tag))
          .orderBy(c.tag)
          .limit(200),
      ]);
      return {
        commissions: found.map(toAdmin),
        total: totals
          .filter(
            (line) =>
              !query.status?.length ||
              query.status.some((status) => status === line.status),
          )
          .reduce((all, line) => all + line.count, 0),
        page,
        pageSize,
        totals: totals.map((line) => ({
          currency: line.currency,
          status: commissionStatusSchema.parse(line.status),
          count: line.count,
          amount: line.amount ?? 0,
        })),
        tags: tags.flatMap((row) => (row.tag ? [row.tag] : [])),
      };
    },

    /** Every commission the filter matches, in the table's order, as CSV. */
    async csv(query: CommissionQuery) {
      await options.approveDue();
      const found = (await rows(query).limit(exportLimit)).map(toAdmin);
      const header = [
        "commission_id",
        "earned_at",
        "status",
        "affiliate_id",
        "affiliate_name",
        "affiliate_email",
        "affiliate_code",
        "group",
        "organization_id",
        "organization",
        "invoice_id",
        "currency",
        "amount_paid",
        "tax",
        "base",
        "rate_percent",
        "earned",
        "refunded",
        "commission",
        "campaign",
        "approves_at",
        "approved_at",
        "reversed_at",
        "paid_at",
        "payout_id",
        "payout_month",
        "payout_reference",
        // Which cap cut it (PRD 138), that cap's limit then, and what it
        // would have earned without it.
        "cap",
        "cap_limit",
        "uncapped",
      ];
      const lines = [header.join(",")];
      for (const row of found) {
        const money = (amount: number) => decimalAmount(amount, row.currency);
        lines.push(
          [
            row.id,
            row.earnedAt,
            row.status,
            row.affiliate.id,
            row.affiliate.name,
            row.affiliate.email,
            row.affiliate.code,
            row.affiliate.group?.name ?? null,
            row.organizationId,
            row.organization?.name ?? null,
            row.invoiceId,
            row.currency.toUpperCase(),
            money(row.amountPaid),
            money(row.tax),
            money(row.base),
            row.rateBasisPoints / 100,
            money(row.earned),
            money(row.refunded),
            money(row.amount),
            row.tag,
            row.approvesAt,
            row.approvedAt,
            row.reversedAt,
            row.paidAt,
            row.payout?.id ?? null,
            row.payout?.month ?? null,
            row.payout?.reference ?? null,
            row.cap?.kind ?? null,
            row.cap ? money(row.cap.limit) : null,
            row.cap ? money(row.cap.uncapped) : null,
          ]
            .map(csvCell)
            .join(","),
        );
      }
      return `${lines.join("\r\n")}\r\n`;
    },
  };
}
