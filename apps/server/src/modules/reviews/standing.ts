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
 *   looking at their own course. An enrolment a store order made (a course
 *   sold alone, or in a bundle) counts while its order's line still opens
 *   the course, as courseGrants reads it: a full refund ends it.
 * - The community: they aren't banned from it. How long they'd been in it
 *   was checked when they wrote the review.
 *
 * Every review also needs an account that isn't banned from the site.
 *
 * `stillVerified` is the same rule in SQL, for a row of `reviews`: lists,
 * the average and the structured data count only reviews it passes. The
 * tables inside it go by their own names (aliases), so it can sit in a
 * query that already reads `user`, `store_orders` or `course_enrolments`.
 */
import {
  alias,
  type Database,
  eq,
  type PgTable,
  type SQL,
  type SQLWrapper,
  schema,
  sql,
} from "@repo/db";
import type { Community } from "../community/service.js";
import { owningStatuses } from "../store/owned.js";

const {
  communityBans,
  communityVisits,
  courseEnrolments,
  reviews,
  storeOrderItems,
  storeOrders,
  user,
} = schema;

const owning = sql.join(
  owningStatuses.map((status) => sql`${status}`),
  sql`, `,
);

/** A table by a name of its own: its columns, and what goes after `from`. */
function named<T extends PgTable>(table: T, name: string) {
  return [
    alias(table, name),
    sql`${table} as ${sql.identifier(name)}`,
  ] as const;
}
const [heldOrder, heldOrders] = named(storeOrders, "review_held_order");
const [heldLine, heldLines] = named(storeOrderItems, "review_held_line");
const [guestOrder, guestOrders] = named(storeOrders, "review_guest_order");
const [guestLine, guestLines] = named(storeOrderItems, "review_guest_line");
const [guestHolder, guestHolders] = named(user, "review_guest_holder");
const [courseOrder, courseOrders] = named(storeOrders, "review_course_order");
const [courseLine, courseLines] = named(storeOrderItems, "review_course_line");
const [enrolment, enrolments] = named(courseEnrolments, "review_enrolment");
const [reviewer, reviewers] = named(user, "review_reviewer");

/** An order line that still holds what it sold. */
function stands(
  order: {
    status: SQLWrapper;
    cancelledAt: SQLWrapper;
    suspendedAt: SQLWrapper;
  },
  line: { revokedAt: SQLWrapper },
) {
  return sql`${line.revokedAt} is null
    and ${order.status} in (${owning})
    and ${order.cancelledAt} is null
    and ${order.suspendedAt} is null`;
}

/**
 * An order line that still holds `product` for `userId`: on their account,
 * or checked out signed out with the address their account has verified.
 *
 * Two lookups, each led by an index: their account's orders
 * (store_orders_user_idx), then the guest orders at their confirmed
 * address (store_orders_email_idx), each to its lines by order. One
 * lookup with an OR between the two made Postgres read every line of the
 * product for each review.
 */
export function holdsProduct(userId: SQL, product: SQL): SQL<boolean> {
  return sql<boolean>`(exists (
    select 1 from ${heldOrders}
    inner join ${heldLines} on ${heldLine.orderId} = ${heldOrder.id}
    where ${heldOrder.userId} = ${userId}
      and ${heldLine.productId} = ${product}
      and ${stands(heldOrder, heldLine)}
  ) or exists (
    select 1 from ${guestHolders}
    inner join ${guestOrders}
      on lower(${guestOrder.email}) = lower(${guestHolder.email})
      and ${guestOrder.userId} is null
    inner join ${guestLines} on ${guestLine.orderId} = ${guestOrder.id}
    where ${guestHolder.id} = ${userId}
      and ${guestHolder.emailVerified}
      and ${guestLine.productId} = ${product}
      and ${stands(guestOrder, guestLine)}
  ))`;
}

/**
 * A store order's line that still opens `course` for `userId`: the check
 * courseGrants makes (on their account, paid or partly refunded, not
 * cancelled or paused, the line not taken back).
 */
function holdsCourseLine(userId: SQL, course: SQL): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${courseOrders}
    inner join ${courseLines} on ${courseLine.orderId} = ${courseOrder.id}
    where ${courseOrder.userId} = ${userId}
      and ${courseLine.courseId} = ${course}
      and ${stands(courseOrder, courseLine)}
  )`;
}

/**
 * An enrolment that makes its learner a student who can review the course:
 * not staff, and one a store order made (`purchase`, `bundle`) only while
 * its order's line still opens the course. Give it `course_enrolments`, or
 * an alias of it.
 */
export function studentEnrolment(row: {
  source: SQLWrapper;
  userId: SQLWrapper;
  courseId: SQLWrapper;
}): SQL<boolean> {
  return sql<boolean>`(${row.source} <> 'staff'
    and (${row.source} not in ('purchase', 'bundle')
      or ${holdsCourseLine(sql`${row.userId}`, sql`${row.courseId}`)}))`;
}

/** They finished `course` at least once, as a student (`studentEnrolment`). */
export function finishedCourse(userId: SQL, course: SQL): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${enrolments}
    where ${enrolment.courseId} = ${course}
      and ${enrolment.userId} = ${userId}
      and ${enrolment.firstCompletedAt} is not null
      and ${studentEnrolment(enrolment)}
  )`;
}

/** A row of `reviews` whose reviewer is still who the review says. */
export const stillVerified: SQL<boolean> = sql<boolean>`(
  not exists (
    select 1 from ${reviewers}
    where ${reviewer.id} = ${reviews.userId}
      and coalesce(${reviewer.banned}, false)
  )
  and (
    (${reviews.kind} = 'product' and ${holdsProduct(sql`${reviews.userId}`, sql`${reviews.productId}`)})
    or (${reviews.kind} = 'course' and ${finishedCourse(sql`${reviews.userId}`, sql`${reviews.courseId}`)})
    or (${reviews.kind} = 'community' and not exists (
      select 1 from ${communityBans} where ${communityBans.userId} = ${reviews.userId}
    ))
  )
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

/** Whether this person finished the course, and still counts as its student. */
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
