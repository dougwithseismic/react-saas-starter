import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AccountOrder,
  type AdminProduct,
  type CartChange,
  type CheckoutSession,
  type LockOffers,
  lockedPageNode,
  type PageUnlockSaved,
  type PageUnlockState,
  pagePath,
} from "@repo/contracts";
import { createDatabase, desc, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import type { StoredEvent } from "../../src/modules/analytics/store.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import { courseOrderGrants } from "../../src/modules/courses/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { ownedProducts } from "../../src/modules/store/owned.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_page_unlock_test";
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

type Tree = Record<
  string,
  { nodes?: string[]; props: Record<string, unknown> } | undefined
>;

// "Bought a product" locks and "Unlock this page" (PRD 94, part C), against
// a database, with Stripe faked and its webhook fed signed fixtures: an
// admin putting a page on sale from its Access settings (audited, one
// product made once and kept out of the shop, a price above zero), the
// paywall's offers, a signed-out checkout asking for an account, the paid
// webhook opening the page for the buyer alone (and Account → Orders
// linking to it), buying it twice refused, a full refund locking it again,
// another lock taking it off sale (its product back to draft, the same one
// sold again later, never with free reads), a lock naming a product that
// doesn't exist refused, the paywall whose Buy started checkout getting
// the paid order as its conversion, and a guest's order opening it once
// their account has the address verified.
test("store page unlock: on sale, bought, refunded, off sale", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_page_unlock",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_page_unlock",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const captured: StoredEvent[] = [];

  let sessionCount = 0;
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      sessionCount += 1;
      const id = `cs_test_page_${suffix}_${sessionCount}`;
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
        id: `re_page_${suffix}`,
        status: "pending",
        amount: input.amount,
      };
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
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: combineHooks(
      storeOrderHooks({
        appOrigin: env.APP_ORIGIN,
        events: {
          async enqueue(batch) {
            captured.push(...batch);
          },
        },
        emailReady: false,
        db,
        logger: { info() {}, warn() {} },
        downloadSecret: env.BETTER_AUTH_SECRET,
        enrolCourses: courseOrderGrants({ events: { async enqueue() {} } }),
      }),
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
  const pageIds: string[] = [];
  const orderIds: string[] = [];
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
    return ok<{ received: boolean }>(
      await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      }),
    );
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
  type Person = Awaited<ReturnType<typeof signup>>;
  async function shown(path: string, cookie?: string) {
    const body = await ok<{ page: { content: Tree } }>(
      await call("GET", `/api/pages?path=${encodeURIComponent(path)}`, cookie),
    );
    return { tree: body.page.content, json: JSON.stringify(body) };
  }
  const unlockOf = (pageId: string, cookie: string) =>
    call("GET", `/api/admin/pages/${pageId}/unlock`, cookie);
  const sell = (pageId: string, cookie: string, body: unknown) =>
    call("PUT", `/api/admin/pages/${pageId}/unlock`, cookie, body);
  const offersFor = async (ids: string[]) =>
    ok<LockOffers>(
      await call("GET", `/api/store/offers?products=${ids.join(",")}`),
    );
  /** Puts the variant in the person's cart and asks for checkout. */
  async function startCheckout(
    person: Person | null,
    variantId: string,
    body: Record<string, unknown> = {},
  ) {
    let cookie = person?.cookie;
    const added = await call("POST", "/api/store/cart/items", cookie, {
      variantId,
      quantity: 1,
    });
    await ok<CartChange>(added);
    if (!person) {
      const match = (added.headers.get("set-cookie") ?? "").match(
        /store_cart=([^;]*)/,
      );
      cookie = match?.[1] ? `store_cart=${match[1]}` : undefined;
    }
    return call("POST", "/api/store/checkout", cookie, body);
  }
  async function emptyCart(person: Person) {
    await db
      .delete(schema.storeCartItems)
      .where(
        inArray(
          schema.storeCartItems.cartId,
          db
            .select({ id: schema.storeCarts.id })
            .from(schema.storeCarts)
            .where(eq(schema.storeCarts.userId, person.id)),
        ),
      );
  }
  async function paid(orderId: string, paymentIntent: string, total: number) {
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, orderId));
    assert.ok(order?.stripeSessionId);
    return deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_paid_${paymentIntent}`,
        {
          id: order.stripeSessionId,
          amount_subtotal: total,
          amount_total: total,
          payment_intent: paymentIntent,
          metadata: { storeOrderId: orderId },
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
  }
  const refunded = (paymentIntent: string, total: number) =>
    deliver(
      stripeEvent("charge.refunded.store", `evt_refund_${paymentIntent}`, {
        payment_intent: paymentIntent,
        amount: total,
        amount_captured: total,
        amount_refunded: total,
        refunded: true,
      }),
    );

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const admin = await signup("unlock-admin", "admin");
    const buyer = await signup("unlock-buyer");
    const other = await signup("unlock-other");

    const secret = `Paid words ${suffix}`;
    const page = await ok<{ id: string; slug: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "The guide",
        slug: `guide-${suffix}`,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: {
          ROOT: {
            type: { resolvedName: "Page" },
            isCanvas: true,
            props: {},
            nodes: ["words"],
          },
          words: {
            type: { resolvedName: "Text" },
            props: { text: secret },
            nodes: [],
            parent: "ROOT",
          },
        },
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const path = pagePath(page.slug);

    // Not sold yet; only admins see or set it.
    assert.deepEqual(
      await ok<PageUnlockState>(await unlockOf(page.id, admin.cookie)),
      { unlock: null, currency: "GBP" },
    );
    assert.equal((await unlockOf(page.id, buyer.cookie)).status, 403);
    assert.equal(
      (await sell(page.id, buyer.cookie, { price: 900, visible: 0 })).status,
      403,
    );
    // A price above zero.
    assert.equal(
      (await sell(page.id, admin.cookie, { price: 0, visible: 0 })).status,
      400,
    );

    // On sale: its lock names its own product.
    const sale = await ok<PageUnlockSaved>(
      await sell(page.id, admin.cookie, { price: 900, visible: 0 }),
    );
    const productId = sale.unlock?.productId;
    assert.ok(productId);
    assert.deepEqual(sale.access?.rule, { products: [productId] });
    assert.deepEqual(sale.unlock, {
      productId,
      price: 900,
      status: "active",
      selling: true,
      sold: 0,
    });
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, page.id))
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.equal(audit?.action, "page.access_changed");
    const details = (audit?.details ?? {}) as Record<string, unknown>;
    assert.equal(details.productId, productId);
    assert.equal(details.price, 900);

    // Not in the shop: its own product page, the catalogue and the feeds
    // don't have it; the paywall's offers do.
    assert.equal(
      (await call("GET", `/api/store/products/${productId}`)).status,
      404,
    );
    const offers = await offersFor([productId, "missing-product"]);
    assert.equal(offers.offers.length, 1);
    const [offer] = offers.offers;
    assert.equal(offer?.kind, "page");
    assert.equal(offer?.slug, null);
    assert.equal(offer?.needsAccount, true);
    assert.equal(offer?.price, 900);
    assert.equal(offer?.currency, "GBP");
    const variantId = offer?.variantId;
    assert.ok(variantId);
    // Admin → Store shows it as the page's, with no cover needed.
    const product = await ok<AdminProduct>(
      await call("GET", `/api/admin/store/products/${productId}`, admin.cookie),
    );
    assert.equal(product.kind, "page");
    assert.equal(product.status, "active");
    assert.deepEqual(product.page, {
      id: page.id,
      title: "The guide",
      slug: page.slug,
      published: true,
    });

    // Locked for everyone who hasn't bought it.
    const before = await shown(path, buyer.cookie);
    assert.deepEqual(before.tree.ROOT?.nodes, [lockedPageNode]);
    assert.doesNotMatch(before.json, new RegExp(secret));

    // Signed out, checkout asks for an account.
    assert.equal((await startCheckout(null, variantId)).status, 401);

    // A paywall's Buy names a page of the site.
    const fromPaywall = {
      paywall: `pw_guide_${suffix}`,
      path,
      device: "phone",
      source: "search",
      products: [productId, `other-${suffix}`],
    };
    assert.equal(
      (
        await startCheckout(buyer, variantId, {
          paywall: { ...fromPaywall, path: "//elsewhere.example" },
        })
      ).status,
      400,
    );
    await emptyCart(buyer);

    // Bought through the paywall: paying opens it for the buyer, and only
    // for them.
    const session = await ok<CheckoutSession>(
      await startCheckout(buyer, variantId, { paywall: fromPaywall }),
    );
    orderIds.push(session.orderId);
    const intent = `pi_page_${suffix}`;
    await paid(session.orderId, intent, 900);
    // The paywall gets it as its conversion: its product's line, once.
    const conversions = captured.filter(
      (each) => each.name === "paywall_converted",
    );
    assert.equal(conversions.length, 1);
    assert.equal(conversions[0]?.userId, buyer.id);
    assert.deepEqual(conversions[0]?.properties, {
      paywall: `pw_guide_${suffix}`,
      plan: "product",
      path,
      device: "phone",
      source: "search",
      order: session.orderId,
      currency: "gbp",
      sale: 900,
    });
    assert.ok(captured.some((each) => each.name === "store.purchased"));
    const after = await shown(path, buyer.cookie);
    assert.deepEqual(after.tree.ROOT?.nodes, ["words"]);
    assert.match(after.json, new RegExp(secret));
    assert.doesNotMatch(
      (await shown(path, other.cookie)).json,
      new RegExp(secret),
    );
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, session.orderId));
    assert.equal(order?.status, "paid");
    assert.ok(order?.fulfilledAt, "a page is delivered by paying");
    const mine = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${session.orderId}`, buyer.cookie),
    );
    assert.equal(mine.items[0]?.href, path);
    assert.equal(mine.items[0]?.revoked, false);
    assert.equal(
      (await ok<PageUnlockState>(await unlockOf(page.id, admin.cookie))).unlock
        ?.sold,
      1,
    );

    // Once is enough.
    const again = await startCheckout(buyer, variantId);
    assert.equal(again.status, 409, await again.clone().text());
    assert.match((await again.json()).error.message, /You have .* already/);
    await emptyCart(buyer);

    // A full refund locks it again.
    await refunded(intent, 900);
    assert.doesNotMatch(
      (await shown(path, buyer.cookie)).json,
      new RegExp(secret),
    );
    assert.equal(
      (await ok<PageUnlockState>(await unlockOf(page.id, admin.cookie))).unlock
        ?.sold,
      0,
    );

    // Another lock takes it off sale: its product goes back to draft.
    await ok(
      await call("PUT", `/api/admin/pages/${page.id}/access`, admin.cookie, {
        access: { rule: { signedIn: true }, paywall: null, visible: 0 },
      }),
    );
    const off = await ok<PageUnlockState>(
      await unlockOf(page.id, admin.cookie),
    );
    assert.equal(off.unlock?.status, "draft");
    assert.equal(off.unlock?.selling, false);
    assert.deepEqual((await offersFor([productId])).offers, []);

    // Sold again, the same product at its new price; never with free
    // reads, which would open what's sold.
    const resold = await ok<PageUnlockSaved>(
      await sell(page.id, admin.cookie, {
        price: 1200,
        visible: 1,
        meter: true,
      }),
    );
    assert.equal(resold.unlock?.productId, productId);
    assert.equal(resold.unlock?.price, 1200);
    assert.equal(resold.access?.visible, 1);
    assert.equal(resold.access?.meter, undefined);
    const [stored] = await db
      .select({ access: schema.pages.access })
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    assert.equal(
      (stored?.access as { meter?: boolean } | null)?.meter,
      undefined,
    );
    assert.equal((await offersFor([productId])).offers[0]?.price, 1200);

    // Its buyers own the page through it, so it can't be deleted.
    const deleted = await call(
      "DELETE",
      `/api/admin/store/products/${productId}`,
      admin.cookie,
    );
    assert.equal(deleted.status, 400);
    assert.match(
      (await deleted.json()).error.message,
      /buyers would lose the page/,
    );

    // A lock naming a product the store doesn't have isn't saved.
    assert.equal(
      (
        await call("PUT", `/api/admin/pages/${page.id}/access`, admin.cookie, {
          access: {
            rule: { products: [`missing-${suffix}`] },
            paywall: null,
            visible: 0,
          },
        })
      ).status,
      400,
    );

    // A guest's paid order counts once their account has the address
    // verified, never before.
    const guestOrder = `ord_page_guest_${suffix}`;
    orderIds.push(guestOrder);
    await db.insert(schema.storeOrders).values({
      id: guestOrder,
      status: "paid",
      email: other.email.toUpperCase(),
      currency: "GBP",
      subtotal: 1200,
      total: 1200,
    });
    await db.insert(schema.storeOrderItems).values({
      id: `item_page_guest_${suffix}`,
      orderId: guestOrder,
      position: 0,
      productId,
      title: "The guide",
      kind: "page",
      unitPrice: 1200,
      quantity: 1,
    });
    const person = { id: other.id, email: other.email };
    assert.deepEqual(
      await ownedProducts(db, { ...person, emailVerified: false }),
      [],
    );
    assert.deepEqual(
      await ownedProducts(db, { ...person, emailVerified: true }),
      [productId],
    );
  } finally {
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
    if (pageIds.length) {
      const products = db
        .select({ id: schema.storeProducts.id })
        .from(schema.storeProducts)
        .where(inArray(schema.storeProducts.pageId, pageIds));
      await db
        .delete(schema.storeCartItems)
        .where(
          inArray(
            schema.storeCartItems.variantId,
            db
              .select({ id: schema.storeVariants.id })
              .from(schema.storeVariants)
              .where(inArray(schema.storeVariants.productId, products)),
          ),
        );
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.pageId, pageIds));
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    }
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
