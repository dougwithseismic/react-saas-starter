import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  AccountOrder,
  AccountOrderList,
  AdminCourseSale,
  AdminOrder,
  AdminOrderList,
  AdminProduct,
  BundleOwned,
  Cart,
  CheckoutSession,
  ProductResponse,
} from "@repo/contracts";
import { asc, createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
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
import { memberDownloads } from "../../src/modules/store/member-downloads.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_payment_plans_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
// Stripe's clock for these fixtures: a second on for each time it's read,
// so events and payments are stamped in the order the test sends them, as
// Stripe's would be, and the timeline (ordered by those stamps) reads that
// way too.
let stripeClock = Math.floor(Date.now() / 1000);
const tick = () => ++stripeClock;
/** A Stripe event fixture with its placeholders filled and fields replaced. */
function stripeEvent(
  name: string,
  id: string,
  object: Record<string, unknown>,
  fill: Record<string, string> = {},
  created = tick(),
) {
  let text = readFileSync(
    new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
    "utf8",
  );
  for (const [key, value] of Object.entries(fill))
    text = text.replaceAll(`{{${key}}}`, value);
  const event = JSON.parse(text);
  event.id = id;
  event.created = created;
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}

// Payment plans (PRD 126) against a database, with Stripe faked and its
// webhook fed signed fixtures. The admin's plan and its refusals; the
// product page's and the cart's offer, which only a lone plan product
// keeps; a subscription-mode checkout for a signed-in buyer, whose
// subscription a schedule ends after the last payment; access with the
// first paid payment; each later payment counted, and its commission;
// retries, then the final failure pausing access (to the buyer and in
// Admin → Store → Orders) until it's paid; a bundle's fair upgrade price
// counting only what's been paid, and nothing while paused; the plan
// cancelled once the last payment is in, and a payment past it flagged; a
// partial refund leaving the plan running, a full one spread over what was
// paid, newest first, with the payments still to come cancelled; a plan
// stopped short closing what it bought, until the payment Stripe gave up
// on is paid; an order bump keeping the cart off the plan; and a link
// referral's commission window counted from the first payment.
test("store payment plans: checkout, payments, pauses and refunds", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "store-payment-plans-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
    STRIPE_SECRET_KEY: "sk_test_starter_payment_plans",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_payment_plans",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: sessions, refunds, ends and schedules asked of it, and
  // which payment paid each invoice.
  const sessions: StoreSessionInput[] = [];
  const refunds: { paymentIntentId: string; amount: number; key: string }[] =
    [];
  const cancels: { subscriptionId: string; idempotencyKey: string }[] = [];
  const schedules: { subscriptionId: string; payments: number }[] = [];
  const paymentOfInvoice = new Map<string, string>();
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      sessions.push(input);
      const id = `cs_test_instal_${suffix}_${sessions.length}`;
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
      refunds.push({
        paymentIntentId: input.paymentIntentId,
        amount: input.amount,
        key: input.idempotencyKey,
      });
      return {
        id: `re_instal_${refunds.length}_${suffix}`,
        status: "pending",
        amount: input.amount,
      };
    },
    async cancelSubscription(input) {
      cancels.push(input);
    },
    async priceCurrency() {
      return "gbp";
    },
  };
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_instal_${suffix}`;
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
    async findInvoiceForPayment() {
      return null;
    },
    async findPaymentForInvoice(invoiceId) {
      return paymentOfInvoice.get(invoiceId) ?? null;
    },
    async invoicePromotionCodes() {
      return [];
    },
    async endSubscriptionAfter(input) {
      schedules.push(input);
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
  const courseId = `instal-course-${suffix}`;
  const groupId = `group-instal-${suffix}`;
  const affiliateId = `aff-instal-${suffix}`;
  const linkAffiliateId = `aff-instal-link-${suffix}`;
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
  async function orderRow(orderId: string) {
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, orderId));
    assert.ok(order);
    return order;
  }
  const variantOf = async (productId: string) => {
    const [variant] = await db
      .select({ id: schema.storeVariants.id })
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.productId, productId));
    assert.ok(variant);
    return variant.id;
  };
  async function emptyCart(cookie: string) {
    const cart = await ok<Cart>(await call("GET", "/api/store/cart", cookie));
    for (const line of cart.lines)
      await ok(
        await call("PATCH", `/api/store/cart/items/${line.variantId}`, cookie, {
          quantity: 0,
        }),
      );
  }
  const add = (cookie: string | undefined, variantId: string) =>
    call("POST", "/api/store/cart/items", cookie, { variantId });
  const choose = (cookie: string | undefined, chosen: boolean) =>
    call("PUT", "/api/store/cart/instalments", cookie, { chosen });
  const checkout = (cookie?: string) =>
    call("POST", "/api/store/checkout", cookie, { country: "GB" });
  const timeline = async (orderId: string) =>
    (
      await db
        .select({
          kind: schema.storeOrderEvents.kind,
          message: schema.storeOrderEvents.message,
        })
        .from(schema.storeOrderEvents)
        .where(eq(schema.storeOrderEvents.orderId, orderId))
        // In the order they happened, as Admin's timeline reads them.
        .orderBy(asc(schema.storeOrderEvents.createdAt))
    ).filter((event) => event.kind === "plan");
  const planMetadata = (orderId: string, number: number) => ({
    storeOrderId: orderId,
    storeOrderNumber: String(number),
    storeInstalments: "3",
  });
  /** A plan's checkout paid by its first invoice. */
  async function completePlan(orderId: string, tag: string, amount: number) {
    const order = await orderRow(orderId);
    paymentOfInvoice.set(`in_${tag}1_${suffix}`, `pi_${tag}1_${suffix}`);
    return deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_${tag}_paid_${suffix}`,
        {
          id: order.stripeSessionId,
          mode: "subscription",
          customer: `cus_${tag}_${suffix}`,
          subscription: `sub_${tag}_${suffix}`,
          invoice: `in_${tag}1_${suffix}`,
          payment_intent: null,
          amount_subtotal: amount,
          amount_total: amount,
          total_details: {
            amount_discount: 0,
            amount_shipping: 0,
            amount_tax: 0,
          },
          shipping_cost: null,
          collected_information: null,
          metadata: planMetadata(orderId, order.number),
        },
      ),
    );
  }
  /** One of a plan's invoices, paid or failed. */
  function planInvoice(
    kind: "paid" | "failed",
    order: { id: string; number: number },
    tag: string,
    n: number,
    amount: number,
    extra: Record<string, unknown> = {},
    event = `evt_${tag}_${kind}_${n}_${suffix}`,
  ) {
    const invoice = `in_${tag}${n}_${suffix}`;
    if (kind === "paid")
      paymentOfInvoice.set(invoice, `pi_${tag}${n}_${suffix}`);
    return stripeEvent(
      kind === "paid" ? "invoice.paid" : "invoice.payment_failed",
      event,
      {
        id: invoice,
        customer: `cus_${tag}_${suffix}`,
        currency: "gbp",
        amount_due: amount,
        amount_paid: kind === "paid" ? amount : 0,
        subtotal: amount,
        total: amount,
        billing_reason: n === 1 ? "subscription_create" : "subscription_cycle",
        hosted_invoice_url: `https://invoice.stripe.com/i/test_${tag}${n}_${suffix}`,
        // Paid in the order they're sent.
        status_transitions: {
          finalized_at: Math.floor(Date.now() / 1000),
          marked_uncollectible_at: null,
          paid_at: kind === "paid" ? tick() : null,
          voided_at: null,
        },
        parent: {
          quote_details: null,
          subscription_details: {
            metadata: planMetadata(order.id, order.number),
            subscription: `sub_${tag}_${suffix}`,
          },
          type: "subscription_details",
        },
        ...extra,
      },
      { suffix, organizationId: "", userId: "" },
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
      amount: 800,
      amount_refunded: refunded,
      refunded: full,
    });
  const subscriptionEnded = (
    order: { id: string; number: number },
    tag: string,
  ) =>
    stripeEvent(
      "customer.subscription.deleted",
      `evt_${tag}_ended_${suffix}`,
      {
        id: `sub_${tag}_${suffix}`,
        customer: `cus_${tag}_${suffix}`,
        metadata: planMetadata(order.id, order.number),
      },
      { suffix, organizationId: "", userId: "" },
    );

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
    });
    const admin = await signup("instal-admin", "admin");
    const buyer = await signup("instal-buyer");
    const second = await signup("instal-second");
    const third = await signup("instal-third");
    const linked = await signup("instal-linked");

    // --- The admin's plan -----------------------------------------------------
    const guideId = `instal-guide-${suffix}`;
    const mugId = `instal-mug-${suffix}`;
    const workbookId = `instal-workbook-${suffix}`;
    productIds.push(guideId, mugId, workbookId);
    await db.insert(schema.storeProducts).values([
      {
        id: workbookId,
        slug: workbookId,
        title: `Workbook ${suffix}`,
        status: "active",
        kind: "digital",
        price: 900,
        download: "/media/workbook.pdf",
      },
      {
        id: guideId,
        slug: guideId,
        title: `Guide ${suffix}`,
        status: "active",
        kind: "digital",
        price: 2000,
        download: "/media/guide.pdf",
      },
      {
        id: mugId,
        slug: mugId,
        title: `Mug ${suffix}`,
        status: "active",
        price: 1200,
      },
    ]);
    await db.insert(schema.storeVariants).values([
      { id: `${guideId}-v0`, productId: guideId, position: 0 },
      { id: `${mugId}-v0`, productId: mugId, position: 0 },
      { id: `${workbookId}-v0`, productId: workbookId, position: 0 },
    ]);
    const edit = (id: string, changes: Record<string, unknown>) =>
      call("PUT", `/api/admin/store/products/${id}`, admin.cookie, {
        title: id,
        slug: id,
        status: "active",
        media: [{ src: `/media/${id}.webp`, alt: id }],
        variants: [{ id: `${id}-v0`, options: [] }],
        ...changes,
      });
    assert.match(
      (
        await refused(
          await edit(mugId, {
            kind: "physical",
            price: 1200,
            instalments: { payments: 3, price: 500 },
          }),
          400,
        )
      ).message,
      /Only a digital product or a course/,
    );
    assert.match(
      (
        await refused(
          await edit(guideId, {
            kind: "digital",
            price: 2000,
            instalments: { payments: 3, price: 2000 },
          }),
          400,
        )
      ).message,
      /Each payment costs less than the price/,
    );
    // The payments add up to the price at least, give or take a penny each.
    assert.match(
      (
        await refused(
          await edit(guideId, {
            kind: "digital",
            price: 2000,
            instalments: { payments: 3, price: 600 },
          }),
          400,
        )
      ).message,
      /The payments add up to less than the price/,
    );
    await ok(
      await edit(guideId, {
        kind: "digital",
        price: 2000,
        instalments: { payments: 3, price: 666 },
      }),
    );
    const guide = await ok<AdminProduct>(
      await edit(guideId, {
        kind: "digital",
        price: 2000,
        instalments: { payments: 3, price: 800 },
      }),
    );
    assert.deepEqual(guide.instalments, { payments: 3, price: 800 });
    const page = await ok<ProductResponse>(
      await call("GET", `/api/store/products/${guideId}`),
    );
    assert.deepEqual(page.product.instalments, { payments: 3, price: 800 });
    // Left out, the plan is kept.
    assert.deepEqual(
      (
        await ok<AdminProduct>(
          await edit(guideId, { kind: "digital", price: 2000 }),
        )
      ).instalments,
      { payments: 3, price: 800 },
    );
    // Nor can the price rise past what the kept plan adds up to.
    assert.match(
      (
        await refused(
          await edit(guideId, { kind: "digital", price: 2500 }),
          400,
        )
      ).message,
      /The payments add up to less than the price/,
    );

    // A course sold alone, on a plan too, bought through an affiliate.
    await db.insert(schema.courses).values({
      id: courseId,
      slug: courseId,
      title: `Plan course ${suffix}`,
      status: "published",
      cover: { src: "/media/course.webp", alt: "The course" },
    });
    const sale = await ok<AdminCourseSale>(
      await call(
        "PUT",
        `/api/admin/store/courses/${courseId}/sale`,
        admin.cookie,
        {
          onSale: true,
          price: 3000,
        },
      ),
    );
    assert.ok(sale.sale);
    const courseProduct = sale.sale.productId;
    productIds.push(courseProduct);
    // On a plan, and offering the workbook as its order bump (part A1).
    await db
      .update(schema.storeProducts)
      .set({
        instalments: 3,
        instalmentPrice: 1100,
        bumpProductId: workbookId,
        bumpPrice: 500,
      })
      .where(eq(schema.storeProducts.id, courseProduct));
    await db.insert(schema.affiliateGroups).values({
      id: groupId,
      slug: groupId,
      name: "Instalments",
    });
    await db.insert(schema.affiliates).values({
      id: affiliateId,
      userId: admin.id,
      status: "approved",
      code: `inst${suffix}`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    // A second affiliate, whose link earns for a month from the first payment.
    await db.insert(schema.affiliates).values({
      id: linkAffiliateId,
      userId: third.id,
      status: "approved",
      code: `link${suffix}`,
      pitch: "",
      groupId,
      payoutMethod: "paypal",
      payoutDetails: "",
    });
    await db.insert(schema.affiliateRateChanges).values([
      {
        id: `rate-instal-${suffix}`,
        affiliateId,
        rate: { commissionPercent: 20, commissionMonths: null },
        changedAt: new Date(Date.now() - 60_000),
      },
      {
        id: `rate-instal-link-${suffix}`,
        affiliateId: linkAffiliateId,
        rate: { commissionPercent: 20, commissionMonths: 1 },
        changedAt: new Date(Date.now() - 60_000),
      },
    ]);
    await db
      .insert(schema.affiliateSignups)
      .values({ userId: buyer.id, affiliateId, tag: null });

    // --- The cart's offer -----------------------------------------------------
    const guideVariant = await variantOf(guideId);
    const mugVariant = await variantOf(mugId);
    const courseVariant = await variantOf(courseProduct);
    // Signed out, the plan can be chosen but not checked out.
    const visitor = await add(undefined, guideVariant);
    assert.equal(visitor.status, 200, await visitor.clone().text());
    const visitorCookie = visitor.headers.get("set-cookie")?.split(";")[0];
    assert.ok(visitorCookie);
    await ok<Cart>(await choose(visitorCookie, true));
    assert.equal(
      (await refused(await checkout(visitorCookie), 401)).code,
      "UNAUTHORIZED",
    );

    let cart = (
      await ok<{ cart: Cart }>(await add(buyer.cookie, courseVariant))
    ).cart;
    assert.deepEqual(cart.instalments, {
      payments: 3,
      price: 1100,
      total: 3300,
      chosen: false,
    });
    // A price risen past what the payments add up to takes the plan off
    // sale; back down, it's offered again.
    const priceCourse = (price: number) =>
      call("PUT", `/api/admin/store/courses/${courseId}/sale`, admin.cookie, {
        onSale: true,
        price,
      });
    await ok(await priceCourse(3400));
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", buyer.cookie)))
        .instalments ?? null,
      null,
    );
    await ok(await priceCourse(3000));
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", buyer.cookie)))
        .instalments?.total,
      3300,
    );
    // Another product takes the offer away, and it can't be chosen then.
    cart = (await ok<{ cart: Cart }>(await add(buyer.cookie, mugVariant))).cart;
    assert.equal(cart.instalments ?? null, null);
    await refused(await choose(buyer.cookie, true), 409);
    await ok(
      await call("PATCH", `/api/store/cart/items/${mugVariant}`, buyer.cookie, {
        quantity: 0,
      }),
    );
    cart = await ok<Cart>(await choose(buyer.cookie, true));
    assert.equal(cart.instalments?.chosen, true);

    // --- An order bump keeps the cart off the plan (part A1) -----------------
    // Ticked, it's a second line: no plan, so the course and the bump are
    // paid in full, the bump once.
    const bump = (added: boolean) =>
      call("PUT", "/api/store/cart/bump", buyer.cookie, { added });
    cart = await ok<Cart>(await bump(true));
    assert.equal(cart.lines.length, 2);
    assert.equal(cart.instalments ?? null, null);
    await ok<CheckoutSession>(await checkout(buyer.cookie));
    const inFull = sessions.at(-1);
    assert.equal(inFull?.instalments ?? null, null);
    assert.deepEqual(
      inFull?.lines.map((each) => [each.unitAmount, each.quantity]),
      [
        [3000, 1],
        [500, 1],
      ],
    );
    // Unticked, the cart is the course alone again, on the plan chosen.
    cart = await ok<Cart>(await bump(false));
    assert.equal(cart.lines.length, 1);
    assert.equal(cart.instalments?.chosen, true);

    // --- Checkout: a subscription-mode session, a payment due today ------------
    const started = await ok<CheckoutSession>(await checkout(buyer.cookie));
    const session = sessions.at(-1);
    assert.deepEqual(session?.instalments, { payments: 3 });
    assert.equal(session?.coupon, null);
    assert.equal(session?.shipping, null);
    assert.deepEqual(
      session?.lines.map((line) => [line.unitAmount, line.quantity]),
      [[1100, 1]],
    );
    let course = await orderRow(started.orderId);
    assert.equal(course.total, 1100, "what's due today");
    assert.equal(course.instalments, 3);
    assert.equal(course.instalmentAmount, 1100);
    const [line] = await db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, course.id));
    assert.equal(line?.unitPrice, 3300, "the line is the plan's total");
    const opens = () =>
      courseGrants(db, {
        id: buyer.id,
        email: buyer.email,
        emailVerified: false,
      });
    assert.ok(!(await opens()).includes(courseId));

    // --- Paid: access with the first payment, and the schedule ----------------
    await completePlan(course.id, "c", 1100);
    assert.deepEqual(schedules, [
      { subscriptionId: `sub_c_${suffix}`, payments: 3 },
    ]);
    course = await orderRow(course.id);
    assert.equal(course.status, "paid");
    assert.equal(course.instalmentsPaid, 1);
    assert.equal(course.total, 1100);
    assert.equal(course.stripePaymentIntentId, `pi_c1_${suffix}`);
    assert.ok((await opens()).includes(courseId));
    // The subscription is the plan's alone: no workspace gets it.
    await deliver(
      stripeEvent(
        "customer.subscription.created",
        `evt_c_created_${suffix}`,
        {
          id: `sub_c_${suffix}`,
          customer: `cus_c_${suffix}`,
          metadata: planMetadata(course.id, course.number),
        },
        { suffix, organizationId: "", userId: "" },
      ),
    );
    assert.equal(
      (
        await db
          .select()
          .from(schema.subscriptions)
          .where(eq(schema.subscriptions.id, `sub_c_${suffix}`))
      ).length,
      0,
    );
    // The first invoice's own event counts nothing twice.
    await deliver(planInvoice("paid", course, "c", 1, 1100));
    assert.equal((await orderRow(course.id)).instalmentsPaid, 1);
    assert.deepEqual(await timeline(course.id), []);

    // --- The second payment, and its commission ------------------------------
    await deliver(planInvoice("paid", course, "c", 2, 1100));
    course = await orderRow(course.id);
    assert.equal(course.instalmentsPaid, 2);
    assert.equal(course.total, 2200, "what's been paid");
    const earned = await db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.affiliateId, affiliateId));
    assert.deepEqual(
      earned.map((row) => [row.invoiceId, row.amountPaid, row.amount]).sort(),
      [
        [`pi_c1_${suffix}`, 1100, 220],
        [`pi_c2_${suffix}`, 1100, 220],
      ],
    );

    // --- A bundle with the course in it: what's been paid comes off ----------
    const kit = await ok<AdminProduct>(
      await call("POST", "/api/admin/store/products", admin.cookie, {
        title: `Kit ${suffix}`,
        slug: `instal-kit-${suffix}`,
      }),
      201,
    );
    productIds.push(kit.id);
    await ok(
      await call("PUT", `/api/admin/store/products/${kit.id}`, admin.cookie, {
        title: kit.title,
        slug: kit.slug,
        status: "active",
        kind: "bundle",
        media: [{ src: "/media/kit.webp", alt: "The kit" }],
        price: 3500,
        variants: kit.variants.map((variant) => ({
          id: variant.id,
          options: [],
        })),
        bundleItems: [{ courseId }, { productId: workbookId }],
        upgradeFloor: 0,
      }),
    );
    const upgrade = async () =>
      (
        await ok<BundleOwned>(
          await call(
            "GET",
            `/api/store/products/${kit.slug}/owned`,
            buyer.cookie,
          ),
        )
      ).upgrade;
    // Two of the plan's three payments: £22 off, not the plan's £33.
    assert.deepEqual(await upgrade(), { price: 1300, was: 3500 });

    // --- Retries, then the last failure pauses it ----------------------------
    await deliver(
      planInvoice("failed", course, "c", 3, 1100, {
        next_payment_attempt: Math.floor(Date.now() / 1000) + 86_400,
      }),
    );
    assert.equal(
      (await orderRow(course.id)).suspendedAt,
      null,
      "Stripe retries",
    );
    assert.ok((await opens()).includes(courseId));
    await deliver(
      planInvoice(
        "failed",
        course,
        "c",
        3,
        1100,
        { next_payment_attempt: null },
        `evt_c_failed_last_${suffix}`,
      ),
    );
    course = await orderRow(course.id);
    assert.ok(course.suspendedAt, "paused after Stripe's last try");
    assert.ok(!(await opens()).includes(courseId), "the course closes");
    assert.equal(await upgrade(), undefined, "nothing off while it's paused");
    const mine = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${course.id}`, buyer.cookie),
    );
    assert.deepEqual(mine.plan, {
      payments: 3,
      paid: 2,
      amount: 1100,
      state: "paused",
      payUrl: `https://invoice.stripe.com/i/test_c3_${suffix}`,
    });
    const list = await ok<AccountOrderList>(
      await call("GET", "/api/account/orders", buyer.cookie),
    );
    assert.equal(
      list.items.find((row) => row.id === course.id)?.plan?.state,
      "paused",
    );
    const adminView = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${course.id}`, admin.cookie),
    );
    assert.equal(adminView.plan?.state, "paused");
    assert.deepEqual(
      adminView.plan?.instalments.map((each) => [each.status, each.amount]),
      [
        ["paid", 1100],
        ["paid", 1100],
        ["failed", 1100],
      ],
    );
    const adminList = await ok<AdminOrderList>(
      await call("GET", "/api/admin/store/orders", admin.cookie),
    );
    assert.equal(
      adminList.items.find((row) => row.id === course.id)?.plan,
      "paused",
    );

    // --- Paid after all: open again, and paid in full ------------------------
    await deliver(planInvoice("paid", course, "c", 3, 1100));
    course = await orderRow(course.id);
    assert.equal(course.suspendedAt, null);
    assert.equal(course.instalmentsPaid, 3);
    assert.equal(course.total, 3300);
    assert.ok((await opens()).includes(courseId));
    assert.deepEqual(await upgrade(), { price: 200, was: 3500 });
    // The last payment in, the subscription is cancelled, should the
    // schedule not have ended it.
    assert.deepEqual(
      cancels.map((each) => each.subscriptionId),
      [`sub_c_${suffix}`],
    );
    // A payment past the last is flagged to refund, and cancels it again.
    await deliver(planInvoice("paid", course, "c", 4, 1100));
    course = await orderRow(course.id);
    assert.equal(course.instalmentsPaid, 4);
    assert.equal(course.total, 4400);
    assert.equal(
      (
        await ok<AdminOrder>(
          await call(
            "GET",
            `/api/admin/store/orders/${course.id}`,
            admin.cookie,
          ),
        )
      ).plan?.paid,
      4,
    );
    assert.deepEqual(
      cancels.map((each) => each.subscriptionId),
      [`sub_c_${suffix}`, `sub_c_${suffix}`],
    );
    // Then the subscription ends: nothing stops.
    await deliver(subscriptionEnded(course, "c"));
    course = await orderRow(course.id);
    assert.ok(course.planEndedAt);
    assert.equal(course.suspendedAt, null);
    assert.equal(
      (
        await ok<AccountOrder>(
          await call("GET", `/api/account/orders/${course.id}`, buyer.cookie),
        )
      ).plan?.state,
      "complete",
    );
    assert.deepEqual(
      (await timeline(course.id)).map((event) => event.message.split(":")[0]),
      [
        "Payment 2 of 3 paid",
        "Payment 3 of 3 (£11.00) failed; Stripe tries again on " +
          new Date((Math.floor(Date.now() / 1000) + 86_400) * 1000)
            .toISOString()
            .slice(0, 10),
        "Payment 3 of 3 (£11.00) failed and Stripe has stopped retrying",
        "Payment 3 of 3 paid",
        "Payment 4 of 3 was taken after the plan's last",
      ],
    );

    // --- Refunds: a partial one leaves the plan running ----------------------
    await emptyCart(second.cookie);
    await ok(await add(second.cookie, guideVariant));
    await ok<Cart>(await choose(second.cookie, true));
    const guideOrder = await ok<CheckoutSession>(await checkout(second.cookie));
    let plan = await orderRow(guideOrder.orderId);
    await completePlan(plan.id, "g", 800);
    await deliver(planInvoice("paid", plan, "g", 2, 800));
    plan = await orderRow(plan.id);
    assert.equal(plan.total, 1600);
    const downloadsOf = (userId: string) => () =>
      memberDownloads(db, {
        userId,
        origin: env.APP_ORIGIN,
        secret: env.BETTER_AUTH_SECRET,
      });
    const downloads = downloadsOf(second.id);
    assert.equal((await downloads()).length, 1);
    const refund = async (orderId: string, amount: number) =>
      ok<{ order: AdminOrder; message: string }>(
        await call(
          "POST",
          `/api/admin/store/orders/${orderId}/refund`,
          admin.cookie,
          { amount, reason: "requested_by_customer" },
        ),
      );
    const cancelled = cancels.length;
    const asked = refunds.length;
    const goodwill = await refund(plan.id, 500);
    assert.deepEqual(
      refunds.slice(asked).map((each) => [each.paymentIntentId, each.amount]),
      [[`pi_g2_${suffix}`, 500]],
    );
    assert.doesNotMatch(goodwill.message, /still to come/);
    assert.equal(cancels.length, cancelled, "the plan carries on");
    await deliver(refundEvent("g2_part", `pi_g2_${suffix}`, 500, false));
    plan = await orderRow(plan.id);
    assert.equal(plan.amountRefunded, 500);
    assert.equal(plan.status, "partially_refunded");
    assert.equal(plan.suspendedAt, null);
    assert.equal((await downloads()).length, 1, "access as it was");
    assert.equal(
      (
        await ok<AccountOrder>(
          await call("GET", `/api/account/orders/${plan.id}`, second.cookie),
        )
      ).plan?.state,
      "paying",
    );

    // --- A full one: the rest, newest first; the payment to come cancelled ---
    const all = await refund(plan.id, 1100);
    assert.deepEqual(
      refunds
        .slice(asked + 1)
        .map((each) => [each.paymentIntentId, each.amount]),
      [
        [`pi_g2_${suffix}`, 300],
        [`pi_g1_${suffix}`, 800],
      ],
    );
    assert.match(all.message, /payment still to come is cancelled/);
    assert.deepEqual(
      cancels.slice(cancelled).map((each) => each.subscriptionId),
      [`sub_g_${suffix}`],
    );
    // Stripe confirms each payment's refund: refunded in full.
    await deliver(refundEvent("g2_rest", `pi_g2_${suffix}`, 800, true));
    await deliver(refundEvent("g1_rest", `pi_g1_${suffix}`, 800, true));
    plan = await orderRow(plan.id);
    assert.equal(plan.status, "refunded");
    assert.equal(plan.amountRefunded, 1600);
    assert.equal((await downloads()).length, 0);
    await deliver(subscriptionEnded(plan, "g"));
    assert.ok((await orderRow(plan.id)).planEndedAt);

    // --- Stopped short by Stripe, then the missed payment paid ---------------
    await emptyCart(third.cookie);
    await ok(await add(third.cookie, guideVariant));
    await ok<Cart>(await choose(third.cookie, true));
    const stopped = await ok<CheckoutSession>(await checkout(third.cookie));
    let short = await orderRow(stopped.orderId);
    await completePlan(short.id, "s", 800);
    const thirdDownloads = downloadsOf(third.id);
    assert.equal((await thirdDownloads()).length, 1);
    await deliver(
      planInvoice("failed", short, "s", 2, 800, { next_payment_attempt: null }),
    );
    // Stripe gives up and cancels the subscription: the plan stops, and
    // what it bought stays closed.
    await deliver(subscriptionEnded(short, "s"));
    short = await orderRow(short.id);
    assert.ok(short.planEndedAt);
    assert.ok(short.suspendedAt);
    assert.equal((await thirdDownloads()).length, 0);
    const shortView = async () =>
      (
        await ok<AccountOrder>(
          await call("GET", `/api/account/orders/${short.id}`, third.cookie),
        )
      ).plan;
    assert.equal((await shortView())?.state, "stopped");
    // Paid from the link the buyer was sent: open again, and nothing more
    // is taken.
    await deliver(planInvoice("paid", short, "s", 2, 800));
    short = await orderRow(short.id);
    assert.equal(short.suspendedAt, null);
    assert.equal(short.instalmentsPaid, 2);
    assert.equal((await thirdDownloads()).length, 1);
    assert.equal((await shortView())?.state, "stopped");
    assert.deepEqual(
      (await timeline(short.id)).map((event) => event.message),
      [
        "Payment 2 of 3 (£8.00) failed and Stripe has stopped retrying: what it bought is paused until it's paid",
        "The payment plan stopped after 1 of 3 payments: what it bought is closed",
        "Payment 2 of 3 paid: £8.00. What it bought is open again, and no more payments are taken",
      ],
    );

    // --- A link's commission window opens with the first payment -------------
    await ok(await add(linked.cookie, courseVariant));
    await ok<Cart>(await choose(linked.cookie, true));
    const linkOrder = await ok<CheckoutSession>(await checkout(linked.cookie));
    await db
      .update(schema.storeOrders)
      .set({ referral: { code: `link${suffix}`, tag: null } })
      .where(eq(schema.storeOrders.id, linkOrder.orderId));
    const viaLink = await orderRow(linkOrder.orderId);
    await completePlan(viaLink.id, "l", 1100);
    // The second payment, past the month the link earns for.
    const later = Math.floor(Date.now() / 1000) + 40 * 86_400;
    await deliver(
      planInvoice("paid", viaLink, "l", 2, 1100, {
        status_transitions: {
          finalized_at: later,
          marked_uncollectible_at: null,
          paid_at: later,
          voided_at: null,
        },
      }),
    );
    assert.equal((await orderRow(viaLink.id)).instalmentsPaid, 2);
    assert.deepEqual(
      (
        await db
          .select()
          .from(schema.affiliateCommissions)
          .where(eq(schema.affiliateCommissions.affiliateId, linkAffiliateId))
      ).map((row) => [row.invoiceId, row.amount]),
      [[`pi_l1_${suffix}`, 220]],
    );
  } finally {
    const items = await db
      .select({ orderId: schema.storeOrderItems.orderId })
      .from(schema.storeOrderItems)
      .where(
        or(
          inArray(schema.storeOrderItems.productId, productIds),
          eq(schema.storeOrderItems.courseId, courseId),
        ),
      );
    const orderIds = [...new Set(items.map((item) => item.orderId))];
    await db
      .delete(schema.affiliateCommissions)
      .where(
        inArray(schema.affiliateCommissions.affiliateId, [
          affiliateId,
          linkAffiliateId,
        ]),
      );
    await db
      .delete(schema.affiliateReferredPayments)
      .where(
        inArray(schema.affiliateReferredPayments.affiliateId, [
          affiliateId,
          linkAffiliateId,
        ]),
      );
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
    await db.delete(schema.courses).where(eq(schema.courses.id, courseId));
    await db
      .delete(schema.affiliates)
      .where(inArray(schema.affiliates.id, [affiliateId, linkAffiliateId]));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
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
