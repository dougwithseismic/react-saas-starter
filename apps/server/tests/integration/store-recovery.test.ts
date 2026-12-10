/*
 * Winning back abandoned checkouts (PRD 151) against a database. Stripe's
 * expired-session webhook (signed fixtures) keeps only the checkouts whose
 * people may be emailed: they ticked the box, or they're a confirmed
 * subscriber; never a paid or still-open session, never someone who bought
 * since. The checkout_abandoned trigger starts each person once a week at
 * most, an unsubscribe or a purchase stops them, and the emails carry a
 * single-use resume link (and a single-use code when the step makes one).
 * The link fills a cart at today's prices and stock once, saying what's
 * left out, and closes once they've ordered since; Admin → Store → Orders
 * counts what came back, masked for a read-only account. A late webhook
 * still starts a run; an order bump comes back only while it's still the
 * bump, a bundle with its picks, and a bundle with a sold-out item not at
 * all; prices are said in the store's currency now. Stripe is faked; the
 * automations' clock is the test's, and the webhook's too.
 */
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminOrder,
  type AdminOrderList,
  type Cart,
  type CheckoutResume,
  type CheckoutResumed,
  type CheckoutSession,
  flowStarter,
  starterInput,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { maskEmail } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { flowJobs } from "../../src/modules/automations/flow-engine.js";
import { createAutomationFlows } from "../../src/modules/automations/flows.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
  StoreSessionInput,
} from "../../src/modules/billing/stripe.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const webhookSecret = "whsec_starter_store_test";

test("abandoned checkouts: who's kept, the trigger, the resume link, the code and the Orders numbers", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_store",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_store",
    ...testEmailEnv,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);

  // The automations' clock; Stripe's events are sent at it too.
  let clock = Date.now();
  const now = () => new Date(clock);
  const later = (ms: number) => {
    clock += ms;
  };

  // Stripe, faked: the sessions checkout asked for and the coupons made.
  const sessions: StoreSessionInput[] = [];
  const coupons: { code: string; maxRedemptions: number | null }[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      sessions.push(input);
      const id = `cs_test_${suffix}_${sessions.length}`;
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession() {
      return "expired";
    },
    async createDiscount(input) {
      coupons.push({ code: input.code, maxRedemptions: input.maxRedemptions });
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund(input) {
      return { id: `re_${suffix}`, status: "pending", amount: input.amount };
    },
  };
  const gateway: BillingGateway = {
    async createCustomer() {
      return "cus_unused";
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
    async invoicePromotionCodes() {
      return [];
    },
  };
  const experiments = createExperiments(db);
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: storeOrderHooks({ appOrigin: env.APP_ORIGIN, emailReady: false }),
    now,
  });
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    experiments,
  );
  // The automations, with the newsletter's provider faked.
  const transport = fakeTransport();
  const flows = createAutomationFlows(db, env, {
    transport: () => transport,
    block: async () => null,
    sendEmail: recordingEmail(env).send,
    storeGateway: () => storeGateway,
    now,
  });

  const users: string[] = [];
  const productIds: string[] = [];
  const flowIds: string[] = [];
  const emails: string[] = [];
  const [settingsBefore] = await db.select().from(schema.storeSettings);

  function sign(payload: string) {
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${payload}`)
      .digest("hex");
    return `t=${timestamp},v1=${digest}`;
  }
  /** A Stripe event fixture with its id and object fields replaced. */
  function stripeEvent(name: string, object: Record<string, unknown>) {
    const event = JSON.parse(
      readFileSync(
        new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
        "utf8",
      ),
    );
    event.id = `evt_${randomUUID()}`;
    event.created = Math.floor(clock / 1000);
    Object.assign(event.data.object, object);
    return JSON.stringify(event);
  }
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
  function cartCookieOf(response: Response) {
    const set = response.headers.get("set-cookie") ?? "";
    const match = set.match(/store_cart=([^;]*)/);
    return match?.[1] ? `store_cart=${match[1]}` : null;
  }
  async function deliver(payload: string) {
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ received: boolean; duplicate?: boolean }>(response);
  }
  async function orderRow(id: string) {
    const [row] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, id));
    assert.ok(row, `order ${id}`);
    return row;
  }
  async function signup(name: string, role?: "admin" | "viewer") {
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
    emails.push(result.user.email);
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
  /** A product on sale; its first variant (the rest are `-v1`, `-v2`…). */
  async function product(
    name: string,
    price: number,
    changes: Partial<typeof schema.storeProducts.$inferInsert> = {},
    variants: Partial<typeof schema.storeVariants.$inferInsert>[] = [{}],
  ) {
    const id = `${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: name,
      status: "active",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price,
      ...changes,
    });
    await db.insert(schema.storeVariants).values(
      variants.map((variant, position) => ({
        id: position ? `${id}-v${position}` : `${id}-v`,
        productId: id,
        position,
        ...variant,
      })),
    );
    return `${id}-v`;
  }
  const guest = (handle: string) => {
    const email = `${handle}-${suffix}@example.com`;
    emails.push(email);
    return email;
  };
  /** A new cart with these lines; its cookie. */
  async function fill(lines: [string, number][]) {
    let cookie: string | undefined;
    for (const [variantId, quantity] of lines) {
      const added = await call("POST", "/api/store/cart/items", cookie, {
        variantId,
        quantity,
      });
      assert.equal(added.status, 200, await added.clone().text());
      cookie ??= cartCookieOf(added) ?? undefined;
    }
    assert.ok(cookie);
    return cookie;
  }
  type Started = { cookie: string; orderId: string; sessionId: string };
  /** Checkout opened for a cart: its order and Stripe session. */
  async function open(cookie: string): Promise<Started> {
    const started = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", cookie, { country: "GB" }),
    );
    const order = await orderRow(started.orderId);
    return {
      cookie,
      orderId: started.orderId,
      sessionId: order.stripeSessionId ?? "",
    };
  }
  const details = (email: string) => ({
    email,
    name: null,
    phone: null,
    address: null,
    tax_exempt: "none",
    tax_ids: [],
  });
  /** Stripe's word that a session expired unpaid, with its consent box. */
  const expiredEvent = (
    started: Started,
    email: string,
    promotions: "opt_in" | "opt_out" | null,
    object: Record<string, unknown> = {},
  ) =>
    stripeEvent("checkout.session.expired.recovery", {
      id: started.sessionId,
      customer_details: details(email),
      consent: promotions ? { promotions, terms_of_service: null } : null,
      metadata: { storeOrderId: started.orderId },
      ...object,
    });
  /** Stripe's word that a session was paid. */
  async function pay(started: Started, email: string) {
    const order = await orderRow(started.orderId);
    return deliver(
      stripeEvent("checkout.session.completed.store", {
        id: started.sessionId,
        amount_subtotal: order.subtotal,
        amount_total: order.subtotal + 450,
        payment_intent: `pi_${randomUUID().slice(0, 8)}_${suffix}`,
        customer_details: { ...details(email), name: "Shopper" },
        metadata: { storeOrderId: started.orderId },
      }),
    );
  }
  const keptOf = async (orderId: string) =>
    (
      await db
        .select()
        .from(schema.storeAbandonedCheckouts)
        .where(eq(schema.storeAbandonedCheckouts.orderId, orderId))
    )[0] ?? null;
  const runsOf = (flowId: string, email: string) =>
    db
      .select()
      .from(schema.automationFlowRuns)
      .where(
        and(
          eq(schema.automationFlowRuns.flowId, flowId),
          eq(schema.automationFlowRuns.email, email),
        ),
      );
  const sentTo = (email: string) =>
    transport.sent().filter((message) => message.to === email);
  const tokenIn = (html: string) => {
    const found = html.match(/\/checkout\/resume\/([\w.-]+)/)?.[1];
    assert.ok(found, "the email carries its resume link");
    return found;
  };
  const resume = (token: string) =>
    `/api/store/checkout/resume/${encodeURIComponent(token)}`;
  const tick = async () => {
    later(minute);
    return flows.tick();
  };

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
      promotionCodes: true,
    });
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
    const tee = await product("tee", 2500);
    const poster = await product("poster", 800);
    const admin = await signup("recovery-admin", "admin");
    const viewer = await signup("recovery-viewer", "viewer");
    const ann = await signup("ann");

    // The ready-made automation, its second email with a 15% code.
    const starter = flowStarter("abandoned-checkout");
    assert.ok(starter);
    const input = starterInput(starter, { billing: true });
    const flow = await flows.create(
      { id: admin.id, agent: false },
      {
        ...input,
        steps: input.steps.map((step) =>
          step.id === "still-waiting" && step.type === "email"
            ? { ...step, discount: { percentOff: 15 } }
            : step,
        ),
      },
    );
    flowIds.push(flow.id);
    await flows.turn({ id: admin.id, agent: false }, flow.id, { on: true });
    // The first tick starts the trigger's cursor. Stripe's events count in
    // whole seconds: these come a few after it was turned on.
    await flows.tick();
    later(5_000);
    const before = await ok<AdminOrderList>(
      await call("GET", "/api/admin/store/orders", admin.cookie),
    );
    assert.ok(before.recovery, "page one carries the numbers");

    /* Who's kept: the webhook ---------------------------------------- */

    // Ann ticked the box. Checkout asked for it.
    const annCart = await fill([
      [tee, 2],
      [poster, 1],
    ]);
    const annFirst = await open(annCart);
    assert.equal(sessions.at(-1)?.promotionsConsent, true);
    const annExpired = expiredEvent(annFirst, ann.email, "opt_in");
    await deliver(annExpired);
    assert.equal((await orderRow(annFirst.orderId)).status, "expired");
    assert.equal((await keptOf(annFirst.orderId))?.consent, "checkout");
    // Stripe sends it again: one entry.
    assert.equal((await deliver(annExpired)).duplicate, true);
    assert.equal(
      (
        await db
          .select()
          .from(schema.storeAbandonedCheckouts)
          .where(eq(schema.storeAbandonedCheckouts.email, ann.email))
      ).length,
      1,
    );

    // Bob didn't tick it and isn't a subscriber: not kept.
    const bob = guest("bob");
    const bobFirst = await open(await fill([[tee, 1]]));
    await deliver(expiredEvent(bobFirst, bob, null));
    assert.equal((await orderRow(bobFirst.orderId)).status, "expired");
    assert.equal(await keptOf(bobFirst.orderId), null);

    // Cat left the box unticked, but she's a confirmed subscriber.
    const cat = guest("cat");
    await db.insert(schema.subscribers).values({
      id: randomUUID(),
      email: cat,
      status: "confirmed",
      source: "test",
      confirmTokenHash: randomUUID(),
      unsubscribeTokenHash: randomUUID(),
    });
    const catCart = await fill([
      [tee, 1],
      [poster, 1],
    ]);
    const catFirst = await open(catCart);
    await deliver(expiredEvent(catFirst, cat, "opt_out"));
    assert.equal((await keptOf(catFirst.orderId))?.consent, "subscriber");

    // Dan paid: a late expiry (or one saying paid) keeps nothing.
    const dan = guest("dan");
    const danFirst = await open(await fill([[tee, 1]]));
    await pay(danFirst, dan);
    await deliver(expiredEvent(danFirst, dan, "opt_in"));
    await deliver(
      expiredEvent(danFirst, dan, "opt_in", { payment_status: "paid" }),
    );
    assert.equal((await orderRow(danFirst.orderId)).status, "paid");
    assert.equal(await keptOf(danFirst.orderId), null);
    // Hal's checkout is still open: no expiry, nothing kept.
    const hal = guest("hal");
    const halFirst = await open(await fill([[poster, 1]]));
    assert.equal((await orderRow(halFirst.orderId)).status, "pending");

    // Eve paid in another cart before this one expired: not kept.
    const eve = guest("eve");
    const eveLeft = await open(await fill([[tee, 1]]));
    await pay(await open(await fill([[poster, 1]])), eve);
    await deliver(expiredEvent(eveLeft, eve, "opt_in"));
    assert.equal(await keptOf(eveLeft.orderId), null);

    // Fay and Gus ticked the box.
    const fay = guest("fay");
    const fayFirst = await open(await fill([[poster, 2]]));
    await deliver(expiredEvent(fayFirst, fay, "opt_in"));
    const gus = guest("gus");
    const gusCart = await fill([[poster, 1]]);
    await deliver(expiredEvent(await open(gusCart), gus, "opt_in"));

    /* The trigger ----------------------------------------------------- */

    const started = await tick();
    assert.equal(started.started, 4, "Ann, Cat, Fay and Gus");
    for (const nobody of [bob, dan, eve, hal])
      assert.equal((await runsOf(flow.id, nobody)).length, 0, nobody);
    const [annRun] = await runsOf(flow.id, ann.email);
    assert.equal(annRun?.userId, ann.id, "Ann's account is hers");

    // Fay unsubscribes from these emails before the first goes.
    await db
      .insert(schema.automationUnsubscribes)
      .values({ email: fay, flowId: flow.id });

    // Gus leaves another checkout minutes later: kept, but once a week.
    later(10 * minute);
    const gusAgain = await open(gusCart);
    await deliver(expiredEvent(gusAgain, gus, "opt_in"));
    assert.ok(await keptOf(gusAgain.orderId));
    assert.equal((await tick()).started, 0);
    assert.equal((await runsOf(flow.id, gus)).length, 1);
    assert.equal(transport.sent().length, 0, "the first email waits an hour");

    // An hour on: the first email.
    later(hour);
    await tick();
    const [annMail] = sentTo(ann.email);
    assert.ok(annMail);
    assert.equal(annMail.subject, "You left something in your cart");
    assert.match(annMail.html, /Return to your cart/);
    assert.match(annMail.html, /2 × tee: £50\.00/);
    assert.match(annMail.html, /Total: £58\.00/);
    assert.match(annMail.text ?? "", /2 × tee: £50\.00/);
    assert.equal(sentTo(fay).length, 0, "Fay unsubscribed");
    assert.equal(sentTo(cat).length, 1);
    assert.equal(sentTo(gus).length, 1);
    const annToken = tokenIn(annMail.html);
    assert.equal(
      (await ok<CheckoutResume>(await call("GET", resume(annToken)))).status,
      "ready",
    );

    // Ann buys: her run leaves before the second email.
    await pay(await open(annCart), ann.email);
    later(day);
    await tick();
    assert.equal(sentTo(ann.email).length, 1, "no second email for Ann");
    const [annLeft] = await runsOf(flow.id, ann.email);
    assert.equal(annLeft?.status, "left");
    // Her link says she's ordered since, and taking it changes nothing.
    assert.equal(
      (await ok<CheckoutResume>(await call("GET", resume(annToken)))).status,
      "bought",
    );
    const annTaken = await call("POST", resume(annToken));
    assert.equal(annTaken.status, 410);
    assert.match(await annTaken.text(), /ordered since/);
    const [annLink] = await db
      .select({ usedAt: schema.storeRecoveryLinks.usedAt })
      .from(schema.storeRecoveryLinks)
      .where(eq(schema.storeRecoveryLinks.id, annToken.split(".")[0] ?? ""));
    assert.equal(annLink?.usedAt, null);

    // The second email, with its code: single-use, ending with the link.
    const catMails = sentTo(cat);
    assert.equal(catMails.length, 2);
    const catSecond = catMails[1];
    assert.ok(catSecond);
    assert.equal(catSecond.subject, "Your cart is still waiting");
    const catCode = catSecond.html.match(/COMEBACK-[A-Z0-9]{8}/)?.[0];
    assert.ok(catCode, "the code is in the email");
    assert.ok(
      coupons.some(
        (coupon) => coupon.code === catCode && coupon.maxRedemptions === 1,
      ),
    );
    const catToken = tokenIn(catSecond.html);
    const [catLink] = await db
      .select()
      .from(schema.storeRecoveryLinks)
      .where(eq(schema.storeRecoveryLinks.id, catToken.split(".")[0] ?? ""));
    assert.ok(catLink?.discountId);
    const [discount] = await db
      .select()
      .from(schema.storeDiscounts)
      .where(eq(schema.storeDiscounts.id, catLink.discountId));
    assert.equal(discount?.code, catCode);
    assert.equal(discount?.percentOff, 15);
    assert.equal(discount?.maxRedemptions, 1);
    assert.equal(
      discount?.expiresAt?.getTime(),
      catLink.expiresAt.getTime(),
      "the code ends with the link",
    );

    // A week and a day on, Gus can be asked back again, for a tee too.
    later(8 * day);
    await call("POST", "/api/store/cart/items", gusCart, {
      variantId: tee,
      quantity: 1,
    });
    const gusLater = await open(gusCart);
    await deliver(expiredEvent(gusLater, gus, "opt_in"));
    assert.equal((await tick()).started, 1);
    assert.equal((await runsOf(flow.id, gus)).length, 2);

    /* The resume link -------------------------------------------------- */

    const shown = await ok<CheckoutResume>(await call("GET", resume(catToken)));
    assert.equal(shown.status, "ready");
    assert.ok(shown.status === "ready");
    assert.deepEqual(
      shown.lines.map((line) => [line.title, line.quantity, line.price]),
      [
        ["tee", 1, 2500],
        ["poster", 1, 800],
      ],
    );
    assert.deepEqual(shown.code, { code: catCode, percentOff: 15 });
    // The tee costs more now and the poster's gone: it says so.
    await db
      .update(schema.storeProducts)
      .set({ price: 3000 })
      .where(eq(schema.storeProducts.id, `tee-${suffix}`));
    await db
      .update(schema.storeProducts)
      .set({ status: "archived" })
      .where(eq(schema.storeProducts.id, `poster-${suffix}`));
    const changed = await ok<CheckoutResume>(
      await call("GET", resume(catToken)),
    );
    assert.ok(changed.status === "ready");
    assert.equal(changed.lines[0]?.price, 3000);
    assert.match(changed.lines[0]?.note ?? "", /price has changed.*£25\.00/);
    assert.equal(changed.lines[1]?.price, null);
    assert.match(changed.lines[1]?.note ?? "", /No longer sold/);
    // An email sent now says so too, at today's prices.
    const gusHad = sentTo(gus).length;
    later(hour);
    await tick();
    const gusMail = sentTo(gus)[gusHad];
    assert.ok(gusMail, "Gus's email went");
    assert.match(gusMail.html, /1 × tee: £30\.00/);
    assert.match(
      gusMail.html,
      /poster: can.+t be bought now, so it.+s left out/,
    );
    assert.match(gusMail.html, /Total: £30\.00/);
    // With nothing left to buy, the next isn't sent.
    const tees = eq(schema.storeProducts.id, `tee-${suffix}`);
    await db
      .update(schema.storeProducts)
      .set({ status: "archived" })
      .where(tees);
    later(day);
    await tick();
    assert.equal(sentTo(gus).length, gusHad + 1, "nothing left to buy");
    const gusSkipped = await db
      .select({ detail: schema.automationFlowSteps.detail })
      .from(schema.automationFlowSteps)
      .where(
        and(
          eq(schema.automationFlowSteps.email, gus),
          eq(schema.automationFlowSteps.outcome, "skipped"),
        ),
      );
    assert.ok(
      gusSkipped.some((row) => /nothing in the checkout/.test(row.detail)),
      JSON.stringify(gusSkipped),
    );
    await db.update(schema.storeProducts).set({ status: "active" }).where(tees);
    // Opening it only reads: still unused.
    const [unused] = await db
      .select({ usedAt: schema.storeRecoveryLinks.usedAt })
      .from(schema.storeRecoveryLinks)
      .where(eq(schema.storeRecoveryLinks.id, catLink.id));
    assert.equal(unused?.usedAt, null);

    // Taken: a cart at today's prices, the poster left out, the code on.
    const taken = await call("POST", resume(catToken));
    const resumed = await ok<CheckoutResumed>(taken.clone());
    assert.ok(
      resumed.notices.some((notice) => notice.startsWith("poster")),
      JSON.stringify(resumed.notices),
    );
    const resumedCookie = cartCookieOf(taken);
    assert.ok(resumedCookie, "the cart's cookie is set");
    const cart = await ok<Cart>(
      await call("GET", "/api/store/cart", resumedCookie),
    );
    assert.deepEqual(
      cart.lines.map((line) => [line.variantId, line.quantity, line.unitPrice]),
      [[tee, 1, 3000]],
    );
    assert.equal(cart.discount?.code, catCode);
    // Once only.
    const again = await call("POST", resume(catToken));
    assert.equal(again.status, 410);
    assert.equal(
      (await ok<CheckoutResume>(await call("GET", resume(catToken)))).status,
      "used",
    );
    // Cat's first link, past its 30 days.
    const catFirstToken = tokenIn(catMails[0]?.html ?? "");
    await db
      .update(schema.storeRecoveryLinks)
      .set({ expiresAt: new Date(Date.now() - minute) })
      .where(
        eq(schema.storeRecoveryLinks.id, catFirstToken.split(".")[0] ?? ""),
      );
    assert.equal(
      (await ok<CheckoutResume>(await call("GET", resume(catFirstToken))))
        .status,
      "expired",
    );
    assert.equal((await call("POST", resume(catFirstToken))).status, 410);
    // A token that isn't ours.
    const forged = `${catLink.id}.not-the-signature`;
    assert.equal(
      (await ok<CheckoutResume>(await call("GET", resume(forged)))).status,
      "missing",
    );
    assert.equal((await call("POST", resume(forged))).status, 404);

    /* Recovered: Admin → Store → Orders ------------------------------- */

    const recoveredCheckout = await open(resumedCookie);
    assert.equal(
      (await orderRow(recoveredCheckout.orderId)).recoveryLinkId,
      catLink.id,
    );
    await pay(recoveredCheckout, cat);
    const list = await ok<AdminOrderList>(
      await call("GET", "/api/admin/store/orders", admin.cookie),
    );
    assert.ok(list.recovery && before.recovery);
    // Nothing recovered yet still shows the store's own currency.
    assert.equal(before.recovery.currency, "GBP");
    assert.equal(list.recovery.recovered, before.recovery.recovered + 1);
    assert.ok(
      (list.recovery.revenue.find((each) => each.currency === "GBP")?.amount ??
        0) >
        (before.recovery.revenue.find((each) => each.currency === "GBP")
          ?.amount ?? 0),
    );
    assert.ok(list.recovery.askable >= before.recovery.askable + 6);
    const catRow = list.recovery.recent.find(
      (row) => row.orderId === catFirst.orderId,
    );
    assert.equal(catRow?.email, cat);
    assert.equal(catRow?.recovered, true);
    // A read-only account reads them masked (PRD 114).
    const masked = await ok<AdminOrderList>(
      await call("GET", "/api/admin/store/orders", viewer.cookie),
    );
    const maskedRow = masked.recovery?.recent.find(
      (row) => row.orderId === catFirst.orderId,
    );
    assert.equal(maskedRow?.email, maskEmail(cat));
    assert.notEqual(maskedRow?.email, cat);
    // Only page one carries them.
    assert.equal(
      (
        await ok<AdminOrderList>(
          await call("GET", "/api/admin/store/orders?page=2", admin.cookie),
        )
      ).recovery,
      undefined,
    );
    // The recovered order says where it came from.
    const page = await ok<AdminOrder>(
      await call(
        "GET",
        `/api/admin/store/orders/${recoveredCheckout.orderId}`,
        admin.cookie,
      ),
    );
    assert.equal(page.recovered?.fromOrder.id, catFirst.orderId);
    assert.equal(page.recovered?.code, catCode);
    // What Cat buys later from the same cart isn't recovered again.
    await db
      .update(schema.storeProducts)
      .set({ status: "active" })
      .where(eq(schema.storeProducts.id, `poster-${suffix}`));
    await call("POST", "/api/store/cart/items", resumedCookie, {
      variantId: poster,
      quantity: 1,
    });
    const afterwards = await open(resumedCookie);
    assert.equal((await orderRow(afterwards.orderId)).recoveryLinkId, null);

    /* A late webhook --------------------------------------------------- */

    // Stripe's word comes 20 minutes late, after the trigger's cursor has
    // passed its event's time: the row is kept when it's written.
    const ivy = guest("ivy");
    const ivyFirst = await open(await fill([[poster, 1]]));
    later(20 * minute);
    await tick();
    const late = JSON.parse(expiredEvent(ivyFirst, ivy, "opt_in"));
    late.created -= 20 * 60;
    await deliver(JSON.stringify(late));
    assert.equal((await keptOf(ivyFirst.orderId))?.createdAt.getTime(), clock);
    await tick();
    assert.equal((await runsOf(flow.id, ivy)).length, 1, "Ivy's run started");

    /* An order bump and a bundle's picks ------------------------------- */

    // Jo ticked the guide's bump: the workbook, at its bump price.
    await product("workbook", 1900, { kind: "digital" });
    const guide = await product("guide", 2900, {
      kind: "digital",
      bumpProductId: `workbook-${suffix}`,
      bumpPrice: 900,
      bumpText: "Add the workbook",
    });
    const jo = guest("jo");
    const joCart = await fill([[guide, 1]]);
    const joTicked = await ok<Cart>(
      await call("PUT", "/api/store/cart/bump", joCart, { added: true }),
    );
    assert.equal(joTicked.bump?.added, true);
    await deliver(expiredEvent(await open(joCart), jo, "opt_in"));
    // Kim picked the shirt in M for the set (it holds a mug too), and a
    // poster.
    const shirt = `shirt-${suffix}`;
    await product(
      "shirt",
      1500,
      { trackStock: true, options: [{ name: "Size", values: ["S", "M"] }] },
      [
        { options: ["S"], stock: 5 },
        { options: ["M"], stock: 5 },
      ],
    );
    const shirtM = `${shirt}-v1`;
    const mug = await product("mug", 1200, { trackStock: true }, [
      { stock: 5 },
    ]);
    const set = await product("set", 4000, { kind: "bundle" });
    const pickItem = `set-${suffix}-shirt`;
    await db.insert(schema.storeBundleItems).values([
      {
        id: pickItem,
        bundleId: `set-${suffix}`,
        position: 0,
        productId: shirt,
      },
      {
        id: `set-${suffix}-mug`,
        bundleId: `set-${suffix}`,
        position: 1,
        productId: `mug-${suffix}`,
        variantId: mug,
      },
    ]);
    const kim = guest("kim");
    const kimAdded = await call("POST", "/api/store/cart/items", undefined, {
      variantId: set,
      quantity: 1,
      choices: { [pickItem]: shirtM },
    });
    assert.equal(kimAdded.status, 200, await kimAdded.clone().text());
    const kimCart = cartCookieOf(kimAdded);
    assert.ok(kimCart);
    await call("POST", "/api/store/cart/items", kimCart, {
      variantId: poster,
      quantity: 1,
    });
    await deliver(expiredEvent(await open(kimCart), kim, "opt_in"));
    await tick();
    later(hour);
    await tick();
    // The bump at its bump price, the set at its own.
    const [joMail] = sentTo(jo);
    assert.ok(joMail, "Jo's email went");
    assert.match(joMail.html, /1 × guide: £29\.00/);
    assert.match(joMail.html, /1 × workbook: £9\.00/);
    const [kimMail] = sentTo(kim);
    assert.ok(kimMail, "Kim's email went");
    assert.match(kimMail.html, /1 × set: £40\.00/);
    const joToken = tokenIn(joMail.html);
    const joShown = await ok<CheckoutResume>(
      await call("GET", resume(joToken)),
    );
    assert.ok(joShown.status === "ready");
    assert.deepEqual(
      joShown.lines.map((line) => [line.title, line.price, line.note]),
      [
        ["guide", 2900, null],
        ["workbook", 900, null],
      ],
    );
    // The guide's bump is the journal now: the workbook isn't offered.
    await product("journal", 1500, { kind: "digital" });
    await db
      .update(schema.storeProducts)
      .set({ bumpProductId: `journal-${suffix}` })
      .where(eq(schema.storeProducts.id, `guide-${suffix}`));
    const joChanged = await ok<CheckoutResume>(
      await call("GET", resume(joToken)),
    );
    assert.ok(joChanged.status === "ready");
    assert.equal(joChanged.lines[1]?.price, null);
    assert.match(
      joChanged.lines[1]?.note ?? "",
      /No longer offered with this order/,
    );
    // Taken: the guide comes back, and the journal isn't ticked in for it.
    const joTaken = await call("POST", resume(joToken));
    const joResumed = await ok<CheckoutResumed>(joTaken.clone());
    assert.ok(
      joResumed.notices.some((notice) =>
        /^workbook isn.t offered with this order/.test(notice),
      ),
      JSON.stringify(joResumed.notices),
    );
    const joBack = await ok<Cart>(
      await call("GET", "/api/store/cart", cartCookieOf(joTaken) ?? ""),
    );
    assert.deepEqual(
      joBack.lines.map((line) => line.variantId),
      [guide],
    );
    assert.equal(joBack.bump?.productId, `journal-${suffix}`);
    assert.equal(joBack.bump?.added, false);
    // Kim's set comes back with the M she picked.
    const kimTaken = await call("POST", resume(tokenIn(kimMail.html)));
    await ok<CheckoutResumed>(kimTaken.clone());
    const kimBack = await ok<Cart>(
      await call("GET", "/api/store/cart", cartCookieOf(kimTaken) ?? ""),
    );
    const kimSet = kimBack.lines.find((line) => line.variantId === set);
    assert.equal(kimSet?.issue, null);
    assert.equal(kimSet?.bundle?.items[0]?.variantId, shirtM);
    // The mug sells out: the next email leaves the set out.
    await db
      .update(schema.storeVariants)
      .set({ stock: 0 })
      .where(eq(schema.storeVariants.id, mug));
    later(day);
    await tick();
    const kimSecond = sentTo(kim)[1];
    assert.ok(kimSecond, "Kim's second email went");
    assert.match(
      kimSecond.html,
      /set: can.+t be bought now, so it.+s left out/,
    );
    assert.match(kimSecond.html, /1 × poster: £8\.00/);
    const kimToken = tokenIn(kimSecond.html);
    const kimShown = await ok<CheckoutResume>(
      await call("GET", resume(kimToken)),
    );
    assert.ok(kimShown.status === "ready");
    assert.equal(kimShown.lines[0]?.price, null);
    assert.match(kimShown.lines[0]?.note ?? "", /Sold out/);

    /* The store's currency --------------------------------------------- */

    // The poster costs more now: said in pounds, as the order was.
    await db
      .update(schema.storeProducts)
      .set({ price: 900 })
      .where(eq(schema.storeProducts.id, `poster-${suffix}`));
    const dearer = await ok<CheckoutResume>(
      await call("GET", resume(kimToken)),
    );
    assert.ok(dearer.status === "ready");
    assert.equal(dearer.currency, "GBP");
    assert.match(dearer.lines[1]?.note ?? "", /it was £8\.00/);
    // The store moves to euros: today's prices are in euros, with no
    // pounds to compare them with.
    await db.update(schema.storeSettings).set({ currency: "EUR" });
    const euros = await ok<CheckoutResume>(await call("GET", resume(kimToken)));
    assert.ok(euros.status === "ready");
    assert.equal(euros.currency, "EUR");
    assert.equal(euros.lines[1]?.price, 900);
    assert.equal(euros.lines[1]?.note, null);
  } finally {
    if (flowIds.length)
      await db
        .delete(schema.automationFlows)
        .where(inArray(schema.automationFlows.id, flowIds));
    if (emails.length) {
      await db
        .delete(schema.automationUnsubscribes)
        .where(inArray(schema.automationUnsubscribes.email, emails));
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.email, emails));
    }
    await db
      .delete(schema.jobRuns)
      .where(inArray(schema.jobRuns.name, Object.values(flowJobs)));
    const variantIds = productIds.map((id) => `${id}-v`);
    if (variantIds.length) {
      const items = await db
        .select({ orderId: schema.storeOrderItems.orderId })
        .from(schema.storeOrderItems)
        .where(inArray(schema.storeOrderItems.variantId, variantIds));
      const orderIds = [...new Set(items.map((item) => item.orderId))];
      if (orderIds.length)
        await db
          .delete(schema.storeOrders)
          .where(inArray(schema.storeOrders.id, orderIds));
      await db
        .delete(schema.storeCartItems)
        .where(inArray(schema.storeCartItems.variantId, variantIds));
      await db
        .delete(schema.storeBundleItems)
        .where(inArray(schema.storeBundleItems.bundleId, productIds));
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    }
    await db
      .delete(schema.storeDiscounts)
      .where(like(schema.storeDiscounts.code, "COMEBACK-%"));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
