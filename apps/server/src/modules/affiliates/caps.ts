import {
  type CapRoom,
  type CapRooms,
  type CommissionCaps,
  capsOrNull,
  monthBounds,
  monthOf,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gte,
  inArray,
  lt,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";

// Commission caps (PRD 138). A group may cap what one referred customer can
// ever earn a member, and what a member can earn in a calendar month (UTC,
// by when the payment was made). The billing listeners cut a commission to
// the room left (commissions.ts); this file works the room out.
//
// What counts against a cap is what is left of each of the affiliate's
// commissions in the caps' currency: after refunds, and 0 for a reversed
// one, so a refund frees room for later payments. Commissions written
// before a cap was set count too; they are never changed by it.

type Reader = Pick<Database, "select">;
type Locker = Pick<Database, "execute">;

// A referred customer: the person who came through the affiliate, whose
// organisations' invoices and own course purchases count together, or an
// organisation with no person on record.
export type Customer = {
  personId: string | null;
  organizationId: string | null;
};

// The caps that bind a commission in this currency, or null: none set, or
// another currency, which is neither capped nor counted.
export function capsFor(caps: CommissionCaps | null, currency: string) {
  return caps?.currency === currency ? capsOrNull(caps) : null;
}

// Two payments for the same affiliate can arrive together. A lock per
// affiliate, held to the end of the webhook's transaction, makes the second
// wait until the first's commission is committed, so it counts it before
// working out the room left. The webhook's transaction is read committed,
// so the totals read after the lock see the first's commission.
//
// Taken only when a cap applies (capsFor), and always last: after the
// invoice's lock (class 19), and after every other listener's locks, as
// the affiliate listeners run last on billing's webhook (app.ts, index.ts).
// Another listener locking a row after it (the experiments listener books
// revenue on the buyer's test assignment) could deadlock with a webhook
// for the same buyer that locks them the other way round.
export async function lockAffiliate(tx: Locker, affiliateId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(138, hashtext(${affiliateId}))`,
  );
}

// The affiliate's commissions that are this customer's.
function ofCustomer(reader: Reader, customer: Customer): SQL {
  const c = schema.affiliateCommissions;
  const referrals = schema.affiliateReferrals;
  const orders = schema.storeOrders;
  const { personId, organizationId } = customer;
  return (
    or(
      organizationId ? eq(c.organizationId, organizationId) : undefined,
      personId
        ? inArray(
            c.organizationId,
            reader
              .select({ id: referrals.organizationId })
              .from(referrals)
              .where(eq(referrals.referredUserId, personId)),
          )
        : undefined,
      personId
        ? inArray(
            c.storeOrderId,
            reader
              .select({ id: orders.id })
              .from(orders)
              .where(eq(orders.userId, personId)),
          )
        : undefined,
    ) ?? sql`false`
  );
}

const total = (where: SQL | undefined) =>
  sql<number>`coalesce(sum(${schema.affiliateCommissions.amount}) filter (where ${where}), 0)`.mapWith(
    Number,
  );

// What the commissions add up to in a calendar month (YYYY-MM).
function monthTotal(month: string) {
  const { earnedAt } = schema.affiliateCommissions;
  const { start, end } = monthBounds(month);
  return total(and(gte(earnedAt, start), lt(earnedAt, end)));
}

// The affiliate's commissions in the caps' currency: the ones that count.
const counted = (affiliateId: string, currency: string) =>
  and(
    eq(schema.affiliateCommissions.affiliateId, affiliateId),
    eq(schema.affiliateCommissions.currency, currency),
  );

// The room under each cap on a commission about to be written, under the
// caps that bind it (capsFor). Call it after lockAffiliate, in the same
// transaction.
export async function capRooms(
  reader: Reader,
  input: {
    affiliateId: string;
    caps: CommissionCaps;
    paidAt: Date;
    customer: Customer;
  },
): Promise<CapRoom[]> {
  const { caps } = input;
  const [row] = await reader
    .select({
      month: monthTotal(monthOf(input.paidAt)),
      customer: total(ofCustomer(reader, input.customer)),
    })
    .from(schema.affiliateCommissions)
    .where(counted(input.affiliateId, caps.currency));
  const rooms: CapRoom[] = [];
  if (caps.perCustomer !== null)
    rooms.push({
      kind: "customer",
      limit: caps.perCustomer,
      used: row?.customer ?? 0,
    });
  if (caps.perMonth !== null)
    rooms.push({ kind: "month", limit: caps.perMonth, used: row?.month ?? 0 });
  return rooms;
}

// How many referred customers the admin's affiliate page lists, tightest
// first.
const customerRows = 50;

// The room under an affiliate's caps now, for the admin: this month's, and
// each referred customer's who has earned them anything.
export async function roomFor(
  db: Database,
  affiliateId: string,
  caps: CommissionCaps | null,
  now: Date,
): Promise<CapRooms | null> {
  if (!caps) return null;
  const c = schema.affiliateCommissions;
  const referrals = schema.affiliateReferrals;
  const orders = schema.storeOrders;
  const month = monthOf(now);
  const mine = counted(affiliateId, caps.currency);
  const room = (limit: number, earned: number) => ({
    limit,
    earned,
    left: Math.max(0, limit - earned),
  });
  let perMonth: CapRooms["perMonth"] = null;
  if (caps.perMonth !== null) {
    const [row] = await db
      .select({ earned: monthTotal(month) })
      .from(c)
      .where(mine);
    perMonth = room(caps.perMonth, row?.earned ?? 0);
  }
  const customers: CapRooms["customers"] = [];
  if (caps.perCustomer !== null) {
    const person = sql<
      string | null
    >`coalesce(${referrals.referredUserId}, ${orders.userId})`;
    const organization = sql<
      string | null
    >`case when coalesce(${referrals.referredUserId}, ${orders.userId}) is null then ${c.organizationId} end`;
    const rows = await db
      .select({
        person,
        organization,
        earned: sql<number>`coalesce(sum(${c.amount}), 0)`.mapWith(Number),
      })
      .from(c)
      .leftJoin(referrals, eq(referrals.organizationId, c.organizationId))
      .leftJoin(orders, eq(orders.id, c.storeOrderId))
      .where(mine)
      .groupBy(person, organization);
    const found = rows.filter((row) => row.person || row.organization);
    const people = found.flatMap((row) => (row.person ? [row.person] : []));
    const organizations = found.flatMap((row) =>
      !row.person && row.organization ? [row.organization] : [],
    );
    const [users, orgs] = await Promise.all([
      people.length
        ? db
            .select({
              id: schema.user.id,
              name: schema.user.name,
              email: schema.user.email,
            })
            .from(schema.user)
            .where(inArray(schema.user.id, people))
        : [],
      organizations.length
        ? db
            .select({
              id: schema.organization.id,
              name: schema.organization.name,
            })
            .from(schema.organization)
            .where(inArray(schema.organization.id, organizations))
        : [],
    ]);
    const names = new Map<string, string>([
      ...users.map((u) => [u.id, u.name || u.email] as [string, string]),
      ...orgs.map((o) => [o.id, o.name] as [string, string]),
    ]);
    for (const row of found) {
      const id = (row.person ?? row.organization) as string;
      customers.push({
        customer: { id, name: names.get(id) ?? "Deleted account" },
        ...room(caps.perCustomer, row.earned),
      });
    }
    customers.sort(
      (a, b) =>
        a.left - b.left || a.customer.name.localeCompare(b.customer.name),
    );
  }
  return {
    currency: caps.currency,
    month,
    perMonth,
    customers: customers.slice(0, customerRows),
  };
}
