import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import type {
  AccountOrder,
  AdminOrder,
  AdminOrderInvoice,
  StoreInvoice,
  StoreSettings,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import { invoiceToken } from "../../src/modules/store/invoices.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { recordingEmail } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_store_invoices_test";
const secret = "test-secret-with-at-least-thirty-two-characters";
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

// Invoices for the store's orders (PRD 147, part C3), against a database
// with Stripe faked and its webhook fed signed fixtures: the seller's
// details in the store's settings, a business buyer's company, VAT number
// and address kept from Stripe's tax ID collection, the invoice issued on
// first open with the next number and the seller as it stood then, a VAT
// invoice only with the seller's VAT number and tax charged, links in the
// confirmation email, Account → Orders and Admin → Store → Orders, a
// tampered link and an unpaid order refused, an admin's correction audited
// and shown, and the read-only demo seeing no buyer, no link, and issuing
// nothing.
test("invoices: settings, business buyers, numbering, links, corrections and the demo viewer", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_invoices",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_invoices",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const storeGateway: StoreCheckoutGateway = {
    async createSession() {
      throw new Error("checkout isn't part of this test");
    },
    async expireSession() {
      return "expired";
    },
    async createDiscount(input) {
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund() {
      throw new Error("refunds aren't part of this test");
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
  const emails: TransactionalEmail[] = [];
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      sendEmail: async (message) => {
        emails.push(message);
      },
      emailReady: true,
      db,
      logger: { info() {}, warn() {} },
      downloadSecret: env.BETTER_AUTH_SECRET,
    }),
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(db, auth, env, undefined, billing);

  const users: string[] = [];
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
    const response = await app.request("/api/billing/webhook", {
      method: "POST",
      headers: { "stripe-signature": sign(payload) },
      body: payload,
    });
    return ok<{ received: boolean }>(response);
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
  /** An order placed and left pending, or paid through Stripe's webhook. */
  async function placeOrder(
    key: string,
    buyer: { id: string | null; email: string },
    customer: Record<string, unknown> = {},
    paid: { tax?: number; pay?: boolean; included?: boolean } = {},
  ) {
    const total = 6000 + (paid.included ? 0 : (paid.tax ?? 0));
    const id = `inv-order-${key}-${suffix}`;
    orderIds.push(id);
    await db.insert(schema.storeOrders).values({
      id,
      status: "pending",
      userId: buyer.id,
      currency: "GBP",
      subtotal: 6000,
      total,
      email: buyer.email,
      name: "Ada Lovelace",
      createdAt: new Date(Date.now() - 60_000),
    });
    await db.insert(schema.storeOrderItems).values([
      {
        id: `${id}-0`,
        orderId: id,
        position: 0,
        title: "Workshop pass",
        kind: "digital",
        unitPrice: 2500,
        quantity: 2,
      },
      {
        id: `${id}-1`,
        orderId: id,
        position: 1,
        title: "Poster",
        variantTitle: "A2",
        kind: "digital",
        unitPrice: 1000,
        quantity: 1,
      },
    ]);
    if (paid.pay === false) return id;
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_${key}_${suffix}`, {
        id: `cs_${key}_${suffix}`,
        amount_subtotal: 6000,
        amount_total: total,
        payment_intent: `pi_${key}_${suffix}`,
        metadata: { storeOrderId: id },
        customer_details: {
          email: buyer.email,
          name: "Ada Lovelace",
          phone: null,
          address: {
            line1: "1 High Street",
            line2: null,
            city: "Leeds",
            state: null,
            postal_code: "LS1 1AA",
            country: "GB",
          },
          tax_exempt: "none",
          tax_ids: [],
          ...customer,
        },
        collected_information: null,
        shipping_cost: null,
        total_details: {
          amount_discount: 0,
          amount_shipping: 0,
          amount_tax: paid.tax ?? 0,
        },
      }),
    );
    return id;
  }
  const settingsWith = async (
    cookie: string,
    changes: Partial<StoreSettings>,
  ) => {
    const current = await ok<{ settings: StoreSettings }>(
      await call("GET", "/api/admin/store", cookie),
    );
    return call("PUT", "/api/admin/store/settings", cookie, {
      ...current.settings,
      ...changes,
    });
  };
  const invoiceOf = (orderId: string) =>
    call("GET", `/api/store/invoices/${invoiceToken(secret, orderId)}`);
  const invoiceRows = (orderId: string) =>
    db
      .select()
      .from(schema.storeInvoices)
      .where(eq(schema.storeInvoices.orderId, orderId));

  try {
    const admin = await signup("invoices-admin", "admin");
    const viewer = await signup("invoices-viewer", "viewer");
    const ada = await signup("invoices-ada");

    // The seller's details: an admin's to set, the viewer's to read.
    const seller = {
      invoiceName: "Acme Events Ltd",
      invoiceAddress: "2 Market Street\nManchester\nM1 1AA",
      taxNumber: "GB123456789",
      invoiceNote: "Company number 01234567.",
      collectTaxIds: true,
    };
    assert.equal((await settingsWith(viewer.cookie, seller)).status, 403);
    const saved = await ok<StoreSettings>(
      await settingsWith(admin.cookie, seller),
    );
    assert.deepEqual(
      {
        invoiceName: saved.invoiceName,
        invoiceAddress: saved.invoiceAddress,
        taxNumber: saved.taxNumber,
        invoiceNote: saved.invoiceNote,
        collectTaxIds: saved.collectTaxIds,
      },
      seller,
    );

    // A business buyer, as Stripe's tax ID collection gives them.
    const business = await placeOrder(
      "business",
      ada,
      {
        business_name: "Lovelace Analytics GmbH",
        tax_ids: [{ type: "eu_vat", value: " DE123456789 " }],
        address: {
          line1: "Unter den Linden 1",
          line2: null,
          city: "Berlin",
          state: null,
          postal_code: "10117",
          country: "DE",
        },
      },
      { tax: 1200 },
    );
    const [kept] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, business));
    assert.equal(kept?.status, "paid");
    assert.equal(kept?.buyerCompany, "Lovelace Analytics GmbH");
    assert.deepEqual(kept?.buyerTaxId, {
      type: "eu_vat",
      value: "DE123456789",
    });
    assert.equal(kept?.billingAddress?.city, "Berlin");

    // The confirmation links the invoice; nothing's issued until it's opened.
    for (let tries = 0; tries < 100 && !emails.length; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    const confirmation = emails.find((each) => each.email === ada.email);
    const link = `${env.APP_ORIGIN}/invoices/${invoiceToken(secret, business)}`;
    assert.ok(confirmation?.body?.includes(link), String(confirmation?.body));
    assert.ok(confirmation?.html?.includes(link), "the HTML has the link");
    assert.equal((await invoiceRows(business)).length, 0);

    // The buyer's own order and the admin's link it; the viewer's doesn't.
    const mine = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${business}`, ada.cookie),
    );
    assert.equal(mine.invoiceUrl, link);
    const adminView = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${business}`, admin.cookie),
    );
    assert.equal(adminView.invoiceUrl, link);
    const viewerView = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${business}`, viewer.cookie),
    );
    assert.equal(viewerView.invoiceUrl, null);

    // The viewer reads only what's issued, with the buyer hidden: opening
    // the order's invoice issues nothing.
    const notYet = await ok<AdminOrderInvoice>(
      await call(
        "GET",
        `/api/admin/store/orders/${business}/invoice`,
        viewer.cookie,
      ),
    );
    assert.deepEqual(notYet, { url: null, invoice: null });
    assert.equal((await invoiceRows(business)).length, 0);

    // First open: issued, numbered after every earlier invoice.
    const [{ last } = { last: 0 }] = await db
      .select({
        last: sql<number>`coalesce(max(${schema.storeInvoices.number}), 0)::int`,
      })
      .from(schema.storeInvoices);
    const invoice = await ok<StoreInvoice>(await invoiceOf(business));
    const number = `INV-${String(last + 1).padStart(4, "0")}`;
    assert.equal(invoice.number, number);
    assert.equal(invoice.title, "VAT invoice");
    assert.deepEqual(invoice.seller, {
      name: "Acme Events Ltd",
      address: "2 Market Street\nManchester\nM1 1AA",
      taxNumber: "GB123456789",
    });
    assert.deepEqual(invoice.buyer, {
      name: "Ada Lovelace",
      email: ada.email,
      company: "Lovelace Analytics GmbH",
      taxId: "DE123456789",
      address: "Unter den Linden 1\nBerlin\n10117\nGermany",
    });
    assert.deepEqual(invoice.lines, [
      { title: "Workshop pass", quantity: 2, unitPrice: 2500, amount: 5000 },
      { title: "Poster (A2)", quantity: 1, unitPrice: 1000, amount: 1000 },
    ]);
    assert.deepEqual(
      [invoice.subtotal, invoice.tax, invoice.total, invoice.paidWith],
      [6000, 1200, 7200, "online"],
    );
    assert.equal(invoice.pricesIncludeTax, false);
    assert.equal(invoice.note, "Company number 01234567.");
    assert.equal(invoice.amendedAt, null);
    assert.equal(invoice.orderNumber, kept?.number);

    // It's the buyer's page: never cached or indexed, and its token is
    // checked.
    const again = await invoiceOf(business);
    assert.equal(again.headers.get("cache-control"), "private, no-store");
    assert.equal(again.headers.get("x-robots-tag"), "noindex");
    assert.equal(((await again.json()) as StoreInvoice).number, number);
    const tampered = `${invoiceToken(secret, business).slice(0, -2)}xx`;
    assert.equal(
      (await call("GET", `/api/store/invoices/${tampered}`)).status,
      404,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/store/invoices/${invoiceToken("another-secret-of-thirty-two-chars!!", business)}`,
        )
      ).status,
      404,
    );

    // The seller changing their details doesn't rewrite an issued invoice;
    // the next one takes them, and the next number. Without tax charged
    // it's a plain invoice, and a guest's has no company.
    assert.equal(
      (await settingsWith(admin.cookie, { invoiceName: "Acme Ltd" })).status,
      200,
    );
    assert.equal(
      ((await (await invoiceOf(business)).json()) as StoreInvoice).seller.name,
      "Acme Events Ltd",
    );
    const guest = await placeOrder("guest", {
      id: null,
      email: `guest-${suffix}@example.com`,
    });
    const second = await ok<StoreInvoice>(await invoiceOf(guest));
    assert.equal(second.number, `INV-${String(last + 2).padStart(4, "0")}`);
    assert.equal(second.title, "Invoice");
    assert.equal(second.seller.name, "Acme Ltd");
    assert.equal(second.buyer.company, "");
    assert.equal(
      second.buyer.address,
      "1 High Street\nLeeds\nLS1 1AA\nUnited Kingdom",
    );

    // Added or included tax is the order's, from its own amounts: Stripe
    // charged under the setting at checkout, and the store's setting
    // changing since doesn't change an invoice, either way.
    assert.equal(
      (await settingsWith(admin.cookie, { pricesIncludeTax: true })).status,
      200,
    );
    const added = await ok<StoreInvoice>(await invoiceOf(business));
    assert.deepEqual(
      [added.subtotal, added.tax, added.total, added.pricesIncludeTax],
      [6000, 1200, 7200, false],
    );
    const includedOrder = await placeOrder(
      "included",
      ada,
      {},
      { tax: 1000, included: true },
    );
    const included = await ok<StoreInvoice>(await invoiceOf(includedOrder));
    assert.deepEqual(
      [included.subtotal, included.tax, included.total],
      [6000, 1000, 6000],
    );
    assert.equal(included.pricesIncludeTax, true);
    assert.equal(
      (await settingsWith(admin.cookie, { pricesIncludeTax: false })).status,
      200,
    );
    assert.equal(
      ((await (await invoiceOf(includedOrder)).json()) as StoreInvoice)
        .pricesIncludeTax,
      true,
    );
    assert.equal(
      ((await (await invoiceOf(business)).json()) as StoreInvoice)
        .pricesIncludeTax,
      false,
    );

    // No invoice for one of the demo's sample orders: removing the samples
    // deletes the order and would free its number.
    const sample = `sample_order_invoices_${suffix}`;
    orderIds.push(sample);
    await db.insert(schema.storeOrders).values({
      id: sample,
      status: "paid",
      currency: "GBP",
      subtotal: 6000,
      total: 6000,
      email: `sample-${suffix}@example.com`,
      name: "Sample buyer",
      paidAt: new Date(),
    });
    assert.equal((await invoiceOf(sample)).status, 404);
    assert.deepEqual(await invoiceRows(sample), []);

    // No invoice for an unpaid order or one paid in instalments (Stripe's).
    const pending = await placeOrder("pending", ada, {}, { pay: false });
    assert.equal((await invoiceOf(pending)).status, 404);
    const plan = await placeOrder("plan", ada);
    await db
      .update(schema.storeOrders)
      .set({ instalments: 3 })
      .where(eq(schema.storeOrders.id, plan));
    assert.equal((await invoiceOf(plan)).status, 404);
    assert.equal(
      (
        await ok<AccountOrder>(
          await call("GET", `/api/account/orders/${plan}`, ada.cookie),
        )
      ).invoiceUrl,
      null,
    );

    // An admin corrects the buyer's details: audited, and the invoice says so.
    const correction = {
      company: "Lovelace Analytics AG",
      taxId: "DE987654321",
      address: "Unter den Linden 2\n10117 Berlin\nGermany",
    };
    assert.equal(
      (
        await call(
          "PUT",
          `/api/admin/store/orders/${business}/invoice`,
          viewer.cookie,
          correction,
        )
      ).status,
      403,
    );
    const corrected = await ok<AdminOrderInvoice>(
      await call(
        "PUT",
        `/api/admin/store/orders/${business}/invoice`,
        admin.cookie,
        correction,
      ),
    );
    assert.equal(corrected.url, link);
    assert.equal(corrected.invoice?.number, number);
    assert.deepEqual(
      {
        company: corrected.invoice?.buyer.company,
        taxId: corrected.invoice?.buyer.taxId,
        address: corrected.invoice?.buyer.address,
      },
      correction,
    );
    assert.ok(corrected.invoice?.amendedAt);
    const trail = await db
      .select({ targetId: schema.auditLog.targetId })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "store.invoice_updated"),
        ),
      );
    assert.deepEqual(trail, [{ targetId: business }]);

    // The viewer now reads the issued invoice, with no buyer on it.
    const masked = await ok<AdminOrderInvoice>(
      await call(
        "GET",
        `/api/admin/store/orders/${business}/invoice`,
        viewer.cookie,
      ),
    );
    assert.equal(masked.url, null);
    assert.equal(masked.invoice?.number, number);
    assert.notEqual(masked.invoice?.buyer.email, ada.email);
    assert.notEqual(masked.invoice?.buyer.taxId, correction.taxId);
    assert.notEqual(masked.invoice?.buyer.company, correction.company);
  } finally {
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
