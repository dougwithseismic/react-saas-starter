import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminCourseSale,
  type AffiliateOverview,
  affiliateTerms,
  type CartChange,
  type CheckoutSession,
  experimentCreateSchema,
  type GroupDetail,
} from "@repo/contracts";
import { createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  type BillingHooks,
  combineHooks,
} from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import { courseOrderGrants } from "../../src/modules/courses/service.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_affiliate_lock_order_test";
const hour = 3_600_000;
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Two webhooks for one buyer at the same moment (PRD 138): a course sale
// and an invoice, for a person an affiliate referred who is in a running
// revenue test. Both book revenue on the buyer's test assignment, and both
// write a commission, under a cap taking the affiliate's lock. With the
// listeners in the server's order (the affiliate's last, app.ts) neither
// waits on the other while holding what the other needs, so both answer
// 200 and both commissions are written, capped or not. With no cap there
// is no lock to wait for, whatever the order. In the other order a capped
// commission deadlocks: its listener then fails the webhook rather than
// skipping the commission, nothing of the event is recorded, and Stripe's
// redelivery writes it.
test("affiliate commissions and the experiments listener never deadlock", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_affiliate_lock_order",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_affiliate_lock_order",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  // The third of this month, at noon UTC, for the groups and the payments.
  const today = new Date();
  const start = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 3, 12),
  );
  const at = (offset: number) => new Date(start.getTime() + offset);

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
    async invoicePromotionCodes() {
      return [];
    },
  };
  let sessionCount = 0;
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      sessionCount += 1;
      const id = `cs_test_lock_${suffix}_${sessionCount}`;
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
        id: `re_lock_${suffix}`,
        status: "pending",
        amount: input.amount,
      };
    },
  };
  // What the commission listeners logged as failing.
  const failures: Array<Record<string, unknown>> = [];
  const affiliates = createAffiliates(db, env, {
    terms: { ...affiliateTerms, payoutMinimums: {} },
    now: () => start,
    sendEmail: async () => {},
    logger: {
      warn() {},
      error(details: unknown) {
        failures.push(details as Record<string, unknown>);
      },
    },
  });
  const experiments = createExperiments(db, { logger: { warn() {} } });
  const orderWriter = () =>
    storeOrderHooks({
      experiments,
      appOrigin: env.APP_ORIGIN,
      events: { async enqueue() {} },
      emailReady: false,
      db,
      logger: { info() {}, warn() {} },
      downloadSecret: env.BETTER_AUTH_SECRET,
      enrolCourses: courseOrderGrants({ events: { async enqueue() {} } }),
    });
  // The server's order (app.ts, index.ts): experiments and the store's
  // order writer, then the affiliate program's listeners.
  const serverOrder: BillingHooks = combineHooks(
    experiments.hooks,
    orderWriter(),
    affiliates.hooks,
    affiliates.orderHooks,
  );
  // The invoice's commission before experiments, as it once was: only to
  // make a capped commission deadlock.
  const otherOrder: BillingHooks = combineHooks(
    affiliates.hooks,
    experiments.hooks,
    orderWriter(),
    affiliates.orderHooks,
  );
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: serverOrder,
  });
  const other = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: otherOrder,
  });
  const auth = createAuth(db, env);
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    affiliates,
    experiments,
  );

  const users: string[] = [];
  const orgs: string[] = [];
  const events: string[] = [];
  const affiliateIds: string[] = [];
  const groupIds: string[] = [];
  const productIds: string[] = [];
  const paymentKeys: string[] = [];
  const courseId = `course-lock-${suffix}`;
  const pageId = `page-lock-${suffix}`;
  let experimentId = "";
  const [settingsBefore] = await db.select().from(schema.storeSettings);

  function call(
    path: string,
    options: { cookie?: string; body?: unknown; method?: string } = {},
  ) {
    return app.request(path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: {
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
        [CLIENT_IP_HEADER]: testIp(),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string, cookie?: string) {
    const response = await call("/api/auth/sign-up/email", {
      ...(cookie ? { cookie } : {}),
      body: {
        email: `${name.toLowerCase()}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const session = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(session);
    return { id: result.user.id as string, cookie: session };
  }
  // A person who signed up through an affiliate's link, with an
  // organisation made through it.
  async function referred(name: string, code: string) {
    const link = await app.request(`/r/${code}`);
    assert.equal(link.status, 302);
    const ref = link.headers.get("set-cookie")?.split(";")[0];
    assert.ok(ref);
    const person = await account(name, ref);
    const org = await ok<{ id: string }>(
      await call("/api/auth/organization/create", {
        cookie: `${person.cookie}; ${ref}`,
        body: { name: `${name}co`, slug: `${name.toLowerCase()}co-${suffix}` },
      }),
    );
    orgs.push(org.id);
    return { ...person, org: org.id };
  }
  async function join(name: string, group: GroupDetail) {
    const person = await account(name);
    const overview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", {
        cookie: person.cookie,
        body: {
          pitch: "Videos about billing.",
          payoutMethod: "paypal",
          payoutDetails: "payouts@example.com",
          group: group.group.slug,
        },
      }),
      201,
    );
    assert.equal(overview.affiliate?.status, "approved");
    const id = overview.affiliate?.id ?? "";
    affiliateIds.push(id);
    const [row] = await db
      .select({ code: schema.affiliates.code })
      .from(schema.affiliates)
      .where(eq(schema.affiliates.id, id));
    assert.ok(row?.code);
    return { id, code: row.code };
  }
  const fixture = (name: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      ).replaceAll("{{suffix}}", suffix),
    );

  // A webhook delivery, as Stripe sees it: its status.
  type Deliver = (payload: string) => Promise<number>;
  const toServer: Deliver = async (payload) =>
    (
      await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      })
    ).status;
  const toOtherOrder: Deliver = (payload) =>
    other.receiveWebhook(payload, sign(payload)).then(
      () => 200,
      () => 500,
    );

  // The backend another one is waiting for, once it waits.
  async function waitingOn(pid: number) {
    for (let tries = 0; tries < 400; tries++) {
      const { rows } = await pool.query<{ pid: number }>(
        "select pid from pg_stat_activity where $1 = any(pg_blocking_pids(pid))",
        [pid],
      );
      if (rows[0]) return rows[0].pid;
      await pause(25);
    }
    throw new Error(`nothing waited on backend ${pid}`);
  }
  async function recorded(eventId: string) {
    const [row] = await db
      .select({ id: schema.billingEvents.id })
      .from(schema.billingEvents)
      .where(eq(schema.billingEvents.id, eventId));
    return Boolean(row);
  }
  async function commissionOn(invoiceId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, invoiceId));
    return row ?? null;
  }

  // A person the group's new affiliate referred, in the revenue test, with
  // a course order and their organisation's invoice paid at the same
  // moment. The course payment's commission lock is held until both
  // webhooks wait, so the sale has booked its test revenue and the invoice
  // waits on that row; then the lock is let go.
  let variantId = "";
  let deadlockTimeout = 1_000;
  async function race(
    name: string,
    affiliateName: string,
    group: GroupDetail,
    deliver: Deliver,
  ) {
    const affiliate = await join(affiliateName, group);
    const buyer = await referred(name, affiliate.code);
    await experiments.assign({
      experimentIds: [experimentId],
      visitorId: crypto.randomUUID(),
      userId: buyer.id,
      bot: false,
      admin: false,
      device: "desktop",
    });
    // Assigned before anything was paid.
    await db
      .update(schema.experimentAssignments)
      .set({ assignedAt: at(-30 * 24 * hour) })
      .where(eq(schema.experimentAssignments.userId, buyer.id));
    await ok<CartChange>(
      await call("/api/store/cart/items", {
        cookie: buyer.cookie,
        body: { variantId, quantity: 1 },
      }),
    );
    const checkout = await ok<CheckoutSession>(
      await call("/api/store/checkout", { cookie: buyer.cookie, body: {} }),
    );
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, checkout.orderId));
    assert.ok(order?.stripeSessionId);
    paymentKeys.push(`order:${order.id}`);
    const coursePi = `pi_lock_course_${name.toLowerCase()}_${suffix}`;
    const sale = fixture("checkout.session.completed.store");
    sale.id = `evt_lock_course_${name.toLowerCase()}_${suffix}`;
    sale.created = Math.floor(at(hour).getTime() / 1000);
    Object.assign(sale.data.object, {
      id: order.stripeSessionId,
      amount_subtotal: 4900,
      amount_total: 4900,
      payment_intent: coursePi,
      metadata: { storeOrderId: checkout.orderId },
      shipping_cost: null,
      collected_information: null,
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
    });
    const paid = fixture("invoice.paid");
    const invoice = paid.data.object;
    paid.id = `evt_lock_paid_${name.toLowerCase()}_${suffix}`;
    invoice.id = `in_lock_${name.toLowerCase()}_${suffix}`;
    invoice.currency = "gbp";
    invoice.amount_due = 10_000;
    invoice.amount_paid = 10_000;
    invoice.subtotal = 10_000;
    invoice.total = 10_000;
    invoice.customer = `cus_${buyer.org}`;
    invoice.parent.subscription_details.metadata.organizationId = buyer.org;
    invoice.status_transitions.paid_at = Math.floor(
      at(hour + 60_000).getTime() / 1000,
    );
    events.push(sale.id, paid.id);
    paymentKeys.push(invoice.id);

    const gate = await pool.connect();
    let sold: Promise<number> = Promise.resolve(0);
    let invoiced: Promise<number> = Promise.resolve(0);
    try {
      await gate.query("begin");
      const { rows } = await gate.query<{ pid: number }>(
        "select pg_backend_pid() as pid",
      );
      await gate.query("select pg_advisory_xact_lock(19, hashtext($1))", [
        coursePi,
      ]);
      sold = deliver(JSON.stringify(sale));
      const seller = await waitingOn(rows[0]?.pid ?? 0);
      invoiced = deliver(JSON.stringify(paid));
      await waitingOn(seller);
      // Well past the deadlock timeout, so the invoice has checked for a
      // deadlock (none yet) before the sale can wait on it: then a
      // deadlock is always the sale's to find, and to lose.
      await pause(deadlockTimeout + 1_000);
    } finally {
      await gate.query("commit");
      gate.release();
    }
    const statuses = await Promise.all([sold, invoiced]);
    await affiliates.idle();
    return {
      statuses,
      sale: { eventId: sale.id as string, payload: JSON.stringify(sale) },
      saleId: coursePi,
      invoiceEventId: paid.id as string,
      invoiceId: invoice.id as string,
      orderId: order.id,
    };
  }

  try {
    const timeout = await pool.query<{ ms: number }>(
      "select setting::int as ms from pg_settings where name = 'deadlock_timeout'",
    );
    deadlockTimeout = timeout.rows[0]?.ms ?? deadlockTimeout;
    // The store sells in pounds, the program's currency.
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const grace = await account("Grace");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, grace.id));
    // Admin changes need a passkey sign-in in the last 15 minutes.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, grace.id));
    const admin = { cookie: grace.cookie };

    // A course on sale alone, at £49.
    await db.insert(schema.courses).values({
      id: courseId,
      slug: courseId,
      title: `Locked course ${suffix}`,
      summary: "A course to sell alone.",
      status: "published",
      cover: { src: "/media/course.webp", alt: "The course" },
    });
    const onSale = await ok<AdminCourseSale>(
      await call(`/api/admin/store/courses/${courseId}/sale`, {
        method: "PUT",
        ...admin,
        body: { onSale: true, price: 4900 },
      }),
    );
    productIds.push(onSale.sale?.productId ?? "");
    const [variant] = await db
      .select({ id: schema.storeVariants.id })
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.productId, onSale.sale?.productId ?? ""));
    assert.ok(variant);
    variantId = variant.id;

    // A running test that rewards revenue, from a subscription's first
    // invoice and from a store order.
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `lock-${suffix}`,
      title: "Lock order",
      content: {},
      published: { title: "Lock order", description: "", content: {} },
      publishedAt: new Date(),
    });
    const bandit = await experiments.create(
      grace.id,
      experimentCreateSchema.parse({
        name: "Lock order",
        kind: "page",
        pageId,
        goal: { type: "subscribe" },
        allocation: "bandit",
        reward: "revenue",
      }),
    );
    experimentId = bandit.id;
    await experiments.act(bandit.id, { action: "start" });

    const group = async (name: string, perMonth: number | null) => {
      const created = await ok<GroupDetail>(
        await call("/api/admin/affiliates/groups", {
          ...admin,
          body: {
            name,
            slug: `${name.toLowerCase()}-${suffix}`,
            rate: { commissionPercent: 20, commissionMonths: null },
            applications: "auto",
            ...(perMonth ? { caps: { perCustomer: null, perMonth } } : {}),
          },
        }),
        201,
      );
      groupIds.push(created.group.id);
      return created;
    };
    // A cap with room for both: £20 on the invoice, £9.80 on the course.
    const plain = await group("Plain", null);
    const capped = await group("Capped", 100_000);
    const both = async (run: Awaited<ReturnType<typeof race>>) => {
      const sale = await commissionOn(run.saleId);
      const invoice = await commissionOn(run.invoiceId);
      assert.equal(sale?.amount, 980, "the course sale's commission");
      assert.equal(invoice?.amount, 2_000, "the invoice's commission");
      return { sale, invoice };
    };

    // The server's order, with no cap and with one: both go through.
    for (const [name, affiliateName, chosen] of [
      ["Pat", "Ada", plain],
      ["Quinn", "Bea", capped],
    ] as const) {
      const run = await race(name, affiliateName, chosen, toServer);
      assert.deepEqual(run.statuses, [200, 200], name);
      const written = await both(run);
      assert.equal(written.sale?.cap, null);
      assert.equal(written.invoice?.cap, null);
    }
    // What failed, by listener and Postgres's error code.
    const failed = () =>
      failures.map((failure) => [failure.step, failure.errorCode]);
    assert.deepEqual(failed(), []);

    // No cap, no lock: the other order goes through too.
    const ray = await race("Ray", "Cy", plain, toOtherOrder);
    assert.deepEqual(ray.statuses, [200, 200]);
    await both(ray);
    assert.deepEqual(failed(), []);

    // Capped in the other order, the sale loses the deadlock. Its webhook
    // fails, so nothing of it is kept: no event id, no paid order, no
    // commission. The invoice's goes through.
    const sam = await race("Sam", "Dee", capped, toOtherOrder);
    assert.deepEqual(sam.statuses, [500, 200]);
    assert.equal(await recorded(sam.sale.eventId), false);
    assert.equal(await recorded(sam.invoiceEventId), true);
    assert.equal(await commissionOn(sam.saleId), null);
    assert.equal((await commissionOn(sam.invoiceId))?.amount, 2_000);
    const [unpaid] = await db
      .select({ paidAt: schema.storeOrders.paidAt })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, sam.orderId));
    assert.equal(unpaid?.paidAt, null);
    assert.deepEqual(failed(), [["store_session", "40P01"]]);
    // Stripe delivers it again, and its commission is written.
    assert.equal(await toOtherOrder(sam.sale.payload), 200);
    await affiliates.idle();
    assert.equal(await recorded(sam.sale.eventId), true);
    await both(sam);
  } finally {
    await affiliates.idle();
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
    if (affiliateIds.length) {
      await db
        .delete(schema.affiliateCommissions)
        .where(inArray(schema.affiliateCommissions.affiliateId, affiliateIds));
      await db
        .delete(schema.affiliateFlags)
        .where(inArray(schema.affiliateFlags.affiliateId, affiliateIds));
    }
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
    if (paymentKeys.length)
      await db
        .delete(schema.experimentPayments)
        .where(inArray(schema.experimentPayments.invoiceId, paymentKeys));
    await db
      .delete(schema.experiments)
      .where(eq(schema.experiments.pageId, pageId));
    await db.delete(schema.pages).where(eq(schema.pages.id, pageId));
    const variantIds = productIds.length
      ? (
          await db
            .select({ id: schema.storeVariants.id })
            .from(schema.storeVariants)
            .where(inArray(schema.storeVariants.productId, productIds))
        ).map((row) => row.id)
      : [];
    if (variantIds.length)
      await db
        .delete(schema.storeCartItems)
        .where(inArray(schema.storeCartItems.variantId, variantIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    await db.delete(schema.courses).where(eq(schema.courses.id, courseId));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    if (events.length)
      await db
        .delete(schema.billingEvents)
        .where(inArray(schema.billingEvents.id, events));
    if (affiliateIds.length)
      await db
        .delete(schema.affiliates)
        .where(inArray(schema.affiliates.id, affiliateIds));
    if (groupIds.length) {
      await db
        .delete(schema.affiliateInvites)
        .where(inArray(schema.affiliateInvites.groupId, groupIds));
      await db
        .delete(schema.affiliateGroupRateChanges)
        .where(inArray(schema.affiliateGroupRateChanges.groupId, groupIds));
      await db
        .delete(schema.affiliateGroups)
        .where(inArray(schema.affiliateGroups.id, groupIds));
    }
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
