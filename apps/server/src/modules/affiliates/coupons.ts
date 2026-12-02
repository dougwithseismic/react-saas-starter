import { randomUUID } from "node:crypto";
import {
  type AffiliateCoupon,
  type CouponList,
  couponCodeSchema,
  couponLimit,
  describeDiscount,
  isSampleData,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  ne,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { PromotionGateway } from "../billing/stripe.js";

const notFound = () =>
  new HTTPException(404, { message: "That code doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });
const unavailable = () =>
  new HTTPException(503, {
    message: "Coupon codes need Stripe, which isn't set up yet",
  });

type Options = {
  // null while Stripe isn't configured: codes can be listed, not made.
  promotions: PromotionGateway | null;
  logger: Pick<Logger, "warn" | "error">;
  now: () => Date;
  // Looks at a referral a code just made for signs of self-referral, as a
  // sign-up through a link is (flags.ts). Runs after the webhook commits.
  checkReferral?: (
    affiliateId: string,
    organizationId: string,
    referredUserId: string,
  ) => void;
};
type Writer = Pick<Database, "select" | "insert" | "update">;
export type Coupons = ReturnType<typeof createCoupons>;

// Coupon codes (PRD 45). A code is a Stripe promotion code on the coupon for
// the affiliate's group's discount. Billing's invoice listener reads the code
// off a paid invoice (commissions.ts), so a customer who types it is credited
// to the affiliate without a cookie.
export function createCoupons(db: Database, options: Options) {
  const { promotions, logger, now, checkReferral } = options;

  // Turns Stripe's failures into answers a person can act on.
  async function stripe<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const code = stripeErrorCode(error);
      if (code === "resource_missing") throw error;
      if (code === "resource_already_exists")
        throw conflict("That code is taken");
      logger.error(
        {
          provider: "stripe",
          errorName: error instanceof Error ? error.name : "Error",
          errorCode: code,
        },
        "Stripe coupon request failed",
      );
      throw new HTTPException(502, {
        message: "Stripe could not complete the request. Try again shortly.",
      });
    }
  }

  async function group(affiliateId: string) {
    const [row] = await db
      .select({
        affiliateId: schema.affiliates.id,
        status: schema.affiliates.status,
        groupId: schema.affiliateGroups.id,
        groupName: schema.affiliateGroups.name,
        discount: schema.affiliateGroups.couponDiscount,
        stripeCouponId: schema.affiliateGroups.stripeCouponId,
      })
      .from(schema.affiliates)
      .innerJoin(
        schema.affiliateGroups,
        eq(schema.affiliateGroups.id, schema.affiliates.groupId),
      )
      .where(eq(schema.affiliates.id, affiliateId))
      .limit(1);
    return row ?? null;
  }

  async function list(affiliateId: string): Promise<CouponList> {
    const [owner, rows] = await Promise.all([
      group(affiliateId),
      db
        .select({
          coupon: schema.affiliateCoupons,
          customers: count(schema.affiliateReferrals.organizationId),
        })
        .from(schema.affiliateCoupons)
        .leftJoin(
          schema.affiliateReferrals,
          eq(schema.affiliateReferrals.couponId, schema.affiliateCoupons.id),
        )
        .where(eq(schema.affiliateCoupons.affiliateId, affiliateId))
        .groupBy(schema.affiliateCoupons.id)
        .orderBy(desc(schema.affiliateCoupons.createdAt)),
    ]);
    return {
      coupons: rows.map(({ coupon, customers }) => dto(coupon, customers)),
      discount: owner?.discount ?? null,
      limit: couponLimit,
      available: promotions !== null,
    };
  }

  function dto(
    row: typeof schema.affiliateCoupons.$inferSelect,
    customers: number,
  ): AffiliateCoupon {
    return {
      id: row.id,
      code: row.code,
      discount: row.discount,
      active: row.active,
      customers,
      createdAt: row.createdAt.toISOString(),
      deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
    };
  }

  // The group's Stripe coupon, made with its first code. Two first codes at
  // once share one coupon through Stripe's idempotency key. The id is only
  // kept while the group still has the discount it was made for: an admin
  // changing the discount meanwhile wins, and this code goes on the coupon it
  // was made for, which its row records.
  async function couponFor(
    owner: NonNullable<Awaited<ReturnType<typeof group>>>,
    gateway: PromotionGateway,
  ) {
    const discount = owner.discount;
    if (!discount)
      throw conflict("This affiliate's group has codes turned off");
    if (owner.stripeCouponId) return { id: owner.stripeCouponId, discount };
    const id = await stripe(() =>
      gateway.createCoupon({
        groupId: owner.groupId,
        name: `${owner.groupName}: ${describeDiscount(discount)}`,
        percentOff: discount.percentOff,
        months: discount.months,
      }),
    );
    await db
      .update(schema.affiliateGroups)
      .set({ stripeCouponId: id })
      .where(
        and(
          eq(schema.affiliateGroups.id, owner.groupId),
          isNull(schema.affiliateGroups.stripeCouponId),
          sql`${schema.affiliateGroups.couponDiscount} = ${JSON.stringify(discount)}::jsonb`,
        ),
      );
    return { id, discount };
  }

  // Forgets a group's coupon someone deleted in Stripe, so the next code
  // makes a new one instead of failing for good.
  async function forgetCoupon(groupId: string, couponId: string) {
    await db
      .update(schema.affiliateGroups)
      .set({ stripeCouponId: null })
      .where(
        and(
          eq(schema.affiliateGroups.id, groupId),
          eq(schema.affiliateGroups.stripeCouponId, couponId),
        ),
      );
  }

  async function create(
    affiliateId: string,
    typed: string,
    createdBy: string | null,
  ): Promise<AffiliateCoupon> {
    if (!promotions) throw unavailable();
    const code = couponCodeSchema.parse(typed);
    const owner = await group(affiliateId);
    if (!owner)
      throw new HTTPException(404, { message: "That affiliate doesn't exist" });
    if (owner.status !== "approved")
      throw conflict("Only an approved affiliate can have codes");
    // A code for the demo seed's affiliate (PRD 85) would credit real buyers.
    if (isSampleData(affiliateId))
      throw conflict("The demo's sample affiliate can't have codes");
    const [taken] = await db
      .select({ affiliateId: schema.affiliateCoupons.affiliateId })
      .from(schema.affiliateCoupons)
      .where(eq(schema.affiliateCoupons.code, code))
      .limit(1);
    if (taken) throw conflict("That code is taken");
    const [mine] = await db
      .select({ total: count() })
      .from(schema.affiliateCoupons)
      .where(eq(schema.affiliateCoupons.affiliateId, affiliateId));
    if ((mine?.total ?? 0) >= couponLimit)
      throw conflict(`An affiliate can have ${couponLimit} codes`);
    let coupon = await couponFor(owner, promotions);
    const promote = () =>
      stripe(() =>
        promotions.createPromotionCode({
          couponId: coupon.id,
          code,
          affiliateId,
        }),
      );
    let promotionId: string;
    try {
      promotionId = await promote();
    } catch (error) {
      if (stripeErrorCode(error) !== "resource_missing") throw error;
      await forgetCoupon(owner.groupId, coupon.id);
      coupon = await couponFor({ ...owner, stripeCouponId: null }, promotions);
      promotionId = await stripe(promote);
    }
    try {
      const [row] = await db
        .insert(schema.affiliateCoupons)
        .values({
          id: randomUUID(),
          affiliateId,
          code,
          stripePromotionCodeId: promotionId,
          stripeCouponId: coupon.id,
          discount: coupon.discount,
          createdBy,
        })
        .returning();
      return dto(row as typeof schema.affiliateCoupons.$inferSelect, 0);
    } catch (error) {
      // The same request twice: Stripe's idempotency key returned the same
      // promotion code, which the first request stored.
      if (isUniqueViolation(error)) throw conflict("That code is taken");
      // Don't leave a code in Stripe that gives the discount and credits
      // nobody.
      await promotions
        .setPromotionCodeActive(promotionId, false)
        .catch(() =>
          logger.error(
            { provider: "stripe", promotionId },
            "A coupon code was made in Stripe but not saved; turn it off there",
          ),
        );
      throw error;
    }
  }

  async function setActive(
    affiliateId: string,
    couponId: string,
    active: boolean,
  ): Promise<AffiliateCoupon> {
    if (!promotions) throw unavailable();
    const [row] = await db
      .select({
        coupon: schema.affiliateCoupons,
        status: schema.affiliates.status,
      })
      .from(schema.affiliateCoupons)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateCoupons.affiliateId),
      )
      .where(
        and(
          eq(schema.affiliateCoupons.id, couponId),
          eq(schema.affiliateCoupons.affiliateId, affiliateId),
        ),
      )
      .limit(1);
    if (!row) throw notFound();
    if (active && row.status !== "approved")
      throw conflict("Only an approved affiliate's codes can be turned on");
    if (row.coupon.active !== active)
      await stripe(() =>
        promotions.setPromotionCodeActive(
          row.coupon.stripePromotionCodeId,
          active,
        ),
      );
    const [updated] = await db
      .update(schema.affiliateCoupons)
      .set({ active, deactivatedAt: active ? null : now() })
      .where(eq(schema.affiliateCoupons.id, couponId))
      .returning();
    const [used] = await db
      .select({ total: count() })
      .from(schema.affiliateReferrals)
      .where(eq(schema.affiliateReferrals.couponId, couponId));
    return dto(
      updated as typeof schema.affiliateCoupons.$inferSelect,
      used?.total ?? 0,
    );
  }

  // Turns off in Stripe every code whose affiliate is no longer approved:
  // suspended, closed or with a deleted account. Runs after a decision and
  // every few minutes, so a call Stripe refused is tried again.
  async function sweep() {
    if (!promotions) return 0;
    const rows = await db
      .select({
        id: schema.affiliateCoupons.id,
        promotionId: schema.affiliateCoupons.stripePromotionCodeId,
      })
      .from(schema.affiliateCoupons)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateCoupons.affiliateId),
      )
      .where(
        and(
          eq(schema.affiliateCoupons.active, true),
          ne(schema.affiliates.status, "approved"),
        ),
      );
    let done = 0;
    for (const row of rows) {
      try {
        await promotions.setPromotionCodeActive(row.promotionId, false);
        await db
          .update(schema.affiliateCoupons)
          .set({ active: false, deactivatedAt: now() })
          .where(eq(schema.affiliateCoupons.id, row.id));
        done++;
      } catch (error) {
        logger.warn(
          {
            couponId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Couldn't turn off a coupon code in Stripe; will try again",
        );
      }
    }
    return done;
  }

  // Credits an organisation to the affiliate whose code its paid invoice
  // used. A code beats a cookie or a sign-up link, but only before the
  // organisation's first payment: an attribution that has earned stays.
  // Nobody is credited for their own organisation, and a referral an admin
  // reversed stays reversed for that affiliate. Returns the self-referral
  // check to run after commit when the organisation is newly theirs.
  async function attribute(
    tx: Writer,
    organizationId: string,
    promotionCodes: string[],
  ): Promise<(() => void) | undefined> {
    if (!promotionCodes.length) return;
    const [code] = await tx
      .select({
        id: schema.affiliateCoupons.id,
        affiliateId: schema.affiliateCoupons.affiliateId,
        userId: schema.affiliates.userId,
      })
      .from(schema.affiliateCoupons)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateCoupons.affiliateId),
      )
      .where(
        and(
          inArray(
            schema.affiliateCoupons.stripePromotionCodeId,
            promotionCodes,
          ),
          eq(schema.affiliates.status, "approved"),
        ),
      )
      .limit(1);
    if (!code) return;
    if (code.userId) {
      const [own] = await tx
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(
          and(
            eq(schema.member.organizationId, organizationId),
            eq(schema.member.userId, code.userId),
          ),
        )
        .limit(1);
      if (own) return;
    }
    const [current] = await tx
      .select({
        affiliateId: schema.affiliateReferrals.affiliateId,
        firstPaidAt: schema.affiliateReferrals.firstPaidAt,
        voidedAt: schema.affiliateReferrals.voidedAt,
        referredUserId: schema.affiliateReferrals.referredUserId,
      })
      .from(schema.affiliateReferrals)
      .where(eq(schema.affiliateReferrals.organizationId, organizationId))
      .for("update")
      .limit(1);
    if (current?.firstPaidAt) return;
    const same = current?.affiliateId === code.affiliateId;
    if (same && current?.voidedAt) return;
    const values = {
      affiliateId: code.affiliateId,
      source: "coupon",
      couponId: code.id,
      voidedAt: null,
      // A link's campaign tag stays when the code is the same affiliate's.
      ...(same ? {} : { tag: null }),
    };
    const check = (referredUserId: string | null) =>
      checkReferral && referredUserId && !same
        ? () => checkReferral(code.affiliateId, organizationId, referredUserId)
        : undefined;
    if (current) {
      await tx
        .update(schema.affiliateReferrals)
        .set(values)
        .where(eq(schema.affiliateReferrals.organizationId, organizationId));
      return check(current.referredUserId);
    }
    const [owner] = await tx
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, organizationId),
          eq(schema.member.role, "owner"),
        ),
      )
      .limit(1);
    // Another invoice of the same organisation may credit it first.
    const [made] = await tx
      .insert(schema.affiliateReferrals)
      .values({
        organizationId,
        referredUserId: owner?.userId ?? null,
        ...values,
      })
      .onConflictDoNothing({
        target: schema.affiliateReferrals.organizationId,
      })
      .returning({ organizationId: schema.affiliateReferrals.organizationId });
    return made ? check(owner?.userId ?? null) : undefined;
  }

  return { list, create, setActive, sweep, attribute };
}

function stripeErrorCode(error: unknown) {
  return typeof error === "object" && error && "code" in error
    ? String(error.code)
    : undefined;
}
