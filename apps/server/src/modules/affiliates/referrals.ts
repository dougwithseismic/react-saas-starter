import { affiliateCodeSchema } from "@repo/contracts";
import { and, type Database, eq, schema, sql } from "@repo/db";
import { parse } from "hono/utils/cookie";
import type { Logger } from "../../lib/logger.js";
import type { AnalyticsSink } from "../analytics/analytics.js";

// The first-party cookie a visit through an affiliate's link sets. The server
// sets it (HttpOnly), so browsers that cap script-set cookies at a few days
// keep it for the configured number of days.
export const referralCookie = "affiliate_ref";

export function referralCode(cookieHeader: string | null | undefined) {
  if (!cookieHeader) return null;
  const parsed = affiliateCodeSchema.safeParse(
    parse(cookieHeader, referralCookie)[referralCookie],
  );
  return parsed.success ? parsed.data : null;
}

type Options = {
  analytics: AnalyticsSink;
  logger: Pick<Logger, "warn">;
  now: () => Date;
};
export type Referrals = ReturnType<typeof createReferrals>;

// Visits, sign-ups and organisation attribution. Only approved affiliates
// count, and nobody is attributed to themselves.
export function createReferrals(db: Database, options: Options) {
  async function liveAffiliate(code: string | null | undefined) {
    const parsed = affiliateCodeSchema.safeParse(code);
    if (!parsed.success) return null;
    const [row] = await db
      .select({ id: schema.affiliates.id, userId: schema.affiliates.userId })
      .from(schema.affiliates)
      .where(
        and(
          eq(schema.affiliates.code, parsed.data),
          eq(schema.affiliates.status, "approved"),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  return {
    liveAffiliate,
    // Counts a visit through a link and returns its affiliate, or null when
    // the code isn't an approved affiliate's.
    async recordVisit(code: string) {
      const affiliate = await liveAffiliate(code);
      if (!affiliate) return null;
      const day = options.now().toISOString().slice(0, 10);
      await db
        .insert(schema.affiliateVisits)
        .values({ affiliateId: affiliate.id, day, visits: 1 })
        .onConflictDoUpdate({
          target: [
            schema.affiliateVisits.affiliateId,
            schema.affiliateVisits.day,
          ],
          set: { visits: sql`${schema.affiliateVisits.visits} + 1` },
        });
      return affiliate;
    },
    // Runs after Better Auth commits a new account.
    async recordSignup(userId: string, code: string | null) {
      const affiliate = await liveAffiliate(code);
      if (!affiliate || affiliate.userId === userId) return;
      const [row] = await db
        .insert(schema.affiliateSignups)
        .values({ userId, affiliateId: affiliate.id })
        .onConflictDoNothing()
        .returning({ userId: schema.affiliateSignups.userId });
      if (row)
        options.analytics.capture("affiliate.referred_signup", userId, {
          affiliateId: affiliate.id,
        });
    },
    // Runs after Better Auth creates an organisation. The creator's first
    // touch wins: the affiliate they signed up through, or else the cookie.
    // An affiliate's own organisation is never attributed, and a stored
    // attribution is never replaced.
    async attributeOrganization(
      organizationId: string,
      creatorId: string,
      code: string | null,
    ) {
      const [signup] = await db
        .select({ id: schema.affiliates.id, userId: schema.affiliates.userId })
        .from(schema.affiliateSignups)
        .innerJoin(
          schema.affiliates,
          eq(schema.affiliates.id, schema.affiliateSignups.affiliateId),
        )
        .where(
          and(
            eq(schema.affiliateSignups.userId, creatorId),
            eq(schema.affiliates.status, "approved"),
          ),
        )
        .limit(1);
      const cookie = await liveAffiliate(code);
      const chosen = [
        signup && { ...signup, source: "signup" },
        cookie && { ...cookie, source: "cookie" },
      ].find((candidate) => candidate && candidate.userId !== creatorId);
      if (!chosen) return null;
      const [row] = await db
        .insert(schema.affiliateReferrals)
        .values({
          organizationId,
          affiliateId: chosen.id,
          referredUserId: creatorId,
          source: chosen.source,
        })
        .onConflictDoNothing()
        .returning({ affiliateId: schema.affiliateReferrals.affiliateId });
      return row?.affiliateId ?? null;
    },
    // Runs before Better Auth deletes an account. An affiliate's row stays,
    // because the commissions and payouts on it are the business's records,
    // but it is closed and loses what they told us: website, pitch and
    // payout details. The database unlinks the account itself.
    async closeAccount(userId: string) {
      await db
        .update(schema.affiliates)
        .set({
          status: "closed",
          userId: null,
          website: null,
          pitch: "",
          payoutDetails: "",
        })
        .where(eq(schema.affiliates.userId, userId));
    },
  };
}
