import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { readEnvironment } from "../../src/config/env.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  PromotionGateway,
} from "../../src/modules/billing/stripe.js";

const webhookSecret = "whsec_starter_coupons_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// Coupon codes (PRD 45): a code made in Stripe on the group's discount, a
// paid invoice with it credited to the affiliate (over a cookie, before the
// first payment, never for their own organisation), and codes turned off
// when the affiliate is suspended. Stripe is faked; webhooks are signed.
test("affiliate coupon codes credit the affiliate and stop when they're suspended", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_coupons",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const s = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const up = s.toUpperCase();

  // Stripe, faked: what was made and what was turned off.
  const coupons: string[] = [];
  const active = new Map<string, boolean>();
  const promotions: PromotionGateway = {
    async createCoupon(input) {
      coupons.push(`${input.percentOff}/${input.months}`);
      return `coupon_${s}_${coupons.length}`;
    },
    async createPromotionCode({ code }) {
      const id = `promo_${code}`;
      active.set(id, true);
      return id;
    },
    async setPromotionCodeActive(id, value) {
      active.set(id, value);
    },
  };
  // Invoices whose discounts Stripe sent as bare ids.
  const invoiceCodes = new Map<string, string[]>();
  const fetched: string[] = [];
  const gateway: BillingGateway = {
    async createCustomer() {
      throw new Error("not used");
    },
    async createCheckout() {
      throw new Error("not used");
    },
    async createPortal() {
      throw new Error("not used");
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes(invoiceId) {
      fetched.push(invoiceId);
      return invoiceCodes.get(invoiceId) ?? [];
    },
  };
  const affiliates = createAffiliates(db, env, { promotions });
  const billing = createBilling(db, env, {
    gateway,
    hooks: affiliates.hooks,
  });

  const users = ["ada", "bo", "cy", "di"].map((name) => ({
    id: `${name}-${s}`,
    name,
    email: `${name}-${s}@example.test`,
  }));
  const [ada, bo, cy, di] = users as [
    (typeof users)[0],
    (typeof users)[0],
    (typeof users)[0],
    (typeof users)[0],
  ];
  const groupId = `group-${s}`;
  const adaId = `aff-ada-${s}`;
  const boId = `aff-bo-${s}`;
  const orgs = ["one", "two", "own", "free", "void"].map(
    (name) => `org-${name}-${s}`,
  );
  const [one, two, own, free, voided] = orgs as [
    string,
    string,
    string,
    string,
    string,
  ];
  const events: string[] = [];
  const invoices: string[] = [];

  try {
    await db.insert(schema.user).values(users);
    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: `podcasters-${s}`,
      name: "Podcasters",
      couponDiscount: { percentOff: 20, months: 3 },
    });
    const affiliate = (id: string, userId: string) => ({
      id,
      userId,
      status: "approved",
      code: `${userId}`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db
      .insert(schema.affiliates)
      .values([affiliate(adaId, ada.id), affiliate(boId, bo.id)]);
    // Cy owns one and two; Ada owns her own organisation.
    await db
      .insert(schema.organization)
      .values(orgs.map((id) => ({ id, name: id, slug: id })));
    await db.insert(schema.member).values([
      { id: `m1-${s}`, organizationId: one, userId: cy.id, role: "owner" },
      { id: `m2-${s}`, organizationId: two, userId: di.id, role: "owner" },
      { id: `m3-${s}`, organizationId: own, userId: ada.id, role: "owner" },
      { id: `m4-${s}`, organizationId: free, userId: di.id, role: "owner" },
      { id: `m5-${s}`, organizationId: voided, userId: cy.id, role: "owner" },
    ]);
    // One came through Bo's link. Bo's link to "void" was reversed by an
    // admin over a flag.
    await db.insert(schema.affiliateReferrals).values([
      {
        organizationId: one,
        affiliateId: boId,
        referredUserId: cy.id,
        source: "cookie",
        tag: "spring",
      },
      {
        organizationId: voided,
        affiliateId: boId,
        referredUserId: cy.id,
        source: "cookie",
        voidedAt: new Date(),
      },
    ]);

    // Ada makes codes. The group's coupon is made once, with the first.
    const first = await affiliates.createOwnCoupon(ada.id, `ada${up}`);
    assert.equal(first.coupons[0]?.code, `ADA${up}`);
    assert.deepEqual(first.coupons[0]?.discount, { percentOff: 20, months: 3 });
    assert.deepEqual(first.discount, { percentOff: 20, months: 3 });
    assert.equal(first.available, true);
    await affiliates.createOwnCoupon(ada.id, `ADAX${up}`);
    assert.deepEqual(coupons, ["20/3"]);
    await assert.rejects(
      affiliates.createOwnCoupon(bo.id, `ada${up}`),
      (error: { status?: number }) => error.status === 409,
    );
    const boCode = await affiliates.createOwnCoupon(bo.id, `BO${up}`);
    assert.equal(boCode.coupons.length, 1);

    const fixture = JSON.parse(
      readFileSync(
        new URL("../fixtures/stripe/invoice.paid.json", import.meta.url),
        "utf8",
      ).replaceAll("{{suffix}}", s),
    );
    async function pay(
      key: string,
      organizationId: string,
      discounts: unknown[],
      codes?: string[],
      amount = 4000,
    ) {
      const event = structuredClone(fixture);
      const invoice = event.data.object;
      event.id = `evt_coupon_${key}_${s}`;
      invoice.id = `in_coupon_${key}_${s}`;
      invoice.amount_paid = amount;
      invoice.total = amount;
      invoice.subtotal = amount;
      invoice.total_taxes = [];
      invoice.customer = `cus_${organizationId}`;
      invoice.parent.subscription_details.metadata.organizationId =
        organizationId;
      invoice.discounts = discounts;
      if (codes) invoiceCodes.set(invoice.id, codes);
      events.push(event.id);
      invoices.push(invoice.id);
      const payload = JSON.stringify(event);
      await billing.receiveWebhook(payload, sign(payload));
      return invoice.id as string;
    }
    const referral = async (organizationId: string) =>
      (
        await db
          .select()
          .from(schema.affiliateReferrals)
          .where(eq(schema.affiliateReferrals.organizationId, organizationId))
      )[0];
    const commission = async (invoiceId: string) =>
      (
        await db
          .select()
          .from(schema.affiliateCommissions)
          .where(eq(schema.affiliateCommissions.invoiceId, invoiceId))
      )[0];

    // One's first invoice used Ada's code: the code beats Bo's cookie. The
    // discount came as a bare id, so the invoice was fetched.
    const i1 = await pay("one-1", one, [`di_one_${s}`], [`promo_ADA${up}`]);
    assert.deepEqual(fetched, [i1]);
    assert.equal((await commission(i1))?.affiliateId, adaId);
    const r1 = await referral(one);
    assert.equal(r1?.affiliateId, adaId);
    assert.equal(r1?.source, "coupon");
    assert.equal(r1?.tag, null);
    assert.equal(r1?.referredUserId, cy.id);

    // Once one has paid, Bo's code on a later invoice changes nothing.
    const i2 = await pay("one-2", one, [`di_one2_${s}`], [`promo_BO${up}`]);
    assert.equal((await commission(i2))?.affiliateId, adaId);
    assert.equal((await referral(one))?.affiliateId, adaId);

    // Two had no attribution; an expanded discount needs no fetch.
    const i3 = await pay("two-1", two, [
      { id: `di_two_${s}`, promotion_code: `promo_ADAX${up}` },
    ]);
    assert.equal(fetched.length, 2);
    assert.equal((await commission(i3))?.affiliateId, adaId);
    assert.equal((await referral(two))?.referredUserId, di.id);

    // Ada's code on her own organisation credits nobody.
    const i4 = await pay("own-1", own, [], undefined);
    await pay("own-2", own, [`di_own_${s}`], [`promo_ADA${up}`]);
    assert.equal(await commission(i4), undefined);
    assert.equal(await referral(own), undefined);

    // The code's new referrals were checked for self-referral, as a link's
    // are: everyone here shares the example.test domain.
    await affiliates.idle();
    const flagged = await db
      .select({ organizationId: schema.affiliateFlags.organizationId })
      .from(schema.affiliateFlags)
      .where(eq(schema.affiliateFlags.affiliateId, adaId));
    assert.deepEqual(
      flagged.map((flag) => flag.organizationId).sort(),
      [one, two].sort(),
    );

    // A trial invoice (nothing to pay) carrying the code still credits it,
    // as it may be the only invoice that does.
    const i5 = await pay(
      "free-1",
      free,
      [`di_free_${s}`],
      [`promo_ADAX${up}`],
      0,
    );
    assert.equal(await commission(i5), undefined);
    const r5 = await referral(free);
    assert.equal(r5?.affiliateId, adaId);
    assert.equal(r5?.firstPaidAt, null);

    // A reversed referral stays reversed under the same affiliate's code.
    const i6 = await pay("void-1", voided, [`di_void_${s}`], [`promo_BO${up}`]);
    assert.equal(await commission(i6), undefined);
    const r6 = await referral(voided);
    assert.equal(r6?.source, "cookie");
    assert.ok(r6?.voidedAt);

    const listed = await affiliates.ownCoupons(ada.id);
    assert.deepEqual(
      listed.coupons.map((coupon) => [coupon.code, coupon.customers]).sort(),
      [
        [`ADA${up}`, 1],
        [`ADAX${up}`, 2],
      ],
    );

    // Turning a code off and on goes through Stripe.
    const codeId = listed.coupons.find((c) => c.code === `ADA${up}`)?.id ?? "";
    await affiliates.updateOwnCoupon(ada.id, codeId, false);
    assert.equal(active.get(`promo_ADA${up}`), false);
    await affiliates.updateOwnCoupon(ada.id, codeId, true);
    assert.equal(active.get(`promo_ADA${up}`), true);

    // Suspending Ada turns her codes off in Stripe; Bo's stay on.
    await affiliates.decide(adaId, "suspend", null);
    await affiliates.idle();
    assert.equal(active.get(`promo_ADA${up}`), false);
    assert.equal(active.get(`promo_ADAX${up}`), false);
    assert.equal(active.get(`promo_BO${up}`), true);
    const after = await affiliates.adminCoupons(adaId);
    assert.ok(after.coupons.every((coupon) => !coupon.active));
    assert.ok(after.coupons.every((coupon) => coupon.deactivatedAt));
    await assert.rejects(
      affiliates.updateOwnCoupon(ada.id, codeId, true),
      (error: { status?: number }) => error.status === 403,
    );
    assert.equal(await affiliates.sweepCoupons(), 0);

    // Without Stripe, codes can be listed but not made.
    const offline = createAffiliates(db, env, { promotions: null });
    assert.equal((await offline.ownCoupons(bo.id)).available, false);
    await assert.rejects(
      offline.createOwnCoupon(bo.id, `BOB${up}`),
      (error: { status?: number }) => error.status === 503,
    );
  } finally {
    await db
      .delete(schema.organization)
      .where(inArray(schema.organization.id, orgs));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    const ids = [adaId, boId];
    await db
      .delete(schema.affiliateCommissions)
      .where(inArray(schema.affiliateCommissions.affiliateId, ids));
    await db
      .delete(schema.affiliateReferredPayments)
      .where(inArray(schema.affiliateReferredPayments.affiliateId, ids));
    await db
      .delete(schema.affiliates)
      .where(inArray(schema.affiliates.id, ids));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    await db.delete(schema.user).where(
      inArray(
        schema.user.id,
        users.map((user) => user.id),
      ),
    );
    await pool.end();
  }
});
