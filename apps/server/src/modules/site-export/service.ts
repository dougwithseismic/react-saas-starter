/*
 * Export what you own (PRD 134, part A): the site's orders, customers,
 * course students and community members as CSV, built on the request from
 * what's stored, so there's nothing to keep or clean up. Admins only (see
 * routes.ts).
 *
 * - Money is a decimal in the currency it was paid in, with the currency's
 *   code in upper case beside it, never converted.
 * - Dates are ISO 8601 in UTC.
 * - Every cell goes through `lib/csv.ts`, so a name that starts with `=`
 *   can't run as a formula.
 * - The demo's sample rows (ids starting `sample_`: its orders, people and
 *   enrolments) are left out: an owner's file never passes made-up people
 *   off as real ones.
 */
import { decimalAmount, type SiteExportKind } from "@repo/contracts";
import {
  alias,
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  exists,
  isNotNull,
  isNull,
  not,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { csvLines } from "../../lib/csv.js";
import { sampleRow } from "../../lib/demo-privacy.js";
import { readLevels, type Standing, standingsOf } from "../community/points.js";
import { typedCodes } from "../store/orders.js";

/** A CSV's rows, header first, before they're joined into lines. */
type Lines = (string | number | boolean | null)[][];
const lines = (rows: Lines) => rows;

const {
  communityBans: bans,
  communityPosts: posts,
  communityReactions: reactions,
  communityVisits: visits,
  courseCertificates: certificates,
  courseEnrolments: enrolments,
  courseLessons: lessons,
  courseProgress: progress,
  courses,
  memberProfiles: profiles,
  pages,
  storeOrderItems: orderItems,
  storeOrders: orders,
  user: users,
} = schema;

const iso = (value: Date | null) => value?.toISOString() ?? null;
const money = (amount: number, currency: string) =>
  decimalAmount(amount, currency);
const date = (value: string | Date) => new Date(value);
const notSample = (column: Parameters<typeof sampleRow>[0]) =>
  not(sampleRow(column));

/** Standings are counted for this many people at a time. */
const standingsBatch = 500;

/**
 * Orders that were paid at least once (refunded since or not), none of
 * the demo's: abandoned and failed checkouts never took money.
 */
const paidOrders = and(
  isNotNull(orders.paidAt),
  notSample(orders.id),
  or(isNull(orders.userId), notSample(orders.userId)),
) as SQL;

/**
 * A post or reply that's up (not hidden, deleted or held for a moderator),
 * and a reply's thread too: what the community shows and counts.
 */
const thread = alias(posts, "thread");
const livePosts = and(
  isNull(posts.hiddenAt),
  isNull(posts.deletedAt),
  isNull(posts.heldAt),
  or(
    isNull(posts.parentId),
    and(
      isNull(thread.hiddenAt),
      isNull(thread.deletedAt),
      isNull(thread.heldAt),
    ),
  ),
) as SQL;

export function createSiteExport(db: Database) {
  /** One row per line of every paid order, newest paid first. */
  async function ordersCsv() {
    const rows = await db
      .select({
        id: orders.id,
        number: orders.number,
        paidAt: orders.paidAt,
        status: orders.status,
        name: orders.name,
        email: orders.email,
        total: orders.total,
        refunded: orders.amountRefunded,
        currency: orders.currency,
        codes: orders.promotionCodes,
        fulfilledAt: orders.fulfilledAt,
        cancelledAt: orders.cancelledAt,
        trackingNumber: orders.trackingNumber,
        product: orderItems.title,
        variant: orderItems.variantTitle,
        sku: orderItems.sku,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
      })
      .from(orders)
      .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
      .where(paidOrders)
      .orderBy(
        desc(orders.paidAt),
        desc(orders.number),
        asc(orderItems.position),
        asc(orderItems.id),
      );
    return lines([
      [
        "order_id",
        "order_number",
        "paid_at",
        "status",
        "buyer_name",
        "buyer_email",
        "product",
        "variant",
        "sku",
        "quantity",
        "unit_price",
        "line_total",
        "order_total",
        "refunded",
        "currency",
        "discount_codes",
        "fulfilled_at",
        "cancelled_at",
        "tracking_number",
      ],
      ...rows.map((row) => {
        const line = row.unitPrice !== null && row.quantity !== null;
        return [
          row.id,
          row.number,
          iso(row.paidAt),
          row.status,
          row.name,
          row.email,
          row.product,
          row.variant,
          row.sku,
          row.quantity,
          line ? money(row.unitPrice as number, row.currency) : null,
          line
            ? money(
                (row.unitPrice as number) * (row.quantity as number),
                row.currency,
              )
            : null,
          money(row.total, row.currency),
          money(row.refunded, row.currency),
          row.currency.toUpperCase(),
          typedCodes(row.codes).join("; "),
          iso(row.fulfilledAt),
          iso(row.cancelledAt),
          row.trackingNumber,
        ];
      }),
    ]);
  }

  /**
   * One row per buyer (their email, lower-cased) and currency across paid
   * orders, latest buyer first: a buyer who paid in two currencies has two
   * rows, since amounts are never converted. An order with no email names
   * nobody, so it isn't a customer.
   */
  async function customersCsv() {
    const email = sql<string>`lower(${orders.email})`;
    const currency = sql<string>`lower(${orders.currency})`;
    const lastAt = sql`max(${orders.paidAt})`;
    const rows = await db
      .select({
        email,
        currency,
        // Their name on their latest order that has one.
        name: sql<
          string | null
        >`(array_agg(${orders.name} order by ${orders.paidAt} desc) filter (where coalesce(${orders.name}, '') <> ''))[1]`,
        orders: count(),
        spent: sql<number>`sum(${orders.total})`.mapWith(Number),
        refunded: sql<number>`sum(${orders.amountRefunded})`.mapWith(Number),
        firstAt: sql<Date>`min(${orders.paidAt})`.mapWith(date),
        lastAt: lastAt.mapWith(date),
      })
      .from(orders)
      .where(and(paidOrders, sql`coalesce(${orders.email}, '') <> ''`))
      .groupBy(email, currency)
      .orderBy(desc(lastAt), asc(email), asc(currency));
    const emails = [...new Set(rows.map((row) => row.email))];
    const accounts = new Set(
      emails.length
        ? (
            await db
              .select({ email: sql<string>`lower(${users.email})` })
              .from(users)
              .where(
                and(
                  sql`lower(${users.email}) = any(${sql.param(emails)}::text[])`,
                  notSample(users.id),
                ),
              )
          ).map((row) => row.email)
        : [],
    );
    return lines([
      [
        "name",
        "email",
        "currency",
        "orders",
        "spent",
        "refunded",
        "first_order_at",
        "last_order_at",
        "has_account",
      ],
      ...rows.map((row) => [
        row.name,
        row.email,
        row.currency.toUpperCase(),
        row.orders,
        money(row.spent, row.currency),
        money(row.refunded, row.currency),
        iso(row.firstAt),
        iso(row.lastAt),
        accounts.has(row.email),
      ]),
    ]);
  }

  /**
   * One row per enrolment across every course, by course, newest enrolled
   * first. Lessons are counted as the course's Students tab counts them:
   * its published lessons, and of those the ones ticked done.
   */
  async function studentsCsv() {
    const published = and(
      eq(pages.id, lessons.pageId),
      isNotNull(pages.publishedAt),
    );
    const [rows, totals, done] = await Promise.all([
      db
        .select({
          courseId: enrolments.courseId,
          courseTitle: courses.title,
          userId: enrolments.userId,
          name: users.name,
          email: users.email,
          source: enrolments.source,
          enrolledAt: enrolments.createdAt,
          lastActiveAt: enrolments.lastActiveAt,
          completedAt: enrolments.completedAt,
          certificateAt: certificates.issuedAt,
        })
        .from(enrolments)
        .innerJoin(courses, eq(courses.id, enrolments.courseId))
        .innerJoin(users, eq(users.id, enrolments.userId))
        .leftJoin(certificates, eq(certificates.enrolmentId, enrolments.id))
        .where(and(notSample(enrolments.id), notSample(enrolments.userId)))
        .orderBy(
          asc(courses.title),
          asc(courses.id),
          desc(enrolments.createdAt),
          asc(enrolments.id),
        ),
      db
        .select({ courseId: lessons.courseId, lessons: count() })
        .from(lessons)
        .innerJoin(pages, published)
        .groupBy(lessons.courseId),
      db
        .select({
          courseId: progress.courseId,
          userId: progress.userId,
          done: count(),
        })
        .from(progress)
        .innerJoin(lessons, eq(lessons.id, progress.lessonId))
        .innerJoin(pages, published)
        .where(isNotNull(progress.completedAt))
        .groupBy(progress.courseId, progress.userId),
    ]);
    const lessonsOf = new Map(totals.map((row) => [row.courseId, row.lessons]));
    const doneOf = new Map(
      done.map((row) => [`${row.courseId} ${row.userId}`, row.done]),
    );
    return lines([
      [
        "course_id",
        "course_title",
        "student_name",
        "student_email",
        "source",
        "enrolled_at",
        "lessons_completed",
        "lessons_total",
        "percent",
        "last_active_at",
        "completed_at",
        "certificate_issued_at",
      ],
      ...rows.map((row) => {
        const total = lessonsOf.get(row.courseId) ?? 0;
        const completed = doneOf.get(`${row.courseId} ${row.userId}`) ?? 0;
        return [
          row.courseId,
          row.courseTitle,
          row.name,
          row.email,
          row.source,
          iso(row.enrolledAt),
          completed,
          total,
          total ? Math.min(100, Math.round((completed / total) * 100)) : 0,
          iso(row.lastActiveAt),
          iso(row.completedAt),
          iso(row.certificateAt),
        ];
      }),
    ]);
  }

  /**
   * One row per person who has posted, replied, reacted or visited the
   * community, by name. Posts and replies count those still up; points
   * and levels are counted as the community counts them (points.ts).
   */
  async function membersCsv() {
    const made = db
      .select({
        authorId: posts.authorId,
        posts: sql<number>`count(*) filter (where ${posts.parentId} is null)`
          .mapWith(Number)
          .as("posts"),
        replies:
          sql<number>`count(*) filter (where ${posts.parentId} is not null)`
            .mapWith(Number)
            .as("replies"),
      })
      .from(posts)
      .leftJoin(thread, eq(thread.id, posts.parentId))
      .where(and(isNotNull(posts.authorId), livePosts))
      .groupBy(posts.authorId)
      .as("made");
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        handle: profiles.handle,
        posts: sql<number>`coalesce(${made.posts}, 0)`.mapWith(Number),
        replies: sql<number>`coalesce(${made.replies}, 0)`.mapWith(Number),
        firstVisitAt: visits.firstAt,
        lastVisitAt: visits.seenAt,
        banned: sql<boolean>`${bans.userId} is not null`,
      })
      .from(users)
      .leftJoin(profiles, eq(profiles.userId, users.id))
      .leftJoin(made, eq(made.authorId, users.id))
      .leftJoin(visits, eq(visits.userId, users.id))
      .leftJoin(bans, eq(bans.userId, users.id))
      .where(
        and(
          notSample(users.id),
          or(
            isNotNull(visits.userId),
            exists(
              db
                .select({ one: sql`1` })
                .from(posts)
                .where(eq(posts.authorId, users.id)),
            ),
            exists(
              db
                .select({ one: sql`1` })
                .from(reactions)
                .where(eq(reactions.userId, users.id)),
            ),
          ),
        ),
      )
      .orderBy(asc(sql`lower(${users.name})`), asc(users.id));
    const levels = await readLevels(db);
    const standings = new Map<string, Standing>();
    for (let at = 0; at < rows.length; at += standingsBatch) {
      const batch = rows.slice(at, at + standingsBatch).map((row) => row.id);
      for (const [id, standing] of await standingsOf(db, batch, { levels }))
        standings.set(id, standing);
    }
    return lines([
      [
        "user_id",
        "name",
        "email",
        "handle",
        "level",
        "level_name",
        "points",
        "posts",
        "replies",
        "first_visit_at",
        "last_visit_at",
        "banned",
      ],
      ...rows.map((row) => {
        const standing = standings.get(row.id);
        return [
          row.id,
          row.name,
          row.email,
          row.handle,
          standing?.level ?? null,
          standing?.name ?? null,
          standing?.points ?? null,
          row.posts,
          row.replies,
          iso(row.firstVisitAt),
          iso(row.lastVisitAt),
          row.banned,
        ];
      }),
    ]);
  }

  const builders: Record<SiteExportKind, () => Promise<Lines>> = {
    orders: ordersCsv,
    customers: customersCsv,
    students: studentsCsv,
    members: membersCsv,
  };
  return {
    /** The kind's CSV, header row first, each line ending CRLF. */
    csv: async (kind: SiteExportKind) => csvLines(await builders[kind]()),
    /**
     * The kind's rows, header first, for a caller that counts them as well
     * (the site's zip, PRD 134 part B).
     */
    rows: (kind: SiteExportKind) => builders[kind](),
  };
}

export type SiteExport = ReturnType<typeof createSiteExport>;
