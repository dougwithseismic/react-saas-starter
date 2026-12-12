import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
  type AccountOrder,
  type AccountOrderList,
  type AdminOrder,
  type AdminOrderList,
  type MediaAsset,
  type OrderChange,
  orderActionRules,
  type StoreFunnel,
} from "@repo/contracts";
import {
  and,
  count,
  createDatabase,
  eq,
  inArray,
  like,
  schema,
  sql,
} from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { TransactionalEmail } from "../../src/modules/auth/email.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import {
  applySampleOrders,
  planSampleOrders,
  removeSampleOrders,
} from "../../src/modules/demo/sample-orders.js";
import { defineApp } from "../../src/modules/hooks/index.js";
import { createAppEvents } from "../../src/modules/hooks/service.js";
import { sitePatchActor } from "../../src/modules/pages/template-patch.js";
import { downloadToken } from "../../src/modules/store/downloads.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { createStoreSamples } from "../../src/modules/store/samples.js";
import { recordingEmail, stubResend, testEmailEnv } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const webhookSecret = "whsec_starter_store_orders_test";
const secret = "test-secret-with-at-least-thirty-two-characters";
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

type Line = {
  productId: string;
  variantId: string;
  title: string;
  kind: "physical" | "digital";
  unitPrice: number;
  quantity: number;
  tracked: boolean;
  holds?: boolean;
};

// Running the store's orders (PRD 93, part C) against a database, with
// Stripe faked and its webhook fed signed fixtures: Admin → Store → Orders
// (admins write, viewers read, the signed out are refused), fulfilling with
// tracking and the shipped email, cancelling with a refund and restock,
// refunds asked of Stripe and marked only when its webhook confirms them
// (pending until then, and the same refund asked twice recorded once), a
// cancel that claims the order before Stripe is asked (so a fulfil can't
// slip in, and a refusal leaves it as it was), restocking only what paying
// took, notes and the audit trail, the order.fulfilled and order.cancelled
// events, download links (valid, tampered, expired, closed by a refund, and
// a guest's sent again), Account → Orders showing each buyer only their
// own, and the store funnel.
test("the store's orders: admin actions, emails, events, downloads, Account → Orders and the funnel", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "store-orders-"));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: dir,
    STRIPE_SECRET_KEY: "sk_test_starter_orders",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_orders",
    ...testEmailEnv,
  });
  // The admin's emails go through the app's own sender: Resend's API is
  // stubbed, and each email it's asked to send is caught here.
  const resend = stubResend();
  const sent = resend.sent;

  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  // Stripe, faked: the refunds asked for, whether it answers, and what
  // happens while it's asked. The same key returns the same refund, as
  // Stripe's idempotency does.
  const refunds: Parameters<StoreCheckoutGateway["refund"]>[0][] = [];
  const byKey = new Map<
    string,
    { id: string; status: string; amount: number }
  >();
  let refundFailure: Error | null = null;
  let whileRefunding: (() => Promise<void>) | null = null;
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
    async refund(input) {
      if (refundFailure) throw refundFailure;
      await whileRefunding?.();
      const known = byKey.get(input.idempotencyKey);
      if (known) return known;
      refunds.push(input);
      const made = {
        id: `re_${suffix}_${refunds.length}`,
        status: "pending",
        amount: input.amount,
      };
      byKey.set(input.idempotencyKey, made);
      return made;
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
  // The order writer's emails: confirmations (with download links) and refunds.
  const writerEmails: TransactionalEmail[] = [];
  const raised: { event: string; payload: Record<string, unknown> }[] = [];
  const appEvents = createAppEvents(db, {
    app: defineApp({
      hooks: {
        "order.fulfilled": [
          async function recordFulfilled(payload) {
            raised.push({ event: "order.fulfilled", payload });
          },
        ],
        "order.cancelled": [
          async function recordCancelled(payload) {
            raised.push({ event: "order.cancelled", payload });
          },
        ],
      },
    }),
  });
  const eventsFor = async (orderId: string) => {
    await appEvents.settled();
    return raised.filter(
      (each) => (each.payload.order as { id: string }).id === orderId,
    );
  };
  const billing = createBilling(db, env, {
    gateway,
    storeGateway,
    hooks: storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      sendEmail: async (message) => {
        writerEmails.push(message);
        if (message.email.startsWith("bounce-"))
          throw new Error("The provider refused it");
      },
      emailReady: true,
      db,
      logger: { info() {}, warn() {} },
      downloadSecret: env.BETTER_AUTH_SECRET,
      onPaid: appEvents.orderPaid,
      onRefunded: appEvents.orderRefunded,
      onFulfilled: appEvents.orderFulfilled,
    }),
  });
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    billing,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    appEvents,
  );

  const users: string[] = [];
  const productIds: string[] = [];
  const orderIds: string[] = [];
  const assets: string[] = [];
  const visitors = [1, 2, 3].map((n) => `visitor-${n}-${suffix}`);
  const [settingsBefore] = await db.select().from(schema.storeSettings);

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
        ...(body instanceof Uint8Array
          ? {}
          : { "content-type": "application/json" }),
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : {
            body:
              body instanceof Uint8Array
                ? (body as Uint8Array<ArrayBuffer>)
                : JSON.stringify(body),
          }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const messageOf = async (response: Response) =>
    ((await response.json()) as { error: { message: string } }).error.message;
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
  async function product(
    name: string,
    changes: Partial<typeof schema.storeProducts.$inferInsert>,
    stock = 0,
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
    await db
      .insert(schema.storeVariants)
      .values({ id: `${id}-v`, productId: id, stock });
    return { productId: id, variantId: `${id}-v` };
  }
  /** An order placed by a buyer (or a guest), then paid through Stripe's webhook. */
  async function placeOrder(
    key: string,
    buyer: { id: string | null; email: string },
    name: string,
    lines: Line[],
  ) {
    const id = `order-${key}-${suffix}`;
    orderIds.push(id);
    const physical = lines.some((line) => line.kind === "physical");
    const subtotal = lines.reduce(
      (sum, line) => sum + line.unitPrice * line.quantity,
      0,
    );
    const shipping = physical ? 450 : 0;
    await db.insert(schema.storeOrders).values({
      id,
      status: "pending",
      userId: buyer.id,
      currency: "GBP",
      subtotal,
      shipping,
      total: subtotal + shipping,
      email: buyer.email,
      name,
      country: "GB",
      // Checkout opened a minute before Stripe says it was paid.
      createdAt: new Date(Date.now() - 60_000),
    });
    await db.insert(schema.storeOrderItems).values(
      lines.map((line, position) => ({
        id: `${id}-${position}`,
        orderId: id,
        position,
        ...line,
      })),
    );
    await deliver(
      stripeEvent("checkout.session.completed.store", `evt_${key}_${suffix}`, {
        id: `cs_${key}_${suffix}`,
        amount_subtotal: subtotal,
        amount_total: subtotal + shipping,
        payment_intent: `pi_${key}_${suffix}`,
        metadata: { storeOrderId: id },
        customer_details: {
          email: buyer.email,
          name,
          phone: null,
          address: {
            line1: "1 High Street",
            line2: null,
            city: "Leeds",
            state: null,
            postal_code: "LS1 1AA",
            country: "GB",
          },
        },
        ...(physical
          ? {}
          : {
              collected_information: null,
              shipping_cost: null,
              total_details: {
                amount_discount: 0,
                amount_shipping: 0,
                amount_tax: 0,
              },
            }),
      }),
    );
    return id;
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
  /** What the order's timeline says its emails were, once they've gone. */
  async function emailNotes(orderId: string) {
    const rows = await db
      .select({ message: schema.storeOrderEvents.message })
      .from(schema.storeOrderEvents)
      .where(
        and(
          eq(schema.storeOrderEvents.orderId, orderId),
          eq(schema.storeOrderEvents.kind, "email"),
        ),
      );
    return rows.map((row) => row.message);
  }
  /** Waits for what happens after a webhook's commit (its emails). */
  async function until(check: () => Promise<boolean>, what: string) {
    for (let tries = 0; tries < 150; tries++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail(`waited too long for ${what}`);
  }
  async function itemsOf(orderId: string) {
    return db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, orderId))
      .orderBy(schema.storeOrderItems.position);
  }
  const refunded = (key: string, amount: number, full: boolean) =>
    stripeEvent("charge.refunded.store", `evt_${key}_${suffix}`, {
      payment_intent: `pi_${key.split("-")[0]}_${suffix}`,
      amount_refunded: amount,
      refunded: full,
    });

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
    });
    const admin = await signup("orders-admin", "admin");
    const viewer = await signup("orders-viewer", "viewer");
    const ada = await signup("orders-ada");
    const bo = await signup("orders-bo");

    // The ebook's file, in the media library.
    const pdfBytes = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF",
    );
    const pdf = await ok<MediaAsset>(
      await call(
        "POST",
        `/api/admin/media?filename=${encodeURIComponent("Field guide.pdf")}`,
        admin.cookie,
        pdfBytes,
        {
          "content-type": "application/octet-stream",
          "content-length": String(pdfBytes.length),
        },
      ),
      201,
    );
    assets.push(pdf.id);
    const tee = await product("tee", { trackStock: true }, 5);
    const ebook = await product("ebook", {
      kind: "digital",
      price: 900,
      download: pdf.src,
    });
    const teeLine = (quantity: number): Line => ({
      ...tee,
      title: "tee",
      kind: "physical",
      unitPrice: 2500,
      quantity,
      tracked: true,
    });

    // Ada: two tees, then the ebook. Bo: one tee.
    const shirts = await placeOrder("shirts", ada, "Ada Lovelace", [
      teeLine(2),
    ]);
    const guide = await placeOrder("guide", ada, "Ada Lovelace", [
      {
        ...ebook,
        title: "ebook",
        kind: "digital",
        unitPrice: 900,
        quantity: 1,
        tracked: false,
      },
    ]);
    const single = await placeOrder("single", bo, "Bo Diddley", [teeLine(1)]);
    assert.equal(await stockOf(tee.variantId), 2, "paying took three tees");
    for (const id of [shirts, guide, single])
      await until(
        async () => (await emailNotes(id)).length === 1,
        "the confirmation, on the timeline",
      );
    assert.deepEqual(
      (await itemsOf(shirts)).map((item) => item.stockTaken),
      [2],
      "each line records the stock paying took",
    );

    // --- Downloads only: paying fulfils it and sends the links ---------------
    const guideRow = await orderRow(guide);
    assert.ok(guideRow.fulfilledAt, "an order of downloads is fulfilled paid");
    const confirmation = writerEmails.find(
      (each) => each.email === ada.email && each.body?.includes("downloads"),
    );
    assert.ok(confirmation, "the confirmation carries the download link");
    const link = confirmation.body?.match(
      /http:\/\/localhost:4300(\/api\/store\/downloads\/[^\s]+)/,
    )?.[1];
    assert.ok(link, confirmation.body ?? "no body");
    // The timeline says the links went only because the email did.
    assert.deepEqual(await emailNotes(guide), [
      `Emailed the confirmation, with the download link, to ${ada.email}`,
    ]);
    assert.deepEqual(await emailNotes(shirts), [
      `Emailed the confirmation to ${ada.email}`,
    ]);
    const [byPayment] = await eventsFor(guide);
    assert.equal(byPayment?.event, "order.fulfilled");
    assert.equal(
      (byPayment?.payload.fulfilment as { by: string | null } | undefined)?.by,
      null,
      "payment fulfilled it, not a person",
    );

    // --- Who may see and change orders --------------------------------------
    const list = (cookie?: string, query = `q=${suffix}`) =>
      call("GET", `/api/admin/store/orders?${query}`, cookie);
    assert.equal((await list()).status, 401);
    assert.equal((await list(ada.cookie)).status, 403);
    // Viewers read the orders, and their search finds only the demo's
    // own (PRD 114).
    const viewed = await ok<AdminOrderList>(await list(viewer.cookie, ""));
    const ours = viewed.items.filter((order) => order.id.endsWith(suffix));
    assert.equal(ours.length, 3, "viewers read the orders");
    const searched = await ok<AdminOrderList>(await list(viewer.cookie));
    assert.equal(
      searched.total,
      0,
      "a viewer's search matches sample orders only",
    );
    for (const [path, body] of [
      ["fulfil", { trackingNumber: "RM1" }],
      ["cancel", {}],
      ["refund", { amount: 100 }],
      ["notes", { note: "Hello" }],
    ] as const) {
      const at = `/api/admin/store/orders/${single}/${path}`;
      assert.equal((await call("POST", at, undefined, body)).status, 401);
      assert.equal((await call("POST", at, viewer.cookie, body)).status, 403);
      assert.equal((await call("POST", at, ada.cookie, body)).status, 403);
    }
    assert.equal(
      (await call("GET", `/api/admin/store/orders/${single}`)).status,
      401,
    );

    // --- The list: search and filters ----------------------------------------
    const all = await ok<AdminOrderList>(await list(admin.cookie));
    assert.deepEqual(
      all.items.map((row) => row.id).sort(),
      [guide, shirts, single].sort(),
    );
    assert.deepEqual(all.counts, {
      all: 3,
      paid: 2,
      fulfilled: 1,
      refunded: 0,
      cancelled: 0,
    });
    assert.equal(all.items.find((row) => row.id === shirts)?.items, 2);
    const toFulfil = await ok<AdminOrderList>(
      await list(admin.cookie, `q=${suffix}&status=paid`),
    );
    assert.deepEqual(
      toFulfil.items.map((row) => row.id).sort(),
      [shirts, single].sort(),
    );
    const shirtsNumber = (await orderRow(shirts)).number;
    const byNumber = await ok<AdminOrderList>(
      await list(admin.cookie, `q=${encodeURIComponent(`#${shirtsNumber}`)}`),
    );
    assert.deepEqual(
      byNumber.items.map((row) => row.id),
      [shirts],
    );
    const byEmail = await ok<AdminOrderList>(
      await list(admin.cookie, `q=${encodeURIComponent(bo.email)}`),
    );
    assert.deepEqual(
      byEmail.items.map((row) => row.id),
      [single],
    );
    assert.equal(
      (await list(admin.cookie, `q=${suffix}&status=shipped`)).status,
      400,
    );

    // --- An order's page -----------------------------------------------------
    const page = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${shirts}`, viewer.cookie),
    );
    assert.equal(page.stage, "unfulfilled");
    assert.deepEqual(page.actions, {
      fulfil: true,
      cancel: true,
      refund: true,
      resendDownloads: false,
    });
    assert.equal(page.customer.orders, 2, "Ada's paid orders");
    // A viewer reads where it goes hidden; an admin reads it (PRD 114).
    assert.equal(page.shippingAddress?.city, hiddenInDemo);
    const shirtsForAdmin = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${shirts}`, admin.cookie),
    );
    assert.equal(shirtsForAdmin.shippingAddress?.city, "Leeds");
    assert.equal(
      page.payment.stripeUrl,
      `https://dashboard.stripe.com/test/payments/pi_shirts_${suffix}`,
    );
    assert.deepEqual(
      page.timeline.map((each) => each.kind),
      ["placed", "paid", "email"],
    );
    assert.equal(page.refundable, 5450);
    assert.equal(page.refundPending, 0);
    const guidePage = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${guide}`, admin.cookie),
    );
    assert.equal(guidePage.items[0]?.download, true);
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/store/orders/nope-${suffix}`,
          admin.cookie,
        )
      ).status,
      404,
    );

    // --- Fulfil, with tracking and the shipped email --------------------------
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/store/orders/${shirts}/fulfil`,
          admin.cookie,
          { trackingNumber: "RM1", trackingUrl: "javascript:alert(1)" },
        )
      ).status,
      400,
      "a tracking link is a web address",
    );
    const trackingUrl = `https://track.example/RM482913506GB`;
    // With Node's clock a minute ahead of the database's, the fulfil still
    // sorts before the email it sends: both are stamped by the database.
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 60_000 });
    let fulfilled: OrderChange;
    try {
      fulfilled = await ok<OrderChange>(
        await call(
          "POST",
          `/api/admin/store/orders/${shirts}/fulfil`,
          admin.cookie,
          { trackingNumber: "RM482913506GB", trackingUrl },
        ),
      );
    } finally {
      mock.timers.reset();
    }
    assert.equal(fulfilled.order.stage, "fulfilled");
    assert.equal(fulfilled.order.trackingNumber, "RM482913506GB");
    assert.equal(
      fulfilled.message,
      `Order #${shirtsNumber} is fulfilled. We emailed ${ada.email} that it's on its way.`,
    );
    assert.equal(sent.length, 1);
    const shipped = sent[0];
    assert.deepEqual(shipped?.to, [ada.email]);
    assert.equal(shipped?.subject, `Order #${shirtsNumber} is on its way`);
    assert.match(shipped?.text ?? "", /Tracking number: RM482913506GB/);
    assert.ok(shipped?.text.includes(trackingUrl), "the tracking link");
    assert.deepEqual(
      fulfilled.order.timeline.map((each) => [each.kind, each.actor?.id]),
      [
        ["placed", undefined],
        ["paid", undefined],
        ["email", undefined],
        ["fulfilled", admin.id],
        ["email", undefined],
      ],
    );
    const fulfilEvents = (await eventsFor(shirts)).filter(
      (each) => each.event === "order.fulfilled",
    );
    assert.equal(fulfilEvents.length, 1);
    assert.deepEqual(
      {
        ...(fulfilEvents[0]?.payload.fulfilment as Record<string, unknown>),
        fulfilledAt: "at",
      },
      {
        trackingNumber: "RM482913506GB",
        trackingUrl,
        fulfilledAt: "at",
        by: admin.id,
      },
    );
    // Once only: a second click is refused, and nothing more is raised.
    const again = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/fulfil`,
      admin.cookie,
      {},
    );
    assert.equal(again.status, 409);
    assert.equal(await messageOf(again), orderActionRules.fulfil);
    assert.equal(
      (await eventsFor(shirts)).filter(
        (each) => each.event === "order.fulfilled",
      ).length,
      1,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/store/orders/${shirts}/cancel`,
          admin.cookie,
          {},
        )
      ).status,
      409,
      "a fulfilled order can't be cancelled",
    );
    assert.equal(refunds.length, 0, "and Stripe wasn't asked");

    // --- Refund part: asked of Stripe, marked when its webhook says ------------
    const tooMuch = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/refund`,
      admin.cookie,
      { amount: 5451 },
    );
    assert.equal(tooMuch.status, 400);
    assert.equal(
      await messageOf(tooMuch),
      "You can refund at most £54.50: the rest has come back already",
    );
    // Stripe didn't answer: it isn't known whether it refunded.
    refundFailure = new Error("socket hang up");
    const down = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/refund`,
      admin.cookie,
      { amount: 1000 },
    );
    assert.equal(down.status, 502);
    assert.equal(
      await messageOf(down),
      "Stripe didn't answer, so it isn't known whether it refunded. Trying again is safe: Stripe won't make the same refund twice. Or check the payment in Stripe's dashboard; the order updates when Stripe confirms.",
    );
    refundFailure = Object.assign(
      new Error("Charge has already been refunded."),
      { type: "StripeInvalidRequestError" },
    );
    const refused = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/refund`,
      admin.cookie,
      { amount: 1000 },
    );
    assert.equal(refused.status, 400);
    assert.equal(
      await messageOf(refused),
      "Stripe refused the refund, so nothing was refunded: Charge has already been refunded.",
    );
    refundFailure = Object.assign(new Error("Keys for idempotent requests"), {
      type: "StripeIdempotencyError",
    });
    const clash = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/refund`,
      admin.cookie,
      { amount: 1000 },
    );
    assert.equal(clash.status, 409);
    assert.match(await messageOf(clash), /Reload the order/);
    refundFailure = null;
    const dialog = { amount: 1000, note: "Scuffed box", key: "dialog-0001" };
    const asked = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${shirts}/refund`,
        admin.cookie,
        dialog,
      ),
    );
    assert.equal(
      asked.message,
      "Stripe is refunding £10.00. The order shows it once Stripe confirms, usually within a minute.",
    );
    assert.deepEqual(refunds, [
      {
        paymentIntentId: `pi_shirts_${suffix}`,
        amount: 1000,
        currency: "GBP",
        orderId: shirts,
        reason: "requested_by_customer",
        idempotencyKey: `store-refund-${shirts}-dialog-0001-1000-requested_by_customer`,
      },
    ]);
    // Only Stripe's webhook writes the payment: nothing refunded yet, but
    // the £10 is pending, so it can't be offered again.
    assert.deepEqual(
      [asked.order.status, asked.order.amountRefunded],
      ["paid", 0],
    );
    assert.deepEqual(
      [asked.order.refundPending, asked.order.refundable],
      [1000, 4450],
    );
    assert.equal(asked.order.timeline.at(-1)?.kind, "refund_requested");
    assert.match(asked.order.timeline.at(-1)?.message ?? "", /Scuffed box/);
    // The same request again (a double click): the same refund, once.
    const twice = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${shirts}/refund`,
        admin.cookie,
        dialog,
      ),
    );
    assert.equal(
      twice.message,
      "That refund was already asked for: Stripe is refunding £10.00.",
    );
    assert.equal(refunds.length, 1);
    assert.equal(
      twice.order.timeline.filter((each) => each.kind === "refund_requested")
        .length,
      1,
    );
    assert.equal(twice.order.refundPending, 1000);
    // A mistaken second refund can't take the pending £10 again.
    const stale = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/refund`,
      admin.cookie,
      { amount: 5000 },
    );
    assert.equal(stale.status, 400);
    assert.equal(
      await messageOf(stale),
      "You can refund at most £44.50: £10.00 is already on its way back, waiting for Stripe to confirm",
    );
    await deliver(refunded("shirts-1", 1000, false));
    const partly = await orderRow(shirts);
    assert.deepEqual(
      [partly.status, partly.amountRefunded],
      ["partially_refunded", 1000],
    );
    const confirmed = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${shirts}`, admin.cookie),
    );
    assert.deepEqual(
      [confirmed.refundPending, confirmed.refundable],
      [0, 4450],
      "confirmed, it's no longer pending",
    );
    assert.ok(
      writerEmails.some(
        (each) =>
          each.email === ada.email &&
          each.subject === `Refund for order #${shirtsNumber}`,
      ),
      "the buyer hears about the refund",
    );
    await until(
      async () =>
        (await emailNotes(shirts)).some((each) => /refunded/.test(each)),
      "the refund email, on the timeline",
    );
    // The next refund is a new request to Stripe.
    const next = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${shirts}/refund`,
        admin.cookie,
        { amount: 500 },
      ),
    );
    assert.equal(
      refunds.at(-1)?.idempotencyKey,
      `store-refund-${shirts}-1-500-requested_by_customer`,
    );
    assert.deepEqual(
      [next.order.refundPending, next.order.refundable],
      [500, 3950],
    );

    // --- Cancel: refund the rest and restock ---------------------------------
    const singleNumber = (await orderRow(single)).number;
    const cancelled = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${single}/cancel`,
        admin.cookie,
        { reason: "Out of stock" },
      ),
    );
    assert.equal(
      cancelled.message,
      `Order #${singleNumber} is cancelled, and Stripe is refunding £29.50. The order shows the refund once Stripe confirms it.`,
    );
    assert.deepEqual(refunds.at(-1), {
      paymentIntentId: `pi_single_${suffix}`,
      amount: 2950,
      currency: "GBP",
      orderId: single,
      reason: "requested_by_customer",
      idempotencyKey: `store-cancel-${single}-2950`,
    });
    assert.equal(cancelled.order.stage, "cancelled");
    assert.equal(await stockOf(tee.variantId), 3, "the tee went back");
    assert.deepEqual(
      cancelled.order.timeline.slice(-2).map((each) => each.message),
      [
        "Asked Stripe to refund the £29.50 left",
        "Cancelled: Out of stock. 1 item put back in stock",
      ],
    );
    const cancelEvents = (await eventsFor(single)).filter(
      (each) => each.event === "order.cancelled",
    );
    assert.equal(cancelEvents.length, 1);
    const cancellation = cancelEvents[0]?.payload.cancellation as Record<
      string,
      unknown
    >;
    assert.deepEqual(
      [
        cancellation.reason,
        cancellation.refunding,
        cancellation.restocked,
        cancellation.by,
      ],
      ["Out of stock", true, true, admin.id],
    );
    for (const action of ["cancel", "fulfil"] as const) {
      const late = await call(
        "POST",
        `/api/admin/store/orders/${single}/${action}`,
        admin.cookie,
        {},
      );
      assert.equal(late.status, 409);
      assert.equal(await messageOf(late), orderActionRules[action]);
    }
    await deliver(refunded("single-1", 2950, true));
    assert.equal((await orderRow(single)).status, "refunded");

    // --- Cancel claims the order before Stripe is asked ----------------------
    const race = await placeOrder("race", bo, "Bo Diddley", [teeLine(1)]);
    const raceNumber = (await orderRow(race)).number;
    // Stripe refuses, or doesn't answer: the order is as it was.
    for (const failure of [
      Object.assign(new Error("No such payment_intent"), {
        type: "StripeInvalidRequestError",
      }),
      new Error("ETIMEDOUT"),
    ]) {
      refundFailure = failure;
      const failed = await call(
        "POST",
        `/api/admin/store/orders/${race}/cancel`,
        admin.cookie,
        {},
      );
      assert.equal(failed.status, failure.message === "ETIMEDOUT" ? 502 : 400);
      const kept = await orderRow(race);
      assert.equal(kept.cancelledAt, null, "the claim is undone");
      assert.equal(await stockOf(tee.variantId), 2, "nothing went back");
    }
    refundFailure = null;
    // A fulfil while Stripe is refunding finds it cancelled already.
    let raced: Response | null = null;
    whileRefunding = async () => {
      whileRefunding = null;
      raced = await call(
        "POST",
        `/api/admin/store/orders/${race}/fulfil`,
        admin.cookie,
        { trackingNumber: "RM2" },
      );
    };
    const won = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${race}/cancel`,
        admin.cookie,
        {},
      ),
    );
    assert.equal(
      (raced as Response | null)?.status,
      409,
      "the fulfil lost to the cancel",
    );
    assert.equal(
      won.message,
      `Order #${raceNumber} is cancelled, and Stripe is refunding £29.50. The order shows the refund once Stripe confirms it.`,
    );
    assert.equal(won.order.fulfilledAt, null);
    assert.deepEqual(
      won.order.timeline.filter((each) => each.actor).map((each) => each.kind),
      ["refund_requested", "cancelled"],
    );
    assert.equal(await stockOf(tee.variantId), 3);

    // --- An oversold order puts back only what it took ------------------------
    const cap = await product("cap", { trackStock: true }, 1);
    const oversold = await placeOrder("oversold", bo, "Bo Diddley", [
      {
        ...cap,
        title: "cap",
        kind: "physical",
        unitPrice: 2500,
        quantity: 2,
        tracked: true,
        holds: true,
      },
    ]);
    assert.equal((await orderRow(oversold)).oversold, true);
    assert.equal(await stockOf(cap.variantId), 0);
    assert.deepEqual(
      (await itemsOf(oversold)).map((item) => item.stockTaken),
      [1],
    );
    const putBack = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${oversold}/cancel`,
        admin.cookie,
        { reason: "Oversold", refund: false },
      ),
    );
    assert.equal(await stockOf(cap.variantId), 1, "one back, not two");
    assert.equal(
      putBack.order.timeline.at(-1)?.message,
      "Cancelled: Oversold. 1 item put back in stock",
    );

    // --- Notes, and the audit trail ------------------------------------------
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/store/orders/${shirts}/notes`,
          admin.cookie,
          { note: "  " },
        )
      ).status,
      400,
    );
    const noted = await ok<OrderChange>(
      await call(
        "POST",
        `/api/admin/store/orders/${shirts}/notes`,
        admin.cookie,
        { note: "Called Ada about the box" },
      ),
    );
    assert.deepEqual(
      [noted.order.timeline.at(-1)?.kind, noted.order.timeline.at(-1)?.actor],
      ["note", { id: admin.id, name: "orders-admin" }],
    );
    const trail = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.id));
    const named = (id: string | null) =>
      id === single
        ? "single"
        : id === race
          ? "race"
          : id === oversold
            ? "oversold"
            : "shirts";
    assert.deepEqual(
      trail
        .filter((row) => row.action.startsWith("store.order"))
        .map((row) => `${row.action} ${named(row.targetId)}`)
        .sort(),
      [
        "store.order_cancelled oversold",
        "store.order_cancelled race",
        "store.order_cancelled single",
        "store.order_fulfilled shirts",
        "store.order_note_added shirts",
        // The £10 asked twice is one entry; then the £5.
        "store.order_refund_requested shirts",
        "store.order_refund_requested shirts",
      ],
    );

    // --- Downloads: valid, tampered, expired, closed --------------------------
    const download = await call("GET", link);
    assert.equal(download.status, 200, await download.clone().text());
    assert.equal(download.headers.get("content-type"), "application/pdf");
    assert.equal(
      download.headers.get("content-disposition"),
      `attachment; filename*=UTF-8''Field%20guide.pdf`,
    );
    assert.equal(download.headers.get("cache-control"), "private, no-store");
    assert.equal(download.headers.get("x-robots-tag"), "noindex");
    assert.deepEqual(new Uint8Array(await download.arrayBuffer()), pdfBytes);
    const head = await call("HEAD", link);
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), String(pdfBytes.length));
    const token = decodeURIComponent(link.split("/").at(-1) ?? "");
    const [body, signature] = token.split(".");
    const flipped = `${body}.${signature?.startsWith("A") ? "B" : "A"}${signature?.slice(1)}`;
    assert.equal(
      (await call("GET", `/api/store/downloads/${flipped}`)).status,
      404,
      "a tampered signature",
    );
    // Another line's id under the same signature.
    const claim = Buffer.from(body ?? "", "base64url").toString("utf8");
    const swapped = Buffer.from(
      claim.replace(`${guide}-0`, `${shirts}-0`),
    ).toString("base64url");
    assert.equal(
      (await call("GET", `/api/store/downloads/${swapped}.${signature}`))
        .status,
      404,
      "a tampered claim",
    );
    const forged = downloadToken(
      "another-secret-with-at-least-thirty-two-chars",
      { orderId: guide, itemId: `${guide}-0` },
    ).token;
    assert.equal(
      (await call("GET", `/api/store/downloads/${forged}`)).status,
      404,
      "signed with another secret",
    );
    const old = downloadToken(
      secret,
      { orderId: guide, itemId: `${guide}-0` },
      new Date(Date.now() - 8 * 86_400_000),
    ).token;
    const expired = await call("GET", `/api/store/downloads/${old}`);
    assert.equal(expired.status, 410);
    assert.equal(
      await messageOf(expired),
      "This download link has expired. Sign in and open the order in your account for a fresh one.",
    );
    assert.equal(
      (await call("GET", "/api/store/downloads/not-a-token")).status,
      404,
    );

    // --- A guest's downloads: no account, so the shop sends fresh links -------
    const guestEmail = `guest-${suffix}@example.com`;
    const ebookLine: Line = {
      ...ebook,
      title: "ebook",
      kind: "digital",
      unitPrice: 900,
      quantity: 1,
      tracked: false,
    };
    const guest = await placeOrder(
      "guest",
      { id: null, email: guestEmail },
      "Grace Hopper",
      [ebookLine],
    );
    await until(
      async () => (await emailNotes(guest)).length === 1,
      "the guest's confirmation",
    );
    const guestConfirmation = writerEmails.find(
      (each) => each.email === guestEmail,
    );
    assert.match(
      guestConfirmation?.body ?? "",
      /reply to this email for fresh ones/,
    );
    assert.doesNotMatch(guestConfirmation?.body ?? "", /account/);
    const guestOld = downloadToken(
      secret,
      { orderId: guest, itemId: `${guest}-0` },
      new Date(Date.now() - 8 * 86_400_000),
    ).token;
    const guestExpired = await call("GET", `/api/store/downloads/${guestOld}`);
    assert.equal(guestExpired.status, 410);
    assert.equal(
      await messageOf(guestExpired),
      "This download link has expired. Reply to your order email and the shop will send fresh links.",
    );
    const guestPage = await ok<AdminOrder>(
      await call("GET", `/api/admin/store/orders/${guest}`, admin.cookie),
    );
    assert.equal(guestPage.actions.resendDownloads, true);
    const resend = `/api/admin/store/orders/${guest}/downloads`;
    assert.equal((await call("POST", resend)).status, 401);
    assert.equal((await call("POST", resend, viewer.cookie)).status, 403);
    assert.equal((await call("POST", resend, ada.cookie)).status, 403);
    const sentBefore = sent.length;
    const resent = await ok<OrderChange>(
      await call("POST", resend, admin.cookie),
    );
    assert.equal(
      resent.message,
      `We emailed fresh download links to ${guestEmail}. They work for 7 days.`,
    );
    assert.equal(sent.length, sentBefore + 1);
    const links = sent.at(-1);
    assert.deepEqual(links?.to, [guestEmail]);
    assert.equal(
      links?.subject,
      `Your downloads for order #${guestPage.number}`,
    );
    const freshLink = links?.text.match(
      /http:\/\/localhost:4300(\/api\/store\/downloads\/[^\s]+)/,
    )?.[1];
    assert.ok(freshLink, "the email has a fresh download link");
    assert.equal((await call("GET", freshLink)).status, 200);
    assert.deepEqual(
      [
        resent.order.timeline.at(-1)?.kind,
        resent.order.timeline.at(-1)?.message,
      ],
      ["email", `Emailed fresh download links to ${guestEmail}`],
    );
    const [sentEntry] = await db
      .select({ value: count() })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "store.order_downloads_sent"),
          eq(schema.auditLog.targetId, guest),
        ),
      );
    assert.equal(sentEntry?.value, 1);
    // An order with nothing to download has no links to send.
    const nothing = await call(
      "POST",
      `/api/admin/store/orders/${shirts}/downloads`,
      admin.cookie,
    );
    assert.equal(nothing.status, 409);
    assert.equal(await messageOf(nothing), orderActionRules.resendDownloads);
    // A confirmation that didn't send isn't noted as sent.
    const bounced = await placeOrder(
      "bounced",
      { id: null, email: `bounce-${suffix}@example.com` },
      "Bounce",
      [ebookLine],
    );
    await until(
      async () =>
        writerEmails.some(
          (each) => each.email === `bounce-${suffix}@example.com`,
        ),
      "the bounced confirmation's attempt",
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(await emailNotes(bounced), []);
    assert.equal(
      (
        await ok<AdminOrder>(
          await call("GET", `/api/admin/store/orders/${bounced}`, admin.cookie),
        )
      ).timeline.find((each) => each.kind === "fulfilled")?.message,
      "Fulfilled when paid: every item is a download",
    );

    // --- Account → Orders: each buyer sees only their own ---------------------
    assert.equal((await call("GET", "/api/account/orders")).status, 401);
    const adaOrders = await call("GET", "/api/account/orders", ada.cookie);
    assert.equal(adaOrders.headers.get("cache-control"), "private, no-store");
    const adaList = await ok<AccountOrderList>(adaOrders);
    assert.deepEqual(
      adaList.items.map((row) => row.id).sort(),
      [guide, shirts].sort(),
    );
    const boList = await ok<AccountOrderList>(
      await call("GET", "/api/account/orders", bo.cookie),
    );
    assert.deepEqual(
      boList.items.map((row) => row.id),
      [oversold, race, single],
      "newest first",
    );
    assert.deepEqual(
      boList.items.map((row) => row.stage),
      ["cancelled", "cancelled", "cancelled"],
    );
    assert.equal(
      (await call("GET", `/api/account/orders/${single}`, ada.cookie)).status,
      404,
      "another buyer's order is as missing as none",
    );
    assert.equal(
      (await call("GET", `/api/account/orders/${guide}`, bo.cookie)).status,
      404,
    );
    assert.equal(
      (await call("GET", `/api/account/orders/${guide}`)).status,
      401,
    );
    const adaShirts = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${shirts}`, ada.cookie),
    );
    assert.deepEqual(
      [adaShirts.stage, adaShirts.trackingNumber, adaShirts.trackingUrl],
      ["fulfilled", "RM482913506GB", trackingUrl],
    );
    assert.equal(adaShirts.amountRefunded, 1000);
    assert.deepEqual(adaShirts.downloads, []);
    const adaGuide = await ok<AccountOrder>(
      await call("GET", `/api/account/orders/${guide}`, ada.cookie),
    );
    assert.equal(adaGuide.downloads.length, 1);
    const fresh = new URL(adaGuide.downloads[0]?.url ?? "").pathname;
    assert.equal((await call("GET", fresh)).status, 200, "a fresh link works");

    // A refund in full closes the downloads, old links and new.
    await deliver(
      stripeEvent("charge.refunded.store", `evt_guide-1_${suffix}`, {
        payment_intent: `pi_guide_${suffix}`,
        amount_refunded: 900,
        refunded: true,
      }),
    );
    assert.equal((await orderRow(guide)).status, "refunded");
    assert.equal((await call("GET", link)).status, 410);
    assert.deepEqual(
      (
        await ok<AccountOrder>(
          await call("GET", `/api/account/orders/${guide}`, ada.cookie),
        )
      ).downloads,
      [],
    );

    // --- The store funnel ----------------------------------------------------
    const funnel = (cookie?: string) =>
      call("GET", "/api/admin/analytics/store?days=30", cookie);
    assert.equal((await funnel()).status, 401);
    assert.equal((await funnel(ada.cookie)).status, 403);
    const before = await ok<StoreFunnel>(await funnel(viewer.cookie));
    const at = new Date();
    const seen = (
      visitorId: string,
      name: string,
      properties: Record<string, string | number> = {},
    ) => ({
      id: `${name}-${visitorId}`,
      name,
      source: name === "store.purchased" ? "server" : "client",
      visitorId,
      properties,
      occurredAt: at,
    });
    const [one, two, three] = visitors as [string, string, string];
    await db
      .insert(schema.analyticsEvents)
      .values([
        seen(one, "store.product_viewed", { product: tee.productId }),
        seen(two, "store.product_viewed", { product: tee.productId }),
        seen(three, "store.product_viewed", { product: tee.productId }),
        seen(one, "store.added_to_cart", { product: tee.productId }),
        seen(two, "store.added_to_cart", { product: tee.productId }),
        seen(one, "store.checkout_started", { amount: 2500 }),
        seen(one, "store.purchased", { amount: 2950 }),
      ]);
    const after = await ok<StoreFunnel>(await funnel(admin.cookie));
    assert.deepEqual(
      {
        viewed: after.steps.viewed - before.steps.viewed,
        added: after.steps.added - before.steps.added,
        started: after.steps.started - before.steps.started,
        purchased: after.steps.purchased - before.steps.purchased,
      },
      { viewed: 3, added: 2, started: 1, purchased: 1 },
    );
    // The cancelled tee isn't sold; Ada's two are.
    assert.deepEqual(
      after.products.find((row) => row.id === tee.productId),
      { id: tee.productId, title: "tee", views: 3, added: 2, sold: 2 },
    );
    assert.ok(after.orders >= 3);
    // A window analytics doesn't offer reads as the default 30 days.
    const odd = await ok<StoreFunnel>(
      await call("GET", "/api/admin/analytics/store?days=2", admin.cookie),
    );
    assert.equal(odd.days, 30);
  } finally {
    resend.restore();
    await appEvents.settled();
    await db
      .delete(schema.analyticsEvents)
      .where(inArray(schema.analyticsEvents.visitorId, visitors));
    await db
      .delete(schema.storePaymentRefunds)
      .where(like(schema.storePaymentRefunds.paymentIntentId, `%_${suffix}`));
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
      .delete(schema.storeProducts)
      .where(inArray(schema.storeProducts.id, productIds));
    if (assets.length)
      await db
        .delete(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, assets));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});

/** A new database, migrated, or null when the test user can't make one. */
async function emptyDatabase(name: string) {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const url = new URL(base);
  url.pathname = `/${name}`;
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
  const drop = async () => {
    // Wait for the pool's connections to close before dropping (see
    // store-samples.test.ts); FORCE is for one that never does.
    for (let tries = 0; tries < 100; tries++) {
      const { rows } = await server.pool.query<{ open: number }>(
        "select count(*)::int as open from pg_stat_activity where datname = $1",
        [name],
      );
      if (!rows[0]?.open) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await server.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.pool.end();
  };
  try {
    await migrateDatabase(
      url.toString(),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.toString(), drop };
}

// The demo's sample orders (PRD 93, part C), on a database of their own with
// the sample products: written, paid and refunded through the webhook's
// code, fulfilled and cancelled; a second run writes nothing, and --remove
// takes every trace away.
test("the demo's sample orders: paid through the webhook, written once, and removed", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabase(`store_orders_${suffix}`);
  if (!made) return t.skip("the test database's user can't create databases");
  const env = readEnvironment({
    DATABASE_URL: made.url,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  try {
    // Without the sample products there's nothing to order.
    const none = await planSampleOrders(db, { now: new Date() });
    assert.equal(none.orders.length, 0);
    assert.ok(none.missing.length > 0);

    const installed = await createStoreSamples(db).install(sitePatchActor);
    assert.ok(installed.added, installed.reason ?? "");
    const plan = await planSampleOrders(db, { now: new Date() });
    assert.deepEqual([plan.orders.length, plan.missing], [8, []]);
    const stockBefore = await db
      .select({
        id: schema.storeVariants.id,
        stock: schema.storeVariants.stock,
      })
      .from(schema.storeVariants);
    assert.deepEqual(await applySampleOrders(db, plan, env), {
      orders: 8,
      paid: 8,
      refunds: 2,
      fulfilled: 5,
      cancelled: 1,
    });
    const rows = await db
      .select()
      .from(schema.storeOrders)
      .orderBy(schema.storeOrders.id);
    const byId = new Map(rows.map((row) => [row.id, row]));
    assert.equal(byId.get("sample_order_1")?.status, "paid");
    assert.equal(byId.get("sample_order_1")?.fulfilledAt, null);
    assert.equal(byId.get("sample_order_3")?.trackingNumber, "RM482913506GB");
    assert.deepEqual(
      [
        byId.get("sample_order_5")?.status,
        byId.get("sample_order_5")?.amountRefunded,
      ],
      ["partially_refunded", 1000],
    );
    const six = byId.get("sample_order_6");
    assert.ok(six?.cancelledAt);
    assert.equal(six?.status, "refunded");
    assert.equal(six?.amountRefunded, six?.total);
    // Sample lines don't count stock.
    assert.deepEqual(
      await db
        .select({
          id: schema.storeVariants.id,
          stock: schema.storeVariants.stock,
        })
        .from(schema.storeVariants),
      stockBefore,
    );
    const [timeline] = await db
      .select({ value: count() })
      .from(schema.storeOrderEvents)
      .where(like(schema.storeOrderEvents.orderId, "sample_order_%"));
    assert.ok(Number(timeline?.value) >= 16, "paid and placed, at least");

    // Sample orders stored before the spreadsheet model issued keys (PRD
    // 150 came later) get theirs on the next run, once.
    const sampleKeys = () =>
      db
        .select({ id: schema.licenseKeys.id })
        .from(schema.licenseKeys)
        .where(like(schema.licenseKeys.orderId, "sample_order_%"));
    const issuedKeys = (await sampleKeys()).map((row) => row.id).sort();
    assert.ok(issuedKeys.length > 0, "the sample orders hold keys");
    assert.ok(issuedKeys.every((id) => id.startsWith("sample_license_")));
    await db
      .delete(schema.licenseKeys)
      .where(like(schema.licenseKeys.orderId, "sample_order_%"));
    await db
      .delete(schema.licenseProducts)
      .where(like(schema.licenseProducts.productId, "sample_product_%"));

    // Again: everything's stored, so no order is written.
    const second = await planSampleOrders(db, { now: new Date() });
    assert.equal(second.existing, 8);
    assert.deepEqual(await applySampleOrders(db, second, env), {
      orders: 0,
      paid: 0,
      refunds: 0,
      fulfilled: 0,
      cancelled: 0,
    });
    assert.equal((await sampleKeys()).length, issuedKeys.length);
    await applySampleOrders(db, second, env);
    assert.equal((await sampleKeys()).length, issuedKeys.length);

    assert.deepEqual(await removeSampleOrders(db), { orders: 8 });
    const [left] = await db.select({ value: count() }).from(schema.storeOrders);
    const [events] = await db
      .select({ value: count() })
      .from(schema.billingEvents)
      .where(like(schema.billingEvents.id, "evt_sample_order_%"));
    const [ledger] = await db
      .select({ value: count() })
      .from(schema.storePaymentRefunds);
    assert.deepEqual(
      [Number(left?.value), Number(events?.value), Number(ledger?.value)],
      [0, 0, 0],
    );
  } finally {
    await pool.end();
    await made.drop();
  }
});
