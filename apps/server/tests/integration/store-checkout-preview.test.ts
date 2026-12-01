import assert from "node:assert/strict";
import test from "node:test";
import {
  type Cart,
  type CartChange,
  type CheckoutInfo,
  type StoreSettings,
  storeSettingsDefaults,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// The checkout preview (PRD 104, part B) against a database, on a site
// without Stripe's keys: the store's setting (on by default, audited, an
// admin's to change) puts the basket to work and tells checkout to draw its
// preview; only an admin hears which settings Stripe needs; and nothing a
// visitor does there makes an order, holds stock or reaches Stripe, whose
// checkout route keeps answering 503.
test("the checkout preview: the setting, who sees what, and nothing made", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  // No Stripe keys at all: billing and the store's checkout are off.
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const users: string[] = [];
  const productIds: string[] = [];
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
  function cartCookieOf(response: Response) {
    const set = response.headers.get("set-cookie") ?? "";
    const match = set.match(/store_cart=([^;]*)/);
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
    return { cookie, id: result.user.id as string };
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
  /** Everything checkout makes: orders (with their stock holds), and their items. */
  async function made() {
    const [orders] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.storeOrders);
    const [items] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.storeOrderItems);
    return { orders: orders?.n ?? 0, items: items?.n ?? 0 };
  }
  async function stockOf(variantId: string) {
    const [row] = await db
      .select({ stock: schema.storeVariants.stock })
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.id, variantId));
    return row?.stock;
  }

  try {
    // A store as it starts: the preview's setting left to its default.
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
    });
    // Three left of a notebook; a tee that's sold out.
    const notebook = await product(
      "notebook",
      { trackStock: true },
      {
        stock: 3,
      },
    );
    const tee = await product("tee", { trackStock: true }, { stock: 0 });
    const admin = await signup("preview-admin", "admin");
    const viewer = await signup("preview-viewer", "viewer");
    const member = await signup("preview-member");
    const before = await made();

    // --- On by default: checkout is off and draws its preview ------------
    const visitor = await ok<CheckoutInfo>(
      await call("GET", "/api/store/checkout"),
    );
    assert.equal(visitor.enabled, false);
    assert.equal(visitor.publishableKey, null);
    assert.equal(visitor.preview, true, "the preview is on by default");
    assert.equal(visitor.missing, null, "a visitor never hears the settings");
    assert.doesNotMatch(JSON.stringify(visitor), /STRIPE_/);
    // Only an admin hears what Stripe needs: not the read-only viewer (the
    // public demo account is one), not a member.
    for (const [who, cookie] of [
      ["viewer", viewer.cookie],
      ["member", member.cookie],
    ] as const) {
      const info = await ok<CheckoutInfo>(
        await call("GET", "/api/store/checkout", cookie),
      );
      assert.equal(info.missing, null, who);
      assert.equal(info.preview, true, who);
    }
    const forAdmin = await ok<CheckoutInfo>(
      await call("GET", "/api/store/checkout", admin.cookie),
    );
    assert.deepEqual(forAdmin.missing, [
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_PUBLISHABLE_KEY",
    ]);

    // --- The basket works: real prices, quantities and stock --------------
    const added = await call("POST", "/api/store/cart/items", undefined, {
      variantId: notebook,
      quantity: 2,
    });
    const cookie = cartCookieOf(added) ?? undefined;
    assert.ok(cookie, "the cart is kept");
    const first = await ok<CartChange>(added);
    assert.equal(first.cart.checkout, false);
    assert.equal(first.cart.preview, true, "the cart opens the preview");
    assert.equal(first.cart.count, 2);
    assert.equal(first.cart.subtotal, 5000);
    // Past what's left: the cart stops at 3 and says so.
    const more = await ok<CartChange>(
      await call("POST", "/api/store/cart/items", cookie, {
        variantId: notebook,
        quantity: 5,
      }),
    );
    assert.equal(more.cart.lines[0]?.quantity, 3);
    assert.ok(more.notice, "it says why it stopped");
    const fewer = await ok<CartChange>(
      await call(
        "PATCH",
        `/api/store/cart/items/${encodeURIComponent(notebook)}`,
        cookie,
        { quantity: 1 },
      ),
    );
    assert.equal(fewer.cart.subtotal, 2500);
    // Sold out can't go in.
    assert.equal(
      (
        await call("POST", "/api/store/cart/items", cookie, {
          variantId: tee,
          quantity: 1,
        })
      ).status,
      409,
    );
    const read = await ok<Cart>(await call("GET", "/api/store/cart", cookie));
    assert.deepEqual(
      read.lines.map((line) => [line.variantId, line.quantity]),
      [[notebook, 1]],
    );
    assert.equal(read.preview, true);

    // --- Checkout can't start: no session, order, hold or Stripe ---------
    for (const body of [{}, { country: "GB" }]) {
      const start = await call("POST", "/api/store/checkout", cookie, body);
      assert.equal(start.status, 503);
      const message = (await start.json()).error.message as string;
      assert.equal(
        message,
        "This shop isn't taking payments online right now.",
      );
    }
    assert.deepEqual(await made(), before, "no order or order item was made");
    assert.equal(await stockOf(notebook), 3, "no stock was held or taken");

    // --- The setting is an admin's, and audited -------------------------
    const switchedOff: StoreSettings = {
      ...storeSettingsDefaults,
      currency: "GBP",
      checkoutPreview: false,
    };
    assert.equal(
      (await call("PUT", "/api/admin/store/settings", undefined, switchedOff))
        .status,
      401,
    );
    for (const cookieOf of [viewer.cookie, member.cookie])
      assert.equal(
        (await call("PUT", "/api/admin/store/settings", cookieOf, switchedOff))
          .status,
        403,
      );
    const saved = await ok<StoreSettings>(
      await call("PUT", "/api/admin/store/settings", admin.cookie, switchedOff),
    );
    assert.equal(saved.checkoutPreview, false);
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "store.settings_updated"))
      .then((rows) => rows.filter((row) => row.actorId === admin.id));
    assert.equal(audited.length, 1);
    assert.equal(
      (audited[0]?.details as Record<string, unknown> | undefined)
        ?.checkoutPreview,
      false,
      "the audit log records the change",
    );

    // --- Switched off: back to no buying until Stripe is connected -------
    const off = await ok<CheckoutInfo>(
      await call("GET", "/api/store/checkout", admin.cookie),
    );
    assert.equal(off.preview, false);
    assert.ok(off.missing, "an admin still hears what Stripe needs");
    const offCart = await ok<Cart>(
      await call("GET", "/api/store/cart", cookie),
    );
    assert.equal(offCart.preview, false);
    assert.equal(
      (await call("POST", "/api/store/checkout", cookie, {})).status,
      503,
    );
    assert.deepEqual(await made(), before);
  } finally {
    await db.delete(schema.storeCartItems).where(
      inArray(
        schema.storeCartItems.variantId,
        productIds.map((id) => `${id}-v`),
      ),
    );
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
