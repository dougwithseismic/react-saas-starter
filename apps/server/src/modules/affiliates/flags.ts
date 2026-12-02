import { randomUUID } from "node:crypto";
import {
  type AffiliateFlag,
  type FlagAction,
  type FlagKind,
  flagKindSchema,
  flagStatusSchema,
  flagThresholds,
} from "@repo/contracts";
import {
  alias,
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { BillingTransaction } from "../billing/hooks.js";

type Writer = Database | BillingTransaction;

// Mailbox providers anyone can sign up with. Two people sharing one of these
// domains says nothing; sharing a company's domain might.
const publicDomains = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.co.uk",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.co.uk",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "web.de",
  "mail.com",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "fastmail.com",
  "hey.com",
  "qq.com",
  "163.com",
]);

// An address as a mailbox: lowercased, without a +suffix, and for Gmail
// without dots, since those all reach the same person.
export function mailbox(email: string) {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  let name = local.split("+")[0] ?? "";
  const gmail = domain === "gmail.com" || domain === "googlemail.com";
  if (gmail) name = name.replaceAll(".", "");
  return { name, domain: gmail ? "gmail.com" : domain };
}

// Whether a referred person's email points back at the affiliate, and why.
export function emailSignal(affiliateEmail: string, referredEmail: string) {
  const a = mailbox(affiliateEmail);
  const b = mailbox(referredEmail);
  if (!a.domain || !b.domain) return null;
  if (a.name === b.name && a.domain === b.domain)
    return "The customer's email is the affiliate's own mailbox";
  if (a.domain === b.domain && !publicDomains.has(a.domain))
    return `The customer's email shares the affiliate's domain, ${a.domain}`;
  return null;
}

// Addresses many people share: loopback, private ranges, link-local and
// unique-local IPv6, including IPv4 written as IPv6.
export function sharedAddress(ip: string) {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const parts = v4.split(".").map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n))) {
    const [a = 0, b = 0] = parts;
    return (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return (
    ip === "::1" ||
    ip === "::" ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    ip.startsWith("fe80:")
  );
}

const resolver = alias(schema.user, "flag_resolver");
const flagAffiliate = alias(schema.user, "flag_affiliate");

/** What a flag is about: a referred organisation, or a course sale's order. */
type About = { organizationId: string | null; storeOrderId: string | null };

export function createFlags(db: Database, now: () => Date) {
  async function raise(
    writer: Writer,
    flag: About & {
      affiliateId: string;
      kind: FlagKind;
      subject: string;
      reason: string;
    },
  ) {
    await writer
      .insert(schema.affiliateFlags)
      .values({ id: randomUUID(), raisedAt: now(), ...flag })
      .onConflictDoNothing();
  }

  async function list(filter: {
    id?: string;
    status?: string;
    affiliateId?: string;
    limit?: number;
  }): Promise<AffiliateFlag[]> {
    const rows = await db
      .select({
        flag: schema.affiliateFlags,
        affiliateName: flagAffiliate.name,
        organizationName: schema.organization.name,
        orderNumber: schema.storeOrders.number,
        resolverName: resolver.name,
      })
      .from(schema.affiliateFlags)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateFlags.affiliateId),
      )
      .leftJoin(flagAffiliate, eq(flagAffiliate.id, schema.affiliates.userId))
      .leftJoin(
        schema.organization,
        eq(schema.organization.id, schema.affiliateFlags.organizationId),
      )
      .leftJoin(
        schema.storeOrders,
        eq(schema.storeOrders.id, schema.affiliateFlags.storeOrderId),
      )
      .leftJoin(resolver, eq(resolver.id, schema.affiliateFlags.resolvedBy))
      .where(
        and(
          filter.id ? eq(schema.affiliateFlags.id, filter.id) : undefined,
          filter.status
            ? eq(schema.affiliateFlags.status, filter.status)
            : undefined,
          filter.affiliateId
            ? eq(schema.affiliateFlags.affiliateId, filter.affiliateId)
            : undefined,
        ),
      )
      .orderBy(desc(schema.affiliateFlags.raisedAt))
      .limit(filter.limit ?? 200);
    return rows.map(
      ({
        flag,
        affiliateName,
        organizationName,
        orderNumber,
        resolverName,
      }) => ({
        id: flag.id,
        kind: flagKindSchema.parse(flag.kind),
        status: flagStatusSchema.parse(flag.status),
        reason: flag.reason,
        affiliate: {
          id: flag.affiliateId,
          name: affiliateName ?? "Deleted account",
        },
        organizationId: flag.organizationId,
        organizationName,
        order:
          flag.storeOrderId && orderNumber !== null
            ? { id: flag.storeOrderId, number: orderNumber }
            : null,
        raisedAt: flag.raisedAt.toISOString(),
        resolvedAt: flag.resolvedAt?.toISOString() ?? null,
        resolvedBy: flag.resolvedBy
          ? { id: flag.resolvedBy, name: resolverName ?? "" }
          : null,
      }),
    );
  }

  // Looks at a new referral, or a course sale, for signs the affiliate
  // referred themselves: the same mailbox or a shared company domain, or the
  // referred person signed in from an address the affiliate has signed in
  // from.
  async function check(
    affiliateId: string,
    about: About,
    referredUserId: string,
  ) {
    const subject = about.organizationId ?? about.storeOrderId;
    if (!subject) return;
    const [people] = await db
      .select({
        affiliateUserId: schema.affiliates.userId,
        affiliateEmail: flagAffiliate.email,
      })
      .from(schema.affiliates)
      .leftJoin(flagAffiliate, eq(flagAffiliate.id, schema.affiliates.userId))
      .where(eq(schema.affiliates.id, affiliateId))
      .limit(1);
    const [referred] = await db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, referredUserId))
      .limit(1);
    if (!people?.affiliateUserId || !referred) return;
    const emailReason = people.affiliateEmail
      ? emailSignal(people.affiliateEmail, referred.email)
      : null;
    if (emailReason)
      await raise(db, {
        affiliateId,
        kind: "email_match",
        subject,
        ...about,
        reason: emailReason,
      });
    // Loopback and private addresses are shared by everyone on a machine,
    // a network or behind an untrusted proxy, so they say nothing.
    const ips = async (userId: string) =>
      new Set(
        (
          await db
            .selectDistinct({ ip: schema.session.ipAddress })
            .from(schema.session)
            .where(eq(schema.session.userId, userId))
        )
          .map((row) => row.ip?.trim().toLowerCase() ?? "")
          .filter((ip) => ip && !sharedAddress(ip)),
      );
    const [theirs, own] = await Promise.all([
      ips(referredUserId),
      ips(people.affiliateUserId),
    ]);
    const shared = [...theirs].some((ip) => own.has(ip));
    if (shared)
      await raise(db, {
        affiliateId,
        kind: "same_ip",
        subject,
        ...about,
        reason:
          "The customer signed in from an IP address the affiliate has signed in from",
      });
  }

  return {
    list,
    checkReferral: (
      affiliateId: string,
      organizationId: string,
      referredUserId: string,
    ) =>
      check(
        affiliateId,
        { organizationId, storeOrderId: null },
        referredUserId,
      ),
    // A course sold alone (PRD 99, part C1), on the order the buyer paid.
    checkSale: (affiliateId: string, storeOrderId: string, buyerId: string) =>
      check(affiliateId, { organizationId: null, storeOrderId }, buyerId),
    // After a refund or chargeback: flags the affiliate when an unusual share
    // of their commissions were refunded or disputed. Runs in the webhook's
    // transaction.
    async checkRefundRate(tx: BillingTransaction, affiliateId: string) {
      const [totals] = await tx
        .select({
          all: count(),
          refunded:
            sql<number>`count(*) filter (where ${schema.affiliateCommissions.refunded} + ${schema.affiliateCommissions.disputed} > 0)`.mapWith(
              Number,
            ),
        })
        .from(schema.affiliateCommissions)
        .where(eq(schema.affiliateCommissions.affiliateId, affiliateId));
      if (!totals || totals.all < flagThresholds.minimumCommissions) return;
      const share = totals.refunded / totals.all;
      if (share < flagThresholds.refundShare) return;
      await raise(tx, {
        affiliateId,
        kind: "refund_rate",
        subject: "affiliate",
        organizationId: null,
        storeOrderId: null,
        reason: `${totals.refunded} of ${totals.all} commissions (${Math.round(share * 100)}%) were refunded or disputed`,
      });
    },
    // An admin's verdict. Dismiss closes the flag. Reverse voids what it's
    // about. A referral's unpaid commissions are reversed and its later
    // invoices earn nothing. Either way, the referred person's unpaid course
    // sales (PRD 99, part C1) with the affiliate are reversed too, and their
    // later ones earn nothing: courseSaleHooks reads the voided referral or
    // the reversed flag. Paid commissions stay paid, as with refunds.
    async resolve(flagId: string, action: FlagAction, adminId: string) {
      const at = now();
      await db.transaction(async (tx) => {
        const [flag] = await tx
          .select()
          .from(schema.affiliateFlags)
          .where(eq(schema.affiliateFlags.id, flagId))
          .for("update")
          .limit(1);
        if (!flag)
          throw new HTTPException(404, { message: "That flag doesn't exist" });
        if (flag.status !== "open")
          throw new HTTPException(409, {
            message: "That flag has already been resolved; reload",
          });
        const resolved = { resolvedAt: at, resolvedBy: adminId };
        if (action === "dismiss") {
          await tx
            .update(schema.affiliateFlags)
            .set({ status: "dismissed", ...resolved })
            .where(eq(schema.affiliateFlags.id, flagId));
          return;
        }
        const { organizationId, storeOrderId } = flag;
        if (!organizationId && !storeOrderId)
          throw new HTTPException(409, {
            message:
              "This flag is about the affiliate, not one referral. Dismiss it, or pause the affiliate.",
          });
        const commissions = schema.affiliateCommissions;
        const orders = schema.storeOrders;
        const reverse = { status: "reversed", amount: 0, reversedAt: at };
        const unpaid = and(
          eq(commissions.affiliateId, flag.affiliateId),
          inArray(commissions.status, ["pending", "approved"]),
          isNull(commissions.payoutId),
        );
        let buyerId: string | null = null;
        if (organizationId) {
          // The referral first, then its commissions: the order billing's
          // listener locks them in, so the two can't deadlock.
          await tx
            .update(schema.affiliateReferrals)
            .set({ voidedAt: at })
            .where(
              and(
                eq(schema.affiliateReferrals.organizationId, organizationId),
                eq(schema.affiliateReferrals.affiliateId, flag.affiliateId),
                isNull(schema.affiliateReferrals.voidedAt),
              ),
            );
          await tx
            .update(commissions)
            .set(reverse)
            .where(and(eq(commissions.organizationId, organizationId), unpaid));
          const [referral] = await tx
            .select({ userId: schema.affiliateReferrals.referredUserId })
            .from(schema.affiliateReferrals)
            .where(
              and(
                eq(schema.affiliateReferrals.organizationId, organizationId),
                eq(schema.affiliateReferrals.affiliateId, flag.affiliateId),
              ),
            )
            .limit(1);
          buyerId = referral?.userId ?? null;
        } else if (storeOrderId) {
          const [order] = await tx
            .select({ userId: orders.userId })
            .from(orders)
            .where(eq(orders.id, storeOrderId))
            .limit(1);
          buyerId = order?.userId ?? null;
        }
        // The person's course sales, or this sale alone if they've gone.
        const theirs = (
          column:
            | typeof commissions.storeOrderId
            | typeof schema.affiliateFlags.storeOrderId,
        ) =>
          buyerId
            ? inArray(
                column,
                tx
                  .select({ id: orders.id })
                  .from(orders)
                  .where(eq(orders.userId, buyerId)),
              )
            : storeOrderId
              ? eq(column, storeOrderId)
              : undefined;
        const sales = theirs(commissions.storeOrderId);
        if (sales)
          await tx.update(commissions).set(reverse).where(and(sales, unpaid));
        // Every open flag on the same referral, or the same person's course
        // sales, is settled by this.
        await tx
          .update(schema.affiliateFlags)
          .set({ status: "reversed", ...resolved })
          .where(
            and(
              eq(schema.affiliateFlags.affiliateId, flag.affiliateId),
              eq(schema.affiliateFlags.status, "open"),
              or(
                eq(schema.affiliateFlags.id, flagId),
                organizationId
                  ? eq(schema.affiliateFlags.organizationId, organizationId)
                  : undefined,
                theirs(schema.affiliateFlags.storeOrderId),
              ),
            ),
          );
      });
      const [result] = await list({ id: flagId });
      if (!result) throw new Error("The resolved flag is missing");
      return result;
    },
  };
}
export type Flags = ReturnType<typeof createFlags>;
