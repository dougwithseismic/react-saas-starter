/*
 * Verified reviews (PRD 129, part A): a rating and a few words on a
 * product, a course or the community, one per person per thing.
 *
 * Who writes: someone signed in, with a confirmed email, who isn't
 * read-only, and whom the store, the courses or the community verify
 * (standing.ts). The check runs on the server each time, from the session's
 * person and the address's thing: a guessed id gets a 403. The unique
 * indexes on `reviews` hold "one each" when two posts race.
 *
 * Who reads: anyone, the reviews that are verified now and not hidden.
 * Their reviewer is named by first name and initial, never in full. A
 * hidden review, or one whose order was refunded, is out of the list, the
 * count and the average, and its reviewer still sees it in members' home
 * with why. A moderator hides or shows; nothing edits a review.
 */
import {
  type AdminReview,
  type AdminReviewState,
  type AdminReviews,
  type AdminReviewsQuery,
  communityReviewId,
  coursePath,
  defaultReviewSettings,
  isReadOnly,
  isReviewedProductKind,
  type MyReview,
  type MyReviews,
  type PageReviews,
  type PublicReview,
  productPath,
  type ReviewAsk,
  type ReviewFacts,
  type ReviewInput,
  type ReviewKind,
  type ReviewList,
  type ReviewSettings,
  type ReviewStanding,
  type ReviewTarget,
  type ReviewVerification,
  reviewEligibility,
  reviewedProductKinds,
  reviewerName,
  reviewLimits,
  reviewRefusalText,
  reviewSettingsSchema,
  reviewSummaryOfCounts,
  reviewVerifications,
  verifiedReason,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { sampleRow } from "../../lib/demo-privacy.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { owningStatuses } from "../store/owned.js";
import {
  boughtProduct,
  type CommunityStanding,
  completedCourse,
  shown,
  stillVerified,
  studentEnrolment,
} from "./standing.js";

const {
  courseEnrolments,
  courses,
  memberProfiles,
  reviewAsks,
  reviewEmailSettings,
  reviewSettings,
  reviews,
  storeOrderItems: items,
  storeOrders: orders,
  storeProducts: products,
  user: users,
} = schema;

const settingsId = "reviews";
const day = 24 * 60 * 60 * 1000;
/** The most things members' home asks about at once. */
const asksShown = 12;

function fail(status: 400 | 401 | 403 | 404 | 409, message: string): never {
  throw new HTTPException(status, { message });
}
function notHere(): never {
  return fail(404, "There's nothing to review at that address");
}

/** Who's asking, from their session. Null: signed out. */
export type ReviewPerson = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role: string;
} | null;

type Row = typeof reviews.$inferSelect;
type Aimed = Pick<Row, "kind" | "productId" | "courseId">;
type Named = Row & { authorName: string };
/** A review with whose it is, for the read-only view (privacy.ts). */
export type OwnedReview = PublicReview & { userId: string };
export type OwnedList = Omit<ReviewList, "reviews"> & {
  reviews: OwnedReview[];
};
export type OwnedPage = Omit<PageReviews, "reviews"> & {
  reviews: OwnedReview[];
};

const verificationOf = (value: string): ReviewVerification =>
  (reviewVerifications as readonly string[]).includes(value)
    ? (value as ReviewVerification)
    : "purchase";

function verifiedOf(row: Pick<Row, "verifiedBy" | "memberDays">) {
  const verified = {
    by: verificationOf(row.verifiedBy),
    days: row.memberDays,
  };
  return { ...verified, reason: verifiedReason(verified) };
}

/** The name pages show: their profile's display name, else the account's. */
const authorName = sql<string>`coalesce(nullif(${memberProfiles.displayName}, ''), ${users.name})`;

const publicOf = (row: Named): OwnedReview => ({
  id: row.id,
  userId: row.userId,
  rating: row.rating,
  body: row.body,
  author: reviewerName(row.authorName),
  verified: verifiedOf(row),
  createdAt: row.createdAt.toISOString(),
});

/** The rows of `reviews` that are of one thing. */
function of(kind: ReviewKind, id: string): SQL {
  if (kind === "product") return eq(reviews.productId, id);
  if (kind === "course") return eq(reviews.courseId, id);
  return eq(reviews.kind, "community");
}
function askOf(kind: ReviewKind, id: string): SQL {
  if (kind === "product") return eq(reviewAsks.productId, id);
  if (kind === "course") return eq(reviewAsks.courseId, id);
  return eq(reviewAsks.kind, "community");
}

export function createReviews(
  db: Database,
  {
    now = () => new Date(),
    community,
    communityPath,
  }: {
    now?: () => Date;
    /** Without it, nobody is a member: the community can't be reviewed. */
    community?: CommunityStanding;
    /** The community's address, for links to it. */
    communityPath?: () => Promise<string>;
  } = {},
) {
  async function settings(): Promise<ReviewSettings> {
    const [row] = await db
      .select({
        askAfterDays: reviewSettings.askAfterDays,
        memberDays: reviewSettings.memberDays,
        askByEmail: reviewSettings.askByEmail,
      })
      .from(reviewSettings)
      .where(eq(reviewSettings.id, settingsId));
    return reviewSettingsSchema.safeParse(row).data ?? defaultReviewSettings;
  }

  /**
   * The thing at an address. For visitors, only one that's on sale or
   * published; `any` also finds a draft, for the admin's list.
   */
  async function targetOf(
    kind: ReviewKind,
    id: string,
    { any = false } = {},
  ): Promise<ReviewTarget | null> {
    if (kind === "community") {
      if (id !== communityReviewId) return null;
      return {
        kind,
        id: communityReviewId,
        title: "The community",
        path: (await communityPath?.()) ?? null,
      };
    }
    if (kind === "product") {
      const [row] = await db
        .select({
          id: products.id,
          slug: products.slug,
          title: products.title,
          status: products.status,
          kind: products.kind,
        })
        .from(products)
        .where(eq(products.id, id));
      // A course's product is reviewed as its course; a page's unlock isn't.
      if (!row || !isReviewedProductKind(row.kind)) return null;
      if (!any && row.status !== "active") return null;
      return {
        kind,
        id: row.id,
        title: row.title,
        path: productPath(row.slug),
      };
    }
    const [row] = await db
      .select({
        id: courses.id,
        slug: courses.slug,
        title: courses.title,
        status: courses.status,
      })
      .from(courses)
      .where(eq(courses.id, id));
    if (!row || (!any && row.status !== "published")) return null;
    return { kind, id: row.id, title: row.title, path: coursePath(row.slug) };
  }

  /** Targets for rows, by one read per kind. */
  async function targetsOf(rows: readonly Aimed[]) {
    const productIds = [
      ...new Set(rows.flatMap((row) => (row.productId ? [row.productId] : []))),
    ];
    const courseIds = [
      ...new Set(rows.flatMap((row) => (row.courseId ? [row.courseId] : []))),
    ];
    const [productRows, courseRows, path] = await Promise.all([
      productIds.length
        ? db
            .select({
              id: products.id,
              slug: products.slug,
              title: products.title,
            })
            .from(products)
            .where(inArray(products.id, productIds))
        : [],
      courseIds.length
        ? db
            .select({
              id: courses.id,
              slug: courses.slug,
              title: courses.title,
            })
            .from(courses)
            .where(inArray(courses.id, courseIds))
        : [],
      rows.some((row) => row.kind === "community")
        ? ((await communityPath?.()) ?? null)
        : null,
    ]);
    const productsById = new Map(productRows.map((row) => [row.id, row]));
    const coursesById = new Map(courseRows.map((row) => [row.id, row]));
    return (row: Aimed): ReviewTarget => {
      if (row.productId) {
        const product = productsById.get(row.productId);
        return {
          kind: "product",
          id: row.productId,
          title: product?.title ?? "A product",
          path: product ? productPath(product.slug) : null,
        };
      }
      if (row.courseId) {
        const course = coursesById.get(row.courseId);
        return {
          kind: "course",
          id: row.courseId,
          title: course?.title ?? "A course",
          path: course ? coursePath(course.slug) : null,
        };
      }
      return {
        kind: "community",
        id: communityReviewId,
        title: "The community",
        path,
      };
    };
  }

  const named = () =>
    db
      .select({ row: reviews, authorName })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(memberProfiles, eq(memberProfiles.userId, reviews.userId));

  async function summaryOf(kind: ReviewKind, id: string) {
    const rows = await db
      .select({ rating: reviews.rating, n: sql<number>`count(*)::int` })
      .from(reviews)
      .where(and(of(kind, id), shown))
      .groupBy(reviews.rating);
    return reviewSummaryOfCounts(
      Object.fromEntries(rows.map((row) => [row.rating, Number(row.n)])),
    );
  }

  async function newest(kind: ReviewKind, id: string, limit: number) {
    const rows = await named()
      .where(and(of(kind, id), shown))
      .orderBy(desc(reviews.createdAt), asc(reviews.id))
      .limit(limit);
    return rows.map(({ row, authorName }) => publicOf({ ...row, authorName }));
  }

  /** What the store, the courses and the community say about them and it. */
  async function factsOf(
    kind: ReviewKind,
    id: string,
    person: ReviewPerson,
  ): Promise<ReviewFacts> {
    if (!person) return { kind, person: null, reviewed: false };
    const who = {
      readOnly: isReadOnly(person.role),
      emailVerified: person.emailVerified,
    };
    const [[mine], bought, finished, member] = await Promise.all([
      db
        .select({ id: reviews.id })
        .from(reviews)
        .where(and(eq(reviews.userId, person.id), of(kind, id))),
      kind === "product" ? boughtProduct(db, person.id, id) : undefined,
      kind === "course" ? completedCourse(db, person.id, id) : undefined,
      kind === "community"
        ? // Staff run the community: they don't review it.
          person.role === "admin" || !community
          ? { open: false, since: null }
          : community(person)
        : undefined,
    ]);
    return { kind, person: who, reviewed: !!mine, bought, finished, member };
  }

  /** A person's reviews, with what each is of and whether it still counts. */
  async function ownReviews(userId: string, where?: SQL): Promise<MyReview[]> {
    const rows = await db
      .select({ row: reviews, authorName, counts: stillVerified })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(memberProfiles, eq(memberProfiles.userId, reviews.userId))
      .where(and(eq(reviews.userId, userId), where))
      .orderBy(desc(reviews.createdAt));
    const target = await targetsOf(rows.map((each) => each.row));
    return rows.map(({ row, authorName, counts }) => {
      const { userId: _, ...review } = publicOf({ ...row, authorName });
      return {
        ...review,
        target: target(row),
        hidden: row.hiddenAt
          ? { at: row.hiddenAt.toISOString(), reason: row.hiddenReason }
          : null,
        counts: counts === true,
      };
    });
  }

  /** What they could review and haven't, and haven't said "not now" to. */
  async function asksFor(
    person: NonNullable<ReviewPerson>,
    saved: ReviewSettings,
  ): Promise<ReviewAsk[]> {
    if (isReadOnly(person.role) || !person.emailVerified) return [];
    const at = now();
    const due = new Date(at.getTime() - saved.askAfterDays * day);
    const theirs = or(
      eq(orders.userId, person.id),
      and(
        isNull(orders.userId),
        sql`lower(${orders.email}) = ${person.email.toLowerCase()}`,
      ),
    );
    const [productRows, courseRows, member, [dismissed], [mine]] =
      await Promise.all([
        db
          .select({
            id: products.id,
            slug: products.slug,
            title: products.title,
          })
          .from(items)
          .innerJoin(orders, eq(orders.id, items.orderId))
          .innerJoin(products, eq(products.id, items.productId))
          .where(
            and(
              theirs,
              eq(products.status, "active"),
              inArray(products.kind, [...reviewedProductKinds]),
              isNull(items.revokedAt),
              inArray(orders.status, [...owningStatuses]),
              isNull(orders.cancelledAt),
              isNull(orders.suspendedAt),
              sql`${orders.paidAt} <= ${due.toISOString()}::timestamptz`,
              sql`not exists (select 1 from ${reviews} where ${reviews.userId} = ${person.id} and ${reviews.productId} = ${products.id})`,
              sql`not exists (select 1 from ${reviewAsks} where ${reviewAsks.userId} = ${person.id} and ${reviewAsks.productId} = ${products.id} and ${reviewAsks.dismissedAt} is not null)`,
            ),
          )
          .groupBy(products.id)
          .orderBy(desc(sql`min(${orders.paidAt})`))
          .limit(asksShown),
        db
          .select({ id: courses.id, slug: courses.slug, title: courses.title })
          .from(courseEnrolments)
          .innerJoin(courses, eq(courses.id, courseEnrolments.courseId))
          .where(
            and(
              eq(courseEnrolments.userId, person.id),
              isNotNull(courseEnrolments.firstCompletedAt),
              // Not staff, and a store order's enrolment while its line stands.
              studentEnrolment(courseEnrolments),
              eq(courses.status, "published"),
              sql`not exists (select 1 from ${reviews} where ${reviews.userId} = ${person.id} and ${reviews.courseId} = ${courses.id})`,
              sql`not exists (select 1 from ${reviewAsks} where ${reviewAsks.userId} = ${person.id} and ${reviewAsks.courseId} = ${courses.id} and ${reviewAsks.dismissedAt} is not null)`,
            ),
          )
          .orderBy(desc(courseEnrolments.firstCompletedAt))
          .limit(asksShown),
        person.role === "admin" || !community
          ? { open: false, since: null }
          : community(person),
        db
          .select({ id: reviewAsks.id })
          .from(reviewAsks)
          .where(
            and(
              eq(reviewAsks.userId, person.id),
              eq(reviewAsks.kind, "community"),
              isNotNull(reviewAsks.dismissedAt),
            ),
          ),
        db
          .select({ id: reviews.id })
          .from(reviews)
          .where(
            and(eq(reviews.userId, person.id), eq(reviews.kind, "community")),
          ),
      ]);
    const asks: ReviewAsk[] = [];
    for (const row of courseRows)
      asks.push({
        target: {
          kind: "course",
          id: row.id,
          title: row.title,
          path: coursePath(row.slug),
        },
        verified: verifiedOf({ verifiedBy: "completion", memberDays: null }),
      });
    for (const row of productRows)
      asks.push({
        target: {
          kind: "product",
          id: row.id,
          title: row.title,
          path: productPath(row.slug),
        },
        verified: verifiedOf({ verifiedBy: "purchase", memberDays: null }),
      });
    const eligible = reviewEligibility(
      {
        kind: "community",
        person: { readOnly: false, emailVerified: true },
        reviewed: !!mine,
        member,
      },
      saved,
      at,
    );
    if (eligible.ok && !dismissed)
      asks.push({
        target: {
          kind: "community",
          id: communityReviewId,
          title: "The community",
          path: (await communityPath?.()) ?? null,
        },
        verified: {
          ...eligible.verified,
          reason: verifiedReason(eligible.verified),
        },
      });
    return asks.slice(0, asksShown);
  }

  async function emailsOn(userId: string) {
    const [row] = await db
      .select({ emails: reviewEmailSettings.emails })
      .from(reviewEmailSettings)
      .where(eq(reviewEmailSettings.userId, userId));
    return row?.emails ?? true;
  }

  const stateOf = (hiddenAt: Date | null, counts: boolean): AdminReviewState =>
    hiddenAt ? "hidden" : counts ? "visible" : "unverified";

  const stateFilter: Record<AdminReviewState, SQL> = {
    visible: shown,
    hidden: sql`${reviews.hiddenAt} is not null`,
    unverified: sql`(${reviews.hiddenAt} is null and not ${stillVerified})`,
  };

  async function adminRows(where: SQL | undefined, limit: number, offset = 0) {
    const hider = sql<
      string | null
    >`(select h.name from ${users} h where h.id = ${reviews.hiddenBy})`;
    const rows = await db
      .select({
        row: reviews,
        name: users.name,
        email: users.email,
        counts: stillVerified,
        hiddenByName: hider,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .where(where)
      .orderBy(desc(reviews.createdAt), asc(reviews.id))
      .limit(limit)
      .offset(offset);
    const target = await targetsOf(rows.map((each) => each.row));
    return rows.map(
      ({ row, name, email, counts, hiddenByName }): AdminReview => ({
        id: row.id,
        target: target(row),
        rating: row.rating,
        body: row.body,
        author: { id: row.userId, name, email },
        verified: verifiedOf(row),
        state: stateOf(row.hiddenAt, counts === true),
        hidden: row.hiddenAt
          ? {
              at: row.hiddenAt.toISOString(),
              reason: row.hiddenReason,
              by: hiddenByName,
            }
          : null,
        createdAt: row.createdAt.toISOString(),
      }),
    );
  }

  async function adminOne(id: string): Promise<AdminReview> {
    const [found] = await adminRows(eq(reviews.id, id), 1);
    return found ?? fail(404, "That review isn't here any more");
  }

  return {
    settings,

    async saveSettings(input: Partial<ReviewSettings>) {
      const next = { ...(await settings()), ...input };
      await db
        .insert(reviewSettings)
        .values({ id: settingsId, ...next, updatedAt: now() })
        .onConflictDoUpdate({
          target: reviewSettings.id,
          set: { ...next, updatedAt: now() },
        });
      return next;
    },

    /**
     * A product's or course's rating and newest reviews, for its page and
     * structured data. Undefined with none: nothing is written for zero.
     */
    async pageReviews(
      kind: ReviewKind,
      id: string,
    ): Promise<OwnedPage | undefined> {
      const summary = await summaryOf(kind, id);
      if (!summary.count) return undefined;
      return {
        summary,
        reviews: await newest(kind, id, reviewLimits.structured),
      };
    },

    /** A thing's rating and newest reviews, as anyone reads them. */
    async list(
      kind: ReviewKind,
      id: string,
      limit: number,
    ): Promise<OwnedList> {
      const target = (await targetOf(kind, id)) ?? notHere();
      const [summary, rows] = await Promise.all([
        summaryOf(kind, id),
        newest(kind, id, Math.min(reviewLimits.page, Math.max(1, limit))),
      ]);
      return { target, summary, reviews: rows };
    },

    /** Whether this person can review it, and their review if they have. */
    async standing(
      kind: ReviewKind,
      id: string,
      person: ReviewPerson,
    ): Promise<ReviewStanding> {
      const target = (await targetOf(kind, id)) ?? notHere();
      const saved = await settings();
      const [facts, mine] = await Promise.all([
        factsOf(kind, id, person),
        person ? ownReviews(person.id, of(kind, id)) : [],
      ]);
      const eligible = reviewEligibility(facts, saved, now());
      return {
        target,
        can: eligible.ok,
        why: eligible.ok ? null : eligible.why,
        message: eligible.ok ? null : reviewRefusalText(eligible.why, saved),
        review: mine[0] ?? null,
      };
    },

    /** Writes their review. Refused unless the server's own facts verify it. */
    async create(
      kind: ReviewKind,
      id: string,
      person: NonNullable<ReviewPerson>,
      input: ReviewInput,
    ): Promise<MyReview> {
      if (!(await targetOf(kind, id))) notHere();
      const saved = await settings();
      const at = now();
      const eligible = reviewEligibility(
        await factsOf(kind, id, person),
        saved,
        at,
      );
      if (!eligible.ok) {
        const message = reviewRefusalText(eligible.why, saved);
        fail(eligible.why === "reviewed" ? 409 : 403, message);
      }
      const reviewId = crypto.randomUUID();
      try {
        await db.insert(reviews).values({
          id: reviewId,
          kind,
          productId: kind === "product" ? id : null,
          courseId: kind === "course" ? id : null,
          userId: person.id,
          rating: input.rating,
          body: input.body,
          verifiedBy: eligible.verified.by,
          memberDays: eligible.verified.days,
          createdAt: at,
        });
      } catch (error) {
        // Two posts at once: the unique index let one in.
        if (isUniqueViolation(error))
          fail(409, reviewRefusalText("reviewed", saved));
        throw error;
      }
      const [made] = await ownReviews(person.id, eq(reviews.id, reviewId));
      return made ?? fail(404, "That review isn't here any more");
    },

    /** Members' home: what they're asked for, and what they wrote. */
    async mine(person: NonNullable<ReviewPerson>): Promise<MyReviews> {
      const saved = await settings();
      const [asks, own, emails] = await Promise.all([
        asksFor(person, saved),
        ownReviews(person.id),
        emailsOn(person.id),
      ]);
      return { asks, reviews: own, emails };
    },

    /** "Not now": the ask doesn't come back, here or by email. */
    async dismiss(
      kind: ReviewKind,
      id: string,
      person: NonNullable<ReviewPerson>,
    ) {
      if (!(await targetOf(kind, id))) notHere();
      const at = now();
      const mark = () =>
        db
          .update(reviewAsks)
          .set({ dismissedAt: at })
          .where(and(eq(reviewAsks.userId, person.id), askOf(kind, id)))
          .returning({ id: reviewAsks.id });
      if ((await mark()).length) return;
      const made = await db
        .insert(reviewAsks)
        .values({
          id: crypto.randomUUID(),
          userId: person.id,
          kind,
          productId: kind === "product" ? id : null,
          courseId: kind === "course" ? id : null,
          dismissedAt: at,
          createdAt: at,
        })
        .onConflictDoNothing()
        .returning({ id: reviewAsks.id });
      // The sender made the row in between: mark that one.
      if (!made.length) await mark();
    },

    async saveEmails(userId: string, emails: boolean) {
      await db
        .insert(reviewEmailSettings)
        .values({ userId, emails, updatedAt: now() })
        .onConflictDoUpdate({
          target: reviewEmailSettings.userId,
          set: { emails, updatedAt: now() },
        });
      return emails;
    },

    /* Admin → Reviews ------------------------------------------------------ */

    async adminList(
      query: AdminReviewsQuery,
      { sampleOnly = false } = {},
    ): Promise<AdminReviews> {
      const filters: (SQL | undefined)[] = [];
      if (query.kind === "community")
        filters.push(eq(reviews.kind, "community"));
      else if (query.kind)
        filters.push(
          query.target
            ? of(query.kind, query.target)
            : eq(reviews.kind, query.kind),
        );
      if (query.q) {
        const words = `%${query.q.replace(/[%_\\]/g, "\\$&")}%`;
        filters.push(
          or(
            ilike(reviews.body, words),
            sql`exists (select 1 from ${users} where ${users.id} = ${reviews.userId} and (${users.name} ilike ${words} or ${users.email} ilike ${words}))`,
          ),
          // A read-only account's search finds the demo's own rows only.
          sampleOnly ? sampleRow(reviews.userId) : undefined,
        );
      }
      const scope = and(...filters);
      const where = query.state ? and(scope, stateFilter[query.state]) : scope;
      const pageSize = reviewLimits.admin;
      const [rows, [counts], targetRows] = await Promise.all([
        adminRows(where, pageSize, (query.page - 1) * pageSize),
        db
          .select({
            visible: sql<number>`count(*) filter (where ${stateFilter.visible})::int`,
            hidden: sql<number>`count(*) filter (where ${stateFilter.hidden})::int`,
            unverified: sql<number>`count(*) filter (where ${stateFilter.unverified})::int`,
          })
          .from(reviews)
          .where(scope),
        db
          .select({
            kind: reviews.kind,
            productId: reviews.productId,
            courseId: reviews.courseId,
            n: sql<number>`count(*)::int`,
          })
          .from(reviews)
          .groupBy(reviews.kind, reviews.productId, reviews.courseId),
      ]);
      const visible = Number(counts?.visible ?? 0);
      const hidden = Number(counts?.hidden ?? 0);
      const unverified = Number(counts?.unverified ?? 0);
      const target = await targetsOf(targetRows);
      return {
        reviews: rows,
        total: query.state
          ? { visible, hidden, unverified }[query.state]
          : visible + hidden + unverified,
        page: query.page,
        pageSize,
        counts: { visible, hidden, unverified },
        targets: targetRows
          .map((row) => ({ ...target(row), reviews: Number(row.n) }))
          .sort((a, b) => a.title.localeCompare(b.title)),
      };
    },

    /** Hides it, with the reason its reviewer reads. Its words stay as written. */
    async hide(id: string, reason: string, actorId: string) {
      const hidden = await db
        .update(reviews)
        .set({
          hiddenAt: now(),
          hiddenBy: actorId,
          hiddenReason: reason,
          hiddenToldAt: null,
        })
        .where(and(eq(reviews.id, id), isNull(reviews.hiddenAt)))
        .returning({ id: reviews.id });
      if (!hidden.length) {
        await adminOne(id);
        fail(409, "That review is already hidden");
      }
      return adminOne(id);
    },

    /** Shows a hidden review again. */
    async unhide(id: string) {
      const shownAgain = await db
        .update(reviews)
        .set({
          hiddenAt: null,
          hiddenBy: null,
          hiddenReason: "",
          hiddenToldAt: null,
        })
        .where(and(eq(reviews.id, id), isNotNull(reviews.hiddenAt)))
        .returning({ id: reviews.id });
      if (!shownAgain.length) {
        await adminOne(id);
        fail(409, "That review isn't hidden");
      }
      return adminOne(id);
    },

    /** What a Reviews block can show: what's on sale, what's published, the community. */
    async targets(): Promise<ReviewTarget[]> {
      const [productRows, courseRows, path] = await Promise.all([
        db
          .select({
            id: products.id,
            slug: products.slug,
            title: products.title,
          })
          .from(products)
          .where(
            and(
              eq(products.status, "active"),
              inArray(products.kind, [...reviewedProductKinds]),
            ),
          )
          .orderBy(asc(products.title))
          .limit(500),
        db
          .select({ id: courses.id, slug: courses.slug, title: courses.title })
          .from(courses)
          .where(eq(courses.status, "published"))
          .orderBy(asc(courses.title))
          .limit(500),
        communityPath?.() ?? null,
      ]);
      return [
        {
          kind: "community",
          id: communityReviewId,
          title: "The community",
          path,
        },
        ...productRows.map(
          (row): ReviewTarget => ({
            kind: "product",
            id: row.id,
            title: row.title,
            path: productPath(row.slug),
          }),
        ),
        ...courseRows.map(
          (row): ReviewTarget => ({
            kind: "course",
            id: row.id,
            title: row.title,
            path: coursePath(row.slug),
          }),
        ),
      ];
    },
  };
}
export type Reviews = ReturnType<typeof createReviews>;
