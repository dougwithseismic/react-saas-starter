/*
 * What verifies a review (PRD 129), read from what the store, the courses
 * and the community already recorded. Never from the request.
 *
 * - A product: a paid order of theirs still holds it. The same rule as
 *   "Bought a product" locks (store/owned.ts): the order is paid or partly
 *   refunded, not cancelled, not a payment plan paused for a missed
 *   payment, and the line wasn't taken back. A full refund ends it.
 * - A course: they finished every lesson at least once
 *   (course_enrolments.first_completed_at, which stays), and aren't staff
 *   looking at their own course.
 * - The community: they aren't banned from it. How long they'd been in it
 *   was checked when they wrote the review.
 *
 * `stillVerified` is the same rule in SQL, for a row of `reviews`: lists,
 * the average and the structured data count only reviews it passes.
 */
import { type Database, eq, type SQL, schema, sql } from "@repo/db";
import type { Community } from "../community/service.js";
import { owningStatuses } from "../store/owned.js";

const {
  communityBans,
  communityVisits,
  courseEnrolments,
  reviews,
  storeOrderItems: items,
  storeOrders: orders,
  user: users,
} = schema;

const owning = sql.join(
  owningStatuses.map((status) => sql`${status}`),
  sql`, `,
);

/**
 * An order line that still holds `product` for `userId`: on their account,
 * or checked out signed out with the address their account has verified.
 * `since`: paid at or before then.
 */
export function holdsProduct(
  userId: SQL,
  product: SQL,
  paidBy?: Date,
): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${items}
    inner join ${orders} on ${orders.id} = ${items.orderId}
    where ${items.productId} = ${product}
      and ${items.revokedAt} is null
      and ${orders.status} in (${owning})
      and ${orders.cancelledAt} is null
      and ${orders.suspendedAt} is null
      ${paidBy ? sql`and ${orders.paidAt} <= ${paidBy.toISOString()}::timestamptz` : sql``}
      and (
        ${orders.userId} = ${userId}
        or (
          ${orders.userId} is null
          and exists (
            select 1 from ${users}
            where ${users.id} = ${userId}
              and ${users.emailVerified}
              and lower(${users.email}) = lower(${orders.email})
          )
        )
      )
  )`;
}

/** They finished `course` at least once, and not as staff. */
export function finishedCourse(userId: SQL, course: SQL): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${courseEnrolments}
    where ${courseEnrolments.courseId} = ${course}
      and ${courseEnrolments.userId} = ${userId}
      and ${courseEnrolments.firstCompletedAt} is not null
      and ${courseEnrolments.source} <> 'staff'
  )`;
}

/** A row of `reviews` whose reviewer is still who the review says. */
export const stillVerified: SQL<boolean> = sql<boolean>`(
  (${reviews.kind} = 'product' and ${holdsProduct(sql`${reviews.userId}`, sql`${reviews.productId}`)})
  or (${reviews.kind} = 'course' and ${finishedCourse(sql`${reviews.userId}`, sql`${reviews.courseId}`)})
  or (${reviews.kind} = 'community' and not exists (
    select 1 from ${communityBans} where ${communityBans.userId} = ${reviews.userId}
  ))
)`;

/** A row of `reviews` that pages show and the average counts. */
export const shown: SQL<boolean> = sql<boolean>`(${reviews.hiddenAt} is null and ${stillVerified})`;

/** Whether this person holds the product now. */
export async function boughtProduct(
  db: Pick<Database, "execute">,
  userId: string,
  productId: string,
) {
  const result = await db.execute<{ bought: boolean }>(
    sql`select ${holdsProduct(sql`${userId}`, sql`${productId}`)} as bought`,
  );
  return result.rows[0]?.bought === true;
}

/** Whether this person finished the course. */
export async function completedCourse(
  db: Pick<Database, "execute">,
  userId: string,
  courseId: string,
) {
  const result = await db.execute<{ finished: boolean }>(
    sql`select ${finishedCourse(sql`${userId}`, sql`${courseId}`)} as finished`,
  );
  return result.rows[0]?.finished === true;
}

/** Whether the community is open to someone, and when they were first in it. */
export type CommunityStanding = (person: {
  id: string;
  name: string;
  email: string;
  role: string;
}) => Promise<{ open: boolean; since: Date | null }>;

/**
 * A member's standing, from the community's own scope (its spaces' access
 * rules, bans and the approval to join) and their first visit to it.
 */
export function communityStanding(
  db: Pick<Database, "select">,
  community: Pick<Community, "scopeFor">,
): CommunityStanding {
  return async (person) => {
    const [scope, [visit]] = await Promise.all([
      community.scopeFor({
        id: person.id,
        name: person.name,
        email: person.email,
        role: person.role,
      }),
      db
        .select({ firstAt: communityVisits.firstAt })
        .from(communityVisits)
        .where(eq(communityVisits.userId, person.id)),
    ]);
    return {
      // Staff run it; they don't review it.
      open: !scope.banned && !scope.viewer.staff && scope.openIds.length > 0,
      since: visit?.firstAt ?? null,
    };
  };
}
