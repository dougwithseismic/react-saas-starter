import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import type {
  AdminOrder,
  AdminProduct,
  BumpCandidates,
  Cart,
  CartChange,
  CheckoutSession,
  PublicOrder,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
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

const webhookSecret = "whsec_starter_order_bumps_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

// The order bump (PRD 126, part A1) against a database, with Stripe faked
// and its webhook fed a signed fixture: an admin gives a product a bump
// (a download or a course with one variant, never itself, never free, an
// admin's to set) and sees why checkout won't offer it; the cart offers it
// while the product is in it, ticks it in as one line at the bump price,
// and makes it a line like any other when the buyer adds more or takes
// out what offered it; a course is offered only to a signed-in buyer who
// hasn't got it; checkout charges the bump price in the same session and
// the order marks the line, for the buyer and in Admin → Store → Orders;
// paying grants it like any line.
test("order bumps: the setting, the tick box, checkout and the order", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_order_bumps",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_order_bumps",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: the sessions checkout asked for.
  const sessions: StoreSessionInput[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      sessions.push(input);
      const id = `cs_test_bump_${suffix}_${sessions.length}`;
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
        id: `re_bump_${suffix}`,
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
    hooks: storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      events: { async enqueue() {} },
      emailReady: false,
      db,
      logger: { info() {}, warn() {} },
      downloadSecret: env.BETTER_AUTH_SECRET,
      enrolCourses: courseOrderGrants({ events: { async enqueue() {} } }),
    }),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
  const productIds: string[] = [];
  const courseId = `course-bump-${suffix}`;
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
    return ((await response.json()) as { error: { message: string } }).error
      .message;
  }
  function cartCookieOf(response: Response) {
    const match = (response.headers.get("set-cookie") ?? "").match(
      /store_cart=([^;]*)/,
    );
    return match?.[1] ? `store_cart=${match[1]}` : null;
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
    variants: Partial<typeof schema.storeVariants.$inferInsert>[] = [{}],
  ) {
    const id = `${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: `${name} ${suffix}`,
      status: "active",
      kind: "digital",
      media: [{ src: `/media/${name}.webp`, alt: name }],
      price: 2500,
      ...changes,
    });
    await db.insert(schema.storeVariants).values(
      variants.map((variant, position) => ({
        id: `${id}-v${position}`,
        productId: id,
        position,
        ...variant,
      })),
    );
    return id;
  }
  const variantOf = (id: string) => `${id}-v0`;
  const lineOf = (cart: Cart, productId: string) =>
    cart.lines.find((line) => line.productId === productId);

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
    });
    const admin = await signup("bumps-admin", "admin");
    const viewer = await signup("bumps-viewer", "viewer");
    const buyer = await signup("bumps-buyer");

    await db.insert(schema.courses).values({
      id: courseId,
      slug: courseId,
      title: `Bump course ${suffix}`,
      summary: "A course offered at checkout.",
      status: "published",
      cover: { src: "/media/course.webp", alt: "The course" },
    });
    const guide = await product("guide", { price: 2900 });
    const workbook = await product("workbook", { price: 1900 });
    const coursed = await product("coursed", {
      kind: "course",
      courseId,
      price: 4900,
    });
    const tee = await product("tee", { kind: "physical" });
    const sizes = await product(
      "sizes",
      { options: [{ name: "Format", values: ["PDF", "EPUB"] }] },
      [{ options: ["PDF"] }, { options: ["EPUB"] }],
    );
    const offersCourse = await product("offers-course", { price: 1500 });

    // --- The editor ---------------------------------------------------------
    const guidePath = `/api/admin/store/products/${guide}`;
    const guideInput = (bump: unknown) => ({
      title: `guide ${suffix}`,
      slug: guide,
      status: "active",
      kind: "digital",
      media: [{ src: "/media/guide.webp", alt: "guide" }],
      price: 2900,
      variants: [{ id: variantOf(guide), options: [] }],
      bump,
    });
    // Admins only.
    assert.equal(
      (
        await call(
          "PUT",
          guidePath,
          viewer.cookie,
          guideInput({ productId: workbook }),
        )
      ).status,
      403,
    );
    for (const [bump, words] of [
      [{ productId: guide }, "its own bump"],
      [{ productId: tee }, "doesn't ship"],
      [{ productId: sizes }, "one variant"],
      [{ productId: `nope-${suffix}` }, "isn't in the store"],
      [{ productId: workbook, price: 0 }, "can't be free"],
    ] as const) {
      const message = await refused(
        await call("PUT", guidePath, admin.cookie, guideInput(bump)),
        400,
      );
      assert.match(message, new RegExp(words), JSON.stringify(bump));
    }
    const saved = await ok<AdminProduct>(
      await call(
        "PUT",
        guidePath,
        admin.cookie,
        guideInput({ productId: workbook }),
      ),
    );
    assert.deepEqual(
      saved.bump && {
        productId: saved.bump.productId,
        kind: saved.bump.kind,
        regularPrice: saved.bump.regularPrice,
        price: saved.bump.price,
        text: saved.bump.text,
        issue: saved.bump.issue,
      },
      {
        productId: workbook,
        kind: "digital",
        regularPrice: 1900,
        price: null,
        text: "",
        issue: null,
      },
    );
    const priced = await ok<AdminProduct>(
      await call(
        "PUT",
        guidePath,
        admin.cookie,
        guideInput({
          productId: workbook,
          price: 900,
          text: "  Add the workbook  ",
        }),
      ),
    );
    assert.equal(priced.bump?.price, 900);
    assert.equal(priced.bump?.text, "Add the workbook", "trimmed");
    // Left out, the bump is kept.
    const kept = await ok<AdminProduct>(
      await call("PUT", guidePath, admin.cookie, {
        ...guideInput(undefined),
        bump: undefined,
      }),
    );
    assert.equal(kept.bump?.productId, workbook);
    // A draft bump is kept, and the editor says checkout won't offer it.
    await db
      .update(schema.storeProducts)
      .set({ status: "draft" })
      .where(eq(schema.storeProducts.id, workbook));
    const drafted = await ok<AdminProduct>(
      await call("GET", guidePath, admin.cookie),
    );
    assert.match(drafted.bump?.issue ?? "", /isn't on sale/);
    await db
      .update(schema.storeProducts)
      .set({ status: "active" })
      .where(eq(schema.storeProducts.id, workbook));

    // The picker, signed in: downloads and courses on one variant, never
    // the product itself.
    assert.equal(
      (await call("GET", `/api/admin/store/bump-items?q=${suffix}`)).status,
      401,
    );
    const found = await ok<BumpCandidates>(
      await call(
        "GET",
        `/api/admin/store/bump-items?q=${suffix}&exclude=${guide}`,
        admin.cookie,
      ),
    );
    const foundIds = found.products.map((each) => each.id);
    for (const id of [workbook, coursed, offersCourse])
      assert.ok(foundIds.includes(id), id);
    for (const id of [guide, tee, sizes]) assert.ok(!foundIds.includes(id), id);
    assert.equal(
      found.products.find((each) => each.id === workbook)?.price,
      1900,
    );

    // --- The cart -----------------------------------------------------------
    const first = await call("POST", "/api/store/cart/items", undefined, {
      variantId: variantOf(guide),
      quantity: 1,
    });
    const visitor = cartCookieOf(first);
    assert.ok(visitor);
    const offered = (await ok<CartChange>(first)).cart;
    assert.deepEqual(offered.bump, {
      variantId: variantOf(workbook),
      productId: workbook,
      title: `workbook ${suffix}`,
      image: "/media/workbook.webp",
      kind: "digital",
      price: 900,
      regularPrice: 1900,
      text: "Add the workbook",
      added: false,
    });
    const tick = (cookie: string, added: boolean) =>
      call("PUT", "/api/store/cart/bump", cookie, { added });
    const ticked = await ok<Cart>(await tick(visitor, true));
    assert.equal(ticked.lines.length, 2);
    assert.equal(ticked.bump?.added, true);
    assert.equal(ticked.subtotal, 2900 + 900);
    const bumpLine = lineOf(ticked, workbook);
    assert.equal(bumpLine?.unitPrice, 900);
    assert.equal(bumpLine?.bump, true);
    assert.equal(bumpLine?.wasPrice, null);
    // Ticked twice, it's still one line.
    const again = await ok<Cart>(await tick(visitor, true));
    assert.equal(again.lines.length, 2);
    // Unticked, it comes out.
    const unticked = await ok<Cart>(await tick(visitor, false));
    assert.equal(unticked.lines.length, 1);
    assert.equal(unticked.bump?.added, false);
    // More than one makes it a line like any other, at its own price, and
    // nothing's offered while it's in the cart on its own.
    await ok<Cart>(await tick(visitor, true));
    const more = (
      await ok<CartChange>(
        await call(
          "PATCH",
          `/api/store/cart/items/${variantOf(workbook)}`,
          visitor,
          { quantity: 2 },
        ),
      )
    ).cart;
    assert.equal(lineOf(more, workbook)?.bump, undefined);
    assert.equal(lineOf(more, workbook)?.unitPrice, 1900);
    assert.equal(lineOf(more, workbook)?.wasPrice, null);
    assert.equal(more.bump, null);
    const removed = (
      await ok<CartChange>(
        await call(
          "DELETE",
          `/api/store/cart/items/${variantOf(workbook)}`,
          visitor,
        ),
      )
    ).cart;
    assert.equal(removed.bump?.added, false, "offered again");
    // Taking out what offered it leaves the bump at its own price, and the
    // cart says the price changed.
    await ok<Cart>(await tick(visitor, true));
    const alone = (
      await ok<CartChange>(
        await call(
          "DELETE",
          `/api/store/cart/items/${variantOf(guide)}`,
          visitor,
        ),
      )
    ).cart;
    assert.equal(alone.lines.length, 1);
    assert.equal(lineOf(alone, workbook)?.unitPrice, 1900);
    assert.equal(lineOf(alone, workbook)?.wasPrice, 900);
    assert.equal(lineOf(alone, workbook)?.bump, undefined);
    assert.equal(alone.bump, null);
    // Ticking with nothing on offer is refused.
    assert.match(
      await refused(await tick(visitor, true), 409),
      /nothing to add/,
    );
    // Checkout charges it at its own price, as no bump, and the cart sees
    // that price from then on.
    const aloneSession = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", visitor, {}),
    );
    assert.deepEqual(
      sessions.at(-1)?.lines.map((line) => [line.name, line.unitAmount]),
      [[`workbook ${suffix}`, 1900]],
    );
    const [aloneItem] = await db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, aloneSession.orderId));
    assert.equal(aloneItem?.bump, false);
    const seen = await ok<Cart>(await call("GET", "/api/store/cart", visitor));
    assert.equal(lineOf(seen, workbook)?.wasPrice, null);

    // A course is offered to a signed-in buyer who hasn't got it, only.
    await db
      .update(schema.storeProducts)
      .set({ bumpProductId: coursed, bumpPrice: 2900 })
      .where(eq(schema.storeProducts.id, offersCourse));
    const signedOut = (
      await ok<CartChange>(
        await call("POST", "/api/store/cart/items", visitor, {
          variantId: variantOf(offersCourse),
          quantity: 1,
        }),
      )
    ).cart;
    assert.equal(signedOut.bump, null, "a course needs an account");

    // --- Checkout and the order --------------------------------------------
    await ok<CartChange>(
      await call("POST", "/api/store/cart/items", buyer.cookie, {
        variantId: variantOf(guide),
        quantity: 1,
      }),
    );
    await ok<Cart>(await tick(buyer.cookie, true));
    const session = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", buyer.cookie, {}),
    );
    // One session, at the bump price.
    assert.deepEqual(
      sessions.at(-1)?.lines.map((line) => [line.name, line.unitAmount]),
      [
        [`guide ${suffix}`, 2900],
        [`workbook ${suffix}`, 900],
      ],
    );
    assert.equal(session.cart.subtotal, 3800);
    const items = await db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, session.orderId))
      .orderBy(schema.storeOrderItems.position);
    assert.deepEqual(
      items.map((item) => [item.productId, item.unitPrice, item.bump]),
      [
        [guide, 2900, false],
        [workbook, 900, true],
      ],
    );
    // The cart still shows the bump price as seen.
    const after = await ok<Cart>(
      await call("GET", "/api/store/cart", buyer.cookie),
    );
    assert.equal(lineOf(after, workbook)?.wasPrice, null);
    assert.equal(lineOf(after, workbook)?.unitPrice, 900);

    // Paid: the buyer's order and Admin → Store → Orders mark the line.
    const paid = async (orderId: string, subtotal: number, name: string) => {
      const [order] = await db
        .select()
        .from(schema.storeOrders)
        .where(eq(schema.storeOrders.id, orderId));
      assert.ok(order?.stripeSessionId);
      const event = JSON.parse(
        readFileSync(
          new URL(
            "../fixtures/stripe/checkout.session.completed.store.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      event.id = `evt_bump_${name}_${suffix}`;
      event.created = Math.floor(Date.now() / 1000);
      Object.assign(event.data.object, {
        id: order.stripeSessionId,
        amount_subtotal: subtotal,
        amount_total: subtotal,
        payment_intent: `pi_bump_${name}_${suffix}`,
        metadata: { storeOrderId: orderId },
        shipping_cost: null,
        collected_information: null,
        total_details: {
          amount_discount: 0,
          amount_shipping: 0,
          amount_tax: 0,
        },
      });
      const payload = JSON.stringify(event);
      await ok(
        await app.request("/api/billing/webhook", {
          method: "POST",
          headers: { "stripe-signature": sign(payload) },
          body: payload,
        }),
      );
      return order.stripeSessionId;
    };
    const sessionId = await paid(session.orderId, 3800, "guide");
    const shown = await ok<PublicOrder>(
      await call("GET", `/api/store/orders/session/${sessionId}`, buyer.cookie),
    );
    assert.equal(shown.status, "paid");
    assert.deepEqual(
      shown.items.map((item) => [item.title, item.bump ?? false]),
      [
        [`guide ${suffix}`, false],
        [`workbook ${suffix}`, true],
      ],
    );
    const adminOrder = await ok<AdminOrder>(
      await call(
        "GET",
        `/api/admin/store/orders/${session.orderId}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      adminOrder.items.map((item) => item.bump ?? false),
      [false, true],
    );

    // A course bump: offered to the signed-in buyer, granted when paid,
    // and not offered once they have it.
    await db
      .delete(schema.storeCartItems)
      .where(
        inArray(
          schema.storeCartItems.cartId,
          db
            .select({ id: schema.storeCarts.id })
            .from(schema.storeCarts)
            .where(eq(schema.storeCarts.userId, buyer.id)),
        ),
      );
    const courseOffer = (
      await ok<CartChange>(
        await call("POST", "/api/store/cart/items", buyer.cookie, {
          variantId: variantOf(offersCourse),
          quantity: 1,
        }),
      )
    ).cart;
    assert.equal(courseOffer.bump?.productId, coursed);
    assert.equal(courseOffer.bump?.price, 2900);
    assert.equal(courseOffer.bump?.regularPrice, 4900);
    await ok<Cart>(await tick(buyer.cookie, true));
    const courseSession = await ok<CheckoutSession>(
      await call("POST", "/api/store/checkout", buyer.cookie, {}),
    );
    assert.equal(courseSession.cart.subtotal, 1500 + 2900);
    await paid(courseSession.orderId, 4400, "course");
    const opens = await courseGrants(db, {
      id: buyer.id,
      email: buyer.email,
      emailVerified: false,
    });
    assert.ok(opens.includes(courseId), "paying opens the bumped course");
    await db
      .delete(schema.storeCartItems)
      .where(
        inArray(
          schema.storeCartItems.cartId,
          db
            .select({ id: schema.storeCarts.id })
            .from(schema.storeCarts)
            .where(eq(schema.storeCarts.userId, buyer.id)),
        ),
      );
    const owned = (
      await ok<CartChange>(
        await call("POST", "/api/store/cart/items", buyer.cookie, {
          variantId: variantOf(offersCourse),
          quantity: 1,
        }),
      )
    ).cart;
    assert.equal(owned.lines.length, 1);
    assert.equal(owned.bump, null, "not offered once they have it");
  } finally {
    const orderIds = [
      ...new Set(
        (
          await db
            .select({ orderId: schema.storeOrderItems.orderId })
            .from(schema.storeOrderItems)
            .where(inArray(schema.storeOrderItems.productId, productIds))
        ).map((item) => item.orderId),
      ),
    ];
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    await db
      .delete(schema.storeCartItems)
      .where(
        inArray(
          schema.storeCartItems.variantId,
          db
            .select({ id: schema.storeVariants.id })
            .from(schema.storeVariants)
            .where(inArray(schema.storeVariants.productId, productIds)),
        ),
      );
    await db
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, productIds));
    await db
      .delete(schema.courseEnrolments)
      .where(eq(schema.courseEnrolments.courseId, courseId));
    await db.delete(schema.courses).where(eq(schema.courses.id, courseId));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
