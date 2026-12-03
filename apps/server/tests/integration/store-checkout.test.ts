import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import type {
  Cart,
  CartChange,
  CheckoutSession,
  PublicOrder,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import type { Logger } from "../../src/lib/logger.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
  StoreSessionInput,
} from "../../src/modules/billing/stripe.js";
import { createExperiments } from "../../src/modules/experiments/service.js";
import { defineApp } from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { createCart } from "../../src/modules/store/cart.js";
import { createCheckout } from "../../src/modules/store/checkout.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { createStore } from "../../src/modules/store/service.js";
import { recordingEmail, testEmailEnv } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_store_test";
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
  type?: string,
) {
  const event = JSON.parse(
    readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
  event.id = id;
  // Sent now: an order is paid when Stripe says.
  event.created = Math.floor(Date.now() / 1000);
  if (type) event.type = type;
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}

// The store's cart and checkout (PRD 93, part B) against a database, with
// Stripe replaced by fakes and its webhook fed signed fixtures: the cart's
// stock checks, a visitor's cart joining the account's, checkout holding
// stock and ending an older session, the webhook as the only writer of an
// order (once, however often Stripe sends it), refunds, Discounts' admin
// checks and audit, and checkout switched off without Stripe's keys.
test("the store's cart and checkout: stock, holds, webhook, refunds and discounts", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const base = {
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  };
  const env = readEnvironment({
    ...base,
    STRIPE_SECRET_KEY: "sk_test_starter_store",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_store",
    ...testEmailEnv,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: what checkout asked for, and the sessions it ended.
  const sessions: StoreSessionInput[] = [];
  const expired: string[] = [];
  // The coupons Discounts made, and old promotion codes switched off.
  const coupons: { code: string; maxRedemptions: number | null }[] = [];
  const retired: string[] = [];
  let stripeDown = false;
  // Sessions paid before checkout could end them.
  const paidFirst = new Set<string>();
  // Runs once while Stripe is making the next session: another tab.
  let meanwhile: (() => Promise<void>) | null = null;
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      if (stripeDown) throw new Error("connection reset");
      sessions.push(input);
      const id = `cs_test_${suffix}_${sessions.length}`;
      const other = meanwhile;
      meanwhile = null;
      await other?.();
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession(id) {
      expired.push(id);
      return paidFirst.has(id) ? "complete" : "expired";
    },
    async createDiscount(input) {
      coupons.push({ code: input.code, maxRedemptions: input.maxRedemptions });
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode(promotionCodeId) {
      retired.push(promotionCodeId);
    },
    // Admin refunds (part C) are tested in store-orders.test.ts.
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
    // A store charge isn't an invoice's.
    async findInvoiceForPayment() {
      return null;
    },
    async invoicePromotionCodes() {
      return [];
    },
  };
  const purchased: { name: string; properties: Record<string, unknown> }[] = [];
  const emails: TransactionalEmail[] = [];
  // What the order writer warned about.
  const warnings: string[] = [];
  const logger = {
    info() {},
    warn(...args: unknown[]) {
      warnings.push(String(args.at(-1)));
    },
  } as unknown as Pick<Logger, "info" | "warn">;
  const experiments = createExperiments(db);
  // The app's order events (PRD 105), raised by the order writer.
  const ordered: { event: string; payload: Record<string, unknown> }[] = [];
  const appEvents = createAppEvents(db, {
    app: defineApp({
      hooks: {
        "order.paid": [
          async function recordPaid(payload) {
            ordered.push({ event: "order.paid", payload });
          },
        ],
        "order.refunded": [
          async function recordRefund(payload) {
            ordered.push({ event: "order.refunded", payload });
          },
        ],
      },
    }),
  });
  const orderEvents = async (orderId: string) => {
    await appEvents.settled();
    return ordered.filter(
      (each) => (each.payload.order as { id: string }).id === orderId,
    );
  };
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      events: {
        async enqueue(events) {
          for (const event of events)
            purchased.push({
              name: event.name,
              properties: event.properties as Record<string, unknown>,
            });
        },
      },
      sendEmail: async (message) => {
        emails.push(message);
      },
      emailReady: true,
      experiments,
      logger,
      onPaid: appEvents.orderPaid,
      onRefunded: appEvents.orderRefunded,
    }),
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
  // The same site without Stripe's keys: checkout is off.
  const offEnv = readEnvironment(base);
  const offApp = createApp(db, createAuth(db, offEnv, analytics), offEnv);

  const users: string[] = [];
  const productIds: string[] = [];
  const experimentId = `exp-store-${suffix}`;
  const [settingsBefore] = await db.select().from(schema.storeSettings);

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    target = app,
  ) {
    return target.request(path, {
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
  /** The cart cookie a response set, as a request's cookie. */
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
  async function stockOf(variantId: string) {
    const [row] = await db
      .select({ stock: schema.storeVariants.stock })
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.id, variantId));
    return row?.stock;
  }
  /** Whether another connection would have to wait for a variant: it's locked. */
  async function variantLocked(variantId: string) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(
        "select id from store_variants where id = $1 for update nowait",
        [variantId],
      );
      return false;
    } catch (error) {
      return (error as { code?: string }).code === "55P03";
    } finally {
      await client.query("rollback").catch(() => undefined);
      client.release();
    }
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
  async function product(
    name: string,
    changes: Partial<typeof schema.storeProducts.$inferInsert>,
    variant: Partial<typeof schema.storeVariants.$inferInsert> = {},
  ) {
    const id = `${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: name,
      status: "active",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price: 2500,
      ...changes,
    });
    await db.insert(schema.storeVariants).values({
      id: `${id}-v`,
      productId: id,
      ...variant,
    });
    return `${id}-v`;
  }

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
          rates: [
            { name: "Standard", amount: 450, freeOver: 10000 },
            { name: "Express", amount: 900, freeOver: null },
          ],
        },
      ],
      promotionCodes: true,
    });
    // Two left of a tee; an ebook with no stock count; a draft.
    const tee = await product("tee", { trackStock: true }, { stock: 2 });
    const ebook = await product("ebook", { kind: "digital", price: 900 });
    const draft = await product("draft", { status: "draft" });

    // --- Without Stripe's keys checkout is off and says so ------------------
    const offInfo = await ok<{
      enabled: boolean;
      publishableKey: string | null;
    }>(await call("GET", "/api/store/checkout", undefined, undefined, offApp));
    assert.deepEqual([offInfo.enabled, offInfo.publishableKey], [false, null]);
    const offAdd = await ok<CartChange>(
      await call(
        "POST",
        "/api/store/cart/items",
        undefined,
        { variantId: ebook },
        offApp,
      ),
    );
    assert.equal(offAdd.cart.checkout, false, "the cart says checkout is off");
    const offStart = await call(
      "POST",
      "/api/store/checkout",
      cartCookieOf(
        await call(
          "POST",
          "/api/store/cart/items",
          undefined,
          { variantId: ebook },
          offApp,
        ),
      ) ?? undefined,
      {},
      offApp,
    );
    assert.equal(offStart.status, 503);
    // A plain answer: the server's settings are for its logs.
    const offMessage = (await offStart.json()).error.message as string;
    assert.equal(
      offMessage,
      "This shop isn't taking payments online right now.",
    );
    assert.doesNotMatch(offMessage, /STRIPE_/);

    // --- A visitor's cart ----------------------------------------------------
    const info = await ok<{ enabled: boolean; countries: { code: string }[] }>(
      await call("GET", "/api/store/checkout"),
    );
    assert.equal(info.enabled, true);
    assert.deepEqual(
      info.countries.map((each) => each.code),
      ["GB"],
    );

    const empty = await call("GET", "/api/store/cart");
    assert.equal((await ok<Cart>(empty)).lines.length, 0);
    assert.equal(cartCookieOf(empty), null, "no cart is made just by looking");
    assert.equal(empty.headers.get("cache-control"), "private, no-store");

    // Five asked for, two left: two go in, and it says so.
    const added = await call("POST", "/api/store/cart/items", undefined, {
      variantId: tee,
      quantity: 5,
    });
    const visitor = `${cartCookieOf(added)}; exp_vid=${crypto.randomUUID()}; _fbp=fb.1.1793519000.42`;
    assert.ok(cartCookieOf(added), "the cart's cookie is set");
    const change = await ok<CartChange>(added);
    assert.equal(change.cart.lines[0]?.quantity, 2);
    assert.match(change.notice ?? "", /2 left/);
    assert.equal(change.cart.subtotal, 5000);
    assert.equal(change.cart.shipping, true);
    // A forged cookie is a new, empty cart.
    const forged = await ok<Cart>(
      await call("GET", "/api/store/cart", "store_cart=someone-elses-cart"),
    );
    assert.equal(forged.lines.length, 0);
    // A draft isn't for sale; one more than's left adds nothing and says so.
    assert.equal(
      (
        await call("POST", "/api/store/cart/items", visitor, {
          variantId: draft,
        })
      ).status,
      409,
    );
    const more = await ok<CartChange>(
      await call("POST", "/api/store/cart/items", visitor, { variantId: tee }),
    );
    assert.equal(more.cart.lines[0]?.quantity, 2);
    assert.ok(more.notice);
    assert.equal(
      (
        await call("POST", "/api/store/cart/items", visitor, {
          variantId: "nope",
        })
      ).status,
      409,
    );
    // Quantities: down to one, back to two (all that's left), out and in.
    const one = await ok<CartChange>(
      await call("PATCH", `/api/store/cart/items/${tee}`, visitor, {
        quantity: 1,
      }),
    );
    assert.equal(one.cart.count, 1);
    const capped = await ok<CartChange>(
      await call("PATCH", `/api/store/cart/items/${tee}`, visitor, {
        quantity: 9,
      }),
    );
    assert.equal(capped.cart.lines[0]?.quantity, 2);
    assert.ok(capped.notice);
    assert.equal(
      (
        await call("PATCH", `/api/store/cart/items/${ebook}`, visitor, {
          quantity: 1,
        })
      ).status,
      404,
    );
    await ok(
      await call("POST", "/api/store/cart/items", visitor, {
        variantId: ebook,
      }),
    );
    const removed = await ok<CartChange>(
      await call("DELETE", `/api/store/cart/items/${ebook}`, visitor),
    );
    assert.equal(removed.cart.lines.length, 1);
    await ok(
      await call("PUT", "/api/store/cart/note", visitor, {
        note: "Gift wrap, please",
      }),
    );

    // A price rise since it was added shows, and checkout says so.
    await db
      .update(schema.storeProducts)
      .set({ price: 2600 })
      .where(eq(schema.storeProducts.id, `tee-${suffix}`));
    const risen = await ok<Cart>(await call("GET", "/api/store/cart", visitor));
    assert.deepEqual(
      [risen.lines[0]?.unitPrice, risen.lines[0]?.wasPrice, risen.note],
      [2600, 2500, "Gift wrap, please"],
    );

    // --- Checkout ----------------------------------------------------------
    const noCountry = await call("POST", "/api/store/checkout", visitor, {});
    assert.equal(noCountry.status, 400);
    const france = await call("POST", "/api/store/checkout", visitor, {
      country: "FR",
    });
    assert.equal(france.status, 400);
    assert.match((await france.json()).error.message, /France/);

    const first = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", visitor, {
        country: "GB",
        pageUrl: "http://localhost:4300/store/product/tee",
      }),
    );
    assert.equal(first.publishableKey, "pk_test_starter_store");
    assert.equal(first.cart.subtotal, 5200);
    assert.deepEqual(first.rates, [
      { name: "Standard", amount: 450 },
      { name: "Express", amount: 900 },
    ]);
    assert.equal(first.notices.length, 1, "the price rise is told");
    const asked = sessions.at(-1);
    assert.ok(asked);
    assert.equal(asked.orderId, first.orderId);
    assert.deepEqual(asked.shipping?.countries, ["GB"]);
    assert.equal(asked.lines[0]?.unitAmount, 2600);
    assert.equal(asked.lines[0]?.quantity, 2);
    assert.match(
      asked.returnUrl,
      /\/checkout\/complete\?session=\{CHECKOUT_SESSION_ID\}$/,
    );
    assert.ok(
      asked.expiresAt.getTime() - Date.now() > 30 * 60 * 1000,
      "Stripe's shortest session is 30 minutes",
    );
    const pending = await orderRow(first.orderId);
    assert.equal(pending.status, "pending");
    assert.equal(pending.stripeSessionId, `cs_test_${suffix}_1`);
    assert.equal(pending.country, "GB");
    // Meta's cookie is kept for a server-side Purchase only after a yes the
    // opt-in cookie banner asked for (PRD 103; the feeds test has the yes).
    // This site's banner is off, so nothing of Meta's is kept.
    assert.equal(pending.attribution?.fbp, null);
    assert.equal(pending.attribution?.tracked, false);
    assert.equal(
      pending.attribution?.pageUrl,
      "http://localhost:4300/store/product/tee",
    );
    // Checkout shows the new price as seen.
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", visitor))).lines[0]
        ?.wasPrice,
      null,
    );

    // The two tees are held: another visitor can't take them.
    const other = await call("POST", "/api/store/cart/items", undefined, {
      variantId: tee,
    });
    assert.equal(other.status, 409);
    assert.match((await other.json()).error.message, /sold out/);

    // Stripe down: nothing is held and the order goes.
    stripeDown = true;
    const down = await call("POST", "/api/store/checkout", visitor, {
      country: "GB",
    });
    assert.equal(down.status, 502);
    stripeDown = false;
    assert.equal(
      expired.at(-1),
      `cs_test_${suffix}_1`,
      "the older session is ended",
    );

    // Opening checkout again lets the first order's hold go and ends its
    // session; only the newest holds stock.
    const second = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", visitor, { country: "GB" }),
    );
    assert.notEqual(second.orderId, first.orderId);
    const released = await orderRow(first.orderId);
    assert.ok(
      released.reservedUntil && released.reservedUntil.getTime() <= Date.now(),
    );
    const orders = await db
      .select({ id: schema.storeOrders.id })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.cartId, pending.cartId ?? ""));
    assert.equal(orders.length, 2, "the failed attempt left no order");

    // --- Stripe's webhook ---------------------------------------------------
    // The first session expires: nothing else changes.
    const expiredEvent = stripeEvent(
      "checkout.session.expired.store",
      `evt_exp_${suffix}`,
      {
        id: `cs_test_${suffix}_1`,
        metadata: { storeOrderId: first.orderId },
      },
    );
    await deliver(expiredEvent);
    assert.equal((await orderRow(first.orderId)).status, "expired");
    assert.equal(await stockOf(tee), 2);

    // The second is paid: stock taken, the cart emptied, one email.
    const sessionId = (await orderRow(second.orderId)).stripeSessionId ?? "";
    const paidEvent = stripeEvent(
      "checkout.session.completed.store",
      `evt_paid_${suffix}`,
      {
        id: sessionId,
        amount_subtotal: 5200,
        amount_total: 5650,
        payment_intent: `pi_${suffix}`,
        customer_details: {
          email: `buyer-${suffix}@example.com`,
          name: "Ada Lovelace",
          phone: null,
          address: null,
          tax_exempt: "none",
          tax_ids: [],
        },
        metadata: { storeOrderId: second.orderId },
      },
    );
    // Seen before it was paid, the completion page waits.
    const waiting = await ok<PublicOrder>(
      await call("GET", `/api/store/orders/session/${sessionId}`),
    );
    assert.equal(waiting.status, "pending");
    assert.equal((await deliver(paidEvent)).duplicate, false);
    const paid = await orderRow(second.orderId);
    assert.equal(paid.status, "paid");
    assert.equal(paid.total, 5650);
    assert.equal(paid.shipping, 450);
    assert.equal(paid.shippingRate, "Standard");
    assert.equal(paid.shippingAddress?.city, "Leeds");
    assert.equal(paid.email, `buyer-${suffix}@example.com`);
    assert.equal(paid.reservedUntil, null);
    assert.equal(await stockOf(tee), 0);
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", visitor))).lines
        .length,
      0,
      "what was bought left the cart",
    );
    assert.equal(emails.length, 1);
    assert.equal(emails[0]?.kind, "order");
    assert.match(emails[0]?.url ?? "", new RegExp(`session=${sessionId}$`));
    assert.match(emails[0]?.subject ?? "", new RegExp(`#${paid.number}`));
    // Replayed, and then sent again under another event: nothing more.
    assert.equal((await deliver(paidEvent)).duplicate, true);
    await deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_async_${suffix}`,
        { id: sessionId, metadata: { storeOrderId: second.orderId } },
        "checkout.session.async_payment_succeeded",
      ),
    );
    await deliver(
      stripeEvent("checkout.session.expired.store", `evt_late_${suffix}`, {
        id: sessionId,
        metadata: { storeOrderId: second.orderId },
      }),
    );
    // Hooks on order.paid ran once, with what was bought.
    const paidEvents = await orderEvents(second.orderId);
    assert.deepEqual(
      paidEvents.map((each) => each.event),
      ["order.paid"],
    );
    const paidPayload = paidEvents[0]?.payload as {
      order: PublicOrder;
      customer: { userId: string | null };
    };
    assert.equal(paidPayload.order.total, 5650);
    assert.equal(paidPayload.order.items[0]?.quantity, 2);
    assert.equal(paidPayload.order.shippingAddress?.city, "Leeds");
    assert.equal(await stockOf(tee), 0);
    assert.equal((await orderRow(second.orderId)).status, "paid");
    assert.equal(emails.length, 1, "one confirmation");
    // The completion page's order.
    const shown = await ok<PublicOrder>(
      await call("GET", `/api/store/orders/session/${sessionId}`),
    );
    assert.equal(shown.status, "paid");
    assert.equal(shown.items[0]?.slug, `tee-${suffix}`);
    assert.equal(shown.items[0]?.quantity, 2);
    assert.equal(
      (await call("GET", "/api/store/orders/session/cs_test_unknown")).status,
      404,
    );

    // --- Refunds ------------------------------------------------------------
    const refund = (id: string, amount: number, full: boolean) =>
      stripeEvent("charge.refunded.store", id, {
        payment_intent: `pi_${suffix}`,
        amount_refunded: amount,
        refunded: full,
      });
    await deliver(refund(`evt_ref1_${suffix}`, 1000, false));
    assert.deepEqual(
      [
        (await orderRow(second.orderId)).status,
        (await orderRow(second.orderId)).amountRefunded,
      ],
      ["partially_refunded", 1000],
    );
    await deliver(refund(`evt_ref2_${suffix}`, 5650, true));
    assert.equal((await orderRow(second.orderId)).status, "refunded");
    // order.refunded each time what came back changed; a replay adds none.
    await deliver(refund(`evt_ref2_${suffix}`, 5650, true));
    const refunded = (await orderEvents(second.orderId))
      .filter((each) => each.event === "order.refunded")
      .map((each) => each.payload.refund as Record<string, unknown>);
    assert.deepEqual(
      refunded.map(({ refundedAt, ...rest }) => ({
        ...rest,
        dated: typeof refundedAt === "string",
      })),
      [
        {
          reason: "refund",
          amountRefunded: 1000,
          amountDisputed: 0,
          fullyRefunded: false,
          dated: true,
        },
        {
          reason: "refund",
          amountRefunded: 5650,
          amountDisputed: 0,
          fullyRefunded: true,
          dated: true,
        },
      ],
    );
    // The buyer heard about each refund (part C), once, with what came back.
    const refundEmails = emails.splice(1);
    assert.deepEqual(
      refundEmails.map((email) => [email.kind, email.subject]),
      [
        ["order", `Refund for order #${paid.number}`],
        ["order", `Refund for order #${paid.number}`],
      ],
    );
    assert.match(refundEmails[0]?.body ?? "", /refunded £10\.00 of order/);
    assert.match(refundEmails[1]?.body ?? "", /£46\.50 .*the whole order/);
    // A guest has no account to open, so the email links to the
    // completion page, as the confirmation did.
    assert.match(
      refundEmails[1]?.url ?? "",
      new RegExp(`session=${sessionId}$`),
    );

    // --- A bank debit: processing, then failed -----------------------------
    const signedIn = await signup("buyer");
    // Their visitor cart joins the account's when they're signed in, with
    // the checkout they opened before signing in.
    const guest = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: ebook,
        quantity: 2,
      }),
    );
    assert.ok(guest);
    const guestCheckout = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", guest, {}),
    );
    const guestSession = `cs_test_${suffix}_${sessions.length}`;
    await ok(
      await call("POST", "/api/store/cart/items", signedIn.cookie, {
        variantId: ebook,
      }),
    );
    const joined = await call(
      "GET",
      "/api/store/cart",
      `${guest}; ${signedIn.cookie}`,
    );
    assert.equal(
      (await ok<Cart>(joined)).lines[0]?.quantity,
      2,
      "the larger quantity",
    );
    assert.match(joined.headers.get("set-cookie") ?? "", /store_cart=;/);
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", signedIn.cookie)))
        .lines[0]?.quantity,
      2,
    );
    const [accountCart] = await db
      .select({ id: schema.storeCarts.id })
      .from(schema.storeCarts)
      .where(eq(schema.storeCarts.userId, signedIn.id));
    assert.equal(
      (await orderRow(guestCheckout.orderId)).cartId,
      accountCart?.id,
      "the guest's checkout follows the cart",
    );
    // An ebook ships nowhere: no country needed. Their email comes along.
    // The checkout opened before signing in ends.
    const digital = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", signedIn.cookie, {}),
    );
    assert.ok(expired.includes(guestSession), "the guest's session ended");
    const guestReleased = await orderRow(guestCheckout.orderId);
    assert.ok(
      guestReleased.reservedUntil &&
        guestReleased.reservedUntil.getTime() <= Date.now(),
    );
    assert.equal(sessions.at(-1)?.shipping, null);
    assert.equal(sessions.at(-1)?.email, signedIn.email);
    const debitSession = `cs_test_${suffix}_${sessions.length}`;
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_debit_${suffix}`, {
        id: debitSession,
        payment_status: "unpaid",
        metadata: { storeOrderId: digital.orderId },
      }),
    );
    assert.equal((await orderRow(digital.orderId)).status, "processing");
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", signedIn.cookie)))
        .lines.length,
      0,
      "what's being paid for left the cart, so it isn't bought twice",
    );
    await deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_debit_failed_${suffix}`,
        { id: debitSession, metadata: { storeOrderId: digital.orderId } },
        "checkout.session.async_payment_failed",
      ),
    );
    assert.equal((await orderRow(digital.orderId)).status, "failed");
    assert.deepEqual(
      (
        await ok<Cart>(await call("GET", "/api/store/cart", signedIn.cookie))
      ).lines.map((line) => [line.variantId, line.quantity]),
      [[ebook, 2]],
      "a failed payment puts its items back in the cart",
    );
    assert.equal(emails.length, 1);

    // --- Experiment revenue from a paid order ------------------------------
    const buyerVisitor = crypto.randomUUID();
    await db.insert(schema.pages).values({
      id: `page-${suffix}`,
      slug: `store-revenue-${suffix}`,
      title: "Store revenue",
      content: {},
    });
    await db.insert(schema.experiments).values({
      id: experimentId,
      name: `Store revenue ${suffix}`,
      kind: "block",
      status: "running",
      allocation: "split",
      reward: "revenue",
      goal: { kind: "event", event: "store.purchased" },
      pageId: `page-${suffix}`,
      startedAt: new Date(Date.now() - 60_000),
    });
    await db.insert(schema.experimentVariants).values(
      ["a", "b"].map((key, position) => ({
        id: `${experimentId}-${key}`,
        experimentId,
        key,
        name: key,
        weight: 50,
        position,
      })),
    );
    await db.insert(schema.experimentAssignments).values({
      id: crypto.randomUUID(),
      experimentId,
      variantId: `${experimentId}-b`,
      visitorId: buyerVisitor,
      assignedAt: new Date(Date.now() - 30_000),
    });
    const shopper = `exp_vid=${buyerVisitor}`;
    const shopperCart = cartCookieOf(
      await call("POST", "/api/store/cart/items", shopper, {
        variantId: ebook,
      }),
    );
    const bought = await ok<CheckoutSession>(
      await call(
        "POST",
        "/api/store/checkout",
        `${shopper}; ${shopperCart}`,
        {},
      ),
    );
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_rev_${suffix}`, {
        id: `cs_test_${suffix}_${sessions.length}`,
        amount_subtotal: 900,
        amount_total: 900,
        shipping_cost: null,
        total_details: {
          amount_discount: 0,
          amount_shipping: 0,
          amount_tax: 150,
        },
        collected_information: null,
        payment_intent: `pi_rev_${suffix}`,
        metadata: { storeOrderId: bought.orderId },
      }),
    );
    const [credited] = await db
      .select()
      .from(schema.experimentAssignments)
      .where(eq(schema.experimentAssignments.experimentId, experimentId));
    assert.equal(credited?.revenue, 750, "the order's net of tax");
    assert.equal(credited?.revenueInvoiceId, `order:${bought.orderId}`);
    assert.deepEqual(
      purchased
        .filter((each) => each.name === "store.purchased")
        .map((each) => each.properties.order),
      [second.orderId, bought.orderId],
    );

    // --- A lost chargeback, then a refund of the rest ----------------------
    await deliver(
      stripeEvent("charge.dispute.closed", `evt_dispute_${suffix}`, {
        id: `dp_${suffix}`,
        charge: `ch_rev_${suffix}`,
        payment_intent: `pi_rev_${suffix}`,
        amount: 300,
        currency: "gbp",
        status: "lost",
      }),
    );
    const disputed = await orderRow(bought.orderId);
    assert.deepEqual(
      [disputed.status, disputed.amountRefunded, disputed.amountDisputed],
      ["partially_refunded", 300, 300],
    );
    // Stripe's refund total leaves the chargeback out.
    await deliver(
      stripeEvent("charge.refunded.store", `evt_rest_${suffix}`, {
        payment_intent: `pi_rev_${suffix}`,
        amount: 900,
        amount_refunded: 600,
        refunded: false,
      }),
    );
    const settled = await orderRow(bought.orderId);
    assert.deepEqual(
      [settled.status, settled.amountRefunded],
      ["refunded", 900],
    );

    // --- Two checkouts of one cart: only one can be paid -------------------
    const tabs = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: ebook,
      }),
    );
    assert.ok(tabs);
    const tab1 = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", tabs, {}),
    );
    const tab1Session = (await orderRow(tab1.orderId)).stripeSessionId ?? "";
    // Paid in the first before the second could end it: the second stops,
    // and the first keeps its hold.
    paidFirst.add(tab1Session);
    const late = await call("POST", "/api/store/checkout", tabs, {});
    assert.equal(late.status, 409);
    assert.match((await late.json()).error.message, /just paid/);
    paidFirst.delete(tab1Session);
    const tab1Row = await orderRow(tab1.orderId);
    assert.equal(tab1Row.status, "pending");
    assert.ok((tab1Row.reservedUntil?.getTime() ?? 0) > Date.now());
    // Opened again in another tab while Stripe was still making this one:
    // the newer wins, and this one's session ends.
    let newer: Response | null = null;
    meanwhile = async () => {
      newer = await call("POST", "/api/store/checkout", tabs, {});
    };
    const older = await call("POST", "/api/store/checkout", tabs, {});
    assert.equal(older.status, 409, await older.clone().text());
    assert.match((await older.json()).error.message, /opened again/);
    assert.ok(newer);
    const winner = await ok<CheckoutSession>(newer as Response);
    const winnerRow = await orderRow(winner.orderId);
    assert.equal(winnerRow.status, "pending");
    assert.ok(winnerRow.stripeSessionId);
    assert.ok(!expired.includes(winnerRow.stripeSessionId));
    const tabOrders = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.cartId, tab1Row.cartId ?? ""));
    const holding = tabOrders.filter(
      (each) =>
        each.status === "pending" &&
        (each.reservedUntil?.getTime() ?? 0) > Date.now(),
    );
    assert.deepEqual(
      holding.map((each) => each.id),
      [winner.orderId],
      "only the newest holds stock",
    );
    const loser = tabOrders.find(
      (each) => each.id !== winner.orderId && each.id !== tab1.orderId,
    );
    assert.ok(loser);
    assert.equal(loser.stripeSessionId, null, "the older kept no session");
    assert.ok(
      expired.includes(`cs_test_${suffix}_${sessions.length - 1}`),
      "and its session ended",
    );

    // --- A product deleted with carts and orders that have it -------------
    // (Admin → Store → Remove sample products, or a delete.)
    const sample = await product("sample", { trackStock: true }, { stock: 5 });
    const keeper = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: sample,
      }),
    );
    const payer = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: sample,
        quantity: 2,
      }),
    );
    assert.ok(keeper && payer);
    const open = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", payer, { country: "GB" }),
    );
    const openSession = (await orderRow(open.orderId)).stripeSessionId ?? "";
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, `sample-${suffix}`));
    // The cart drops it.
    const emptied = await ok<Cart>(
      await call("GET", "/api/store/cart", keeper),
    );
    assert.equal(emptied.lines.length, 0);
    // The order keeps what was sold, and Stripe's webhook still pays and
    // refunds it.
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_gone_${suffix}`, {
        id: openSession,
        amount_subtotal: 5000,
        amount_total: 5450,
        payment_intent: `pi_gone_${suffix}`,
        metadata: { storeOrderId: open.orderId },
      }),
    );
    const gone = await orderRow(open.orderId);
    assert.equal(gone.status, "paid");
    const goneShown = await ok<PublicOrder>(
      await call("GET", `/api/store/orders/session/${openSession}`),
    );
    assert.deepEqual(
      goneShown.items.map((item) => [item.title, item.quantity, item.slug]),
      [["sample", 2, null]],
    );
    await deliver(
      stripeEvent("charge.refunded.store", `evt_gone_ref_${suffix}`, {
        payment_intent: `pi_gone_${suffix}`,
        amount: 5450,
        amount_refunded: 5450,
        refunded: true,
      }),
    );
    assert.equal((await orderRow(open.orderId)).status, "refunded");

    // --- A refund Stripe sends before the payment ---------------------------
    const early = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: ebook,
      }),
    );
    assert.ok(early);
    const earlyOrder = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", early, {}),
    );
    const earlySession =
      (await orderRow(earlyOrder.orderId)).stripeSessionId ?? "";
    await deliver(
      stripeEvent("charge.refunded.store", `evt_early_ref_${suffix}`, {
        payment_intent: `pi_early_${suffix}`,
        amount: 900,
        amount_refunded: 900,
        refunded: true,
      }),
    );
    assert.equal((await orderRow(earlyOrder.orderId)).status, "pending");
    await deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_early_paid_${suffix}`,
        {
          id: earlySession,
          amount_subtotal: 900,
          amount_total: 900,
          shipping_cost: null,
          total_details: {
            amount_discount: 0,
            amount_shipping: 0,
            amount_tax: 0,
          },
          payment_intent: `pi_early_${suffix}`,
          metadata: { storeOrderId: earlyOrder.orderId },
        },
      ),
    );
    const earlyPaid = await orderRow(earlyOrder.orderId);
    assert.deepEqual(
      [earlyPaid.status, earlyPaid.amountRefunded],
      ["refunded", 900],
      "paid after a full refund, it ends refunded",
    );

    // --- Paying for more than is left is flagged -----------------------------
    const scarce = await product("scarce", { trackStock: true }, { stock: 2 });
    const scarceCart = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: scarce,
        quantity: 2,
      }),
    );
    assert.ok(scarceCart);
    const scarceOrder = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", scarceCart, { country: "GB" }),
    );
    // Counted again while it was being paid for: only one left.
    await db
      .update(schema.storeVariants)
      .set({ stock: 1 })
      .where(eq(schema.storeVariants.id, scarce));
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_scarce_${suffix}`, {
        id: (await orderRow(scarceOrder.orderId)).stripeSessionId,
        amount_subtotal: 5000,
        amount_total: 5450,
        payment_intent: `pi_scarce_${suffix}`,
        metadata: { storeOrderId: scarceOrder.orderId },
      }),
    );
    const scarcePaid = await orderRow(scarceOrder.orderId);
    assert.deepEqual([scarcePaid.status, scarcePaid.oversold], ["paid", true]);
    assert.equal(await stockOf(scarce), 0);
    assert.ok(warnings.some((each) => /oversold/.test(each)));
    assert.equal((await orderRow(open.orderId)).oversold, false);

    // --- Checkout locks the variants before it reads them -------------------
    const storeService = createStore(db);
    const probeCart = createCart(db, {
      settings: () => storeService.settings(),
      checkout: () => true,
    });
    const lockedVariant = await product(
      "locked",
      { trackStock: true },
      { stock: 3 },
    );
    let lockedWhenRead: boolean | null = null;
    const probe = createCheckout(db, {
      cart: {
        ...probeCart,
        async rowsOf(executor, cartId) {
          lockedWhenRead = await variantLocked(lockedVariant);
          return probeCart.rowsOf(executor, cartId);
        },
      },
      settings: () => storeService.settings(),
      gateway: storeGateway,
      publishableKey: "pk_test_starter_store",
      missing: [],
      appOrigin: env.APP_ORIGIN,
      siteName: async () => "Shop",
    });
    const probeAdded = await probeCart.add(
      { cartId: null, userId: null },
      lockedVariant,
      1,
    );
    await probe.start(
      { cartId: probeAdded.cart?.id ?? null, userId: null },
      { country: "GB" },
      {
        visitorId: null,
        userId: null,
        email: null,
        attribution: {
          fbp: null,
          fbc: null,
          ip: null,
          userAgent: null,
          pageUrl: null,
          consent: null,
        },
      },
    );
    assert.equal(
      lockedWhenRead,
      true,
      "the stock checkout reads is the stock it locked",
    );

    // --- Admin → Store → Discounts -----------------------------------------
    const admin = await signup("admin", "admin");
    const viewer = await signup("viewer", "viewer");
    const code = { code: `summer-${suffix}`, kind: "percent", value: 10 };
    assert.equal((await call("GET", "/api/admin/store/discounts")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/store/discounts", signedIn.cookie)).status,
      403,
    );
    assert.equal(
      (await call("GET", "/api/admin/store/discounts", viewer.cookie)).status,
      200,
      "a viewer can look",
    );
    assert.equal(
      (await call("POST", "/api/admin/store/discounts", viewer.cookie, code))
        .status,
      403,
      "but not make one",
    );
    assert.equal(
      (
        await call("POST", "/api/admin/store/discounts", admin.cookie, {
          ...code,
          value: 150,
        })
      ).status,
      400,
    );
    const made = await ok<{ id: string; code: string; active: boolean }>(
      await call("POST", "/api/admin/store/discounts", admin.cookie, code),
      201,
    );
    assert.equal(made.code, `SUMMER-${suffix.toUpperCase()}`);
    assert.equal(
      (await call("POST", "/api/admin/store/discounts", admin.cookie, code))
        .status,
      409,
    );
    const off = await ok<{ active: boolean }>(
      await call(
        "PATCH",
        `/api/admin/store/discounts/${made.id}`,
        admin.cookie,
        {
          active: false,
        },
      ),
    );
    assert.equal(off.active, false);
    // A bare coupon: no promotion code exists that plan checkout could take.
    assert.deepEqual(coupons, [{ code: made.code, maxRedemptions: null }]);
    const [madeRow] = await db
      .select()
      .from(schema.storeDiscounts)
      .where(eq(schema.storeDiscounts.id, made.id));
    assert.deepEqual(
      [madeRow?.stripeCouponId, madeRow?.stripePromotionCodeId],
      [`coupon_${made.code}`, null],
    );
    assert.deepEqual(retired, [], "switching off needs nothing at Stripe");
    // One made while discounts were promotion codes: its next save switches
    // that code off at Stripe for good, so plan checkout can't take it.
    const legacyId = crypto.randomUUID();
    await db.insert(schema.storeDiscounts).values({
      id: legacyId,
      code: `LEGACY-${suffix.toUpperCase()}`,
      percentOff: 20,
      currency: "GBP",
      stripeCouponId: `coupon_legacy_${suffix}`,
      stripePromotionCodeId: `promo_legacy_${suffix}`,
    });
    for (const active of [false, true])
      await ok(
        await call(
          "PATCH",
          `/api/admin/store/discounts/${legacyId}`,
          admin.cookie,
          { active },
        ),
      );
    assert.deepEqual(retired, [`promo_legacy_${suffix}`]);
    const [legacyRow] = await db
      .select()
      .from(schema.storeDiscounts)
      .where(eq(schema.storeDiscounts.id, legacyId));
    assert.deepEqual(
      [legacyRow?.active, legacyRow?.stripePromotionCodeId],
      [true, null],
    );
    const trail = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    assert.deepEqual([...new Set(trail.map((row) => row.action))].sort(), [
      "store.discount_created",
      "store.discount_updated",
    ]);
    const offAdmin = await signup("offadmin", "admin");
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/store/discounts",
          offAdmin.cookie,
          {
            ...code,
            code: `other-${suffix}`,
          },
          offApp,
        )
      ).status,
      503,
    );

    // --- Discount codes in the cart ----------------------------------------
    const makeCode = async (input: Record<string, unknown>) =>
      ok<{ id: string; code: string }>(
        await call("POST", "/api/admin/store/discounts", admin.cookie, input),
        201,
      );
    const ten = await makeCode({
      code: `ten-${suffix}`,
      kind: "percent",
      value: 10,
    });
    const big = await makeCode({
      code: `big-${suffix}`,
      kind: "amount",
      value: 500,
      minimum: 100000,
    });
    const once = await makeCode({
      code: `once-${suffix}`,
      kind: "percent",
      value: 5,
      maxRedemptions: 1,
    });
    const old = await makeCode({
      code: `old-${suffix}`,
      kind: "percent",
      value: 5,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await db
      .update(schema.storeDiscounts)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.storeDiscounts.id, old.id));
    const coder = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: ebook,
      }),
    );
    assert.ok(coder);
    const tryCode = (cookie: string, code: string) =>
      call("PUT", "/api/store/cart/discount", cookie, { code });
    const refused = async (code: string, message: RegExp) => {
      const response = await tryCode(coder, code);
      assert.equal(response.status, 400, code);
      assert.match((await response.json()).error.message, message);
    };
    // An affiliate's code is a Stripe promotion code, not one of the store's.
    await refused("FRIEND20", /^That code isn't valid$/);
    await refused(made.code, /^That code isn't valid$/);
    await refused(old.code, /expired/);
    await refused(big.code, /^Spend £1,000\.00 to use this code$/);
    assert.equal(
      (await ok<Cart>(await call("GET", "/api/store/cart", coder))).discount,
      null,
      "a refused code isn't kept",
    );
    const coded = await ok<Cart>(await tryCode(coder, ten.code.toLowerCase()));
    assert.equal(coded.codes, true);
    assert.deepEqual(coded.discount, {
      code: ten.code,
      amount: 90,
      issue: null,
    });
    // Checkout hands Stripe that code, and only that.
    await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", coder, {}),
    );
    assert.equal(sessions.at(-1)?.coupon, `coupon_${ten.code}`);
    assert.deepEqual(
      sessions.at(-1)?.lines.map((each) => each.name),
      ["ebook"],
      "each line keeps its own name",
    );
    // Codes switched off: the cart says so, and checkout leaves it out.
    await db.update(schema.storeSettings).set({ promotionCodes: false });
    const codesOff = await ok<Cart>(
      await call("GET", "/api/store/cart", coder),
    );
    assert.deepEqual(
      [codesOff.codes, codesOff.discount?.issue],
      [false, "This shop isn't taking discount codes"],
    );
    const uncoded = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", coder, {}),
    );
    assert.equal(sessions.at(-1)?.coupon, null);
    assert.ok(uncoded.notices.some((each) => each.includes(ten.code)));
    await db.update(schema.storeSettings).set({ promotionCodes: true });
    assert.equal(
      (await ok<Cart>(await call("DELETE", "/api/store/cart/discount", coder)))
        .discount,
      null,
    );
    // Used as often as it may be: used up.
    const onceCart = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: ebook,
      }),
    );
    assert.ok(onceCart);
    await ok<Cart>(await tryCode(onceCart, once.code));
    const onceOrder = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", onceCart, {}),
    );
    assert.equal(sessions.at(-1)?.coupon, `coupon_${once.code}`);
    assert.equal(
      coupons.find((each) => each.code === once.code)?.maxRedemptions,
      1,
      "a hard cap is the coupon's too",
    );
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_once_${suffix}`, {
        id: (await orderRow(onceOrder.orderId)).stripeSessionId,
        amount_subtotal: 900,
        amount_total: 855,
        shipping_cost: null,
        total_details: {
          amount_discount: 45,
          amount_shipping: 0,
          amount_tax: 0,
        },
        discounts: [{ coupon: `coupon_${once.code}`, promotion_code: null }],
        payment_intent: `pi_once_${suffix}`,
        metadata: { storeOrderId: onceOrder.orderId },
      }),
    );
    assert.deepEqual((await orderRow(onceOrder.orderId)).promotionCodes, [
      once.code,
    ]);
    await refused(once.code, /used up/);

    // --- An admin's stock save after a sale keeps the sale -----------------
    const counted = await product(
      "counted",
      { trackStock: true },
      { stock: 10 },
    );
    type Edited = {
      updatedAt: string;
      variants: { id: string; stock: number }[];
    };
    const loaded = await ok<Edited>(
      await call(
        "GET",
        `/api/admin/store/products/counted-${suffix}`,
        admin.cookie,
      ),
    );
    // Three sold while the editor was open.
    const sale = cartCookieOf(
      await call("POST", "/api/store/cart/items", undefined, {
        variantId: counted,
        quantity: 3,
      }),
    );
    assert.ok(sale);
    const saleOrder = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", sale, { country: "GB" }),
    );
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_sale_${suffix}`, {
        id: (await orderRow(saleOrder.orderId)).stripeSessionId,
        amount_subtotal: 7500,
        amount_total: 7950,
        payment_intent: `pi_sale_${suffix}`,
        metadata: { storeOrderId: saleOrder.orderId },
      }),
    );
    assert.equal(await stockOf(counted), 7);
    const saveFrom = (copy: Edited, stock: number) =>
      call("PUT", `/api/admin/store/products/counted-${suffix}`, admin.cookie, {
        ...copy,
        baseUpdatedAt: copy.updatedAt,
        variants: copy.variants.map((variant) => ({
          ...variant,
          stock,
          baseStock: variant.stock,
        })),
      });
    // Two more counted in (10 → 12 in the editor): the sale stays, 7 + 2.
    const recounted = await ok<Edited>(await saveFrom(loaded, 12));
    assert.equal(recounted.variants[0]?.stock, 9);
    // Another sale, then a save that leaves the figure alone: nothing written.
    await db
      .update(schema.storeVariants)
      .set({ stock: 8 })
      .where(eq(schema.storeVariants.id, counted));
    const untouched = await ok<Edited>(
      await saveFrom(recounted, recounted.variants[0]?.stock ?? 0),
    );
    assert.equal(untouched.variants[0]?.stock, 8);
  } finally {
    await appEvents.settled();
    await db
      .delete(schema.experiments)
      .where(eq(schema.experiments.id, experimentId));
    await db.delete(schema.pages).where(eq(schema.pages.id, `page-${suffix}`));
    await db
      .delete(schema.storeDiscounts)
      .where(like(schema.storeDiscounts.code, `%-${suffix.toUpperCase()}`));
    await db
      .delete(schema.storePaymentRefunds)
      .where(like(schema.storePaymentRefunds.paymentIntentId, `%_${suffix}`));
    // Orders keep their items' history; carts go with their people.
    const variantIds = productIds.map((id) => `${id}-v`);
    const items = await db
      .select({ orderId: schema.storeOrderItems.orderId })
      .from(schema.storeOrderItems)
      .where(inArray(schema.storeOrderItems.variantId, variantIds));
    const orderIds = [...new Set(items.map((item) => item.orderId))];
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
      .delete(schema.storeCartItems)
      .where(inArray(schema.storeCartItems.variantId, variantIds));
    await db
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, productIds));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
