import {
  affiliateCodeSchema,
  isSampleData,
  parseCampaignTag,
} from "@repo/contracts";
import { and, type Database, eq, schema, sql } from "@repo/db";
import { parse } from "hono/utils/cookie";
import type { Logger } from "../../lib/logger.js";
import type { AnalyticsSink } from "../analytics/analytics.js";

// The first-party cookie a visit through an affiliate's link sets. The server
// sets it (HttpOnly), so browsers that cap script-set cookies at a few days
// keep it for the configured number of days.
export const referralCookie = "affiliate_ref";

// The cookie holds the code, and the campaign tag after a dot when the link
// had one: "ada-1f2e3d" or "ada-1f2e3d.newsletter". Neither may contain a
// dot, so the split is unambiguous.
export type Referral = { code: string; tag: string | null };
export function referralCookieValue({ code, tag }: Referral) {
  return tag ? `${code}.${tag}` : code;
}
export function readReferral(
  cookieHeader: string | null | undefined,
): Referral | null {
  if (!cookieHeader) return null;
  const value = parse(cookieHeader, referralCookie)[referralCookie] ?? "";
  const [code, tag] = value.split(".", 2);
  const parsed = affiliateCodeSchema.safeParse(code);
  return parsed.success
    ? { code: parsed.data, tag: parseCampaignTag(tag) }
    : null;
}
export function referralCode(cookieHeader: string | null | undefined) {
  return readReferral(cookieHeader)?.code ?? null;
}

type Options = {
  analytics: AnalyticsSink;
  logger: Pick<Logger, "warn">;
  now: () => Date;
  // Looks at a new referral for signs of self-referral.
  checkReferral?: (
    affiliateId: string,
    organizationId: string,
    referredUserId: string,
  ) => Promise<void>;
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
    // The demo seed's affiliate (PRD 85) is made up, so it refers nobody,
    // even from a referral cookie written by hand.
    if (!row || isSampleData(row.id)) return null;
    return row;
  }

  return {
    liveAffiliate,
    // Counts a visit through an approved affiliate's link, under its
    // campaign tag.
    async countVisit(affiliateId: string, tag: string | null) {
      const day = options.now().toISOString().slice(0, 10);
      await db
        .insert(schema.affiliateVisits)
        .values({ affiliateId, day, tag: tag ?? "", visits: 1 })
        .onConflictDoUpdate({
          target: [
            schema.affiliateVisits.affiliateId,
            schema.affiliateVisits.day,
            schema.affiliateVisits.tag,
          ],
          set: { visits: sql`${schema.affiliateVisits.visits} + 1` },
        });
    },
    // Runs after Better Auth commits a new account.
    async recordSignup(userId: string, referral: Referral | null) {
      const affiliate = await liveAffiliate(referral?.code);
      if (!affiliate || affiliate.userId === userId) return;
      const [row] = await db
        .insert(schema.affiliateSignups)
        .values({ userId, affiliateId: affiliate.id, tag: referral?.tag })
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
    // attribution is never replaced. The campaign tag comes with whichever
    // touch won. A new referral is then checked for self-referral signs.
    async attributeOrganization(
      organizationId: string,
      creatorId: string,
      referral: Referral | null,
    ) {
      const [signup] = await db
        .select({
          id: schema.affiliates.id,
          userId: schema.affiliates.userId,
          tag: schema.affiliateSignups.tag,
        })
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
      const cookie = await liveAffiliate(referral?.code);
      const chosen = [
        signup && { ...signup, source: "signup" },
        cookie && { ...cookie, tag: referral?.tag ?? null, source: "cookie" },
      ].find((candidate) => candidate && candidate.userId !== creatorId);
      if (!chosen) return null;
      const [row] = await db
        .insert(schema.affiliateReferrals)
        .values({
          organizationId,
          affiliateId: chosen.id,
          referredUserId: creatorId,
          source: chosen.source,
          tag: chosen.tag,
        })
        .onConflictDoNothing()
        .returning({ affiliateId: schema.affiliateReferrals.affiliateId });
      // The referral stands either way; a failed check only loses its flags.
      if (row && options.checkReferral)
        await options
          .checkReferral(row.affiliateId, organizationId, creatorId)
          .catch((error) =>
            options.logger.warn(
              { errorName: error instanceof Error ? error.name : "Error" },
              "Affiliate referral check failed",
            ),
          );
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
