import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminAffiliateDetail,
  type AdminCourseSale,
  type AffiliateOverview,
  affiliateTerms,
  type CartChange,
  type CheckoutSession,
  type GroupDetail,
  type PublicProgram,
} from "@repo/contracts";
import { createDatabase, eq, inArray, or, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAffiliates } from "../../src/modules/affiliates/service.js";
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

const webhookSecret = "whsec_starter_affiliate_caps_test";
const hour = 3_600_000;
const day = 24 * hour;
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// Commission caps (PRD 138), against a database, with Stripe faked and its
// webhook fed signed fixtures through billing's listeners, as the server
// runs them: a cap per referred customer and per month, set on a group and
// kept in its history; a commission cut to the room left, keeping what it
// would have earned and which cap cut it, down to a recorded 0; the
// smaller room winning when both caps bind; a month's cap starting again
// the next month; payments made before a cap keeping their commission; a
// refund of a capped commission shrinking it, freeing room for later
// payments and raising nothing else; a raised cap leaving earlier
// commissions alone; course sales counting toward both caps; another
// currency neither capped nor counted; payments for one affiliate at the
// same moment never passing a cap; a self-referred course sale capped to
// nothing still checked for fraud; and what the affiliate, the admin and
// the partner page see of it.
test("affiliate commission caps", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_affiliate_caps",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_affiliate_caps",
    STRIPE_PRICE_PRO: "price_pro_test",
    STRIPE_PRICE_TEAM: "price_team_test",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  // The third of this month, at noon UTC: payments in the days after it
  // stay in the month, and the next month is a known date.
  const today = new Date();
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 3, 12));
  let clock = start;
  const at = (offset: number) => new Date(start.getTime() + offset);

  const paymentInvoices = new Map<string, string>();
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
    async findInvoiceForPayment(paymentIntentId) {
      return paymentInvoices.get(paymentIntentId) ?? null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  let sessionCount = 0;
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      sessionCount += 1;
      const id = `cs_test_caps_${suffix}_${sessionCount}`;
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
        id: `re_caps_${suffix}`,
        status: "pending",
        amount: input.amount,
      };
    },
  };
  const affiliates = createAffiliates(db, env, {
    terms: { ...affiliateTerms, payoutMinimums: {} },
    now: () => clock,
    sendEmail: async () => {},
  });
  // The listeners as the server combines them: the store's order writer,
  // then the affiliate program's, the course sale listeners reading what
  // the writer wrote.
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: combineHooks(
      storeOrderHooks({
        appOrigin: env.APP_ORIGIN,
        events: { async enqueue() {} },
        emailReady: false,
        db,
        logger: { info() {}, warn() {} },
        downloadSecret: env.BETTER_AUTH_SECRET,
        enrolCourses: courseOrderGrants({ events: { async enqueue() {} } }),
      }),
      affiliates.hooks,
      affiliates.orderHooks,
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing, affiliates);

  const users: string[] = [];
  const orgs: string[] = [];
  const events: string[] = [];
  const affiliateIds: string[] = [];
  const groupIds: string[] = [];
  const productIds: string[] = [];
  const courseId = `course-caps-${suffix}`;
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
  type Person = Awaited<ReturnType<typeof account>>;
  async function organization(name: string, person: Person, ref: string) {
    const org = await ok<{ id: string }>(
      await call("/api/auth/organization/create", {
        cookie: `${person.cookie}; ${ref}`,
        body: { name, slug: `${name.toLowerCase()}-${suffix}` },
      }),
    );
    orgs.push(org.id);
    return org.id;
  }
  // The referral cookie from following an affiliate's main link.
  async function follow(code: string) {
    const response = await app.request(`/r/${code}`);
    assert.equal(response.status, 302);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  }
  // A referred person: signed up through the link, with an organisation.
  async function referred(name: string, code: string) {
    const ref = await follow(code);
    const person = await account(name, ref);
    return {
      ...person,
      ref,
      org: await organization(`${name}co`, person, ref),
    };
  }
  const fixture = (name: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      ).replaceAll("{{suffix}}", suffix),
    );
  async function deliver(payload: string) {
    events.push(JSON.parse(payload).id);
    await ok(
      await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      }),
    );
  }
  let invoiceCount = 0;
  // A paid invoice's webhook, in pounds unless said otherwise.
  function invoicePaid(
    organizationId: string,
    paidAt: Date,
    amount = 10_000,
    currency = "gbp",
  ) {
    const key = `${++invoiceCount}`;
    const event = fixture("invoice.paid");
    const invoice = event.data.object;
    event.id = `evt_caps_paid_${key}_${suffix}`;
    invoice.id = `in_caps_${key}_${suffix}`;
    invoice.currency = currency;
    invoice.amount_due = amount;
    invoice.amount_paid = amount;
    invoice.subtotal = amount;
    invoice.total = amount;
    invoice.customer = `cus_${organizationId}`;
    invoice.parent.subscription_details.metadata.organizationId =
      organizationId;
    invoice.status_transitions.paid_at = Math.floor(paidAt.getTime() / 1000);
    return { invoiceId: invoice.id as string, payload: JSON.stringify(event) };
  }
  async function pay(
    organizationId: string,
    paidAt: Date,
    amount?: number,
    currency?: string,
  ) {
    const paid = invoicePaid(organizationId, paidAt, amount, currency);
    await deliver(paid.payload);
    return paid.invoiceId;
  }
  async function refund(invoiceId: string, amount: number, refunded: number) {
    const event = fixture("charge.refunded");
    const charge = event.data.object;
    event.id = `evt_caps_refunded_${invoiceId}_${refunded}`;
    charge.id = `ch_${invoiceId}`;
    charge.currency = "gbp";
    charge.payment_intent = `pi_${invoiceId}`;
    charge.amount = amount;
    charge.amount_captured = amount;
    charge.amount_refunded = refunded;
    charge.refunded = refunded >= amount;
    paymentInvoices.set(charge.payment_intent, invoiceId);
    await deliver(JSON.stringify(event));
  }
  async function commission(invoiceId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, invoiceId));
    assert.ok(row, `a commission on ${invoiceId}`);
    return row;
  }
  const capOf = (row: { cap: string | null; uncapped: number | null }) =>
    row.cap ? { cap: row.cap, uncapped: row.uncapped } : null;
  // The course, bought alone in the store by a person, paid at a time.
  let variantId = "";
  async function buyCourse(person: Person, paidAt: Date, name: string) {
    await ok<CartChange>(
      await call("/api/store/cart/items", {
        cookie: person.cookie,
        body: { variantId, quantity: 1 },
      }),
    );
    const session = await ok<CheckoutSession>(
      await call("/api/store/checkout", { cookie: person.cookie, body: {} }),
    );
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, session.orderId));
    assert.ok(order?.stripeSessionId);
    const paymentIntent = `pi_caps_course_${name}_${suffix}`;
    const event = fixture("checkout.session.completed.store");
    event.id = `evt_caps_course_${name}_${suffix}`;
    event.created = Math.floor(paidAt.getTime() / 1000);
    Object.assign(event.data.object, {
      id: order.stripeSessionId,
      amount_subtotal: 4900,
      amount_total: 4900,
      payment_intent: paymentIntent,
      metadata: { storeOrderId: session.orderId },
      shipping_cost: null,
      collected_information: null,
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
    });
    await deliver(JSON.stringify(event));
    return paymentIntent;
  }
  const application = (group: string) => ({
    pitch: "Videos about billing.",
    payoutMethod: "paypal",
    payoutDetails: "payouts@example.com",
    group,
  });
  async function join(person: Person, group: GroupDetail) {
    const overview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", {
        cookie: person.cookie,
        body: application(group.group.slug),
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

  try {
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
      title: `Capped course ${suffix}`,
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

    // --- A group without caps, then a cap per referred customer -----------
    const rate = { commissionPercent: 20, commissionMonths: null };
    const creators = await ok<GroupDetail>(
      await call("/api/admin/affiliates/groups", {
        ...admin,
        body: {
          name: "Creators",
          slug: `creators-${suffix}`,
          rate,
          applications: "auto",
        },
      }),
      201,
    );
    groupIds.push(creators.group.id);
    assert.equal(creators.group.caps ?? null, null);
    const adaAccount = await account("Ada");
    const ada = await join(adaAccount, creators);
    const kim = await referred("Kim", ada.code);

    // No cap: written exactly as before.
    const before = await pay(kim.org, at(hour));
    assert.equal((await commission(before)).amount, 2_000);
    assert.equal(capOf(await commission(before)), null);

    // The cap is set a day later, in pounds, and kept with the rate.
    clock = at(day);
    for (const caps of [
      { perCustomer: 0, perMonth: null },
      { perCustomer: 12.5, perMonth: null },
      { perCustomer: -100, perMonth: null },
    ])
      assert.equal(
        (
          await call(`/api/admin/affiliates/groups/${creators.group.id}`, {
            method: "PATCH",
            ...admin,
            body: { caps },
          })
        ).status,
        400,
        JSON.stringify(caps),
      );
    const capped = await ok<GroupDetail>(
      await call(`/api/admin/affiliates/groups/${creators.group.id}`, {
        method: "PATCH",
        ...admin,
        body: { caps: { perCustomer: 5_000, perMonth: null } },
      }),
    );
    const customerCap = { currency: "gbp", perCustomer: 5_000, perMonth: null };
    assert.deepEqual(capped.group.caps, customerCap);
    assert.equal(capped.group.rate?.commissionPercent, 20);
    assert.equal(capped.rateHistory.length, 2);
    assert.deepEqual(capped.rateHistory[0]?.caps, customerCap);
    assert.deepEqual(capped.rateHistory[0]?.rate, rate);
    assert.equal(capped.rateHistory[0]?.changedBy?.id, grace.id);
    assert.equal(capped.rateHistory[0]?.changedAt, clock.toISOString());
    assert.equal(capped.rateHistory[1]?.caps ?? null, null);
    // Saving the same caps again records nothing.
    const same = await ok<GroupDetail>(
      await call(`/api/admin/affiliates/groups/${creators.group.id}`, {
        method: "PATCH",
        ...admin,
        body: { caps: { perCustomer: 5_000, perMonth: null }, maxLinks: 5 },
      }),
    );
    assert.equal(same.rateHistory.length, 2);

    // A payment made before the cap, delivered after it, isn't capped.
    const late = await pay(kim.org, at(day - hour));
    assert.equal((await commission(late)).amount, 2_000);
    assert.equal(capOf(await commission(late)), null);
    // Nor are the commissions written before it touched.
    assert.equal((await commission(before)).amount, 2_000);

    // £40 earned of £50: this one earns the £10 left, and keeps the £20 it
    // would have earned.
    const cut = await pay(kim.org, at(day + hour));
    const cutRow = await commission(cut);
    assert.equal(cutRow.earned, 1_000);
    assert.equal(cutRow.amount, 1_000);
    assert.equal(cutRow.status, "pending");
    assert.deepEqual(capOf(cutRow), { cap: "customer", uncapped: 2_000 });
    assert.equal(cutRow.capLimit, 5_000);
    // No room left: a commission of 0, still recorded, as is the revenue.
    const nothing = await pay(kim.org, at(day + 2 * hour));
    const nothingRow = await commission(nothing);
    assert.equal(nothingRow.earned, 0);
    assert.equal(nothingRow.amount, 0);
    assert.equal(nothingRow.status, "reversed");
    assert.equal(
      nothingRow.reversedAt?.toISOString(),
      at(day + 2 * hour).toISOString(),
    );
    assert.deepEqual(capOf(nothingRow), { cap: "customer", uncapped: 2_000 });
    const [revenue] = await db
      .select()
      .from(schema.affiliateReferredPayments)
      .where(eq(schema.affiliateReferredPayments.invoiceId, nothing));
    assert.equal(revenue?.amountPaid, 10_000);

    // Half of the capped invoice refunded: its £10 becomes £5, and nothing
    // else moves.
    await refund(cut, 10_000, 5_000);
    assert.equal((await commission(cut)).amount, 500);
    assert.equal((await commission(cut)).earned, 1_000);
    assert.equal((await commission(nothing)).amount, 0);
    assert.equal((await commission(before)).amount, 2_000);
    assert.equal((await commission(late)).amount, 2_000);

    // The £5 that freed up goes to the next payment, here a course Kim buys
    // alone: their purchases and their organisation's invoices share a cap.
    const course = await buyCourse(kim, at(day + 3 * hour), "kim");
    const courseRow = await commission(course);
    assert.ok(courseRow.storeOrderId);
    assert.equal(courseRow.amount, 500);
    assert.deepEqual(capOf(courseRow), { cap: "customer", uncapped: 980 });
    // So the next invoice has no room.
    const after = await pay(kim.org, at(day + 4 * hour));
    assert.equal((await commission(after)).amount, 0);
    assert.equal((await commission(after)).cap, "customer");
    // Another currency is neither capped nor counted.
    const dollars = await pay(kim.org, at(day + 5 * hour), 10_000, "usd");
    assert.equal((await commission(dollars)).amount, 2_000);
    assert.equal(capOf(await commission(dollars)), null);

    // The affiliate sees the cap with their terms, and why each was cut.
    const overview = await ok<AffiliateOverview>(
      await call("/api/affiliates/me", { cookie: adaAccount.cookie }),
    );
    assert.deepEqual(overview.terms.caps, customerCap);
    const seen = overview.commissions.find((row) => row.invoiceId === cut);
    assert.deepEqual(seen?.cap, {
      kind: "customer",
      limit: 5_000,
      uncapped: 2_000,
    });
    assert.equal(
      overview.commissions.find((row) => row.invoiceId === before)?.cap,
      null,
    );

    // The admin sees the room left on each referral, and the cut ones.
    const detail = await ok<AdminAffiliateDetail>(
      await call(`/api/admin/affiliates/${ada.id}`, admin),
    );
    assert.deepEqual(detail.caps, customerCap);
    assert.equal(detail.capRoom?.perMonth, null);
    assert.equal(detail.capRoom?.month, start.toISOString().slice(0, 7));
    assert.deepEqual(detail.capRoom?.customers, [
      {
        customer: { id: kim.id, name: "Kim" },
        limit: 5_000,
        earned: 5_000,
        left: 0,
      },
    ]);
    // Newest first; the dollar invoice wasn't cut.
    assert.deepEqual(
      detail.capped?.map((row) => row.invoiceId),
      [after, course, nothing, cut],
    );

    // A raised cap applies from then on; what was cut stays cut.
    clock = at(2 * day);
    const raised = await ok<GroupDetail>(
      await call(`/api/admin/affiliates/groups/${creators.group.id}`, {
        method: "PATCH",
        ...admin,
        body: { caps: { perCustomer: 8_000, perMonth: null } },
      }),
    );
    assert.equal(raised.rateHistory.length, 3);
    const roomier = await pay(kim.org, at(2 * day + hour));
    assert.equal((await commission(roomier)).amount, 2_000);
    assert.equal(capOf(await commission(roomier)), null);
    assert.equal((await commission(nothing)).amount, 0);
    assert.equal((await commission(cut)).amount, 500);
    assert.equal((await commission(course)).amount, 500);
    // Taking the caps off is a change too.
    const uncappedGroup = await ok<GroupDetail>(
      await call(`/api/admin/affiliates/groups/${creators.group.id}`, {
        method: "PATCH",
        ...admin,
        body: { caps: null },
      }),
    );
    assert.equal(uncappedGroup.group.caps, null);
    assert.equal(uncappedGroup.rateHistory.length, 4);
    assert.equal(uncappedGroup.rateHistory[0]?.caps, null);
    assert.equal(uncappedGroup.rateHistory[0]?.rate?.commissionPercent, 20);

    // --- Both caps: the smaller room wins ----------------------------------
    clock = start;
    const partners = await ok<GroupDetail>(
      await call("/api/admin/affiliates/groups", {
        ...admin,
        body: {
          name: "Partners",
          slug: `partners-${suffix}`,
          rate,
          applications: "auto",
          caps: { perCustomer: 3_000, perMonth: 4_000 },
        },
      }),
      201,
    );
    groupIds.push(partners.group.id);
    const bothCaps = { currency: "gbp", perCustomer: 3_000, perMonth: 4_000 };
    assert.deepEqual(partners.group.caps, bothCaps);
    assert.deepEqual(partners.rateHistory[0]?.caps, bothCaps);
    const bob = await join(await account("Bob"), partners);
    const lee = await referred("Lee", bob.code);
    const mo = await referred("Mo", bob.code);
    // £30 for Lee fills their cap exactly; it isn't cut.
    const leeFirst = await pay(lee.org, at(day), 15_000);
    assert.equal((await commission(leeFirst)).amount, 3_000);
    assert.equal(capOf(await commission(leeFirst)), null);
    // Lee has no room and the month £10: Lee's cap wins, at 0.
    const leeSecond = await pay(lee.org, at(day + hour));
    assert.equal((await commission(leeSecond)).amount, 0);
    assert.equal((await commission(leeSecond)).cap, "customer");
    assert.equal((await commission(leeSecond)).capLimit, 3_000);
    // Mo has £30 of room and the month £10: the month's cap cuts it.
    const moFirst = await pay(mo.org, at(day + 2 * hour));
    assert.equal((await commission(moFirst)).amount, 1_000);
    assert.deepEqual(capOf(await commission(moFirst)), {
      cap: "month",
      uncapped: 2_000,
    });
    assert.equal((await commission(moFirst)).capLimit, 4_000);
    // £30 for Mo: their £20 of room and the month's 0 both bind; 0 wins.
    const moSecond = await pay(mo.org, at(day + 3 * hour), 15_000);
    assert.equal((await commission(moSecond)).amount, 0);
    assert.deepEqual(capOf(await commission(moSecond)), {
      cap: "month",
      uncapped: 3_000,
    });
    // Next month starts again; Mo's £20 of room is still theirs.
    const nextMonth = await pay(mo.org, new Date(Date.UTC(year, month + 1, 2)));
    assert.equal((await commission(nextMonth)).amount, 2_000);
    assert.equal(capOf(await commission(nextMonth)), null);
    clock = at(4 * day);
    const bobDetail = await ok<AdminAffiliateDetail>(
      await call(`/api/admin/affiliates/${bob.id}`, admin),
    );
    assert.deepEqual(bobDetail.capRoom?.perMonth, {
      limit: 4_000,
      earned: 4_000,
      left: 0,
    });
    assert.deepEqual(
      bobDetail.capRoom?.customers.map((row) => [
        row.customer.name,
        row.earned,
        row.left,
      ]),
      [
        ["Lee", 3_000, 0],
        ["Mo", 3_000, 0],
      ],
    );
    // The month's own reason, as the dashboard shows it.
    const moSeen = bobDetail.capped?.find((row) => row.invoiceId === moFirst);
    assert.deepEqual(moSeen?.cap, {
      kind: "month",
      limit: 4_000,
      uncapped: 2_000,
    });

    // The partner page reads the default group's caps: none here. A join
    // link reads its group's.
    const program = await ok<PublicProgram>(
      await call("/api/affiliates/program"),
    );
    assert.equal(program.terms.caps ?? null, null);
    const joinPage = await ok<PublicProgram>(
      await call(`/api/affiliates/program?group=${partners.group.slug}`),
    );
    assert.deepEqual(joinPage.terms.caps, bothCaps);

    // --- Payments at the same moment, and a course sale, under a month cap -
    clock = start;
    const volume = await ok<GroupDetail>(
      await call("/api/admin/affiliates/groups", {
        ...admin,
        body: {
          name: "Volume",
          slug: `volume-${suffix}`,
          rate,
          applications: "auto",
          caps: { perCustomer: null, perMonth: 5_000 },
        },
      }),
      201,
    );
    groupIds.push(volume.group.id);
    const cy = await join(await account("Cy"), volume);
    const pat = await referred("Pat", cy.code);
    const quinn = await referred("Quinn", cy.code);
    const patOrgs = [
      pat.org,
      await organization("Patco2", pat, pat.ref),
      await organization("Patco3", pat, pat.ref),
    ];
    const quinnOrgs = [
      quinn.org,
      await organization("Quinnco2", quinn, quinn.ref),
    ];
    // A course sale this month counts toward the month: £9.80 of £50.
    const patCourse = await buyCourse(pat, at(day), "pat");
    assert.equal((await commission(patCourse)).amount, 980);
    // Five invoices of £100 paid at once, £20 each uncapped, into £40.20
    // of room: never more than the cap between them.
    const together = [...patOrgs, ...quinnOrgs].map((org, index) =>
      invoicePaid(org, at(day + (index + 1) * 60_000)),
    );
    await Promise.all(together.map((paid) => deliver(paid.payload)));
    const written = await Promise.all(
      together.map((paid) => commission(paid.invoiceId)),
    );
    const amounts = written.map((row) => row.amount).sort((a, b) => a - b);
    assert.deepEqual(amounts, [0, 0, 20, 2_000, 2_000]);
    for (const row of written)
      if (row.amount < 2_000) {
        assert.equal(row.cap, "month");
        assert.equal(row.uncapped, 2_000);
      } else assert.equal(row.cap, null);
    const [monthTotal] = await db
      .select({
        total: sql<number>`sum(${schema.affiliateCommissions.amount})`.mapWith(
          Number,
        ),
      })
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.affiliateId, cy.id));
    assert.equal(monthTotal?.total, 5_000);

    // --- A self-referred course sale capped to nothing is still checked ---
    clock = start;
    const solo = await ok<GroupDetail>(
      await call("/api/admin/affiliates/groups", {
        ...admin,
        body: {
          name: "Solo",
          slug: `solo-${suffix}`,
          rate,
          applications: "auto",
          caps: { perCustomer: null, perMonth: 2_000 },
        },
      }),
      201,
    );
    groupIds.push(solo.group.id);
    const eveAccount = await account("Eve");
    const eve = await join(eveAccount, solo);
    const fay = await referred("Fay", eve.code);
    // Fay signs in from where Eve does: a second account of hers.
    await db
      .update(schema.session)
      .set({ ipAddress: "203.0.113.77" })
      .where(inArray(schema.session.userId, [eveAccount.id, fay.id]));
    // Fay's invoice fills the month, so her course sale earns nothing.
    const fills = await pay(fay.org, at(hour));
    assert.equal((await commission(fills)).amount, 2_000);
    const faySale = await commission(await buyCourse(fay, at(2 * hour), "fay"));
    assert.equal(faySale.amount, 0);
    assert.equal(faySale.cap, "month");
    await affiliates.idle();
    const saleFlags = await db
      .select({ kind: schema.affiliateFlags.kind })
      .from(schema.affiliateFlags)
      .where(
        eq(schema.affiliateFlags.storeOrderId, faySale.storeOrderId ?? ""),
      );
    assert.deepEqual(saleFlags.map((flag) => flag.kind).sort(), [
      "email_match",
      "same_ip",
    ]);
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
