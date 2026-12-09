import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminCourseSale,
  type CartChange,
  type CheckoutSession,
  type CourseFunnel,
  type PublicCourseSale,
  plans,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createLogger } from "../../src/lib/logger.js";
import { createAnalytics } from "../../src/modules/analytics/analytics.js";
import { orderSplit } from "../../src/modules/analytics/mrr.js";
import { createEventStore } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import { courseOrderGrants } from "../../src/modules/courses/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

/*
 * Course revenue you can trust (PRD 135), against a database, with Stripe
 * faked and its webhook fed signed fixtures. A paywall's checkout on a
 * lesson in French keeps the course's id in Stripe's metadata, and the
 * webhook's paywall_converted carries it and the subscription, stored; a
 * paywall's store sale on the course's page doesn't name the course (its
 * order lines do). The course is renamed, and its funnel still counts what
 * it earned: by its id, and from before the id was kept, by its address
 * with or without a language, current or former, while it had that
 * address; never the team's, another course's, a store sale's or a later
 * one's that didn't name it. Its store sales count the course's share of
 * each paid order less what came back of it, by currency, never the team's
 * or a bundle's. Of its subscriptions, which were cancelled (one whose
 * workspace was deleted too) and which renewed (a failed renewal and a
 * switch to yearly don't count), and a trial paid since at its price; of
 * its sales, which were refunded; and at each step, how many stopped there
 * and left. Two courses that had the same address at different times each
 * keep what was recorded there in their time, and two courses in one order
 * share its refund so they add up to Admin's Revenue. The CSV (admins and
 * viewers; signed out 401, anyone else 403) has a row for each, with how
 * far the buyer got and nobody's name or email.
 * course_funnel returns the same figures.
 */

const webhookSecret = "whsec_starter_course_revenue_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
/** A Stripe event fixture with its event id and object fields replaced. */
function stripeEvent(
  name: string,
  id: string,
  object: Record<string, unknown>,
) {
  const event = JSON.parse(
    readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
  event.id = id;
  event.created = Math.floor(Date.now() / 1000);
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}
/** A subscription fixture as written, with its placeholders filled. */
function subscriptionEvent(
  name: string,
  fill: Record<string, string>,
  metadata: Record<string, string> = {},
) {
  let text = readFileSync(
    new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
    "utf8",
  );
  for (const [key, value] of Object.entries(fill))
    text = text.replaceAll(`{{${key}}}`, value);
  const event = JSON.parse(text);
  event.data.object.metadata = { ...event.data.object.metadata, ...metadata };
  return { id: event.id as string, payload: JSON.stringify(event) };
}
const day = 86_400_000;

test("course revenue: by the course's id or any of its addresses, the team left out, store sales net of refunds, who left, and the CSV", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_course_revenue",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_course_revenue",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const logger = createLogger(env);
  // Server events stored as the app stores them: through the allowlist,
  // then the registry's properties.
  const events = createEventStore(db, { logger });
  const analytics = createAnalytics(env, logger, events);

  // Stripe, faked: the checkouts asked for, and the store's sessions.
  const checkouts: Parameters<BillingGateway["createCheckout"]>[0][] = [];
  const gateway: BillingGateway = {
    async createCustomer() {
      return `cus_${suffix}`;
    },
    async createCheckout(input) {
      checkouts.push(input);
      return `https://checkout.stripe.com/c/pay/cs_test_${suffix}`;
    },
    async createPortal() {
      return `https://billing.stripe.com/p/session/test_${suffix}`;
    },
    async listInvoices() {
      return [];
    },
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  let sessionCount = 0;
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      sessionCount += 1;
      const id = `cs_test_revenue_${suffix}_${sessionCount}`;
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
        id: `re_revenue_${suffix}`,
        status: "pending",
        amount: input.amount,
      };
    },
  };
  const billing = createBilling(db, env, {
    analytics,
    gateway,
    storeGateway,
    hooks: combineHooks(
      storeOrderHooks({
        appOrigin: env.APP_ORIGIN,
        events,
        emailReady: false,
        db,
        logger: { info() {}, warn() {} },
        downloadSecret: env.BETTER_AUTH_SECRET,
        enrolCourses: courseOrderGrants({ events }),
      }),
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    undefined,
    events,
  );

  const users: string[] = [];
  const orgs: string[] = [];
  const eventIds: string[] = [];
  const stripeEvents: string[] = [];
  const orderIds: string[] = [];
  const subscriptionIds: string[] = [];
  // The course's id, once it's made.
  let courseId = "";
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
  async function deliver(payload: string) {
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ received: boolean }>(response);
  }
  async function signup(name: string, role?: "admin" | "viewer") {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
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
    return { cookie, id: result.user.id as string, email, name };
  }
  type Person = Awaited<ReturnType<typeof signup>>;
  /** A paywall_converted recorded as the app records one. */
  const conversion = (
    userId: string | null,
    properties: Record<string, string | number | boolean>,
    daysAgo = 0,
  ) => {
    const id = crypto.randomUUID();
    eventIds.push(id);
    return {
      id,
      name: "paywall_converted",
      source: "server",
      userId,
      properties: {
        paywall: "default",
        plan: "pro",
        currency: "usd",
        trial: false,
        ...properties,
      },
      occurredAt: new Date(Date.now() - daysAgo * day),
    };
  };
  /** A paid store order of the course, written as the webhook leaves one. */
  async function order(
    person: Person,
    input: {
      currency: string;
      subtotal: number;
      shipping?: number;
      total: number;
      refunded?: number;
      daysAgo?: number;
      // The course's line (this course unless another's id is given), any
      // other courses' and a mug.
      course: {
        price: number;
        revoked?: boolean;
        bundleLine?: boolean;
        id?: string;
      };
      also?: { id: string; price: number; revoked?: boolean }[];
      other?: number;
    },
  ) {
    const id = `ord_revenue_${suffix}_${orderIds.length}`;
    orderIds.push(id);
    const paidAt = new Date(Date.now() - (input.daysAgo ?? 0) * day);
    const refunded = input.refunded ?? 0;
    await db.insert(schema.storeOrders).values({
      id,
      status:
        refunded >= input.total
          ? "refunded"
          : refunded
            ? "partially_refunded"
            : "paid",
      userId: person.id,
      currency: input.currency,
      subtotal: input.subtotal,
      shipping: input.shipping ?? 0,
      total: input.total,
      amountRefunded: refunded,
      paidAt,
      refundedAt: refunded ? new Date() : null,
    });
    await db.insert(schema.storeOrderItems).values([
      {
        id: `${id}_course`,
        orderId: id,
        position: 0,
        title: `Revenue course ${suffix}`,
        kind: "course",
        unitPrice: input.course.price,
        quantity: 1,
        courseId: input.course.id ?? courseId,
        bundleLineId: input.course.bundleLine ? `${id}_bundle` : null,
        revokedAt: input.course.revoked ? new Date() : null,
      },
      ...(input.also ?? []).map((line, index) => ({
        id: `${id}_course_${index}`,
        orderId: id,
        position: 2 + index,
        title: `Another course ${suffix}`,
        kind: "course",
        unitPrice: line.price,
        quantity: 1,
        courseId: line.id,
        revokedAt: line.revoked ? new Date() : null,
      })),
      ...(input.other
        ? [
            {
              id: `${id}_mug`,
              orderId: id,
              position: 1,
              title: "Mug",
              kind: "physical",
              unitPrice: input.other,
              quantity: 1,
            },
          ]
        : []),
    ]);
  }

  /** When a course was made, and when it last moved (its redirects). */
  async function backdate(id: string, made: number, moved: number) {
    await db
      .update(schema.courses)
      .set({ createdAt: new Date(made) })
      .where(eq(schema.courses.id, id));
    await db.execute(sql`
      update page_redirects set created_at = ${new Date(moved)}
      where page_id in (
        select page_id from course_lessons where course_id = ${id}
      )`);
  }

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const admin = await signup("revenue-admin", "admin");
    const viewer = await signup("revenue-viewer", "viewer");
    const outsider = await signup("revenue-outsider");
    // Subscribed at a lesson in French, then cancelled after a renewal;
    // finished the course.
    const subscriber = await signup("revenue-subscriber");
    // Converted before the course's id was kept, on its page; did lesson one.
    const plain = await signup("revenue-plain");
    // Converted before, on a lesson in Spanish under the old address;
    // renewed. Never enrolled.
    const renewer = await signup("revenue-renewer");
    // Their renewal's payment failed. Never enrolled.
    const failer = await signup("revenue-failer");
    // Bought it in the store from a paywall on its page, then got some
    // back; did lesson one.
    const buyer = await signup("revenue-buyer");
    // Bought it with a mug, in euros; some of the order came back, none
    // of the course's part. Never enrolled.
    const mugger = await signup("revenue-mugger");
    // Bought it and got it all back; opened it.
    const refunded = await signup("revenue-refunded");
    // Bought it two months ago. Never enrolled.
    const early = await signup("revenue-early");
    // Got it in a bundle: not the course's sale.
    const bundler = await signup("revenue-bundler");
    // Enrolled, never started.
    const reader = await signup("revenue-reader");
    // Switched to yearly without ever renewing. Never enrolled.
    const switcher = await signup("revenue-switcher");
    // Started a trial, paid since. Never enrolled.
    const trialer = await signup("revenue-trialer");
    // Subscribed, cancelled, and deleted their workspace. Never enrolled.
    const goner = await signup("revenue-goner");

    // --- The course: two lessons, on sale -------------------------------
    const oldSlug = `earns-${suffix}`;
    const newSlug = `earns-more-${suffix}`;
    const created = await ok<{
      id: string;
      modules: { id: string }[];
    }>(
      await call("POST", "/api/admin/courses", admin.cookie, {
        title: `Revenue course ${suffix}`,
        slug: oldSlug,
      }),
      201,
    );
    courseId = created.id;
    const id = created.id;
    const moduleId = created.modules[0]?.id ?? "";
    const add = async (title: string) =>
      (
        await ok<{ lesson: { id: string; pageId: string; slug: string } }>(
          await call("POST", `/api/admin/courses/${id}/lessons`, admin.cookie, {
            moduleId,
            title,
            minutes: 10,
          }),
          201,
        )
      ).lesson;
    const one = await add("Lesson one");
    const two = await add("Lesson two");
    for (const lesson of [one, two])
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${lesson.pageId}/publish`,
          admin.cookie,
        ),
      );
    const lessonSlug = one.slug.split("/").at(-1) ?? "";
    const draft = await ok<{ updatedAt: string }>(
      await call("GET", `/api/admin/courses/${id}`, admin.cookie),
    );
    await ok(
      await call("PUT", `/api/admin/courses/${id}`, admin.cookie, {
        status: "published",
        access: { free: false, email: false, plans: ["pro"], feature: null },
        cover: { src: "/media/course.webp", alt: "The course" },
        baseUpdatedAt: draft.updatedAt,
      }),
    );
    const sale = await ok<AdminCourseSale>(
      await call("PUT", `/api/admin/store/courses/${id}/sale`, admin.cookie, {
        onSale: true,
        price: 4900,
      }),
    );
    const productId = sale.sale?.productId ?? "";
    const publicSale = await ok<{ sale: PublicCourseSale | null }>(
      await call("GET", `/api/store/courses/${id}/sale`),
    );
    const variantId = publicSale.sale?.variantId ?? "";
    assert.ok(productId && variantId);

    // --- A paywall's checkout on a lesson, in French ----------------------
    const workspace = await ok<{ id: string }>(
      await call("POST", "/api/auth/organization/create", subscriber.cookie, {
        name: "Subscriber's",
        slug: `subscriber-${suffix}`,
      }),
    );
    orgs.push(workspace.id);
    const lessonPath = `/fr/courses/${oldSlug}/${lessonSlug}`;
    // On a course's address that isn't one: no course.
    await ok(
      await call("POST", "/api/site/paywall-checkout", subscriber.cookie, {
        plan: "pro",
        paywall: null,
        path: `/courses/missing-${suffix}`,
      }),
    );
    assert.equal(checkouts.at(-1)?.metadata?.paywallCourse, undefined);
    await ok(
      await call("POST", "/api/site/paywall-checkout", subscriber.cookie, {
        plan: "pro",
        paywall: null,
        path: `${lessonPath}?paywall-plan=pro`,
        device: "phone",
        source: "search",
      }),
    );
    const sent = checkouts.at(-1);
    assert.deepEqual(sent?.metadata, {
      paywall: "default",
      paywallPath: lessonPath,
      paywallDevice: "phone",
      paywallSource: "search",
      paywallCourse: id,
    });
    // Stripe's webhook: the conversion carries the course and the
    // subscription, and both are stored.
    const fill = {
      suffix,
      organizationId: workspace.id,
      userId: subscriber.id,
    };
    const started = subscriptionEvent(
      "customer.subscription.created",
      fill,
      sent?.metadata ?? {},
    );
    stripeEvents.push(started.id);
    subscriptionIds.push(`sub_${suffix}`);
    await deliver(started.payload);
    await events.flush();
    const [stored] = await db
      .select()
      .from(schema.analyticsEvents)
      .where(
        and(
          eq(schema.analyticsEvents.name, "paywall_converted"),
          eq(schema.analyticsEvents.userId, subscriber.id),
        ),
      );
    assert.deepEqual(stored?.properties, {
      paywall: "default",
      path: lessonPath,
      device: "phone",
      source: "search",
      organizationId: workspace.id,
      plan: "pro",
      currency: "usd",
      amount: 1900,
      trial: false,
      course: id,
      subscription: `sub_${suffix}`,
    });

    // --- A paywall's store sale on the course's page ----------------------
    await ok<CartChange>(
      await call("POST", "/api/store/cart/items", buyer.cookie, {
        variantId,
        quantity: 1,
      }),
    );
    const session = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", buyer.cookie, {
        paywall: {
          paywall: null,
          path: `/courses/${oldSlug}`,
          products: [productId],
        },
      }),
    );
    orderIds.push(session.orderId);
    const [pending] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, session.orderId));
    // The order keeps the paywall's sale as it was sent: a course's sales
    // are its order lines, so the sale doesn't name the course.
    assert.equal(pending?.attribution?.paywall?.path, `/courses/${oldSlug}`);
    assert.equal("course" in (pending?.attribution?.paywall ?? {}), false);
    const intent = `pi_revenue_${suffix}`;
    stripeEvents.push(
      `evt_revenue_paid_${suffix}`,
      `evt_revenue_refund_${suffix}`,
    );
    await deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_revenue_paid_${suffix}`,
        {
          id: pending?.stripeSessionId,
          amount_subtotal: 4900,
          amount_total: 4900,
          payment_intent: intent,
          metadata: { storeOrderId: session.orderId },
          shipping_cost: null,
          collected_information: null,
          total_details: {
            amount_discount: 0,
            amount_shipping: 0,
            amount_tax: 0,
          },
        },
      ),
    );
    await events.flush();
    const [sold] = await db
      .select()
      .from(schema.analyticsEvents)
      .where(
        and(
          eq(schema.analyticsEvents.name, "paywall_converted"),
          eq(schema.analyticsEvents.userId, buyer.id),
        ),
      );
    assert.equal(sold?.properties.plan, "product");
    assert.equal(sold?.properties.course, undefined);
    // £20 of it back: the course was all of the order, so off the course.
    await deliver(
      stripeEvent("charge.refunded.store", `evt_revenue_refund_${suffix}`, {
        payment_intent: intent,
        amount: 4900,
        amount_captured: 4900,
        amount_refunded: 2000,
        refunded: false,
      }),
    );
    const [partly] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, session.orderId));
    assert.equal(partly?.amountRefunded, 2000);
    const [line] = await db
      .select({ title: schema.storeOrderItems.title })
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, session.orderId));
    const title = line?.title ?? "";

    // The other sales, as the webhook leaves them.
    await order(mugger, {
      currency: "EUR",
      subtotal: 10000,
      shipping: 500,
      total: 10500,
      refunded: 3000,
      course: { price: 4000 },
      other: 6000,
    });
    await order(refunded, {
      currency: "GBP",
      subtotal: 4900,
      total: 4900,
      refunded: 4900,
      daysAgo: 10,
      course: { price: 4900, revoked: true },
    });
    await order(early, {
      currency: "GBP",
      subtotal: 4900,
      total: 4900,
      daysAgo: 60,
      course: { price: 4900 },
    });
    await order(bundler, {
      currency: "GBP",
      subtotal: 3000,
      total: 3000,
      course: { price: 0, bundleLine: true },
    });
    await order(admin, {
      currency: "GBP",
      subtotal: 4900,
      total: 4900,
      course: { price: 4900 },
    });
    await db
      .update(schema.storeOrderItems)
      .set({ title })
      .where(inArray(schema.storeOrderItems.orderId, orderIds.slice(1)));

    // --- The course gets a new address ------------------------------------
    const before = await ok<{ updatedAt: string }>(
      await call("GET", `/api/admin/courses/${id}`, admin.cookie),
    );
    await ok(
      await call("PUT", `/api/admin/courses/${id}`, admin.cookie, {
        slug: newSlug,
        baseUpdatedAt: before.updatedAt,
      }),
    );
    // The course was made three months ago and moved 20 days ago: an
    // address counts what was recorded there while the course had it.
    const now = Date.now();
    await backdate(id, now - 90 * day, now - 20 * day);

    // Conversions recorded before the course's id was kept, and ones that
    // aren't the course's.
    const org = `org-revenue-${suffix}`;
    orgs.push(org);
    await db
      .insert(schema.organization)
      .values({ id: org, name: org, slug: org });
    await db.insert(schema.subscriptions).values([
      {
        id: `sub_renewed_${suffix}`,
        organizationId: org,
        stripeCustomerId: `cus_renewed_${suffix}`,
        plan: "pro",
        status: "active",
        priceInterval: "month",
        priceIntervalCount: 1,
        currentPeriodStart: new Date(now - 5 * day),
        stripeEventAt: new Date(now),
        createdAt: new Date(now - 40 * day),
      },
      {
        id: `sub_failed_${suffix}`,
        organizationId: org,
        stripeCustomerId: `cus_failed_${suffix}`,
        plan: "pro",
        status: "past_due",
        priceInterval: "month",
        priceIntervalCount: 1,
        currentPeriodStart: new Date(now - 5 * day),
        paymentFailedAt: new Date(now - 4 * day),
        stripeEventAt: new Date(now),
        createdAt: new Date(now - 33 * day),
      },
      // Monthly for 17 days, then yearly: a new period, not a renewal.
      {
        id: `sub_switched_${suffix}`,
        organizationId: org,
        stripeCustomerId: `cus_switched_${suffix}`,
        plan: "pro",
        status: "active",
        priceInterval: "year",
        priceIntervalCount: 1,
        priceAmount: 19000,
        priceCurrency: "usd",
        currentPeriodStart: new Date(now - 3 * day),
        stripeEventAt: new Date(now),
        createdAt: new Date(now - 20 * day),
      },
      // A trial for two weeks, paid since at $29 a month.
      {
        id: `sub_trialed_${suffix}`,
        organizationId: org,
        stripeCustomerId: `cus_trialed_${suffix}`,
        plan: "pro",
        status: "active",
        priceInterval: "month",
        priceIntervalCount: 1,
        priceAmount: 2900,
        priceCurrency: "usd",
        quantity: 1,
        trialStart: new Date(now - 20 * day),
        trialEnd: new Date(now - 6 * day),
        currentPeriodStart: new Date(now - 6 * day),
        stripeEventAt: new Date(now),
        createdAt: new Date(now - 20 * day),
      },
    ]);
    subscriptionIds.push(
      `sub_renewed_${suffix}`,
      `sub_failed_${suffix}`,
      `sub_switched_${suffix}`,
      `sub_trialed_${suffix}`,
      `sub_gone_${suffix}`,
    );
    // Billing's record of changes: the switch, and a subscription whose
    // workspace was deleted after it was cancelled (its row went with it).
    const change = (
      name: string,
      subscription: string,
      daysAgo: number,
      fields: Partial<typeof schema.subscriptionChanges.$inferInsert>,
    ) => ({
      eventId: `evt_${name}_${suffix}`,
      subscriptionId: `sub_${subscription}_${suffix}`,
      organizationId: `org-gone-${suffix}`,
      at: new Date(now - daysAgo * day),
      startedAt: new Date(now - daysAgo * day),
      status: "active",
      plan: "pro",
      currency: "usd",
      ...fields,
    });
    await db.insert(schema.subscriptionChanges).values([
      change("switch_start", "switched", 20, {
        amount: 1900,
        interval: "month",
        intervalCount: 1,
      }),
      change("switch_yearly", "switched", 3, {
        previousStatus: "active",
        previousPlan: "pro",
        previousAmount: 1900,
        previousInterval: "month",
        previousIntervalCount: 1,
        // The monthly period it left, which began when it did (a month
        // back from this is never after its start, whatever the month).
        previousPeriodEnd: new Date(now + 7 * day),
        amount: 19000,
        interval: "year",
        intervalCount: 1,
      }),
      change("gone_start", "gone", 15, {
        amount: 1000,
        interval: "month",
        intervalCount: 1,
      }),
      change("gone_cancelled", "gone", 2, {
        previousStatus: "active",
        status: "canceled",
        amount: 1000,
        interval: "month",
        intervalCount: 1,
      }),
    ]);
    await db.insert(schema.analyticsEvents).values([
      // On its page as it is now, with no language: by its address.
      conversion(plain.id, {
        path: `/courses/${newSlug}/${lessonSlug}`,
        amount: 1500,
      }),
      // By its id, on its old address in Spanish.
      conversion(
        renewer.id,
        {
          path: `/es-419/courses/${oldSlug}`,
          course: id,
          currency: "eur",
          amount: 900,
          subscription: `sub_renewed_${suffix}`,
        },
        25,
      ),
      // By its id, wherever it was.
      conversion(failer.id, {
        path: "/pricing",
        amount: 2000,
        course: id,
        subscription: `sub_failed_${suffix}`,
      }),
      // A trial two months ago, by a workspace with no one named, on a
      // lesson under its old address in Spanish: by its address.
      conversion(
        null,
        {
          path: `/es-419/courses/${oldSlug}/${lessonSlug}`,
          amount: 0,
          trial: true,
        },
        60,
      ),
      // Switched to yearly; a trial paid since; cancelled, then their
      // workspace deleted.
      conversion(
        switcher.id,
        { course: id, amount: 1900, subscription: `sub_switched_${suffix}` },
        20,
      ),
      conversion(
        trialer.id,
        {
          course: id,
          amount: 0,
          trial: true,
          subscription: `sub_trialed_${suffix}`,
        },
        20,
      ),
      conversion(
        goner.id,
        { course: id, amount: 1000, subscription: `sub_gone_${suffix}` },
        15,
      ),
      // Its old address after it moved, and its new one before: whichever
      // course was there then, not this one.
      conversion(outsider.id, { path: `/courses/${oldSlug}`, amount: 7000 }),
      conversion(
        outsider.id,
        { path: `/courses/${newSlug}`, amount: 7000 },
        25,
      ),
      // The team's own: never counted.
      conversion(admin.id, { course: id, amount: 7000 }),
      conversion(viewer.id, { path: `/fr/courses/${newSlug}`, amount: 7000 }),
      // Another course's, on this one's address: the id wins.
      conversion(outsider.id, {
        path: `/courses/${newSlug}`,
        course: `another-${suffix}`,
        amount: 7000,
      }),
      // A store sale: the store's orders count it, not this.
      conversion(outsider.id, {
        plan: "product",
        path: `/courses/${newSlug}`,
        course: id,
        amount: 7000,
      }),
      // Another page altogether.
      conversion(outsider.id, {
        path: `/courses/${newSlug}-two`,
        amount: 7000,
      }),
      // Since the id was kept, one that doesn't name the course isn't its,
      // whatever its address: the checkout found no course there.
      conversion(outsider.id, {
        path: `/courses/${newSlug}`,
        subscription: `sub_elsewhere_${suffix}`,
        amount: 7000,
      }),
    ]);

    // The subscriber's subscription renews, then is cancelled.
    const ended = subscriptionEvent("customer.subscription.deleted", fill);
    stripeEvents.push(ended.id);
    await deliver(ended.payload);

    // --- How far each got ---------------------------------------------------
    for (const student of [subscriber, plain, refunded, reader])
      await ok(
        await call("POST", `/api/admin/courses/${id}/students`, admin.cookie, {
          email: student.email,
        }),
      );
    const open = async (lessonId: string, person: Person) =>
      ok(
        await call(
          "POST",
          `/api/courses/lessons/${lessonId}/open`,
          person.cookie,
        ),
      );
    const complete = async (lessonId: string, person: Person) => {
      await open(lessonId, person);
      await ok(
        await call(
          "PUT",
          `/api/courses/lessons/${lessonId}/progress`,
          person.cookie,
          { complete: true },
        ),
      );
    };
    await complete(one.id, subscriber);
    await complete(two.id, subscriber);
    await complete(one.id, plain);
    await complete(one.id, buyer);
    await open(one.id, refunded);
    // The team taking it: never counted.
    await complete(one.id, admin);

    // --- The funnel ---------------------------------------------------------
    const funnelPath = `/api/admin/courses/${id}/funnel`;
    const all = await ok<CourseFunnel>(
      await call("GET", funnelPath, viewer.cookie),
    );
    assert.deepEqual(
      all.steps.map((step) => [
        step.label,
        step.people,
        step.stopped,
        step.left,
      ]),
      [
        ["Enrolled", 5, 1, 0],
        ["Started", 4, 1, 1],
        ["Lesson one", 3, 2, 1],
        ["Lesson two", 1, 0, 0],
        ["Completed", 1, 1, 1],
      ],
    );
    // Everyone stopped somewhere.
    assert.equal(
      all.steps.reduce((sum, step) => sum + step.stopped, 0),
      all.steps[0]?.people,
    );
    const { students, ...revenue } = all.revenue;
    assert.deepEqual(revenue, {
      subscriptions: 8,
      trials: 1,
      // 19 + 15 + 20, the switcher's 19, the trial paid since at 29 and
      // the cancelled 10.
      mrr: [
        { currency: "usd", amount: 11200 },
        { currency: "eur", amount: 900 },
      ],
      cancelled: 2,
      renewed: 2,
      unlinked: 2,
      store: {
        orders: 4,
        refunded: 2,
        amounts: [
          { currency: "gbp", paid: 14700, refunded: 6900, net: 7800 },
          { currency: "eur", paid: 4000, refunded: 0, net: 4000 },
        ],
      },
    });
    assert.equal(students.purchase, 1);
    assert.equal(students.admin, 4);
    const recent = await ok<CourseFunnel>(
      await call("GET", `${funnelPath}?days=30`, admin.cookie),
    );
    assert.deepEqual(
      { ...recent.revenue, students: undefined },
      {
        subscriptions: 7,
        trials: 0,
        mrr: [
          { currency: "usd", amount: 11200 },
          { currency: "eur", amount: 900 },
        ],
        cancelled: 2,
        renewed: 2,
        unlinked: 1,
        store: {
          orders: 3,
          refunded: 2,
          amounts: [
            { currency: "eur", paid: 4000, refunded: 0, net: 4000 },
            { currency: "gbp", paid: 9800, refunded: 6900, net: 2900 },
          ],
        },
        students: undefined,
      },
    );

    // --- The CSV --------------------------------------------------------------
    const csvPath = `${funnelPath}/export`;
    assert.equal((await call("GET", csvPath)).status, 401);
    assert.equal((await call("GET", csvPath, outsider.cookie)).status, 403);
    assert.equal((await call("GET", csvPath, buyer.cookie)).status, 403);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/courses/missing-${suffix}/funnel/export`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const download = await call("GET", csvPath, viewer.cookie);
    assert.equal(download.status, 200);
    assert.equal(
      download.headers.get("content-type"),
      "text/csv; charset=utf-8",
    );
    assert.equal(
      download.headers.get("content-disposition"),
      `attachment; filename="course-revenue-${newSlug}.csv"`,
    );
    assert.equal(download.headers.get("cache-control"), "no-store");
    const csv = await download.text();
    assert.equal(
      (await (await call("GET", csvPath, admin.cookie)).text()) === csv,
      true,
    );
    const [header, ...rows] = csv.split("\r\n");
    assert.equal(
      header,
      "date,kind,plan_or_product,amount,currency,lesson_reached",
    );
    const dates = rows.map((row) => row.split(",")[0] ?? "");
    for (const date of dates) assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(dates, [...dates].sort());
    const pro = plans.pro.name;
    assert.deepEqual(
      rows.map((row) => row.split(",").slice(1).join(",")).sort(),
      [
        `subscription,${pro},19.00,USD,Completed`,
        `cancellation,${pro},19.00,USD,Completed`,
        `subscription,${pro},15.00,USD,Lesson one`,
        `subscription,${pro},9.00,EUR,Not enrolled`,
        `subscription,${pro},20.00,USD,Not enrolled`,
        `trial,${pro},0.00,USD,`,
        `subscription,${pro},19.00,USD,Not enrolled`,
        `subscription,${pro},29.00,USD,Not enrolled`,
        `subscription,${pro},10.00,USD,Not enrolled`,
        `cancellation,${pro},10.00,USD,Not enrolled`,
        `sale,${title},49.00,GBP,Lesson one`,
        `refund,${title},20.00,GBP,Lesson one`,
        `sale,${title},40.00,EUR,Not enrolled`,
        `sale,${title},49.00,GBP,Started`,
        `refund,${title},49.00,GBP,Started`,
        `sale,${title},49.00,GBP,Not enrolled`,
      ].sort(),
    );
    // Nobody's name, email or account in it.
    const people = [
      admin,
      viewer,
      outsider,
      subscriber,
      plain,
      renewer,
      failer,
      buyer,
      mugger,
      refunded,
      early,
      bundler,
      reader,
      switcher,
      trialer,
      goner,
    ];
    for (const person of people)
      for (const secret of [person.email, person.name, person.id])
        assert.ok(!csv.includes(secret), `the CSV names ${person.name}`);
    assert.ok(!csv.includes("@"));
    // The window: two months ago isn't in the last 30 days.
    const lately = await call("GET", `${csvPath}?days=30`, viewer.cookie);
    assert.equal(
      lately.headers.get("content-disposition"),
      `attachment; filename="course-revenue-${newSlug}-30d.csv"`,
    );
    assert.equal((await lately.text()).split("\r\n").length - 1, 14);

    // --- The agent tool -------------------------------------------------------
    const tool = await ok<{
      result: CourseFunnel & { course: { csv: string } };
    }>(
      await call("POST", "/api/agent/tools/course_funnel", admin.cookie, {
        input: { course: newSlug },
      }),
    );
    assert.deepEqual(tool.result.revenue, all.revenue);
    assert.deepEqual(tool.result.steps, all.steps);
    assert.equal(tool.result.course.csv, `${funnelPath}/export`);

    // --- An address two courses had, one after the other --------------------
    const intro = `intro-${suffix}`;
    const made = async (slug: string, lesson: string) => {
      const course = await ok<{ id: string; modules: { id: string }[] }>(
        await call("POST", "/api/admin/courses", admin.cookie, {
          title: `Intro ${slug}`,
          slug,
        }),
        201,
      );
      const added = (
        await ok<{ lesson: { pageId: string } }>(
          await call(
            "POST",
            `/api/admin/courses/${course.id}/lessons`,
            admin.cookie,
            {
              moduleId: course.modules[0]?.id ?? "",
              title: lesson,
              minutes: 5,
            },
          ),
          201,
        )
      ).lesson;
      await ok(
        await call(
          "POST",
          `/api/admin/pages/${added.pageId}/publish`,
          admin.cookie,
        ),
      );
      return course.id;
    };
    const move = async (courseId: string, slug: string) => {
      const current = await ok<{ updatedAt: string }>(
        await call("GET", `/api/admin/courses/${courseId}`, admin.cookie),
      );
      await ok(
        await call("PUT", `/api/admin/courses/${courseId}`, admin.cookie, {
          slug,
          baseUpdatedAt: current.updatedAt,
        }),
      );
    };
    // The first had it until 20 days ago. The second was made with it 10
    // days ago, once it was free, and moved on 2 days ago: both had it.
    const first = await made(intro, "Lesson A");
    await move(first, `intro-2-${suffix}`);
    await backdate(first, now - 90 * day, now - 20 * day);
    const second = await made(intro, "Lesson B");
    await move(second, `intro-b-${suffix}`);
    await backdate(second, now - 10 * day, now - 2 * day);
    await db.insert(schema.analyticsEvents).values([
      conversion(outsider.id, { path: `/courses/${intro}`, amount: 1100 }, 30),
      conversion(
        outsider.id,
        { path: `/fr/courses/${intro}`, amount: 2200 },
        5,
      ),
      // Between the two: neither's.
      conversion(outsider.id, { path: `/courses/${intro}`, amount: 3300 }, 15),
    ]);
    // Both courses in one order, 60 of 100 back with neither taken back;
    // and both with a mug and shipping, 90 back.
    const both = { price: 5000, id: first };
    await order(outsider, {
      currency: "GBP",
      subtotal: 10000,
      total: 10000,
      refunded: 6000,
      course: both,
      also: [{ id: second, price: 5000 }],
    });
    await order(outsider, {
      currency: "EUR",
      subtotal: 16000,
      shipping: 500,
      total: 16500,
      refunded: 9000,
      course: both,
      also: [{ id: second, price: 5000 }],
      other: 6000,
    });
    const revenueOf = async (courseId: string) =>
      (
        await ok<CourseFunnel>(
          await call(
            "GET",
            `/api/admin/courses/${courseId}/funnel`,
            admin.cookie,
          ),
        )
      ).revenue;
    const a = await revenueOf(first);
    const b = await revenueOf(second);
    assert.deepEqual(
      [a.subscriptions, a.mrr],
      [1, [{ currency: "usd", amount: 1100 }]],
    );
    assert.deepEqual(
      [b.subscriptions, b.mrr],
      [1, [{ currency: "usd", amount: 2200 }]],
    );
    // The refund shared: 30 off each, and 12.50 off each once the mug and
    // shipping are back.
    const shared = {
      orders: 2,
      refunded: 2,
      amounts: [
        { currency: "eur", paid: 5000, refunded: 1250, net: 3750 },
        { currency: "gbp", paid: 5000, refunded: 3000, net: 2000 },
      ],
    };
    assert.deepEqual(a.store, shared);
    assert.deepEqual(b.store, shared);
    // Together, what Admin → Analytics → Revenue keeps for the courses.
    const orders = {
      gbp: { total: 10000, subtotal: 10000, shipping: 0, amountRefunded: 6000 },
      eur: {
        total: 16500,
        subtotal: 16000,
        shipping: 500,
        amountRefunded: 9000,
      },
    };
    for (const [currency, totals] of Object.entries(orders))
      assert.equal(
        [a, b].reduce(
          (sum, each) =>
            sum +
            (each.store.amounts.find((one) => one.currency === currency)?.net ??
              0),
          0,
        ),
        orderSplit(totals, { sold: 10000, revoked: false }).courses,
        currency,
      );
  } finally {
    await events.flush();
    if (eventIds.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.id, eventIds));
    if (users.length)
      await db
        .delete(schema.analyticsEvents)
        .where(inArray(schema.analyticsEvents.userId, users));
    await db
      .delete(schema.analyticsEvents)
      .where(
        sql`${schema.analyticsEvents.properties} ->> 'subscription' = ${`sub_${suffix}`}`,
      );
    // What the app told its webhooks: the lessons published and completed.
    await db
      .delete(schema.appEvents)
      .where(sql`${schema.appEvents.payload}::text like ${`%${suffix}%`}`);
    if (stripeEvents.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, stripeEvents));
    if (subscriptionIds.length)
      await db
        .delete(schema.subscriptionChanges)
        .where(
          inArray(schema.subscriptionChanges.subscriptionId, subscriptionIds),
        );
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    await db
      .delete(schema.storePaymentRefunds)
      .where(
        sql`${schema.storePaymentRefunds.paymentIntentId} like ${`%_${suffix}`}`,
      );
    const course = await db
      .select({ id: schema.courses.id })
      .from(schema.courses)
      .where(
        inArray(schema.courses.slug, [
          `earns-${suffix}`,
          `earns-more-${suffix}`,
          `intro-${suffix}`,
          `intro-2-${suffix}`,
          `intro-b-${suffix}`,
        ]),
      );
    const courseIds = course.map((row) => row.id);
    const productIds = courseIds.length
      ? (
          await db
            .select({ id: schema.storeProducts.id })
            .from(schema.storeProducts)
            .where(inArray(schema.storeProducts.courseId, courseIds))
        ).map((row) => row.id)
      : [];
    if (productIds.length) {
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
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    }
    if (courseIds.length) {
      const lessonPages = await db
        .select({ id: schema.courseLessons.pageId })
        .from(schema.courseLessons)
        .where(inArray(schema.courseLessons.courseId, courseIds));
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
      if (lessonPages.length)
        await db.delete(schema.pages).where(
          inArray(
            schema.pages.id,
            lessonPages.map((row) => row.id),
          ),
        );
    }
    if (orgs.length) {
      await db
        .delete(schema.subscriptions)
        .where(inArray(schema.subscriptions.organizationId, orgs));
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    }
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
