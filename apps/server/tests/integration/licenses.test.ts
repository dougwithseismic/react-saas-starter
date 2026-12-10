import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  type AdminLicense,
  type AdminLicenseChange,
  type AdminLicenseList,
  type AdminOrderLicenses,
  type BuyerLicenseList,
  type LicenseAnswer,
  type LicenseSetting,
  maskedLicenseKey,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type { BillingGateway } from "../../src/modules/billing/stripe.js";
import { licenseRateLimits } from "../../src/modules/licenses/routes.js";
import {
  createLicenses,
  generateLicenseKey,
} from "../../src/modules/licenses/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { recordingEmail } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_licenses_test";
const secret = "test-secret-with-at-least-thirty-two-characters";
const keyShape = /^[2-9A-HJ-NP-Z]{5}(-[2-9A-HJ-NP-Z]{5}){4}$/;

function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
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

test("license keys are made from the alphabet without look-alikes, five groups of five", () => {
  for (let n = 0; n < 200; n++) assert.match(generateLicenseKey(), keyShape);
  // Every byte maps to a character: the low five bits pick it.
  assert.equal(
    generateLicenseKey((size) => new Uint8Array(size).fill(0)),
    "22222-22222-22222-22222-22222",
  );
  assert.equal(
    generateLicenseKey((size) => new Uint8Array(size).fill(255)),
    "ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ",
  );
});

// License keys (PRD 150, part A) against a database, with Stripe's webhook
// fed signed fixtures: a product's setting (admins only, downloads and
// bundles only), one key per unit issued when the webhook marks an order
// paid (free orders too) and listed in the confirmation, the three public
// calls (open CORS, no buyer details, limits, expiry, unknown keys, rate
// limits), Admin → Store → Licenses (search, filters, disable, re-enable,
// remove an activation, the audit log), the buyer's own keys, a full refund
// revoking them while a partial one leaves them, and the read-only demo
// account seeing other people's keys cut to their last group.
test("license keys: issuing, the public calls, the admin, the buyer, refunds and the demo", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_licenses",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_licenses",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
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
  const emails: TransactionalEmail[] = [];
  const billing = createBilling(db, env, {
    gateway,
    hooks: storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      sendEmail: async (message) => {
        emails.push(message);
      },
      emailReady: true,
      logger: { info() {}, warn() {} },
      licenses: createLicenses(db).orderSide,
    }),
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
  const productIds: string[] = [];
  const orderIds: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  /** A public call as a seller's app makes it: another origin, no cookie. */
  const check = (
    what: "validate" | "activate" | "deactivate",
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    call("POST", `/api/licenses/${what}`, undefined, body, {
      origin: "https://app.example.net",
      ...headers,
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function failure(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    const body = (await response.json()) as {
      error: { code: string; message: string; requestId: string };
    };
    assert.deepEqual(Object.keys(body), ["error"]);
    assert.deepEqual(Object.keys(body.error).sort(), [
      "code",
      "message",
      "requestId",
    ]);
    return body.error;
  }
  async function deliver(payload: string) {
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    assert.equal(response.status, 200, await response.clone().text());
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
    kind: "physical" | "digital" | "bundle",
  ) {
    const id = `lic-${name}-${suffix}`;
    productIds.push(id);
    await db.insert(schema.storeProducts).values({
      id,
      slug: id,
      title: `${name} ${suffix}`,
      kind,
      status: "active",
      price: 2500,
    });
    await db
      .insert(schema.storeVariants)
      .values({ id: `${id}-v`, productId: id, stock: 0 });
    return id;
  }
  /** An order placed and paid (or completed free) through Stripe's webhook. */
  async function placeOrder(
    key: string,
    buyer: { id: string | null; email: string },
    lines: { productId: string; quantity: number; unitPrice?: number }[],
  ) {
    const id = `lic-order-${key}-${suffix}`;
    orderIds.push(id);
    const priced = lines.map((line) => ({
      ...line,
      unitPrice: line.unitPrice ?? 2500,
    }));
    const total = priced.reduce(
      (sum, line) => sum + line.unitPrice * line.quantity,
      0,
    );
    await db.insert(schema.storeOrders).values({
      id,
      status: "pending",
      userId: buyer.id,
      currency: "GBP",
      subtotal: total,
      total,
      email: buyer.email,
      name: "Ada Buyer",
      country: "GB",
    });
    await db.insert(schema.storeOrderItems).values(
      priced.map((line, position) => ({
        id: `${id}-${position}`,
        orderId: id,
        position,
        productId: line.productId,
        variantId: `${line.productId}-v`,
        title: line.productId,
        kind: "digital",
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        tracked: false,
      })),
    );
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_${key}_${suffix}`, {
        id: `cs_${key}_${suffix}`,
        amount_subtotal: total,
        amount_total: total,
        payment_status: total ? "paid" : "no_payment_required",
        payment_intent: total ? `pi_${key}_${suffix}` : null,
        metadata: { storeOrderId: id },
        customer_details: {
          email: buyer.email,
          name: "Ada Buyer",
          phone: null,
          address: null,
        },
        collected_information: null,
        shipping_cost: null,
        total_details: {
          amount_discount: total ? 0 : 2500,
          amount_shipping: 0,
          amount_tax: 0,
        },
      }),
    );
    return id;
  }
  async function keysOf(orderId: string) {
    return db
      .select()
      .from(schema.licenseKeys)
      .where(eq(schema.licenseKeys.orderId, orderId));
  }
  async function until(check: () => boolean, what: string) {
    for (let tries = 0; tries < 150; tries++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`waited too long for ${what}`);
  }

  try {
    const admin = await signup("licenses-admin", "admin");
    const viewer = await signup("licenses-viewer", "viewer");
    const ada = await signup("licenses-ada");
    const bo = await signup("licenses-bo");

    const appId = await product("app", "digital");
    const yearly = await product("yearly", "digital");
    const ebook = await product("ebook", "digital");
    const poster = await product("poster", "physical");
    const bundle = await product("bundle", "bundle");

    // --- The product's setting ------------------------------------------
    const settingPath = (id: string) =>
      `/api/admin/store/products/${id}/license`;
    const off = await ok<LicenseSetting>(
      await call("GET", settingPath(appId), admin.cookie),
    );
    assert.deepEqual(off, {
      productId: appId,
      enabled: false,
      activationLimit: null,
      days: null,
      issued: 0,
    });
    assert.equal(
      (
        await call("PUT", settingPath(appId), viewer.cookie, {
          enabled: true,
          activationLimit: 2,
          days: null,
        })
      ).status,
      403,
    );
    assert.equal(
      (await call("GET", settingPath(appId), ada.cookie)).status,
      403,
    );
    const saved = await ok<LicenseSetting>(
      await call("PUT", settingPath(appId), admin.cookie, {
        enabled: true,
        activationLimit: 2,
        days: null,
      }),
    );
    assert.equal(saved.enabled, true);
    assert.equal(saved.activationLimit, 2);
    await ok(
      await call("PUT", settingPath(yearly), admin.cookie, {
        enabled: true,
        activationLimit: null,
        days: 365,
      }),
    );
    await ok(
      await call("PUT", settingPath(bundle), admin.cookie, {
        enabled: true,
        activationLimit: 1,
        days: null,
      }),
    );
    // A physical product can't issue keys; a number out of range is refused.
    assert.equal(
      (
        await call("PUT", settingPath(poster), admin.cookie, {
          enabled: true,
          activationLimit: null,
          days: null,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("PUT", settingPath(appId), admin.cookie, {
          enabled: true,
          activationLimit: 0,
          days: null,
        })
      ).status,
      400,
    );
    assert.equal(
      (await call("GET", settingPath(`missing-${suffix}`), admin.cookie))
        .status,
      404,
    );
    // The change is in the audit log.
    const [settingEntry] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "store.license_setting_saved"),
          eq(schema.auditLog.targetId, appId),
        ),
      );
    assert.ok(settingEntry);

    // --- Issuing ----------------------------------------------------------
    const paidAt = Date.now();
    const order = await placeOrder("first", { id: ada.id, email: ada.email }, [
      { productId: appId, quantity: 2 },
      { productId: yearly, quantity: 1 },
      { productId: ebook, quantity: 1 },
    ]);
    const issued = await keysOf(order);
    assert.equal(issued.length, 3, "one key per unit of each product");
    for (const row of issued) assert.match(row.key, keyShape);
    assert.equal(new Set(issued.map((row) => row.key)).size, 3);
    const appKeys = issued.filter((row) => row.productId === appId);
    const [yearKey] = issued.filter((row) => row.productId === yearly);
    assert.equal(appKeys.length, 2);
    assert.ok(appKeys.every((row) => row.activationLimit === 2));
    assert.ok(appKeys.every((row) => row.expiresAt === null));
    assert.ok(yearKey?.expiresAt);
    const days = (yearKey.expiresAt.getTime() - paidAt) / 864e5;
    assert.ok(days > 364.9 && days < 365.1, `lasts a year: ${days}`);
    const [first, second] = appKeys;
    assert.ok(first && second);
    // The confirmation lists them, each with its product.
    await until(
      () => emails.some((email) => email.email === ada.email),
      "the confirmation",
    );
    const confirmation = emails.find((email) => email.email === ada.email);
    assert.ok(confirmation);
    for (const row of issued) {
      assert.ok(confirmation.body?.includes(row.key), "the key in the text");
      assert.ok(confirmation.html?.includes(row.key), "the key in the HTML");
    }
    assert.match(confirmation.body ?? "", /Your license keys/);
    assert.match(confirmation.body ?? "", /on 2 devices/);
    // Stripe sending the event again makes none.
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_first_${suffix}`, {
        id: `cs_first_${suffix}`,
        metadata: { storeOrderId: order },
      }),
    );
    assert.equal((await keysOf(order)).length, 3);

    // A free order (a 100% discount) gets its keys too.
    const free = await placeOrder("free", { id: bo.id, email: bo.email }, [
      { productId: appId, quantity: 1, unitPrice: 0 },
    ]);
    const [freeKey] = await keysOf(free);
    assert.ok(freeKey, "a free order's key");

    // --- The public calls -------------------------------------------------
    // Open to any origin, with no cookie, and the preflight says so.
    const preflight = await app.request("/api/licenses/activate", {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example.net",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
    assert.match(
      preflight.headers.get("access-control-allow-methods") ?? "",
      /POST/,
    );
    assert.equal(
      preflight.headers.get("access-control-allow-credentials"),
      null,
    );
    // Typed any way (lower case, no dashes), the key is found.
    const loose = first.key.toLowerCase().replaceAll("-", "");
    const validated = await check("validate", { key: ` ${loose} ` });
    assert.equal(validated.headers.get("access-control-allow-origin"), "*");
    const answer = await ok<LicenseAnswer>(validated);
    assert.deepEqual(answer, {
      valid: true,
      license: {
        status: "active",
        product: { id: appId, name: `app ${suffix}` },
        // A product's key has no plan (PRD 150, part B).
        plan: null,
        expiresAt: null,
        activations: { used: 0, limit: 2 },
      },
      instance: null,
    });
    // Never who bought it.
    const raw = JSON.stringify(answer);
    assert.ok(!raw.includes(ada.email) && !raw.includes("Ada Buyer"));
    // The admin's routes keep their own origin.
    const adminPreflight = await app.request("/api/admin/store/licenses", {
      method: "OPTIONS",
      headers: {
        origin: "https://app.example.net",
        "access-control-request-method": "GET",
      },
    });
    assert.notEqual(
      adminPreflight.headers.get("access-control-allow-origin"),
      "*",
    );

    // An unknown key, or something that can't be one, answers 404 in the
    // same shape as any other failure.
    const unknown = await failure(
      await check("validate", { key: generateLicenseKey() }),
      404,
    );
    assert.equal(unknown.code, "LICENSE_NOT_FOUND");
    assert.equal(
      (await failure(await check("validate", { key: "not-a-key" }), 404)).code,
      "LICENSE_NOT_FOUND",
    );
    assert.equal(
      (await failure(await check("activate", { key: first.key }), 400)).code,
      "INVALID_REQUEST",
    );

    // Activating up to the limit, then a 409 that names it.
    const laptop = await ok<LicenseAnswer>(
      await check("activate", { key: first.key, name: "Ada's laptop" }),
    );
    assert.equal(laptop.valid, true);
    assert.ok(laptop.instance);
    assert.equal(laptop.instance.name, "Ada's laptop");
    assert.equal(laptop.instance.active, true);
    assert.deepEqual(laptop.license.activations, { used: 1, limit: 2 });
    const desktop = await ok<LicenseAnswer>(
      await check("activate", { key: first.key, name: "Ada's desktop" }),
    );
    assert.deepEqual(desktop.license.activations, { used: 2, limit: 2 });
    const full = await failure(
      await check("activate", { key: first.key, name: "A third" }),
      409,
    );
    assert.equal(full.code, "ACTIVATION_LIMIT_REACHED");
    assert.match(full.message, /2 devices/);
    // Its own limit per key: the second key is untouched.
    assert.deepEqual(
      (await ok<LicenseAnswer>(await check("validate", { key: second.key })))
        .license.activations,
      { used: 0, limit: 2 },
    );
    // Validating an instance: whether it's still active on this key.
    const mine = await ok<LicenseAnswer>(
      await check("validate", {
        key: first.key,
        instance: laptop.instance.id,
      }),
    );
    assert.equal(mine.valid, true);
    assert.equal(mine.instance?.active, true);
    const strange = await ok<LicenseAnswer>(
      await check("validate", { key: first.key, instance: "not-mine" }),
    );
    assert.equal(strange.valid, false);
    assert.equal(strange.instance, null);
    // Another key's instance isn't this key's.
    assert.equal(
      (
        await ok<LicenseAnswer>(
          await check("validate", {
            key: second.key,
            instance: laptop.instance.id,
          }),
        )
      ).instance,
      null,
    );
    // Deactivating frees one; deactivating again answers the same.
    const gone = await ok<LicenseAnswer>(
      await check("deactivate", {
        key: first.key,
        instance: desktop.instance?.id,
      }),
    );
    assert.equal(gone.instance?.active, false);
    assert.deepEqual(gone.license.activations, { used: 1, limit: 2 });
    assert.equal(
      (
        await ok<LicenseAnswer>(
          await check("deactivate", {
            key: first.key,
            instance: desktop.instance?.id,
          }),
        )
      ).license.activations.used,
      1,
    );
    const afterGone = await ok<LicenseAnswer>(
      await check("validate", {
        key: first.key,
        instance: desktop.instance?.id,
      }),
    );
    assert.equal(afterGone.valid, false);
    assert.equal(afterGone.instance?.active, false);
    assert.equal(
      (
        await failure(
          await check("deactivate", { key: first.key, instance: "not-mine" }),
          404,
        )
      ).code,
      "INSTANCE_NOT_FOUND",
    );
    // An app's check is noted on the key.
    const [checked] = await db
      .select({ at: schema.licenseKeys.checkedAt })
      .from(schema.licenseKeys)
      .where(eq(schema.licenseKeys.id, first.id));
    assert.ok(checked?.at);

    // Expiry: an expired key answers `expired` and can't be activated.
    const year = await ok<LicenseAnswer>(
      await check("validate", { key: yearKey.key }),
    );
    assert.equal(year.license.status, "active");
    assert.equal(year.license.activations.limit, null);
    assert.equal(
      year.license.expiresAt,
      yearKey.expiresAt.toISOString(),
      "the expiry",
    );
    await db
      .update(schema.licenseKeys)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.licenseKeys.id, yearKey.id));
    const expired = await ok<LicenseAnswer>(
      await check("validate", { key: yearKey.key }),
    );
    assert.equal(expired.valid, false);
    assert.equal(expired.license.status, "expired");
    const lapsed = await failure(
      await check("activate", { key: yearKey.key, name: "Too late" }),
      403,
    );
    assert.equal(lapsed.code, "LICENSE_EXPIRED");

    // --- Admin → Store → Licenses ----------------------------------------
    const list = await ok<AdminLicenseList>(
      await call("GET", `/api/admin/store/licenses?q=${suffix}`, admin.cookie),
    );
    assert.equal(list.counts.all, 4);
    assert.equal(list.counts.active, 3);
    assert.equal(list.counts.expired, 1);
    const row = list.items.find((item) => item.id === first.id);
    assert.ok(row);
    assert.equal(row.key, first.key);
    assert.deepEqual(row.activations, { used: 1, limit: 2 });
    assert.equal(row.buyer.email, ada.email);
    assert.equal(row.order?.id, order);
    // Search by the key (part of it, any case), the product or the buyer.
    const byKey = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?q=${encodeURIComponent(first.key.slice(6, 17).toLowerCase())}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      byKey.items.map((item) => item.id),
      [first.id],
    );
    const byBuyer = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?q=${encodeURIComponent(bo.email)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      byBuyer.items.map((item) => item.id),
      [freeKey.id],
    );
    const byProduct = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?q=${encodeURIComponent(`yearly ${suffix}`)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      byProduct.items.map((item) => item.id),
      [yearKey.id],
    );
    const onlyExpired = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?q=${suffix}&status=expired`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      onlyExpired.items.map((item) => item.id),
      [yearKey.id],
    );
    assert.equal(onlyExpired.total, 1);
    // A buyer, or someone signed out, can't list keys.
    assert.equal(
      (await call("GET", "/api/admin/store/licenses", ada.cookie)).status,
      403,
    );
    assert.equal((await call("GET", "/api/admin/store/licenses")).status, 401);
    // One key, with its activations.
    const one = await ok<AdminLicense>(
      await call("GET", `/api/admin/store/licenses/${first.id}`, admin.cookie),
    );
    assert.equal(one.instances.length, 2);
    assert.equal(one.instances[0]?.name, "Ada's laptop");
    assert.equal(one.instances[0]?.deactivatedAt, null);
    assert.ok(one.instances[1]?.deactivatedAt);
    // The order's page lists its keys.
    const forOrder = await ok<AdminOrderLicenses>(
      await call(
        "GET",
        `/api/admin/store/orders/${order}/licenses`,
        admin.cookie,
      ),
    );
    assert.equal(forOrder.licenses.length, 3);

    // Disabled: the public calls say so, and it can't be activated.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/store/licenses/${second.id}/disable`,
          viewer.cookie,
        )
      ).status,
      403,
    );
    const disabled = await ok<AdminLicenseChange>(
      await call(
        "POST",
        `/api/admin/store/licenses/${second.id}/disable`,
        admin.cookie,
      ),
    );
    assert.equal(disabled.license.status, "disabled");
    assert.equal(
      (await ok<LicenseAnswer>(await check("validate", { key: second.key })))
        .license.status,
      "disabled",
    );
    assert.equal(
      (
        await failure(
          await check("activate", { key: second.key, name: "Blocked" }),
          403,
        )
      ).code,
      "LICENSE_DISABLED",
    );
    const enabled = await ok<AdminLicenseChange>(
      await call(
        "POST",
        `/api/admin/store/licenses/${second.id}/enable`,
        admin.cookie,
      ),
    );
    assert.equal(enabled.license.status, "active");
    assert.equal(
      (await ok<LicenseAnswer>(await check("validate", { key: second.key })))
        .valid,
      true,
    );
    // Removing an activation frees it; the app's next check sees it gone.
    const removed = await ok<AdminLicenseChange>(
      await call(
        "DELETE",
        `/api/admin/store/licenses/${first.id}/activations/${laptop.instance.id}`,
        admin.cookie,
      ),
    );
    assert.equal(removed.license.activations.used, 0);
    assert.equal(
      removed.license.instances.find(
        (instance) => instance.id === laptop.instance?.id,
      )?.removedBy?.id,
      admin.id,
    );
    assert.equal(
      (
        await ok<LicenseAnswer>(
          await check("validate", {
            key: first.key,
            instance: laptop.instance.id,
          }),
        )
      ).valid,
      false,
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/store/licenses/${first.id}/activations/${laptop.instance.id}`,
          admin.cookie,
        )
      ).status,
      404,
    );
    // Each change is in the audit log, the key named by its last group.
    const entries = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          like(schema.auditLog.action, "license.%"),
          inArray(schema.auditLog.targetId, [first.id, second.id]),
        ),
      );
    assert.deepEqual(entries.map((entry) => entry.action).sort(), [
      "license.activation_removed",
      "license.disabled",
      "license.enabled",
    ]);
    for (const entry of entries) {
      assert.match(entry.targetLabel ?? "", /^…-[2-9A-HJ-NP-Z]{5}$/);
      assert.ok(!entry.targetLabel?.includes(first.key));
    }

    // --- The buyer ----------------------------------------------------------
    const mineList = await ok<BuyerLicenseList>(
      await call("GET", `/api/account/orders/${order}/licenses`, ada.cookie),
    );
    assert.deepEqual(
      mineList.licenses.map((item) => item.key).sort(),
      issued.map((item) => item.key).sort(),
    );
    assert.equal(
      mineList.licenses.find((item) => item.key === yearKey.key)?.status,
      "expired",
    );
    assert.equal(
      (await call("GET", `/api/account/orders/${order}/licenses`, bo.cookie))
        .status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/account/orders/${order}/licenses`)).status,
      401,
    );
    const bySession = await ok<BuyerLicenseList>(
      await call(
        "GET",
        `/api/store/orders/session/cs_first_${suffix}/licenses`,
      ),
    );
    assert.equal(bySession.licenses.length, 3);
    assert.equal(
      (
        await call(
          "GET",
          `/api/store/orders/session/cs_none_${suffix}/licenses`,
        )
      ).status,
      404,
    );

    // --- The read-only demo account ------------------------------------------
    // The demo's own key reads whole; everyone else's to its last group.
    const sampleOrder = `sample_order_lic_${suffix}`;
    const sampleKey = generateLicenseKey();
    orderIds.push(sampleOrder);
    await db.insert(schema.storeOrders).values({
      id: sampleOrder,
      status: "paid",
      currency: "GBP",
      subtotal: 2500,
      total: 2500,
      email: `sample-buyer-${suffix}@example.com`,
      name: "Kwame Sample",
      paidAt: new Date(),
    });
    await db.insert(schema.licenseKeys).values({
      id: `sample_license_${suffix}`,
      key: sampleKey,
      productId: appId,
      productTitle: "app",
      orderId: sampleOrder,
    });
    const seen = await ok<AdminLicenseList>(
      await call("GET", "/api/admin/store/licenses", viewer.cookie),
    );
    const masked = seen.items.find((item) => item.id === first.id);
    assert.ok(masked, "the viewer sees the row");
    assert.equal(masked.key, maskedLicenseKey(first.key));
    assert.match(masked.key, /^•••••-…-[2-9A-HJ-NP-Z]{5}$/);
    assert.notEqual(masked.buyer.email, ada.email);
    assert.notEqual(masked.buyer.name, "Ada Buyer");
    const sample = seen.items.find(
      (item) => item.id === `sample_license_${suffix}`,
    );
    assert.equal(sample?.key, sampleKey);
    assert.equal(sample?.buyer.name, "Kwame Sample");
    const seenRaw = JSON.stringify(seen);
    for (const row of issued) assert.ok(!seenRaw.includes(row.key));
    // A viewer's search matches only the demo's keys.
    const searched = await ok<AdminLicenseList>(
      await call(
        "GET",
        `/api/admin/store/licenses?q=${encodeURIComponent(first.key)}`,
        viewer.cookie,
      ),
    );
    assert.equal(searched.items.length, 0);
    const oneSeen = await ok<AdminLicense>(
      await call("GET", `/api/admin/store/licenses/${first.id}`, viewer.cookie),
    );
    assert.equal(oneSeen.key, maskedLicenseKey(first.key));
    assert.ok(
      oneSeen.instances.every((instance) => instance.name !== "Ada's laptop"),
    );
    const orderSeen = await ok<AdminOrderLicenses>(
      await call(
        "GET",
        `/api/admin/store/orders/${order}/licenses`,
        viewer.cookie,
      ),
    );
    assert.ok(
      orderSeen.licenses.every((item) => item.key.startsWith("•••••-…-")),
    );

    // --- Refunds ------------------------------------------------------------
    // A partial refund leaves the keys; a full one revokes them all.
    await deliver(
      stripeEvent("charge.refunded.store", `evt_first-part_${suffix}`, {
        payment_intent: `pi_first_${suffix}`,
        amount_refunded: 1000,
        refunded: false,
      }),
    );
    assert.ok((await keysOf(order)).every((row) => row.revokedAt === null));
    assert.equal(
      (await ok<LicenseAnswer>(await check("validate", { key: second.key })))
        .license.status,
      "active",
    );
    // A closed order closes its keys, the way it closes the download: a
    // stopped payment plan reads as disabled until the order opens again.
    const setSuspended = (at: Date | null) =>
      db
        .update(schema.storeOrders)
        .set({ suspendedAt: at })
        .where(eq(schema.storeOrders.id, order));
    await setSuspended(new Date());
    const stopped = await ok<LicenseAnswer>(
      await check("validate", { key: second.key }),
    );
    assert.equal(stopped.valid, false);
    assert.equal(stopped.license.status, "disabled");
    assert.equal(
      (
        await failure(
          await check("activate", { key: second.key, name: "Stopped" }),
          403,
        )
      ).code,
      "LICENSE_DISABLED",
    );
    const disabledList = await ok<AdminLicenseList>(
      await call(
        "GET",
        "/api/admin/store/licenses?status=disabled",
        admin.cookie,
      ),
    );
    assert.ok(disabledList.items.some((item) => item.id === second.id));
    await setSuspended(null);
    assert.equal(
      (await ok<LicenseAnswer>(await check("validate", { key: second.key })))
        .license.status,
      "active",
    );
    await deliver(
      stripeEvent("charge.refunded.store", `evt_first-full_${suffix}`, {
        payment_intent: `pi_first_${suffix}`,
        amount_refunded: 7500,
        refunded: true,
      }),
    );
    const [refundedOrder] = await db
      .select({ status: schema.storeOrders.status })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, order));
    assert.equal(refundedOrder?.status, "refunded");
    assert.ok((await keysOf(order)).every((row) => row.revokedAt !== null));
    const revoked = await ok<LicenseAnswer>(
      await check("validate", { key: second.key }),
    );
    assert.equal(revoked.valid, false);
    assert.equal(revoked.license.status, "refunded");
    assert.equal(
      (
        await failure(
          await check("activate", { key: second.key, name: "Refunded" }),
          403,
        )
      ).code,
      "LICENSE_REFUNDED",
    );
    // An admin can't turn a refunded key back on.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/store/licenses/${second.id}/enable`,
          admin.cookie,
        )
      ).status,
      409,
    );
    // Another order's key is untouched.
    assert.equal(
      (await ok<LicenseAnswer>(await check("validate", { key: freeKey.key })))
        .license.status,
      "active",
    );

    // --- Rate limits ----------------------------------------------------------
    // Per key: the free key, checked from many addresses, once it's past
    // its allowance (it was checked once above).
    for (let n = 1; n < licenseRateLimits.perKey.limit; n++)
      assert.equal(
        (await check("validate", { key: freeKey.key })).status,
        200,
        `check ${n + 1}`,
      );
    const keyLimited = await check("validate", { key: freeKey.key });
    assert.equal(
      (await failure(keyLimited, 429)).code,
      "RATE_LIMITED",
      "past the key's allowance",
    );
    assert.ok(Number(keyLimited.headers.get("retry-after")) >= 1);
    // Per address: guesses from one address, whatever the key.
    const address = { [CLIENT_IP_HEADER]: testIp() };
    for (let n = 0; n < licenseRateLimits.perAddress.limit; n++)
      assert.equal(
        (await check("validate", { key: `guess-${n}` }, address)).status,
        404,
      );
    const addressLimited = await check(
      "validate",
      { key: generateLicenseKey() },
      address,
    );
    assert.equal((await failure(addressLimited, 429)).code, "RATE_LIMITED");
    assert.equal(
      addressLimited.headers.get("access-control-allow-origin"),
      "*",
      "the refusal is readable from the app",
    );
  } finally {
    await db
      .delete(schema.storePaymentRefunds)
      .where(like(schema.storePaymentRefunds.paymentIntentId, `%_${suffix}`));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    if (productIds.length)
      await db
        .delete(schema.storeProducts)
        .where(inArray(schema.storeProducts.id, productIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
