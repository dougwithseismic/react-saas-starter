import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type AccountOrder,
  type AdminCourseSale,
  type AdminOrder,
  type AdminProduct,
  type BundleOwned,
  type Cart,
  type CartChange,
  type CheckoutSession,
  type MembersHome,
  type ProductResponse,
  planTermEnd,
} from "@repo/contracts";
import { createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
  StoreSessionInput,
} from "../../src/modules/billing/stripe.js";
import {
  courseGrants,
  courseOrderGrants,
} from "../../src/modules/courses/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_bundle_plans_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
/**
 * A Stripe event fixture with its placeholders filled, its event id set
 * and its object's fields replaced.
 */
function stripeEvent(
  name: string,
  id: string,
  object: Record<string, unknown>,
  fill: Record<string, string> = {},
) {
  let text = readFileSync(
    new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
    "utf8",
  );
  for (const [key, value] of Object.entries(fill))
    text = text.replaceAll(`{{${key}}}`, value);
  const event = JSON.parse(text);
  event.id = id;
  event.created = Math.floor(Date.now() / 1000);
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}

// Plans in bundles (PRD 93, part D2) against a database, with Stripe faked
// and its webhook fed signed fixtures. "N months of the plan": granted only
// when Stripe says it's paid, once, stacked after a running term, and
// ended by a full refund, an admin's cancel and a lost chargeback. "Starts
// the subscription": checkout in subscription mode with the bundle on the
// first invoice and no trial or coupon; the plan's share of that invoice
// earns the subscription commission, a course sold alone in the same cart
// earns its own (PRD 99, part C1), the bundle's course and download earn
// nothing (part D1); a partial refund claws back, and a full one revokes
// everything and asks Stripe to end the subscription, which only Stripe's
// webhook records. The refusals (signed out, no workspace, already
// subscribed, things to post, another currency, two plans) and the fair
// upgrade price.
test("store bundle plans: months, subscriptions, commissions and the fair upgrade price", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "store-bundle-plans-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
    STRIPE_SECRET_KEY: "sk_test_starter_bundle_plans",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_bundle_plans",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: what checkout and refunds asked of it, the customers
  // made, the subscriptions it was asked to end, and which invoice each
  // payment paid.
  const sessions: StoreSessionInput[] = [];
  const customers: string[] = [];
  const cancels: { subscriptionId: string; idempotencyKey: string }[] = [];
  const invoiceOfPayment = new Map<string, string>();
  const paymentOfInvoice = new Map<string, string>();
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      sessions.push(input);
      const id = `cs_test_plans_${suffix}_${sessions.length}`;
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession() {
      return "expired";
    },
    async createDiscount(input) {
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund(input) {
      return {
        id: `re_plans_${suffix}_${input.idempotencyKey}`,
        status: "pending",
        amount: input.amount,
      };
    },
    async cancelSubscription(input) {
      cancels.push(input);
    },
    // Team's price is in dollars, the shop sells in pounds.
    async priceCurrency(priceId) {
      return priceId === "price_team_test" ? "usd" : "gbp";
    },
  };
  const gateway: BillingGateway = {
    async createCustomer() {
      customers.push(`cus_plans_${suffix}_${customers.length + 1}`);
      return customers.at(-1) ?? "";
    },
    async createCheckout() {
      return "https://checkout.stripe.com/unused";
    },
    async createPortal() {
      return "https://billing.stripe.com/unused";
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment(paymentIntentId) {
      return invoiceOfPayment.get(paymentIntentId) ?? null;
    },
    async findPaymentForInvoice(invoiceId) {
      return paymentOfInvoice.get(invoiceId) ?? null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const affiliates = createAffiliates(db, env, {});
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: combineHooks(
      affiliates.hooks,
      storeOrderHooks({
        appOrigin: env.APP_ORIGIN,
        events: { async enqueue() {} },
        emailReady: false,
        db,
        logger: { info() {}, warn() {} },
        downloadSecret: env.BETTER_AUTH_SECRET,
        enrolCourses: courseOrderGrants({ events: { async enqueue() {} } }),
        cancelSubscription: (input) =>
          storeGateway.cancelSubscription?.(input) ?? Promise.resolve(),
      }),
      affiliates.orderHooks,
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing, affiliates);

  const users: string[] = [];
  const productIds: string[] = [];
  const courseIds = [`pc1-${suffix}`, `pc2-${suffix}`, `pc3-${suffix}`];
  const [c1, c2, c3] = courseIds as [string, string, string];
  const groupId = `group-plans-${suffix}`;
  const affiliateId = `aff-plans-${suffix}`;
  const orgA = `org-plans-a-${suffix}`;
  const orgB = `org-plans-b-${suffix}`;
  const orgC = `org-plans-c-${suffix}`;
  const orgs = [orgA, orgB, orgC];
  const [settingsBefore] = await db.select().from(schema.storeSettings);

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()).error as { code: string; message: string };
  }
  async function deliver(payload: string) {
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ received: boolean; duplicate?: boolean }>(response);
  }
  async function signup(name: string, role?: "admin") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    return {
      cookie,
      id: result.user.id as string,
      email: result.user.email as string,
    };
  }
  async function workspace(id: string, userId: string) {
    await db.insert(schema.organization).values({ id, name: id, slug: id });
    await db.insert(schema.member).values({
      id: `member-${id}`,
      organizationId: id,
      userId,
      role: "owner",
    });
  }
  async function product(
    name: string,
    changes: Partial<typeof schema.storeProducts.$inferInsert>,
  ) {
    const id = `${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: `${name} ${suffix}`,
      status: "active",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price: 2500,
      ...changes,
    });
    await db
      .insert(schema.storeVariants)
      .values({ id: `${id}-v0`, productId: id, position: 0 });
    return id;
  }
  const pageOf = async (ref: string) =>
    (await ok<ProductResponse>(await call("GET", `/api/store/products/${ref}`)))
      .product;
  const opens = async (user: { id: string; email: string }) =>
    courseGrants(db, { id: user.id, email: user.email, emailVerified: false });
  /** Makes a bundle in the editor, as an admin saves it. */
  async function bundle(
    name: string,
    price: number,
    bundleItems: unknown[],
    upgradeFloor: number | null = null,
  ) {
    const made = await ok<AdminProduct>(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: `${name} ${suffix}`,
        slug: `${name}-${suffix}`,
      }),
      201,
    );
    productIds.push(made.id);
    const input = {
      title: made.title,
      slug: made.slug,
      status: "active",
      kind: "bundle",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price,
      variants: made.variants.map((variant) => ({
        id: variant.id,
        options: [],
      })),
      bundleItems,
      upgradeFloor,
    };
    const path = `/api/admin/store/products/${made.id}`;
    return {
      path,
      input,
      save: (changes: Record<string, unknown> = {}) =>
        call("PUT", path, admin.cookie, { ...input, ...changes }),
      async variant() {
        return (await pageOf(made.slug)).variants[0]?.id ?? "";
      },
      slug: made.slug,
      id: made.id,
    };
  }
  /** Empties a buyer's cart. */
  async function emptyCart(cookie: string) {
    const cart = await ok<Cart>(await call("GET", "/api/store/cart", cookie));
    for (const line of cart.lines)
      await ok(
        await call("PATCH", `/api/store/cart/items/${line.variantId}`, cookie, {
          quantity: 0,
        }),
      );
  }
  async function add(cookie: string, variantId: string) {
    return ok<CartChange>(
      await call("POST", "/api/store/cart/items", cookie, { variantId }),
    );
  }
  const checkout = (cookie?: string) =>
    call("POST", "/api/store/checkout", cookie, { country: "GB" });
  async function orderRow(orderId: string) {
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, orderId));
    assert.ok(order);
    return order;
  }
  /** Pays a payment-mode order through Stripe's webhook. */
  async function pay(
    orderId: string,
    id: string,
    amounts: { subtotal: number; total: number; shipping?: number },
  ) {
    const order = await orderRow(orderId);
    const shipping = amounts.shipping ?? 0;
    return deliver(
      stripeEvent("checkout.session.completed.store", `evt_${id}_${suffix}`, {
        id: order.stripeSessionId,
        amount_subtotal: amounts.subtotal,
        amount_total: amounts.total,
        payment_intent: `pi_${id}_${suffix}`,
        total_details: {
          amount_discount: 0,
          amount_shipping: shipping,
          amount_tax: 0,
        },
        ...(shipping
          ? {}
          : { shipping_cost: null, collected_information: null }),
        metadata: { storeOrderId: orderId },
      }),
    );
  }
  const refundEvent = (
    id: string,
    pi: string,
    refunded: number,
    full: boolean,
  ) =>
    stripeEvent("charge.refunded.store", `evt_${id}_${suffix}`, {
      id: `ch_${id}_${suffix}`,
      payment_intent: pi,
      amount_refunded: refunded,
      refunded: full,
    });
  async function grantsOf(orderId: string) {
    return db
      .select()
      .from(schema.planGrants)
      .where(eq(schema.planGrants.orderId, orderId));
  }
  async function commissions() {
    return db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.affiliateId, affiliateId));
  }

  let admin: Awaited<ReturnType<typeof signup>>;
  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [
        {
          name: "UK",
          countries: ["GB"],
          rates: [{ name: "Standard", amount: 450, freeOver: null }],
        },
      ],
    });
    admin = await signup("plans-admin", "admin");
    // A: buys months. B: starts a subscription, referred by an affiliate.
    // C: owns the ebook already. Nobody: has no workspace.
    const buyerA = await signup("plans-buyer-a");
    const buyerB = await signup("plans-buyer-b");
    const buyerC = await signup("plans-buyer-c");
    const nobody = await signup("plans-nobody");
    await workspace(orgA, buyerA.id);
    await workspace(orgB, buyerB.id);
    await workspace(orgC, buyerC.id);

    const ebook = await product("pebook", { kind: "digital", price: 900 });
    const tee = await product("ptee", { price: 1500 });
    await db.insert(schema.courses).values([
      { id: c1, slug: c1, title: `Plan course ${suffix}`, status: "published" },
      {
        id: c2,
        slug: c2,
        title: `Solo course ${suffix}`,
        status: "published",
        cover: { src: "/media/course.webp", alt: "The course" },
      },
      // Pro's own course: a prepaid term opens it like a subscription.
      {
        id: c3,
        slug: c3,
        title: `Pro course ${suffix}`,
        status: "published",
        access: { free: false, email: false, plans: ["pro"], feature: null },
      },
    ]);
    // The second course is sold on its own (PRD 99, part C1).
    const sale = await ok<AdminCourseSale>(
      await call("PUT", `/api/admin/store/courses/${c2}/sale`, admin.cookie, {
        onSale: true,
        price: 2000,
      }),
    );
    assert.ok(sale.sale);
    productIds.push(sale.sale.productId);
    const [soloVariant] = await db
      .select({ id: schema.storeVariants.id })
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.productId, sale.sale.productId));
    assert.ok(soloVariant);

    // B's workspace came through an affiliate's link at 20%, and B signed
    // up through it too: both an invoice and a course sale can earn.
    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: groupId,
      name: "Planners",
    });
    await db.insert(schema.affiliates).values({
      id: affiliateId,
      userId: admin.id,
      status: "approved",
      code: `plan${suffix}`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db.insert(schema.affiliateRateChanges).values({
      id: `rate-plans-${suffix}`,
      affiliateId,
      rate: { commissionPercent: 20, commissionMonths: null },
      changedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(schema.affiliateReferrals).values({
      organizationId: orgB,
      affiliateId,
      referredUserId: buyerB.id,
      source: "cookie",
    });
    await db.insert(schema.affiliateSignups).values({
      userId: buyerB.id,
      affiliateId,
      tag: null,
    });

    // --- The editor -----------------------------------------------------------
    const prepaid = await bundle("prepaid", 4000, [
      { plan: "pro", months: 3 },
      { productId: ebook },
    ]);
    const saved = await ok<AdminProduct>(await prepaid.save());
    assert.deepEqual(
      saved.bundle?.items.map((item) => [item.kind, item.plan, item.months]),
      [
        ["plan", "pro", 3],
        ["product", undefined, undefined],
      ],
    );
    // One plan at most; months only of a plan, 1 to 36; a subscription
    // with nothing to post.
    assert.equal(
      (
        await prepaid.save({
          bundleItems: [
            { plan: "pro", months: 3 },
            { plan: "team", months: 1 },
          ],
        })
      ).status,
      400,
    );
    assert.equal(
      (await prepaid.save({ bundleItems: [{ plan: "pro", months: 0 }] }))
        .status,
      400,
    );
    assert.equal(
      (await prepaid.save({ bundleItems: [{ productId: ebook, months: 2 }] }))
        .status,
      400,
    );
    const posted = await prepaid.save({
      bundleItems: [{ plan: "pro" }, { productId: tee }],
    });
    assert.match(
      (await refused(posted, 400)).message,
      /starts a subscription can't hold anything to post/,
    );
    const member = await bundle("member", 3000, [
      { plan: "pro" },
      { courseId: c1 },
      { productId: ebook },
    ]);
    await ok(await member.save());
    // Months with something to post are fine: it ships.
    const shipped = await bundle("shipped", 2500, [
      { plan: "pro", months: 1 },
      { productId: tee },
    ]);
    await ok(await shipped.save());
    const teamSub = await bundle("teamsub", 5000, [{ plan: "team" }]);
    await ok(await teamSub.save());

    // Its page: the plan's item, and that buying starts the subscription.
    const memberPage = await pageOf(member.slug);
    assert.equal(memberPage.bundle?.needsAccount, true);
    assert.equal(memberPage.bundle?.startsSubscription, true);
    const planItem = memberPage.bundle?.items.find(
      (item) => item.kind === "plan",
    );
    assert.equal(planItem?.title, "Pro membership");
    assert.equal(
      (await pageOf(prepaid.slug)).bundle?.startsSubscription,
      false,
    );

    // --- Months: who can buy them ---------------------------------------------
    const prepaidVariant = await prepaid.variant();
    // Signed out: a plan goes to a workspace, so sign in first.
    const guestAdd = await call("POST", "/api/store/cart/items", undefined, {
      variantId: prepaidVariant,
    });
    const guestCookie =
      (guestAdd.headers.get("set-cookie") ?? "").match(
        /store_cart=([^;]*)/,
      )?.[1] ?? "";
    assert.equal(
      (await checkout(`store_cart=${guestCookie}`)).status,
      401,
      "signed out, a plan needs an account",
    );
    // No workspace to give it to.
    await add(nobody.cookie, prepaidVariant);
    const noWorkspace = await refused(await checkout(nobody.cookie), 409);
    assert.equal(noWorkspace.code, "NO_WORKSPACE");

    // --- Months: paid, granted once, stacked ----------------------------------
    await add(buyerA.cookie, prepaidVariant);
    const p1 = await ok<CheckoutSession>(await checkout(buyerA.cookie));
    const p1Session = sessions.at(-1);
    assert.equal(p1Session?.subscription, undefined, "months are one payment");
    assert.equal(p1Session?.lines.length, 1);
    assert.equal(p1Session?.lines[0]?.unitAmount, 4000);
    assert.equal((await orderRow(p1.orderId)).organizationId, orgA);
    assert.equal((await grantsOf(p1.orderId)).length, 0, "nothing before paid");
    await pay(p1.orderId, "p1", { subtotal: 4000, total: 4000 });
    const [g1] = await grantsOf(p1.orderId);
    assert.ok(g1);
    assert.equal(g1.organizationId, orgA);
    assert.equal(g1.plan, "pro");
    assert.equal(
      g1.endsAt.toISOString(),
      planTermEnd(g1.startsAt, 3).toISOString(),
    );
    // A redelivery grants nothing more.
    await pay(p1.orderId, "p1", { subtotal: 4000, total: 4000 });
    assert.equal((await grantsOf(p1.orderId)).length, 1);
    // Members' home shows the plan and when it ends.
    const home = await ok<MembersHome>(
      await call("GET", "/api/members/home", buyerA.cookie),
    );
    assert.equal(home.membership?.plan, "pro");
    assert.equal(home.membership?.prepaid?.plan, "pro");
    assert.equal(home.membership?.prepaid?.endsAt, g1.endsAt.toISOString());
    // And Pro's courses open to it, as they do to a subscription.
    assert.ok(
      home.included.some((course) => course.id === c3),
      "prepaid Pro opens Pro's course",
    );
    // The buyer's order shows the plan's end.
    const p1Shown = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${p1.orderId}`, buyerA.cookie),
    );
    const p1Plan = p1Shown.items[0]?.includes?.find(
      (part) => part.kind === "plan",
    );
    assert.equal(p1Plan?.title, "3 months of Pro");
    assert.equal(p1Plan?.endsAt, g1.endsAt.toISOString());
    assert.equal(p1Shown.firstPeriod, undefined);

    // A second term starts when the first ends.
    await add(buyerA.cookie, prepaidVariant);
    const p2 = await ok<CheckoutSession>(await checkout(buyerA.cookie));
    await pay(p2.orderId, "p2", { subtotal: 4000, total: 4000 });
    const [g2] = await grantsOf(p2.orderId);
    assert.equal(g2?.startsAt.toISOString(), g1.endsAt.toISOString());

    // --- Months: a full refund outside the dialog ends the term ---------------
    await deliver(refundEvent("p2_full", `pi_p2_${suffix}`, 4000, true));
    assert.ok((await grantsOf(p2.orderId))[0]?.revokedAt, "refund ended it");
    assert.equal(
      (
        await ok<MembersHome>(
          await call("GET", "/api/members/home", buyerA.cookie),
        )
      ).membership?.prepaid?.endsAt,
      g1.endsAt.toISOString(),
      "the first term still runs",
    );

    // --- Months: an admin's cancel ends the term ------------------------------
    await add(buyerA.cookie, await shipped.variant());
    const p3 = await ok<CheckoutSession>(await checkout(buyerA.cookie));
    await pay(p3.orderId, "p3", { subtotal: 2500, total: 2950, shipping: 450 });
    const [g3] = await grantsOf(p3.orderId);
    assert.equal(g3?.plan, "pro");
    assert.equal(g3?.startsAt.toISOString(), g1.endsAt.toISOString());
    const p3Admin = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${p3.orderId}`, admin.cookie),
    );
    assert.equal(
      p3Admin.items[0]?.grants?.find((grant) => grant.kind === "plan")?.endsAt,
      g3?.endsAt.toISOString(),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/store/orders/${p3.orderId}/cancel`,
        admin.cookie,
        {},
      ),
    );
    assert.ok((await grantsOf(p3.orderId))[0]?.revokedAt, "cancel ended it");
    assert.equal(cancels.length, 0, "months have no subscription to end");

    // --- Months: a lost chargeback for the whole payment ends the term --------
    await deliver(
      stripeEvent("charge.dispute.closed", `evt_p1_lost_${suffix}`, {
        id: `dp_p1_${suffix}`,
        charge: `ch_p1_${suffix}`,
        payment_intent: `pi_p1_${suffix}`,
        amount: 4000,
        currency: "gbp",
        status: "lost",
      }),
    );
    assert.ok(
      (await grantsOf(p1.orderId))[0]?.revokedAt,
      "chargeback ended it",
    );
    const homeAfterLost = await ok<MembersHome>(
      await call("GET", "/api/members/home", buyerA.cookie),
    );
    const afterLost = homeAfterLost.membership;
    assert.equal(afterLost?.plan, "free", "back on Free");
    assert.equal(afterLost?.prepaid, null);
    assert.ok(
      !homeAfterLost.included.some((course) => course.id === c3),
      "Pro's course closed again",
    );

    // --- Refusals at checkout ---------------------------------------------------
    // Another currency: Team's price is in dollars.
    await add(buyerA.cookie, await teamSub.variant());
    assert.match(
      (await refused(await checkout(buyerA.cookie), 409)).message,
      /USD.*GBP/,
    );
    // Two plans in one checkout.
    await add(buyerA.cookie, prepaidVariant);
    assert.match(
      (await refused(await checkout(buyerA.cookie), 409)).message,
      /One plan per checkout/,
    );
    await emptyCart(buyerA.cookie);
    // A subscription with something to post: one the editor would refuse,
    // written straight to the table.
    await db.insert(schema.storeBundleItems).values({
      id: `item-posted-${suffix}`,
      bundleId: member.id,
      productId: tee,
      quantity: 1,
      position: 9,
    });
    await add(buyerA.cookie, await member.variant());
    assert.match(
      (await refused(await checkout(buyerA.cookie), 409)).message,
      /can't be bought with things to post/,
    );
    await db
      .delete(schema.storeBundleItems)
      .where(eq(schema.storeBundleItems.id, `item-posted-${suffix}`));
    await emptyCart(buyerA.cookie);

    // --- Starts the subscription: checkout ------------------------------------
    const memberVariant = await member.variant();
    const memberLine = (await add(buyerB.cookie, memberVariant)).cart.lines[0];
    assert.equal(memberLine?.bundle?.startsSubscription, true);
    assert.equal(memberLine?.bundle?.needsAccount, true);
    await add(buyerB.cookie, soloVariant.id);
    const sub = await ok<CheckoutSession>(await checkout(buyerB.cookie));
    const subSession = sessions.at(-1);
    const customerId = customers.at(-1);
    assert.ok(customerId, "the workspace got a Stripe customer");
    const [billingCustomer] = await db
      .select()
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.organizationId, orgB));
    assert.equal(billingCustomer?.stripeCustomerId, customerId);
    // The plan's price first at one seat, the store's lines on the first
    // invoice, and the order, workspace and one-time part on it. No coupon.
    assert.deepEqual(subSession?.subscription, {
      customerId,
      priceId: "price_pro_test",
      quantity: 1,
      metadata: {
        organizationId: orgB,
        userId: buyerB.id,
        plan: "pro",
        storeOneTime: "5000",
      },
    });
    assert.equal(subSession?.coupon, null);
    assert.equal(subSession?.shipping, null);
    assert.deepEqual(
      subSession?.lines.map((line) => line.unitAmount).sort(),
      [2000, 3000],
    );
    const subOrder = await orderRow(sub.orderId);
    assert.equal(subOrder.organizationId, orgB);
    // Nothing granted before Stripe says it's paid.
    assert.ok(!(await opens(buyerB)).includes(c1));

    // --- Starts the subscription: paid by its first invoice -------------------
    const subId = `sub_plans_${suffix}`;
    const invoiceId = `in_plans_${suffix}`;
    const subPi = `pi_sub_${suffix}`;
    invoiceOfPayment.set(subPi, invoiceId);
    paymentOfInvoice.set(invoiceId, subPi);
    const subMetadata = {
      organizationId: orgB,
      userId: buyerB.id,
      plan: "pro",
      storeOneTime: "5000",
      storeOrderId: sub.orderId,
      storeOrderNumber: String(subOrder.number),
    };
    const fill = { suffix, organizationId: orgB, userId: buyerB.id };
    const completed = stripeEvent(
      "checkout.session.completed.store",
      `evt_sub_paid_${suffix}`,
      {
        id: subOrder.stripeSessionId,
        mode: "subscription",
        customer: customerId,
        subscription: subId,
        invoice: invoiceId,
        payment_intent: null,
        // The bundle and the course, with Pro's first month.
        amount_subtotal: 6900,
        amount_total: 6900,
        total_details: {
          amount_discount: 0,
          amount_shipping: 0,
          amount_tax: 0,
        },
        shipping_cost: null,
        collected_information: null,
        metadata: subMetadata,
      },
    );
    await deliver(completed);
    const paidSub = await orderRow(sub.orderId);
    assert.equal(paidSub.status, "paid");
    assert.equal(paidSub.stripePaymentIntentId, subPi, "the invoice's payment");
    assert.equal(paidSub.stripeSubscriptionId, subId);
    assert.equal(paidSub.stripeInvoiceId, invoiceId);
    const subOpens = await opens(buyerB);
    assert.ok(subOpens.includes(c1), "the bundle's course");
    assert.ok(subOpens.includes(c2), "the course bought alone");
    // Stripe's subscription webhook writes the subscription: no trial used.
    await deliver(
      stripeEvent(
        "customer.subscription.created",
        `evt_sub_created_${suffix}`,
        {
          id: subId,
          customer: customerId,
          latest_invoice: invoiceId,
          metadata: subMetadata,
        },
        fill,
      ),
    );
    const [subscription] = await db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.organizationId, orgB));
    assert.equal(subscription?.plan, "pro");
    assert.equal(subscription?.status, "active");
    assert.equal(subscription?.storeOrderId, sub.orderId);
    // The first invoice: the plan's share earns the subscription rate.
    await deliver(
      stripeEvent(
        "invoice.paid",
        `evt_sub_invoice_${suffix}`,
        {
          id: invoiceId,
          customer: customerId,
          amount_due: 6900,
          amount_paid: 6900,
          subtotal: 6900,
          total: 6900,
          billing_reason: "subscription_create",
          parent: {
            type: "subscription_details",
            quote_details: null,
            subscription_details: {
              subscription: subId,
              metadata: subMetadata,
            },
          },
        },
        fill,
      ),
    );
    const earned = await commissions();
    const planShare = earned.find((row) => row.invoiceId === invoiceId);
    const courseShare = earned.find((row) => row.invoiceId === subPi);
    assert.equal(earned.length, 2, "the plan and the course sold alone only");
    assert.equal(planShare?.base, 1900, "Pro's first month, not the bundle");
    assert.equal(planShare?.earned, 380);
    assert.equal(planShare?.organizationId, orgB);
    assert.equal(
      courseShare?.base,
      2000,
      "the course sold alone, at C1's rate",
    );
    assert.equal(courseShare?.earned, 400);
    assert.equal(courseShare?.storeOrderId, sub.orderId);
    // The buyer sees the plan's first period on the order.
    const subShown = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${sub.orderId}`, buyerB.cookie),
    );
    assert.deepEqual(subShown.firstPeriod, { amount: 1900, plan: "pro" });
    assert.equal(
      subShown.items
        .flatMap((item) => item.includes ?? [])
        .find((part) => part.kind === "plan")?.title,
      "Pro membership",
    );
    // Months can't go to a workspace with a subscription.
    await add(buyerB.cookie, prepaidVariant);
    assert.equal(
      (await refused(await checkout(buyerB.cookie), 409)).code,
      "ALREADY_SUBSCRIBED",
    );
    await emptyCart(buyerB.cookie);

    // --- A partial refund claws back; nothing is taken back -------------------
    await deliver(refundEvent("sub_part", subPi, 1000, false));
    const afterPart = await commissions();
    assert.equal(
      afterPart.find((row) => row.invoiceId === invoiceId)?.amount,
      Math.round((380 * 5900) / 6900),
      "the plan's commission shrinks by the share refunded",
    );
    assert.equal(
      afterPart.find((row) => row.invoiceId === subPi)?.amount,
      400,
      "the course's comes back last, as C1's rules say",
    );
    assert.equal(cancels.length, 0);
    assert.ok((await opens(buyerB)).includes(c1));

    // --- A full refund takes everything back and ends the subscription --------
    await deliver(refundEvent("sub_full", subPi, 6900, true));
    const closed = await opens(buyerB);
    assert.ok(!closed.includes(c1) && !closed.includes(c2));
    assert.deepEqual(cancels, [
      {
        subscriptionId: subId,
        idempotencyKey: `store-subscription-cancel-${subId}`,
      },
    ]);
    const afterFull = await commissions();
    assert.ok(
      afterFull.every((row) => row.amount === 0 && row.status === "reversed"),
    );
    // Only Stripe's webhook writes the subscription: asking changed nothing.
    const [stillOpen] = await db
      .select({ status: schema.subscriptions.status })
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.organizationId, orgB));
    assert.equal(stillOpen?.status, "active");
    // A replay asks nothing more.
    assert.equal(
      (await deliver(refundEvent("sub_full", subPi, 6900, true))).duplicate,
      true,
    );
    assert.equal(cancels.length, 1);

    // --- The fair upgrade price ---------------------------------------------------
    // C bought the ebook on its own.
    await add(buyerC.cookie, `${ebook}-v0`);
    const solo = await ok<CheckoutSession>(await checkout(buyerC.cookie));
    await pay(solo.orderId, "solo", { subtotal: 900, total: 900 });
    const deal = await bundle(
      "deal",
      4000,
      [{ productId: ebook }, { productId: tee }],
      3500,
    );
    await ok(await deal.save());
    const ownedPath = `/api/store/products/${deal.slug}/owned`;
    // Never below the floor.
    assert.deepEqual(
      (await ok<BundleOwned>(await call("GET", ownedPath, buyerC.cookie)))
        .upgrade,
      { price: 3500, was: 4000 },
    );
    await ok(await deal.save({ upgradeFloor: 0 }));
    assert.deepEqual(
      (await ok<BundleOwned>(await call("GET", ownedPath, buyerC.cookie)))
        .upgrade,
      { price: 3100, was: 4000 },
    );
    // Someone who owns none of it pays the price.
    assert.equal(
      (await ok<BundleOwned>(await call("GET", ownedPath, buyerA.cookie)))
        .upgrade,
      undefined,
    );
    const dealVariant = await deal.variant();
    const dealLine = (await add(buyerC.cookie, dealVariant)).cart.lines[0];
    assert.equal(dealLine?.unitPrice, 3100);
    assert.deepEqual(dealLine?.upgrade, {
      price: 4000,
      owned: [`pebook ${suffix}`],
    });
    assert.equal(dealLine?.wasPrice, null, "not a price change");
    // Two at once: each at the price.
    const two = await ok<CartChange>(
      await call(
        "PATCH",
        `/api/store/cart/items/${dealVariant}`,
        buyerC.cookie,
        {
          quantity: 2,
        },
      ),
    );
    assert.equal(two.cart.lines[0]?.unitPrice, 4000);
    assert.equal(two.cart.lines[0]?.upgrade, undefined);
    await ok(
      await call(
        "PATCH",
        `/api/store/cart/items/${dealVariant}`,
        buyerC.cookie,
        {
          quantity: 1,
        },
      ),
    );
    await ok<CheckoutSession>(await checkout(buyerC.cookie));
    assert.equal(sessions.at(-1)?.lines[0]?.unitAmount, 3100, "charged fairly");
    // Off: the price for everyone.
    await ok(await deal.save({ upgradeFloor: null }));
    assert.equal(
      (await ok<BundleOwned>(await call("GET", ownedPath, buyerC.cookie)))
        .upgrade,
      undefined,
    );
  } finally {
    const items = await db
      .select({ orderId: schema.storeOrderItems.orderId })
      .from(schema.storeOrderItems)
      .where(
        or(
          inArray(schema.storeOrderItems.productId, productIds),
          inArray(schema.storeOrderItems.courseId, courseIds),
        ),
      );
    const orderIds = [...new Set(items.map((item) => item.orderId))];
    await db
      .delete(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.affiliateId, affiliateId));
    await db
      .delete(schema.affiliateReferredPayments)
      .where(eq(schema.affiliateReferredPayments.affiliateId, affiliateId));
    if (orderIds.length) {
      await db
        .delete(schema.appEvents)
        .where(
          inArray(
            sql`${schema.appEvents.payload} -> 'order' ->> 'id'`,
            orderIds,
          ),
        );
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    }
    await db
      .delete(schema.storePaymentRefunds)
      .where(
        sql`${schema.storePaymentRefunds.paymentIntentId} like ${`%_${suffix}`}`,
      );
    await db
      .delete(schema.affiliateEarlyRefunds)
      .where(
        sql`${schema.affiliateEarlyRefunds.invoiceId} like ${`%_${suffix}`}`,
      );
    const variantIds = (
      await db
        .select({ id: schema.storeVariants.id })
        .from(schema.storeVariants)
        .where(inArray(schema.storeVariants.productId, productIds))
    ).map((row) => row.id);
    if (variantIds.length)
      await db
        .delete(schema.storeCartItems)
        .where(inArray(schema.storeCartItems.variantId, variantIds));
    await db
      .delete(schema.storeBundleItems)
      .where(inArray(schema.storeBundleItems.bundleId, productIds));
    await db
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, productIds));
    await db
      .delete(schema.courses)
      .where(inArray(schema.courses.id, courseIds));
    await db
      .delete(schema.affiliateReferrals)
      .where(inArray(schema.affiliateReferrals.organizationId, orgs));
    await db
      .delete(schema.affiliates)
      .where(eq(schema.affiliates.id, affiliateId));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    await db
      .delete(schema.subscriptions)
      .where(inArray(schema.subscriptions.organizationId, orgs));
    await db
      .delete(schema.organization)
      .where(inArray(schema.organization.id, orgs));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await db
      .delete(schema.billingEvents)
      .where(sql`${schema.billingEvents.id} like ${`%_${suffix}`}`);
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});
