/*
 * The counts behind the Social proof block (PRD 95, part B). Only real
 * people: verified sign-ups who aren't banned, and organisations paying
 * for a plan (a live subscription, or a prepaid term from the store). The
 * demo's sample people and organisations (`sample_` ids) never count.
 * Below a floor the answer is null, and above it rounded down, so the
 * exact figure never leaves the server. Kept for a few minutes: a busy
 * page doesn't count the user table on every view.
 */
import {
  paidPlanIds,
  type SocialProofCounts,
  sampleDataPrefix,
  socialProofShown,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  notLike,
  schema,
  sql,
} from "@repo/db";

/** Subscriptions that pay: Stripe still collects on a past-due one. */
const payingStatuses = ["active", "past_due"];
const notSample = `${sampleDataPrefix}%`;

export function createSocialProof(
  db: Database,
  { now = () => new Date(), keepMs = 5 * 60_000 } = {},
) {
  let kept: { at: number; counts: Promise<SocialProofCounts> } | null = null;

  async function count(): Promise<SocialProofCounts> {
    const at = now();
    const [signups] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.user)
      .where(
        and(
          eq(schema.user.emailVerified, true),
          eq(schema.user.banned, false),
          notLike(schema.user.id, notSample),
        ),
      );
    // One row per paying organisation, whichever way it pays.
    const subscribed = db
      .select({ id: schema.subscriptions.organizationId })
      .from(schema.subscriptions)
      .where(
        and(
          inArray(schema.subscriptions.status, payingStatuses),
          inArray(schema.subscriptions.plan, [...paidPlanIds]),
          notLike(schema.subscriptions.organizationId, notSample),
        ),
      );
    const prepaid = db
      .select({ id: schema.planGrants.organizationId })
      .from(schema.planGrants)
      .where(
        and(
          isNull(schema.planGrants.revokedAt),
          lte(schema.planGrants.startsAt, at),
          gt(schema.planGrants.endsAt, at),
          notLike(schema.planGrants.organizationId, notSample),
        ),
      );
    const paying = subscribed.union(prepaid).as("paying");
    const [customers] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(paying);
    return {
      signups: socialProofShown("signups", Number(signups?.n ?? 0)),
      customers: socialProofShown("customers", Number(customers?.n ?? 0)),
    };
  }

  return {
    /** The shown counts, kept for `keepMs`; a failed count isn't kept. */
    get(): Promise<SocialProofCounts> {
      const at = now().getTime();
      if (kept && at - kept.at < keepMs) return kept.counts;
      const counts = count();
      kept = { at, counts };
      counts.catch(() => {
        if (kept?.counts === counts) kept = null;
      });
      return counts;
    },
  };
}
export type SocialProofService = ReturnType<typeof createSocialProof>;
