import assert from "node:assert/strict";
import test from "node:test";
import {
  type FormConnect,
  type FormDetail,
  type OverlayChecks,
  type OverlaySummary,
  type Page,
  type PageContent,
  productPath,
  type SitePage,
  type SiteVisitor,
  type StoreSettings,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAudienceProperties } from "../../src/modules/audience/properties.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import {
  createStockAlerts,
  hasOrdered,
} from "../../src/modules/store/promos.js";
import {
  createStore,
  readStoreSettings,
} from "../../src/modules/store/service.js";
import { testIp } from "./client-ip.js";

// PRD 95, part C: the store's overlay starters. Back in stock saves an
// address against a sold-out product's page and emails it once, when the
// product is back; the visitor's "Has ordered" and "Free delivery reaches
// them" come from the server; and an overlay with a Discount code is on the
// site only while its code works, with the code's terms filled in.

// Read when the file loads, so with no test database it takes a stand-in
// address it never connects to, and the tests skip instead of the file
// failing.
const env = readEnvironment({
  DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/unused",
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
});
const skip = !process.env.TEST_DATABASE_URL;

async function waitFor<T>(
  check: () => Promise<T | undefined | null | false> | T | undefined | null,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** A sold-out physical product on sale, with one variant. */
async function soldOutProduct(
  db: ReturnType<typeof createDatabase>["db"],
  slug: string,
) {
  const id = crypto.randomUUID();
  await db.insert(schema.storeProducts).values({
    id,
    slug,
    title: "Linen shirt",
    status: "active",
    kind: "physical",
    price: 4500,
    trackStock: true,
  });
  const variantId = crypto.randomUUID();
  await db
    .insert(schema.storeVariants)
    .values({ id: variantId, productId: id, stock: 0 });
  const restock = (stock: number) =>
    db
      .update(schema.storeVariants)
      .set({ stock })
      .where(eq(schema.storeVariants.id, variantId));
  return { id, restock };
}

test("back in stock: a sold-out product's page takes an address, emails it once it's back, then forgets it", {
  skip,
}, async () => {
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const productIds: string[] = [];
  try {
    const slug = `promo-shirt-${suffix}`;
    const product = await soldOutProduct(db, slug);
    productIds.push(product.id);
    const emails: TransactionalEmail[] = [];
    let failing = false;
    const warned: unknown[] = [];
    const alerts = createStockAlerts(db, {
      products: createStore(db),
      appOrigin: "http://localhost:4300/",
      emailReady: true,
      sendEmail: async (message) => {
        if (failing) throw new Error("The email provider is down");
        emails.push(message);
      },
      logger: { warn: (...args: unknown[]) => warned.push(args) },
    });
    const page = productPath(slug);
    const address = `waiting-${suffix}@example.com`;

    // Only from a product's page, and only while it's sold out.
    assert.equal(
      await alerts.save({ page: "/pricing", email: address }),
      "not-a-product",
    );
    assert.equal(
      await alerts.save({ page: null, email: address }),
      "not-a-product",
    );
    assert.equal(
      await alerts.save({ page: "/products/nothing-here", email: address }),
      "not-a-product",
    );
    assert.equal(await alerts.save({ page, email: address }), "saved");
    // Asking twice, in another case, keeps one.
    assert.equal(
      await alerts.save({
        page: `${page}/`,
        email: ` ${address.toUpperCase()}`,
      }),
      "saved",
    );
    assert.equal(await alerts.waiting(product.id), 1);

    // Still sold out: nobody's told.
    assert.equal(await alerts.sendFor(product.id), 0);
    assert.equal(emails.length, 0);

    // Back, but the email fails: they wait for the next try.
    await product.restock(3);
    failing = true;
    assert.equal(await alerts.sendFor(product.id), 0);
    assert.equal(warned.length, 1);
    assert.equal(await alerts.waiting(product.id), 1);
    failing = false;

    // Back, and sent: one email through the order template, then the
    // address is gone.
    assert.equal(await alerts.sendFor(product.id), 1);
    assert.equal(emails.length, 1);
    const [mail] = emails;
    assert.equal(mail?.kind, "order");
    assert.equal(mail?.email, address);
    assert.equal(mail?.url, `http://localhost:4300${page}`);
    assert.equal(mail?.subject, "Linen shirt is back in stock");
    assert.equal(await alerts.waiting(product.id), 0);
    const left = await db
      .select()
      .from(schema.storeStockAlerts)
      .where(eq(schema.storeStockAlerts.productId, product.id));
    assert.deepEqual(left, []);
    // Sent once only.
    assert.equal(await alerts.sendFor(product.id), 0);
    // In stock, nobody's saved.
    assert.equal(
      await alerts.save({ page, email: `late-${suffix}@example.com` }),
      "in-stock",
    );

    // A send the server never finished is picked up by the sweep, an
    // hour on; one under way isn't.
    await product.restock(0);
    const stuck = `stuck-${suffix}@example.com`;
    const busy = `busy-${suffix}@example.com`;
    await alerts.save({ page, email: stuck });
    await alerts.save({ page, email: busy });
    await db
      .update(schema.storeStockAlerts)
      .set({ sentAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .where(eq(schema.storeStockAlerts.email, stuck));
    await db
      .update(schema.storeStockAlerts)
      .set({ sentAt: new Date() })
      .where(eq(schema.storeStockAlerts.email, busy));
    assert.equal(await alerts.waiting(product.id), 0);
    await product.restock(1);
    assert.equal(await alerts.sweep(), 1);
    assert.equal(emails.at(-1)?.email, stuck);
    const busyRows = await db
      .select({ sentAt: schema.storeStockAlerts.sentAt })
      .from(schema.storeStockAlerts)
      .where(eq(schema.storeStockAlerts.email, busy));
    assert.equal(busyRows.length, 1);
    assert.ok(busyRows[0]?.sentAt);

    // Without the email set up, nothing's claimed.
    const unset = createStockAlerts(db, {
      products: createStore(db),
      appOrigin: env.APP_ORIGIN,
    });
    await db
      .update(schema.storeStockAlerts)
      .set({ sentAt: null })
      .where(eq(schema.storeStockAlerts.email, busy));
    assert.equal(await unset.sendFor(product.id), 0);
    assert.equal(await unset.waiting(product.id), 1);

    // Erasing an address takes its waits with it.
    await createAudienceProperties(db).eraseEmail(busy.toUpperCase());
    assert.equal(await unset.waiting(product.id), 0);
  } finally {
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    await pool.end();
  }
});

test("the store's starters on the site: what the server knows of a visitor, a code's overlay, the stock step and the waiting count", {
  skip,
}, async () => {
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const store = createStore(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pageIds: string[] = [];
  const formIds: string[] = [];
  const productIds: string[] = [];
  const orderIds: string[] = [];
  const code = `FIRST${suffix.toUpperCase()}`;
  let before: StoreSettings | null = null;

  const call = (
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signUp(name: string) {
    const response = await call("POST", "/api/auth/sign-up/email", {
      email: `${name}-${suffix}@example.com`,
      name,
      password: "correct-horse-battery-staple",
    });
    const made = await ok<{ user: { id: string } }>(response);
    users.push(made.user.id);
    return {
      id: made.user.id,
      cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "",
    };
  }

  try {
    before = await readStoreSettings(db);
    await store.saveSettings({
      ...before,
      promotionCodes: true,
      shippingZones: [
        {
          name: "UK",
          countries: ["GB"],
          rates: [{ name: "Standard", amount: 495, freeOver: 5000 }],
        },
      ],
    });
    const currency = (await readStoreSettings(db)).currency;

    const admin = await signUp("promo-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const shopper = await signUp("promo-shopper");

    // What the server tells the page: free delivery where they are (the
    // one zone's amount holds everywhere), and whether they've ordered.
    const visitor = await ok<SiteVisitor>(
      await call("GET", "/api/site/visitor"),
    );
    assert.equal(visitor.ordered, false);
    assert.deepEqual(visitor.freeDelivery, { amount: 5000, currency });
    const signedIn = await ok<SiteVisitor>(
      await call("GET", "/api/site/visitor", undefined, shopper.cookie),
    );
    assert.equal(signedIn.ordered, false);
    const orderId = crypto.randomUUID();
    orderIds.push(orderId);
    await db.insert(schema.storeOrders).values({
      id: orderId,
      status: "paid",
      userId: shopper.id,
      email: `promo-shopper-${suffix}@example.com`,
      currency,
      subtotal: 4500,
      total: 4500,
    });
    const ordered = await ok<SiteVisitor>(
      await call("GET", "/api/site/visitor", undefined, shopper.cookie),
    );
    assert.equal(ordered.ordered, true);
    // A pending order isn't one; a guest order counts once the address is
    // verified.
    await db
      .update(schema.storeOrders)
      .set({ status: "pending" })
      .where(eq(schema.storeOrders.id, orderId));
    const user = {
      id: crypto.randomUUID(),
      email: `PROMO-SHOPPER-${suffix}@example.com`,
      emailVerified: true,
    };
    assert.equal(await hasOrdered(db, { ...user, id: shopper.id }), false);
    await db
      .update(schema.storeOrders)
      .set({ status: "refunded", userId: null })
      .where(eq(schema.storeOrders.id, orderId));
    assert.equal(await hasOrdered(db, user), true);
    assert.equal(
      await hasOrdered(db, { ...user, emailVerified: false }),
      false,
    );
    assert.equal(await hasOrdered(db, null), false);

    // A store with no zone that ships free everywhere: nothing to reach.
    await store.saveSettings({
      ...(await readStoreSettings(db)),
      shippingZones: [
        {
          name: "UK",
          countries: ["GB"],
          rates: [{ name: "Standard", amount: 495, freeOver: 5000 }],
        },
        {
          name: "World",
          countries: ["US"],
          rates: [{ name: "Air", amount: 1500, freeOver: null }],
        },
      ],
    });
    const nowhere = await ok<SiteVisitor>(
      await call("GET", "/api/site/visitor"),
    );
    assert.equal(nowhere.freeDelivery, null);

    // The first-order discount, on a page of its own.
    const host = await ok<Page>(
      await call(
        "POST",
        "/api/admin/pages",
        { title: "Promo host", slug: `promo-host-${suffix}` },
        admin.cookie,
      ),
      201,
    );
    pageIds.push(host.id);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${host.id}/publish`,
        {},
        admin.cookie,
      ),
    );
    const overlay = await ok<OverlaySummary>(
      await call(
        "POST",
        "/api/admin/overlays",
        { starter: "first-order", title: `First order ${suffix}` },
        admin.cookie,
      ),
      201,
    );
    pageIds.push(overlay.id);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${overlay.id}/publish`,
        {},
        admin.cookie,
      ),
    );
    const site = async () => {
      const page = await ok<SitePage>(
        await call(
          "GET",
          `/api/pages?path=${encodeURIComponent(`/promo-host-${suffix}`)}`,
        ),
      );
      return page.overlays?.find((item) => item.id === overlay.id);
    };
    // No code chosen: not on the site.
    assert.equal(await site(), undefined);

    // A code that works, chosen: on the site with its terms and words.
    await db.insert(schema.storeDiscounts).values({
      id: crypto.randomUUID(),
      code,
      percentOff: 15,
      currency,
      minimum: 3000,
      stripeCouponId: `coupon_test_${suffix}`,
    });
    const draft = await ok<Page>(
      await call(
        "GET",
        `/api/admin/pages/${overlay.id}`,
        undefined,
        admin.cookie,
      ),
    );
    const withCode = JSON.parse(
      JSON.stringify(draft.content).replace('"code":""', `"code":"${code}"`),
    ) as PageContent;
    await ok(
      await call(
        "PATCH",
        `/api/admin/pages/${overlay.id}`,
        { content: withCode },
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${overlay.id}/publish`,
        {},
        admin.cookie,
      ),
    );
    const shown = await site();
    assert.ok(shown, "the overlay is on the site");
    const block = Object.values(shown.content).find(
      (node) => node.type.resolvedName === "DiscountCode",
    );
    assert.deepEqual(
      (block?.props as { discount?: unknown } | undefined)?.discount,
      {
        code,
        kind: "percent",
        value: 15,
        currency,
        minimum: 3000,
        expiresAt: null,
      },
    );
    assert.match(JSON.stringify(shown.content), /15% off your first order/);

    // Switched off, used up or with codes off: off the site.
    await db
      .update(schema.storeDiscounts)
      .set({ active: false })
      .where(eq(schema.storeDiscounts.code, code));
    assert.equal(await site(), undefined);
    await db
      .update(schema.storeDiscounts)
      .set({ active: true, maxRedemptions: 1 })
      .where(eq(schema.storeDiscounts.code, code));
    assert.ok(await site());
    await db
      .update(schema.storeOrders)
      .set({ status: "paid", promotionCodes: [code] })
      .where(eq(schema.storeOrders.id, orderId));
    assert.equal(await site(), undefined);
    await db
      .update(schema.storeDiscounts)
      .set({ maxRedemptions: null })
      .where(eq(schema.storeDiscounts.code, code));
    assert.ok(await site());
    await store.saveSettings({
      ...(await readStoreSettings(db)),
      promotionCodes: false,
    });
    assert.equal(await site(), undefined);

    // Back in stock: the starter's form saves the address against the
    // product page it was sent from.
    const stock = await ok<OverlaySummary>(
      await call(
        "POST",
        "/api/admin/overlays",
        { starter: "back-in-stock", title: `Stock ${suffix}` },
        admin.cookie,
      ),
      201,
    );
    pageIds.push(stock.id);
    const checks = await ok<OverlayChecks>(
      await call(
        "GET",
        `/api/admin/overlays/${stock.id}/checks`,
        undefined,
        admin.cookie,
      ),
    );
    const formId = checks.forms[0]?.id ?? "";
    formIds.push(formId);
    const base = `/api/admin/forms/${formId}`;
    const connect = await ok<FormConnect>(
      await call("GET", `${base}/connect`, undefined, admin.cookie),
    );
    assert.deepEqual(
      connect.destinations.map((item) => item.config),
      [{ kind: "stock" }],
    );
    // No order email here: addresses are saved, and Connect says so.
    assert.equal(connect.setup.stock, false);
    await ok(await call("POST", `${base}/publish`, {}, admin.cookie));
    const form = await ok<FormDetail>(
      await call("GET", base, undefined, admin.cookie),
    );
    const slug = `promo-tee-${suffix}`;
    const product = await soldOutProduct(db, slug);
    productIds.push(product.id);
    const submit = (page: string, email: string) =>
      call("POST", `/api/forms/${form.slug}/submissions`, {
        elapsedMs: 6000,
        nickname: "",
        page,
        answers: { email },
      });
    const last = (status: string) =>
      waitFor(async () => {
        const state = await ok<FormConnect>(
          await call("GET", `${base}/connect`, undefined, admin.cookie),
        );
        const step = state.destinations[0];
        return step?.lastStatus === status ? step : null;
      }, `a ${status} stock step`);
    await ok(await submit(productPath(slug), `fan-${suffix}@example.com`));
    await last("sent");
    const waiting = `/api/admin/store/products/${product.id}/stock-alerts`;
    assert.deepEqual(
      await ok(await call("GET", waiting, undefined, admin.cookie)),
      { waiting: 1 },
    );
    // From another page, it's skipped with the reason.
    await ok(await submit("/pricing", `elsewhere-${suffix}@example.com`));
    const skipped = await last("skipped");
    assert.equal(skipped.lastError, "It wasn't sent from a product's page");
    // The count is the admin's: never anyone else's, and never who.
    assert.equal(
      (await call("GET", waiting, undefined, shopper.cookie)).status,
      403,
    );
    assert.equal((await call("GET", waiting)).status, 401);
  } finally {
    if (before) await store.saveSettings(before);
    await db
      .delete(schema.storeDiscounts)
      .where(eq(schema.storeDiscounts.code, code));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    await db
      .delete(schema.storeStockAlerts)
      .where(
        sql`${schema.storeStockAlerts.email} like ${`%-${suffix}@example.com`}`,
      );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
