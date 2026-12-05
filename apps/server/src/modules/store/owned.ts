/*
 * What a person owns from the store (PRD 94, part C), for "Bought a
 * product" locks and "Unlock this page": the products on a paid order of
 * theirs, a bundle's items included, that weren't refunded in full,
 * cancelled or taken back (an admin's refund of the line). Read the same
 * way courses read their store grants (courseGrants), so a purchase opens
 * a lock and a course alike, and closes both on a full refund.
 *
 * An order counts when it's on their account, or when it was checked out
 * signed out with an address their account has verified: buying a guide
 * as a guest and signing up later with the same address opens it.
 */
import {
  and,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";

const { storeOrders: orders, storeOrderItems: items } = schema;

/** The order statuses that keep what they bought. */
export const owningStatuses = ["paid", "partially_refunded"] as const;

export async function ownedProducts(
  db: Pick<Database, "selectDistinct">,
  person: { id: string; email: string; emailVerified: boolean },
): Promise<string[]> {
  const theirs = person.emailVerified
    ? or(
        eq(orders.userId, person.id),
        and(
          isNull(orders.userId),
          // store_orders_email_idx
          sql`lower(${orders.email}) = ${person.email.toLowerCase()}`,
        ),
      )
    : eq(orders.userId, person.id);
  const rows = await db
    .selectDistinct({ productId: items.productId })
    .from(items)
    .innerJoin(orders, eq(orders.id, items.orderId))
    .where(
      and(
        theirs,
        isNotNull(items.productId),
        isNull(items.revokedAt),
        inArray(orders.status, [...owningStatuses]),
        isNull(orders.cancelledAt),
        // A payment plan paused for a missed payment (PRD 126).
        isNull(orders.suspendedAt),
      ),
    );
  return rows.flatMap((row) => (row.productId ? [row.productId] : []));
}
