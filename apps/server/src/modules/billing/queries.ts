import {
  entitlementsFor,
  isEntitled,
  isOpen,
  resolvePlan,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  or,
  schema,
  sql,
} from "@repo/db";
import type { BillingTransaction } from "./hooks.js";

export type SubscriptionRow = typeof schema.subscriptions.$inferSelect;

// The organisation's subscriptions, newest first, with the one that decides
// its plan: the live one, or else the latest so the page can say what ended.
export async function organizationSubscriptions(
  db: Database | BillingTransaction,
  organizationId: string,
) {
  const rows = await db
    .select()
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.organizationId, organizationId))
    .orderBy(desc(schema.subscriptions.createdAt));
  const current = rows.find((row) => isEntitled(row.status)) ?? rows[0] ?? null;
  return { rows, current, open: rows.find((row) => isOpen(row.status)) };
}

/** The plan rules for an organisation, for gating features in other modules. */
export async function organizationEntitlements(
  db: Database,
  organizationId: string,
) {
  const { current } = await organizationSubscriptions(db, organizationId);
  return entitlementsFor(resolvePlan(current));
}

/**
 * Whether a checkout's buyer has had a trial's chance already: the
 * organisation has had a subscription, or another organisation the buyer
 * owns or administers has. So a new workspace doesn't bring a new trial.
 * A deleted workspace takes its subscriptions with it.
 */
export async function hadSubscription(
  db: Database,
  organizationId: string,
  userId: string,
) {
  const managed = db
    .select({ id: schema.member.organizationId })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.userId, userId),
        sql`string_to_array(${schema.member.role}, ',') && array['owner', 'admin']`,
      ),
    );
  const [row] = await db
    .select({ id: schema.subscriptions.id })
    .from(schema.subscriptions)
    .where(
      or(
        eq(schema.subscriptions.organizationId, organizationId),
        inArray(schema.subscriptions.organizationId, managed),
      ),
    )
    .limit(1);
  return row !== undefined;
}
