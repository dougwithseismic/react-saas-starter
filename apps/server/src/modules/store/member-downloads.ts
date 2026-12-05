/*
 * A buyer's downloads across all their orders, for members' home (PRD 101):
 * each digital line of an order whose downloads are open, with a fresh
 * signed link. A read only, through the orders' own helpers, so the files
 * and the rules (paid or partly refunded, not cancelled) are the ones
 * Account → Orders and the download link itself go by.
 */
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  schema,
} from "@repo/db";
import { downloadableItems, downloadLinks } from "./orders.js";

const { storeOrders: orders, storeOrderItems: orderItems } = schema;

/** The most lines read: a member with more opens them from each order. */
const limit = 50;

export async function memberDownloads(
  db: Database,
  {
    userId,
    origin,
    secret,
    now = new Date(),
  }: { userId: string; origin: string; secret: string; now?: Date },
) {
  const rows = await db
    .select({ item: orderItems, number: orders.number })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orders.userId, userId),
        inArray(orders.status, ["paid", "partially_refunded"]),
        isNull(orders.cancelledAt),
        // A payment plan paused for a missed payment (PRD 126).
        isNull(orders.suspendedAt),
        eq(orderItems.kind, "digital"),
      ),
    )
    .orderBy(desc(orders.createdAt), asc(orderItems.position))
    .limit(limit);
  const number = new Map(rows.map((row) => [row.item.id, row.number]));
  const files = await downloadableItems(
    db,
    rows.map((row) => row.item),
  );
  return files.flatMap(({ item }) =>
    downloadLinks(origin, secret, item.orderId, [{ item }], now).map(
      (link) => ({
        title: link.title,
        url: link.url,
        expiresAt: link.expiresAt.toISOString(),
        orderNumber: number.get(item.id) ?? null,
      }),
    ),
  );
}
