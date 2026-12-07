/*
 * Review emails (PRD 129, part A). The server ticks this every few
 * minutes.
 *
 * The ask: once per person per thing, to a buyer `askAfterDays` after their
 * order was paid, and to a student when they finish a course. The row in
 * review_asks is made before the email goes, on a unique (person, thing),
 * so a second run, or a second server ticking at the same moment, finds it
 * and sends nothing. Several things due for one person in a run (an order
 * of three products) go in one email: their rows are made in one
 * statement, under that email's id (`email_group`), so two servers ticking
 * at once can't split them between two emails. Only asks that came due in
 * the last few days are sent: turning email on later doesn't write to
 * everyone who ever bought. A send the provider was too busy for is tried
 * again as the same email, with the same idempotency key, three tries at
 * most; first, any of its asks that no longer apply (reviewed since, "not
 * now", refunded, the person turned requests off) are let go, and with
 * none left nothing is sent.
 *
 * Nobody gets one who: has no account with a confirmed address, is banned
 * or staff, already reviewed it, said "not now" in members' home, turned
 * review requests off (members' home, or the email's own link), is
 * suppressed from the newsletter (a bounce or complaint) or unsubscribed
 * from it. With email not set up, or the setting off, nothing is claimed.
 * The community's ask is never emailed: members' home asks.
 *
 * The notice: when a moderator hides a review, its reviewer is told once,
 * with the reason. That one is about their own words, so only a suppressed
 * address stops it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import {
  defaultReviewSettings,
  type ReviewKind,
  type ReviewSettings,
  reviewedProductKinds,
  reviewsBlockOf,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import {
  emailFailureRetryable,
  type TransactionalEmail,
} from "../auth/email.js";
import { owningStatuses } from "../store/owned.js";
import { finishedCourse, holdsProduct, studentEnrolment } from "./standing.js";

const {
  courseEnrolments,
  courses,
  newsletterSuppressions,
  reviewAsks,
  reviewEmailSettings,
  reviews,
  storeOrderItems: items,
  storeOrders: orders,
  storeProducts: products,
  subscribers,
  user: users,
} = schema;

const minute = 60_000;
const day = 24 * 60 * minute;

export const reviewMailTimes = {
  // An ask that came due longer ago than this is let go, not sent late.
  recent: 3 * day,
  // At most this many of each kind per run; the next run takes the rest.
  batch: 100,
  tries: 3,
  // A claimed email no run finished is tried again after this long.
  retryAfter: 5 * minute,
} as const;

/** The idempotency key of one ask email, the same on every try. */
export const reviewAskKey = (group: string) => `review-ask-${group}`;

export type ReviewMailRun = { sent: number; failed: number };
type Send = (
  message: TransactionalEmail,
  options?: { idempotencyKey?: string },
) => Promise<unknown>;

/* The "stop these" link ---------------------------------------------------- */

function requestsMac(secret: string, userId: string) {
  return createHmac("sha256", secret)
    .update(`review-requests:${userId}`)
    .digest("base64url");
}

/** The token in a person's "stop review requests" link. */
export function reviewRequestsToken(secret: string, userId: string) {
  return `${userId}.${requestsMac(secret, userId)}`;
}

/** The person a link was made for; null if it's not one. */
export function readReviewRequestsToken(secret: string, token: string) {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(requestsMac(secret, userId));
  return given.length === expected.length && timingSafeEqual(given, expected)
    ? userId
    : null;
}

/**
 * Where reviews are written: the app's own page, signed in. With a thing,
 * its form; without, everything they're asked about.
 */
export const reviewWritePath = (of?: { kind: ReviewKind; id: string }) =>
  of
    ? `/account/reviews?of=${encodeURIComponent(reviewsBlockOf(of))}`
    : "/account/reviews";

/* The emails --------------------------------------------------------------- */

/** The address isn't suppressed from the newsletter. */
const deliverable = sql`not exists (select 1 from ${newsletterSuppressions} where ${newsletterSuppressions.email} = lower(${users.email}))`;
/** Nor unsubscribed from it, nor turned review requests off. */
const askable = sql`${deliverable}
  and not exists (select 1 from ${subscribers} where ${subscribers.email} = lower(${users.email}) and ${subscribers.status} = 'unsubscribed')
  and not exists (select 1 from ${reviewEmailSettings} where ${reviewEmailSettings.userId} = ${users.id} and not ${reviewEmailSettings.emails})`;
/** Someone a review could be asked of at all. */
const account = and(
  eq(users.emailVerified, true),
  sql`coalesce(${users.banned}, false) = false`,
  sql`coalesce(${users.role}, 'user') not in ('admin', 'viewer')`,
);
/**
 * A row of review_asks (with its person, product and course joined) that
 * still applies: not "not now", not reviewed since, its person still
 * askable, and the store or the courses still verify them (a refund ends
 * a buyer's, as it ends their review).
 */
const stillAsked = sql<boolean>`coalesce((${and(
  isNull(reviewAsks.dismissedAt),
  account,
  askable,
  sql`not exists (select 1 from ${reviews} where ${reviews.userId} = ${reviewAsks.userId}
    and ((${reviewAsks.productId} is not null and ${reviews.productId} = ${reviewAsks.productId})
      or (${reviewAsks.courseId} is not null and ${reviews.courseId} = ${reviewAsks.courseId})))`,
  sql`(case
    when ${reviewAsks.kind} = 'product' then ${products.status} = 'active'
      and ${holdsProduct(sql`${reviewAsks.userId}`, sql`${reviewAsks.productId}`)}
    when ${reviewAsks.kind} = 'course' then ${courses.status} = 'published'
      and ${finishedCourse(sql`${reviewAsks.userId}`, sql`${reviewAsks.courseId}`)}
    else false
  end)`,
)}), false)`;

type Candidate = {
  userId: string;
  email: string;
  name: string;
  kind: "product" | "course";
  id: string;
  title: string;
};
/** One order for a person's things: the claim's, and the email's list. */
const byThing = (a: Candidate, b: Candidate) =>
  a.kind === b.kind
    ? a.id < b.id
      ? -1
      : a.id > b.id
        ? 1
        : 0
    : a.kind < b.kind
      ? -1
      : 1;

export function createReviewMail(
  db: Database,
  {
    send,
    ready,
    appOrigin,
    secret,
    settings = async () => defaultReviewSettings,
    logger,
    now = () => new Date(),
  }: {
    send?: Send;
    /** Whether account email is set up. */
    ready: boolean;
    appOrigin: string;
    /** Signs the "stop these" links (BETTER_AUTH_SECRET). */
    secret: string;
    settings?: () => Promise<ReviewSettings>;
    logger?: Pick<Logger, "info" | "warn">;
    now?: () => Date;
  },
) {
  const origin = appOrigin.replace(/\/+$/, "");
  const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
  const token = (userId: string) =>
    encodeURIComponent(reviewRequestsToken(secret, userId));
  // The email's own "stop these" link opens the app's page; its
  // List-Unsubscribe header posts to the one-click address (RFC 8058).
  const offLink = (userId: string) =>
    `${origin}/email/review-requests?token=${token(userId)}`;
  const oneClick = (userId: string) =>
    `${origin}/api/reviews/requests/one-click?token=${token(userId)}`;

  /** One email's words and link, for one thing or several of one person's. */
  function askWords(things: Candidate[]) {
    const [to] = things;
    if (!to) return null;
    if (things.length > 1)
      return {
        subject: `How were ${to.title} and ${things.length - 1} more?`,
        body: `Would you rate these and say a few words on each?\n\n${things.map((thing) => `- ${thing.title}`).join("\n")}\n\nEach review is marked as verified, so people deciding know it's from someone who bought it or finished it. It takes a minute, and we'll only ask once.`,
        url: `${origin}${reviewWritePath()}`,
      };
    return {
      ...(to.kind === "course"
        ? {
            subject: `You finished ${to.title}. How was it?`,
            body: `You finished ${to.title}. Would you rate it and say a few words?\n\nYour review is marked "Finished the course", so people deciding whether to take it know it's from someone who did. It takes a minute, and we'll only ask once.`,
          }
        : {
            subject: `How is ${to.title}?`,
            body: `You bought ${to.title} a little while ago. Would you rate it and say a few words?\n\nYour review is marked "Bought this", so people deciding whether to buy know it's from someone who did. It takes a minute, and we'll only ask once.`,
          }),
      url: `${origin}${reviewWritePath(to)}`,
    };
  }

  /** Buyers whose ask came due in the window, and haven't one yet. */
  function buyers(saved: ReviewSettings, at: Date): Promise<Candidate[]> {
    const dueBy = new Date(at.getTime() - saved.askAfterDays * day);
    const from = new Date(dueBy.getTime() - reviewMailTimes.recent);
    // The order is on their account, or was checked out signed out with
    // the address their account has confirmed.
    const theirs = sql`(${orders.userId} = ${users.id} or (${orders.userId} is null and lower(${orders.email}) = lower(${users.email})))`;
    return db
      .selectDistinct({
        userId: users.id,
        email: users.email,
        name: users.name,
        kind: sql<"product">`'product'`,
        id: products.id,
        title: products.title,
      })
      .from(orders)
      .innerJoin(items, eq(items.orderId, orders.id))
      .innerJoin(products, eq(products.id, items.productId))
      .innerJoin(users, theirs)
      .where(
        and(
          account,
          askable,
          eq(products.status, "active"),
          // A course's product is asked about as its course, once finished.
          inArray(products.kind, [...reviewedProductKinds]),
          isNull(items.revokedAt),
          inArray(orders.status, [...owningStatuses]),
          isNull(orders.cancelledAt),
          isNull(orders.suspendedAt),
          sql`${orders.paidAt} <= ${dueBy.toISOString()}::timestamptz`,
          sql`${orders.paidAt} > ${from.toISOString()}::timestamptz`,
          sql`not exists (select 1 from ${reviewAsks} where ${reviewAsks.userId} = ${users.id} and ${reviewAsks.productId} = ${products.id})`,
          sql`not exists (select 1 from ${reviews} where ${reviews.userId} = ${users.id} and ${reviews.productId} = ${products.id})`,
        ),
      )
      .limit(reviewMailTimes.batch);
  }

  /** Students who finished in the window, and haven't an ask yet. */
  function finishers(at: Date): Promise<Candidate[]> {
    const from = new Date(at.getTime() - reviewMailTimes.recent);
    return db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        kind: sql<"course">`'course'`,
        id: courses.id,
        title: courses.title,
      })
      .from(courseEnrolments)
      .innerJoin(courses, eq(courses.id, courseEnrolments.courseId))
      .innerJoin(users, eq(users.id, courseEnrolments.userId))
      .where(
        and(
          account,
          askable,
          eq(courses.status, "published"),
          // Not staff, and a store order's enrolment while its line stands.
          studentEnrolment(courseEnrolments),
          sql`${courseEnrolments.firstCompletedAt} > ${from.toISOString()}::timestamptz`,
          sql`${courseEnrolments.firstCompletedAt} <= ${at.toISOString()}::timestamptz`,
          sql`not exists (select 1 from ${reviewAsks} where ${reviewAsks.userId} = ${users.id} and ${reviewAsks.courseId} = ${courses.id})`,
          sql`not exists (select 1 from ${reviews} where ${reviews.userId} = ${users.id} and ${reviews.courseId} = ${courses.id})`,
        ),
      )
      .orderBy(desc(courseEnrolments.firstCompletedAt))
      .limit(reviewMailTimes.batch);
  }

  /**
   * One person's due asks, claimed in one statement under one email's id
   * (`email_group`): a second run, or a second server at the same moment,
   * waits on these rows and then finds them, so one person's asks are
   * never split between two emails. The rows go in one order, so two
   * claims never wait on each other. Returns the asks this run made, in
   * the order the email lists them.
   */
  async function claim(things: Candidate[], at: Date) {
    const group = crypto.randomUUID();
    const sorted = [...things].sort(byThing);
    const made = await db
      .insert(reviewAsks)
      .values(
        sorted.map((to) => ({
          id: crypto.randomUUID(),
          userId: to.userId,
          kind: to.kind,
          productId: to.kind === "product" ? to.id : null,
          courseId: to.kind === "course" ? to.id : null,
          emailStatus: "claimed",
          emailGroup: group,
          emailTries: 1,
          emailTriedAt: at,
          createdAt: at,
        })),
      )
      .onConflictDoNothing()
      .returning({
        id: reviewAsks.id,
        productId: reviewAsks.productId,
        courseId: reviewAsks.courseId,
      });
    const mine = new Map(
      made.map((row) => [row.productId ?? row.courseId ?? "", row.id]),
    );
    return {
      group,
      asks: sorted.flatMap((to) => {
        const askId = mine.get(to.id);
        return askId ? [{ askId, to }] : [];
      }),
    };
  }

  /** Sends one email for a person's claimed asks, and records how it went. */
  async function transmit(
    run: ReviewMailRun,
    group: string,
    asks: { askId: string; to: Candidate }[],
    tries: number,
  ) {
    const things = asks.map((each) => each.to);
    const askIds = asks.map((each) => each.askId);
    const [to] = things;
    const words = askWords(things);
    if (!to || !words) return;
    try {
      await send?.(
        {
          kind: "review",
          email: to.email,
          name: firstName(to.name),
          unsubscribeUrl: offLink(to.userId),
          oneClickUrl: oneClick(to.userId),
          ...words,
        },
        // The provider sends one email per key, however often a retry posts it.
        { idempotencyKey: reviewAskKey(group) },
      );
      await db
        .update(reviewAsks)
        .set({ emailStatus: "sent", emailedAt: now() })
        .where(inArray(reviewAsks.id, askIds));
      run.sent++;
    } catch (error) {
      const again =
        emailFailureRetryable(error) && tries < reviewMailTimes.tries;
      if (!again) {
        await db
          .update(reviewAsks)
          .set({ emailStatus: "failed" })
          .where(inArray(reviewAsks.id, askIds));
        run.failed++;
      }
      logger?.warn(
        {
          emailGroup: group,
          errorName: error instanceof Error ? error.name : "Error",
        },
        again
          ? "A review request wasn't sent; a later run tries again"
          : "A review request wasn't sent",
      );
    }
  }

  /**
   * Claimed emails no run finished, tried again whole: the same email, its
   * asks in the same order under the same key, so the provider sends it
   * once however often it's posted. Asks that no longer apply are let go
   * first (`skipped`); with none left, nothing is sent.
   */
  async function retries(run: ReviewMailRun, at: Date) {
    const stale = new Date(at.getTime() - reviewMailTimes.retryAfter);
    const claimed = (group: string) =>
      and(
        eq(reviewAsks.emailGroup, group),
        eq(reviewAsks.emailStatus, "claimed"),
      );
    const due = await db
      .selectDistinct({
        group: reviewAsks.emailGroup,
        tries: reviewAsks.emailTries,
      })
      .from(reviewAsks)
      .where(
        and(
          eq(reviewAsks.emailStatus, "claimed"),
          lt(reviewAsks.emailTriedAt, stale),
          isNotNull(reviewAsks.emailGroup),
        ),
      )
      .limit(reviewMailTimes.batch);
    for (const { group, tries } of due) {
      if (!group) continue;
      if (tries >= reviewMailTimes.tries) {
        const given = await db
          .update(reviewAsks)
          .set({ emailStatus: "failed" })
          .where(claimed(group))
          .returning({ id: reviewAsks.id });
        if (given.length) run.failed++;
        continue;
      }
      // Only the run that moves the try on sends it.
      const mine = await db
        .update(reviewAsks)
        .set({ emailTries: tries + 1, emailTriedAt: at })
        .where(and(claimed(group), eq(reviewAsks.emailTries, tries)))
        .returning({ id: reviewAsks.id });
      if (!mine.length) continue;
      const rows = await db
        .select({
          askId: reviewAsks.id,
          productId: reviewAsks.productId,
          courseId: reviewAsks.courseId,
          userId: users.id,
          email: users.email,
          name: users.name,
          productTitle: products.title,
          courseTitle: courses.title,
          applies: stillAsked,
        })
        .from(reviewAsks)
        .innerJoin(users, eq(users.id, reviewAsks.userId))
        .leftJoin(products, eq(products.id, reviewAsks.productId))
        .leftJoin(courses, eq(courses.id, reviewAsks.courseId))
        .where(claimed(group));
      const asks: { askId: string; to: Candidate }[] = [];
      const gone: string[] = [];
      for (const row of rows) {
        const id = row.productId ?? row.courseId;
        const title = row.productTitle ?? row.courseTitle;
        if (row.applies !== true || !id || !title) {
          gone.push(row.askId);
          continue;
        }
        asks.push({
          askId: row.askId,
          to: {
            userId: row.userId,
            email: row.email,
            name: row.name,
            kind: row.productId ? "product" : "course",
            id,
            title,
          },
        });
      }
      if (gone.length)
        await db
          .update(reviewAsks)
          .set({ emailStatus: "skipped" })
          .where(inArray(reviewAsks.id, gone));
      asks.sort((a, b) => byThing(a.to, b.to));
      await transmit(run, group, asks, tries + 1);
    }
  }

  /** Tells the reviewers of reviews hidden since the last run. */
  async function notices(run: ReviewMailRun, at: Date) {
    const untold: SQL | undefined = and(
      isNotNull(reviews.hiddenAt),
      isNull(reviews.hiddenToldAt),
    );
    const rows = await db
      .select({
        id: reviews.id,
        hiddenAt: reviews.hiddenAt,
        reason: reviews.hiddenReason,
        productId: reviews.productId,
        courseId: reviews.courseId,
        userId: users.id,
        email: users.email,
        name: users.name,
        productTitle: products.title,
        courseTitle: courses.title,
      })
      .from(reviews)
      .innerJoin(users, eq(users.id, reviews.userId))
      .leftJoin(products, eq(products.id, reviews.productId))
      .leftJoin(courses, eq(courses.id, reviews.courseId))
      .where(and(untold, eq(users.emailVerified, true), deliverable))
      .limit(reviewMailTimes.batch);
    for (const row of rows) {
      // Told once: the run that marks it is the one that sends.
      const [mine] = await db
        .update(reviews)
        .set({ hiddenToldAt: at })
        .where(and(eq(reviews.id, row.id), untold))
        .returning({ id: reviews.id });
      if (!mine) continue;
      const title = row.productTitle ?? row.courseTitle ?? "the community";
      try {
        await send?.(
          {
            kind: "review",
            email: row.email,
            name: firstName(row.name),
            url: `${origin}${reviewWritePath()}`,
            subject: `Your review of ${title} was hidden`,
            body: `A moderator hid your review of ${title}, so it no longer shows on the site or counts towards the rating.\n\nTheir reason: ${row.reason}\n\nYour review wasn't changed. If you think this is a mistake, get in touch with us.`,
          },
          {
            idempotencyKey: `review-hidden-${row.id}-${row.hiddenAt?.getTime() ?? 0}`,
          },
        );
        run.sent++;
      } catch (error) {
        // A busy provider: the next run tells them, with the same key.
        if (emailFailureRetryable(error))
          await db
            .update(reviews)
            .set({ hiddenToldAt: null })
            .where(and(eq(reviews.id, row.id), isNotNull(reviews.hiddenAt)));
        else run.failed++;
        logger?.warn(
          {
            reviewId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A hidden review's notice wasn't sent",
        );
      }
    }
  }

  return {
    /** One run: this window's asks, earlier ones to retry, and notices. */
    async tick(): Promise<ReviewMailRun> {
      const run: ReviewMailRun = { sent: 0, failed: 0 };
      if (!ready || !send) return run;
      const at = now();
      await notices(run, at);
      const saved = await settings();
      if (!saved.askByEmail) return run;
      await retries(run, at);
      // One email per person, for everything of theirs that's due.
      const byPerson = new Map<string, Candidate[]>();
      for (const to of [...(await finishers(at)), ...(await buyers(saved, at))])
        byPerson.set(to.userId, [...(byPerson.get(to.userId) ?? []), to]);
      for (const things of byPerson.values()) {
        const { group, asks } = await claim(things, at);
        await transmit(run, group, asks, 1);
      }
      return run;
    },
  };
}
