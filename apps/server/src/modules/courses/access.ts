/*
 * Course access grants, learner clocks, background viewer builder, and
 * store order grant webhook listener (PRD 93, part D1; PRD 99, parts A & C1).
 */
import {
  type AccessViewer,
  type CourseClock,
  coursePath,
  grantingSources,
  type Learner,
  verifiedSources,
} from "@repo/contracts";
import { type Database, eq, inArray, sql } from "@repo/db";
import type { EventStore } from "../analytics/store.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import { levelOfUser } from "../community/points.js";
import { plansOf } from "../paywalls/access.js";
import { ownedProducts } from "../store/owned.js";
import {
  courseCohorts,
  courseEnrolments,
  courses,
  doneLessons,
  iso,
  storeOrderItems,
  storeOrders,
  subscribers,
  users,
} from "./shared.js";

/**
 * The courses a person's own grants open: an enrolment that grants
 * (email, an admin's), a store order of theirs that includes the course (a
 * bundle's, PRD 93 part D1, or the course sold alone, PRD 99 part C1)
 * while it's paid and not taken back, or a confirmed email for a course
 * that opens with one. Shared with the course emails.
 */
export async function courseGrants(
  db: Pick<Database, "select">,
  user: Learner,
) {
  // An address the account hasn't verified proves nothing: anyone can
  // sign up with a subscriber's. Its email grants wait until it is.
  const sources = user.emailVerified
    ? grantingSources
    : grantingSources.filter((source) => !verifiedSources.includes(source));
  const enrolled = sql`(exists (select 1 from ${courseEnrolments} where ${courseEnrolments.courseId} = ${courses.id} and ${courseEnrolments.userId} = ${user.id} and ${inArray(courseEnrolments.source, [...sources])})
    or exists (select 1 from ${storeOrderItems} join ${storeOrders} on ${storeOrders.id} = ${storeOrderItems.orderId} where ${storeOrderItems.courseId} = ${courses.id} and ${storeOrderItems.revokedAt} is null and ${storeOrders.userId} = ${user.id} and ${storeOrders.status} in ('paid', 'partially_refunded') and ${storeOrders.cancelledAt} is null and ${storeOrders.suspendedAt} is null))`;
  const rows = await db
    .select({ id: courses.id })
    .from(courses)
    .where(
      user.emailVerified
        ? sql`${enrolled}
            or (coalesce((${courses.access} ->> 'email')::boolean, false)
              and exists (select 1 from ${subscribers} where ${subscribers.email} = ${user.email.toLowerCase()} and ${subscribers.status} = 'confirmed'))`
        : enrolled,
    );
  return rows.map((row) => row.id);
}

/**
 * When a person's clock started in each course they're enrolled in, with
 * the lessons they've completed there (which never lock again).
 */
export async function courseClocks(
  db: Pick<Database, "select">,
  userId: string,
): Promise<Record<string, CourseClock>> {
  const [rows, done] = await Promise.all([
    db
      .select({
        courseId: courseEnrolments.courseId,
        enrolledAt: courseEnrolments.createdAt,
        cohortStartsAt: courseCohorts.startsAt,
      })
      .from(courseEnrolments)
      .leftJoin(courseCohorts, eq(courseCohorts.id, courseEnrolments.cohortId))
      .where(eq(courseEnrolments.userId, userId)),
    doneLessons(db, userId),
  ]);
  return Object.fromEntries(
    rows.map((row) => [
      row.courseId,
      {
        enrolledAt: row.enrolledAt.toISOString(),
        cohortStartsAt: iso(row.cohortStartsAt),
        done: done.get(row.courseId) ?? [],
      },
    ]),
  );
}

/**
 * What a person may open, without a request: their plans, grants and
 * clocks, or everything for an admin. For the quiz listener and the course
 * emails.
 */
export async function viewerOf(
  db: Database,
  userId: string,
): Promise<{
  viewer: AccessViewer;
  learner: Learner;
  /** Their account's role, for callers that also tell read-only ones. */
  role: string | null;
} | null> {
  const [person] = await db
    .select({
      id: users.id,
      email: users.email,
      emailVerified: users.emailVerified,
      role: users.role,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!person) return null;
  const learner = {
    id: person.id,
    email: person.email,
    emailVerified: person.emailVerified,
  };
  const role = person.role ?? null;
  if (person.role === "admin")
    return {
      learner,
      role,
      viewer: { signedIn: true, plans: [], staff: true },
    };
  const [plans, granted, clocks, owned, level] = await Promise.all([
    plansOf(db, userId),
    courseGrants(db, learner),
    courseClocks(db, userId),
    // What they bought (PRD 94, part C), for "Bought a product" rules.
    ownedProducts(db, learner),
    // Their community level (PRD 102, part C), for "Unlocks at level N".
    levelOfUser(db, userId),
  ]);
  return {
    learner,
    role,
    viewer: {
      signedIn: true,
      plans,
      staff: false,
      ...(granted.length ? { courses: granted } : {}),
      ...(owned.length ? { products: owned } : {}),
      ...(level > 1 ? { level } : {}),
      courseClocks: clocks,
    },
  };
}

/**
 * Enrols a store order's buyer in the courses it granted, a bundle's (PRD
 * 93, part D1) or one sold alone (PRD 99, part C1, source `purchase`),
 * inside the paid webhook's transaction. The enrolment is their place in
 * the course (progress, cohort, emails); the order's line is what opens
 * it. One already there stays as it is, with its own source.
 */
export function courseOrderGrants({
  events,
  onMoment,
  now = () => new Date(),
}: {
  events?: Pick<EventStore, "enqueue">;
  onMoment?: (
    moment: "course.enrolled",
    userId: string,
    properties: Record<string, string>,
  ) => unknown;
  now?: () => Date;
}) {
  return async (
    tx: BillingTransaction,
    input: {
      userId: string;
      courses: { courseId: string; source: "bundle" | "purchase" }[];
    },
    context: BillingHookContext,
  ) => {
    if (!input.courses.length) return;
    const at = now();
    const created = await tx
      .insert(courseEnrolments)
      .values(
        input.courses.map(({ courseId, source }) => ({
          id: crypto.randomUUID(),
          courseId,
          userId: input.userId,
          source,
          createdAt: at,
          lastActiveAt: at,
          cohortId: sql`(select ${courseCohorts.id} from ${courseCohorts} where ${courseCohorts.courseId} = ${courseId} and ${courseCohorts.enrolling} limit 1)`,
        })),
      )
      .onConflictDoNothing()
      .returning({
        courseId: courseEnrolments.courseId,
        source: courseEnrolments.source,
      });
    if (!created.length) return;
    const how = new Map(created.map((row) => [row.courseId, row.source]));
    const slugs = await tx
      .select({ id: courses.id, slug: courses.slug })
      .from(courses)
      .where(
        inArray(
          courses.id,
          created.map((row) => row.courseId),
        ),
      );
    context.afterCommit(() => {
      for (const { id, slug } of slugs) {
        const properties = { course: id, how: how.get(id) ?? "bundle" };
        void events?.enqueue([
          {
            name: "course.enrolled",
            source: "server",
            visitorId: null,
            userId: input.userId,
            sessionId: null,
            path: coursePath(slug),
            referrer: null,
            properties,
            occurredAt: at,
          },
        ]);
        void onMoment?.("course.enrolled", input.userId, properties);
      }
    });
  };
}
