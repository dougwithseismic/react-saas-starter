/*
 * Newsletter referrals (PRD 100, part B). Each subscriber has a link
 * (/newsletter?friend=<code>) and a page, opened from the token in their
 * emails, showing their own count and rewards; there is no public list.
 * Someone who signs up through a link counts once they confirm (double
 * opt-in). Self-referrals (the same mailbox, +tags and Gmail's dots
 * included) and disposable domains are refused. Each milestone's reward is
 * granted once per subscriber and audited.
 *
 * Referrals are separate from affiliates (PRD 21): they never touch
 * commissions, payouts or the affiliate `ref` cookie.
 */
import {
  type GrowOverview,
  isDisposableEmail,
  mailboxOf,
  type ReferralPage,
  type ReferralReward,
  type ReferralRewardInput,
  type ReferralRewardKind,
  referralCodeSchema,
  referralLimits,
  referralParam,
  referralRewardInputSchema,
} from "@repo/contracts";
import { and, asc, count, type Database, eq, lte, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { Audience } from "../audience/service.js";
import type { Audit } from "../audit/service.js";
import { newsletterActor, readSettings, settingsId } from "./service.js";

const {
  newsletterReferralCodes: codes,
  newsletterReferrals: referrals,
  newsletterReferralRewards: rewards,
  newsletterReferralGrants: grants,
  newsletterSettings: settingsTable,
  subscribers,
  downloads,
  courses,
  courseEnrolments: enrolments,
  user,
} = schema;
type RewardRow = typeof rewards.$inferSelect;

const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
const newCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
};
const notFound = () =>
  new HTTPException(404, { message: "That link has expired or is wrong." });

export type ReferralsDeps = {
  origin: string;
  audience: Pick<Audience, "byUnsubscribeToken">;
  audit?: Pick<Audit, "record">;
  analytics?: AnalyticsSink;
  logger: Pick<Logger, "warn">;
  now?: () => Date;
};

export function createReferrals(db: Database, deps: ReferralsDeps) {
  const { audience, audit, logger, now = () => new Date() } = deps;
  const origin = deps.origin.replace(/\/$/, "");
  // Courses are made after the newsletter; the app hands their enrolment
  // over once they exist.
  let enrol:
    | ((courseId: string, input: { email: string }) => Promise<unknown>)
    | null = null;

  const rewardDto = (row: RewardRow, granted = 0): ReferralReward => ({
    id: row.id,
    referrals: row.referrals,
    kind: row.kind as ReferralRewardKind,
    title: row.title,
    message: row.message,
    downloadId: row.downloadId,
    courseId: row.courseId,
    code: row.code,
    enabled: row.enabled,
    granted,
  });

  async function isOn() {
    return (await readSettings(db)).referralsOn;
  }

  async function confirmedCount(referrerId: string) {
    const [row] = await db
      .select({ value: count() })
      .from(referrals)
      .where(
        and(
          eq(referrals.referrerId, referrerId),
          eq(referrals.status, "confirmed"),
        ),
      );
    return row?.value ?? 0;
  }

  /**
   * Grants every milestone the referrer has reached and doesn't have yet,
   * once each (the unique index), and audits each new grant. Only while
   * referrals are on, and only to a referrer who is still subscribed.
   */
  async function grantDue(referrerId: string) {
    const [referrer] = await db
      .select({ status: subscribers.status })
      .from(subscribers)
      .where(eq(subscribers.id, referrerId));
    if (referrer?.status !== "confirmed" || !(await isOn())) return [];
    const reached = await confirmedCount(referrerId);
    if (!reached) return [];
    const due = await db
      .select()
      .from(rewards)
      .where(and(eq(rewards.enabled, true), lte(rewards.referrals, reached)));
    if (!due.length) return [];
    const added = await db
      .insert(grants)
      .values(
        due.map((reward) => ({
          id: crypto.randomUUID(),
          subscriberId: referrerId,
          rewardId: reward.id,
          grantedAt: now(),
        })),
      )
      .onConflictDoNothing()
      .returning({ rewardId: grants.rewardId });
    for (const { rewardId } of added) {
      const reward = due.find((row) => row.id === rewardId);
      await audit?.record({
        ...newsletterActor,
        action: "newsletter.reward_granted",
        targetType: "referral_reward",
        targetId: rewardId,
        targetLabel: reward?.title ?? null,
        // The subscriber's id, not their address.
        details: {
          subscriberId: referrerId,
          referrals: reached,
          kind: reward?.kind,
        },
      });
    }
    return added;
  }

  async function codeFor(subscriberId: string) {
    const existing = async () =>
      (
        await db
          .select({ code: codes.code })
          .from(codes)
          .where(eq(codes.subscriberId, subscriberId))
      )[0]?.code;
    const found = await existing();
    if (found) return found;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        const [made] = await db
          .insert(codes)
          .values({ subscriberId, code: newCode(), createdAt: now() })
          .onConflictDoNothing({ target: codes.subscriberId })
          .returning({ code: codes.code });
        // Nothing made: another request made theirs first.
        const code = made?.code ?? (await existing());
        if (code) return code;
      } catch (error) {
        // Another subscriber has this code: try another.
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new Error("No referral code could be made");
  }

  async function subscriberOf(token: string) {
    const row = await audience.byUnsubscribeToken(token);
    if (!row) throw notFound();
    return row;
  }

  async function page(token: string): Promise<ReferralPage> {
    const subscriber = await subscriberOf(token);
    const on = await isOn();
    if (on) await grantDue(subscriber.id);
    const [link, counts, list, granted] = await Promise.all([
      on && subscriber.status === "confirmed"
        ? codeFor(subscriber.id)
        : Promise.resolve(null),
      db
        .select({ status: referrals.status, value: count() })
        .from(referrals)
        .where(eq(referrals.referrerId, subscriber.id))
        .groupBy(referrals.status),
      db
        .select({
          reward: rewards,
          download: { title: downloads.title, url: downloads.url },
          course: { title: courses.title, slug: courses.slug },
        })
        .from(rewards)
        .leftJoin(downloads, eq(downloads.id, rewards.downloadId))
        .leftJoin(courses, eq(courses.id, rewards.courseId))
        .where(eq(rewards.enabled, true))
        .orderBy(asc(rewards.referrals)),
      db
        .select({ rewardId: grants.rewardId, claimedAt: grants.claimedAt })
        .from(grants)
        .where(eq(grants.subscriberId, subscriber.id)),
    ]);
    const grantOf = new Map(granted.map((row) => [row.rewardId, row]));
    const countOf = (status: string) =>
      counts.find((row) => row.status === status)?.value ?? 0;
    return {
      email: subscriber.email,
      on,
      link: link ? `${origin}/newsletter?${referralParam}=${link}` : null,
      confirmed: countOf("confirmed"),
      pending: countOf("pending"),
      milestones: list.map(({ reward, download, course }) => {
        const grant = grantOf.get(reward.id);
        const unlocked = !!grant;
        return {
          id: reward.id,
          referrals: reward.referrals,
          kind: reward.kind as ReferralRewardKind,
          title: reward.title,
          unlocked,
          message: unlocked ? reward.message || null : null,
          download:
            unlocked && reward.kind === "download" && download?.url
              ? { title: download.title, url: download.url }
              : null,
          code: unlocked && reward.kind === "coupon" ? reward.code : null,
          course:
            unlocked && reward.kind === "course" && course
              ? {
                  title: course.title,
                  slug: course.slug,
                  claimed: !!grant.claimedAt,
                }
              : null,
        };
      }),
    };
  }

  async function overview(): Promise<
    Pick<GrowOverview, "referrals" | "downloads" | "courses">
  > {
    const [on, rows, granted, statuses, [referrers], downloadList, courseList] =
      await Promise.all([
        isOn(),
        db.select().from(rewards).orderBy(asc(rewards.referrals)),
        db
          .select({ rewardId: grants.rewardId, value: count() })
          .from(grants)
          .groupBy(grants.rewardId),
        db
          .select({ status: referrals.status, value: count() })
          .from(referrals)
          .groupBy(referrals.status),
        db
          .select({
            value: sql<number>`count(distinct ${referrals.referrerId})::int`,
          })
          .from(referrals)
          .where(eq(referrals.status, "confirmed")),
        db
          .select({ id: downloads.id, title: downloads.title })
          .from(downloads)
          .orderBy(asc(downloads.title)),
        db
          .select({ id: courses.id, title: courses.title })
          .from(courses)
          .orderBy(asc(courses.title)),
      ]);
    const grantedOf = new Map(granted.map((row) => [row.rewardId, row.value]));
    const statusOf = (status: string) =>
      statuses.find((row) => row.status === status)?.value ?? 0;
    return {
      referrals: {
        on,
        rewards: rows.map((row) => rewardDto(row, grantedOf.get(row.id) ?? 0)),
        totals: {
          referrers: referrers?.value ?? 0,
          confirmed: statusOf("confirmed"),
          pending: statusOf("pending"),
          refused: statusOf("refused"),
          granted: granted.reduce((sum, row) => sum + row.value, 0),
        },
      },
      downloads: downloadList,
      courses: courseList,
    };
  }

  /** The reward's download or course exists, or it's refused. */
  async function checkReward(
    input: ReturnType<typeof referralRewardInputSchema.parse>,
  ) {
    if (input.kind === "download" && input.downloadId) {
      const [found] = await db
        .select({ id: downloads.id })
        .from(downloads)
        .where(eq(downloads.id, input.downloadId));
      if (!found)
        throw new HTTPException(400, { message: "That download was deleted." });
    }
    if (input.kind === "course" && input.courseId) {
      const [found] = await db
        .select({ id: courses.id })
        .from(courses)
        .where(eq(courses.id, input.courseId));
      if (!found)
        throw new HTTPException(400, { message: "That course was deleted." });
    }
    // Only the kind's own field is kept.
    return {
      ...input,
      downloadId: input.kind === "download" ? input.downloadId : null,
      courseId: input.kind === "course" ? input.courseId : null,
      code: input.kind === "coupon" ? input.code : "",
    };
  }
  const milestoneTaken = (error: unknown) =>
    isUniqueViolation(error)
      ? new HTTPException(409, {
          message: "Another milestone has that number of referrals.",
          cause: { code: "CONFLICT" },
        })
      : error;

  return {
    page,
    overview,

    /** Courses hand over their enrolment once they exist. */
    enrolsWith(
      enrolStudent: (
        courseId: string,
        input: { email: string },
      ) => Promise<unknown>,
    ) {
      enrol = enrolStudent;
    },

    /**
     * Registered with the audience: a new signup through a referral link
     * is recorded, refused when it's the referrer's own mailbox or a
     * disposable domain. Only an address that never subscribed before
     * counts, and only while referrals are on.
     */
    async subscribed(signup: {
      id: string;
      email: string;
      fresh: boolean;
      referral: string | null;
    }) {
      try {
        if (!signup.fresh || !signup.referral) return;
        const code = referralCodeSchema.safeParse(signup.referral);
        if (!code.success || !(await isOn())) return;
        // A referrer who has since unsubscribed earns nothing more.
        const [referrer] = await db
          .select({ id: subscribers.id, email: subscribers.email })
          .from(codes)
          .innerJoin(subscribers, eq(subscribers.id, codes.subscriberId))
          .where(
            and(
              eq(codes.code, code.data.toLowerCase()),
              eq(subscribers.status, "confirmed"),
            ),
          );
        if (!referrer || referrer.id === signup.id) return;
        const reason =
          mailboxOf(referrer.email) === mailboxOf(signup.email)
            ? "self"
            : isDisposableEmail(signup.email)
              ? "disposable"
              : null;
        await db
          .insert(referrals)
          .values({
            id: crypto.randomUUID(),
            referrerId: referrer.id,
            referredId: signup.id,
            status: reason ? "refused" : "pending",
            reason,
            createdAt: now(),
          })
          .onConflictDoNothing();
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A newsletter referral wasn't recorded",
        );
      }
    },

    /**
     * Registered with the audience: a referred address confirmed. The
     * referral counts even while referrals are off (it was made while they
     * were on); its rewards wait until they're on again.
     */
    async confirmed(subscriber: { id: string }) {
      try {
        const [counted] = await db
          .update(referrals)
          .set({ status: "confirmed", confirmedAt: now() })
          .where(
            and(
              eq(referrals.referredId, subscriber.id),
              eq(referrals.status, "pending"),
            ),
          )
          .returning({ referrerId: referrals.referrerId });
        if (counted) {
          deps.analytics?.capture(
            "newsletter.referral_converted",
            `referral:${subscriber.id}`,
            { referrer: counted.referrerId },
          );
          await grantDue(counted.referrerId);
        }
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A newsletter referral wasn't counted",
        );
      }
    },

    /**
     * Enrols the subscriber in an unlocked course reward. The course needs
     * an account with the subscriber's address, verified, so the reward
     * reaches the person who earned it.
     */
    async claim(token: string, rewardId: string) {
      const subscriber = await subscriberOf(token);
      const [row] = await db
        .select({ grant: grants, reward: rewards })
        .from(grants)
        .innerJoin(rewards, eq(rewards.id, grants.rewardId))
        .where(
          and(
            eq(grants.subscriberId, subscriber.id),
            eq(grants.rewardId, rewardId),
          ),
        );
      if (row?.reward.kind !== "course" || !row.reward.courseId)
        throw new HTTPException(400, {
          message: "There's no course to claim here.",
        });
      if (!row.grant.claimedAt) {
        const courseId = row.reward.courseId;
        const [account] = await db
          .select({ id: user.id, verified: user.emailVerified })
          .from(user)
          .where(eq(sql`lower(${user.email})`, subscriber.email.toLowerCase()));
        if (!account?.verified)
          throw new HTTPException(400, {
            message: `Make an account with ${subscriber.email} and verify the address, then claim the course here.`,
            cause: { code: "ACCOUNT_NEEDED" },
          });
        if (!enrol)
          throw new HTTPException(503, {
            message: "Courses aren't ready yet.",
          });
        // Someone already enrolled (they bought it, say) keeps how they
        // came in: enrolling again would record them as an admin's grant.
        const [enrolled] = await db
          .select({ id: enrolments.id })
          .from(enrolments)
          .where(
            and(
              eq(enrolments.courseId, courseId),
              eq(enrolments.userId, account.id),
            ),
          );
        if (!enrolled) await enrol(courseId, { email: subscriber.email });
        await db
          .update(grants)
          .set({ claimedAt: now() })
          .where(eq(grants.id, row.grant.id));
        await audit?.record({
          ...newsletterActor,
          action: "newsletter.reward_claimed",
          targetType: "referral_reward",
          targetId: row.reward.id,
          targetLabel: row.reward.title,
          details: {
            subscriberId: subscriber.id,
            courseId,
            alreadyEnrolled: Boolean(enrolled),
          },
        });
      }
      return page(token);
    },

    /* Admin ------------------------------------------------------------ */

    async setOn(actorId: string, on: boolean) {
      const values = { referralsOn: on, updatedBy: actorId, updatedAt: now() };
      await db
        .insert(settingsTable)
        .values({ id: settingsId, ...values })
        .onConflictDoUpdate({ target: settingsTable.id, set: values });
      return { on };
    },

    async createReward(actorId: string, raw: ReferralRewardInput) {
      const [{ value } = { value: 0 }] = await db
        .select({ value: count() })
        .from(rewards);
      if (value >= referralLimits.milestones)
        throw new HTTPException(400, {
          message: `Up to ${referralLimits.milestones} milestones.`,
        });
      const input = await checkReward(referralRewardInputSchema.parse(raw));
      try {
        const [created] = await db
          .insert(rewards)
          .values({
            id: crypto.randomUUID(),
            ...input,
            updatedBy: actorId,
            createdAt: now(),
            updatedAt: now(),
          })
          .returning();
        return rewardDto(created as RewardRow);
      } catch (error) {
        throw milestoneTaken(error);
      }
    },

    async updateReward(actorId: string, id: string, raw: ReferralRewardInput) {
      const input = await checkReward(referralRewardInputSchema.parse(raw));
      try {
        const [saved] = await db
          .update(rewards)
          .set({ ...input, updatedBy: actorId, updatedAt: now() })
          .where(eq(rewards.id, id))
          .returning();
        if (!saved)
          throw new HTTPException(404, {
            message: "That milestone was deleted.",
          });
        return rewardDto(saved);
      } catch (error) {
        throw milestoneTaken(error);
      }
    },

    /** Deletes a milestone; rewards already granted go with it. */
    async deleteReward(id: string) {
      const [removed] = await db
        .delete(rewards)
        .where(eq(rewards.id, id))
        .returning({ id: rewards.id, title: rewards.title });
      if (!removed)
        throw new HTTPException(404, {
          message: "That milestone was deleted.",
        });
      return removed;
    },
  };
}
export type Referrals = ReturnType<typeof createReferrals>;
