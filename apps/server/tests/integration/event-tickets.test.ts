import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { SendEmail } from "../../src/modules/auth/email.js";
import { combineHooks } from "../../src/modules/billing/hooks.js";
import { createBilling } from "../../src/modules/billing/service.js";
import type {
  BillingGateway,
  StoreCheckoutGateway,
} from "../../src/modules/billing/stripe.js";
import { ticketHref } from "../../src/modules/events/ticket-links.js";
import { createTickets } from "../../src/modules/events/tickets.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

/*
 * Tickets for an event (PRD 147, part B1), against a database, with Stripe
 * faked and its webhook fed signed fixtures (never Stripe, never Resend):
 * an admin setting tiers on an event's Tickets tab (audited, a product of
 * kind ticket kept out of the shop, a tier with tickets refused removal,
 * an edit made on an old copy refused); the event's page selling them
 * instead of free registration; a hidden tier only with its code; free
 * tickets valid and emailed at once; paid ones held for checkout, counted
 * against the places, made valid and emailed by the paid webhook; the
 * ticket's signed page and its QR image; a full refund voiding them; a
 * checkout that lapsed and lost its place to another buyer refunded when
 * it's paid anyway; an expired session's held tickets voided; and the
 * event refused deletion once tickets were sold.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const webhookSecret = "whsec_starter_event_tickets_test";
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

const hour = 3_600_000;
const day = 24 * hour;

test("event tickets: tiers, checkout, webhook, ticket page and refunds", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_event_tickets",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_event_tickets",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  const sessions: { id: string; orderId: string; total: number }[] = [];
  const refunds: { paymentIntent: string; amount: number; key?: string }[] = [];
  const expired: string[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      const id = `cs_test_tickets_${suffix}_${sessions.length + 1}`;
      sessions.push({
        id,
        orderId: input.orderId,
        total: input.lines.reduce(
          (sum, line) => sum + line.unitAmount * line.quantity,
          0,
        ),
      });
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession(id) {
      expired.push(id);
      return "expired";
    },
    async createDiscount(input) {
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund(input) {
      refunds.push({
        paymentIntent: input.paymentIntentId,
        amount: input.amount,
        key: input.idempotencyKey,
      });
      return {
        id: `re_tickets_${suffix}_${refunds.length}`,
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
  const sent: Parameters<SendEmail>[0][] = [];
  const sendEmail: SendEmail = async (message) => {
    sent.push(message);
  };
  const ticketDeps = {
    origin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    sendEmail,
    emailReady: true,
    gateway: () => storeGateway,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
  };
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
        tickets: createTickets(db, ticketDeps).orderSide,
      }),
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);
  // The same tickets with a sender to read: free checkouts and the tick.
  const tickets = createTickets(db, ticketDeps);

  const users: string[] = [];
  const eventIds: string[] = [];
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
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function deliver(payload: string) {
    return ok(
      await app.request("/api/billing/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(payload) },
        body: payload,
      }),
    );
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name} ${suffix}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }
  const sessionOf = (orderId: string) => {
    const found = sessions.find((session) => session.orderId === orderId);
    assert.ok(found, "a Stripe session was made for the order");
    return found;
  };
  const paid = (orderId: string, paymentIntent: string) => {
    const session = sessionOf(orderId);
    return deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_paid_${paymentIntent}`,
        {
          id: session.id,
          amount_subtotal: session.total,
          amount_total: session.total,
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
  };
  const ticketsOf = (where: { orderId?: string; eventId?: string }) =>
    db
      .select()
      .from(schema.eventTickets)
      .where(
        where.orderId
          ? eq(schema.eventTickets.orderId, where.orderId)
          : eq(schema.eventTickets.eventId, where.eventId ?? ""),
      );
  const tokenOf = (href: string) => href.split("/").pop() ?? "";
  /** Waits for work the webhook leaves for after its transaction. */
  async function eventually(check: () => boolean | Promise<boolean>) {
    for (let tries = 0; tries < 100; tries++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail("what the webhook left for later didn't happen");
  }
  const human = { elapsedMs: 8_000 };

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const admin = await signup("tickets-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const buyer = await signup("tickets-buyer");

    const slug = `conf-${suffix}`;
    const event = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        slug,
        title: `Conference ${suffix}`,
        summary: "A day of talks.",
        startsAt: new Date(Date.now() + 10 * day).toISOString(),
        endsAt: new Date(Date.now() + 10 * day + 8 * hour).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Hall",
        address: "1 High Street, London",
        capacity: 4,
      }),
      201,
    );
    eventIds.push(event.id);
    const ticketsPath = `/api/admin/events/${event.id}/tickets`;

    /* Admin: tiers ------------------------------------------------------- */

    const empty = await ok(await call("GET", ticketsPath, admin.cookie));
    assert.deepEqual(empty.tiers, []);
    assert.equal(empty.checkout, "on");
    assert.equal(empty.capacity, 4);
    // A member can't read or set them.
    assert.equal((await call("GET", ticketsPath, buyer.cookie)).status, 403);

    const saved = await ok(
      await call("PUT", ticketsPath, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [
          { name: "Community", price: 0, maxPerOrder: 2 },
          { name: "Standard", price: 2500, description: "Lunch included." },
          {
            name: "Speaker",
            price: 0,
            capacity: 1,
            accessCode: "talk-2026",
          },
          {
            name: "Late",
            price: 4000,
            salesStart: new Date(Date.now() + 5 * day).toISOString(),
          },
        ],
      }),
    );
    assert.deepEqual(
      saved.tiers.map((tier: Json) => [tier.name, tier.state]),
      [
        ["Community", "on_sale"],
        ["Standard", "on_sale"],
        ["Speaker", "on_sale"],
        ["Late", "not_yet"],
      ],
    );
    assert.equal(saved.tiers[2].accessCode, "TALK-2026");
    const [community, standard, speaker] = saved.tiers as Json[];
    assert.ok(community && standard && speaker);
    // A product of kind ticket, kept out of the shop.
    const [product] = await db
      .select()
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.eventId, event.id));
    assert.equal(product?.kind, "ticket");
    assert.equal(product?.status, "active");
    const shop = await ok(await call("GET", "/api/store/products"));
    assert.ok(!JSON.stringify(shop).includes(product?.id ?? "-"));
    // Audited.
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "events.tickets_saved"),
          eq(schema.auditLog.targetId, event.id),
        ),
      );
    assert.ok(audit, "saving tickets is audited");
    // An edit made on an old copy is refused.
    assert.equal(
      (
        await call("PUT", ticketsPath, admin.cookie, {
          baseUpdatedAt: null,
          tiers: [],
        })
      ).status,
      409,
    );

    /* The event's page --------------------------------------------------- */

    const page = await ok(await call("GET", `/api/events/${slug}`));
    assert.equal(page.registration.open, false);
    assert.ok(page.tickets, "the page sells tickets");
    // Free registration is refused while it does.
    assert.equal(
      (
        await call("POST", `/api/events/${slug}/register`, undefined, {
          ...human,
          name: "Ada",
          email: `ada-${suffix}@example.com`,
        })
      ).status,
      409,
    );
    const shown = (await ok(await call("GET", `/api/events/${slug}/tickets`)))
      .tickets;
    assert.deepEqual(
      shown.tiers.map((tier: Json) => tier.name),
      ["Community", "Standard", "Late"],
      "a tier with a code stays hidden",
    );
    assert.equal(shown.hiddenTiers, true);
    assert.equal(shown.from, 0);
    assert.equal(shown.to, 4000);
    const unlocked = (
      await ok(await call("GET", `/api/events/${slug}/tickets?code=talk-2026`))
    ).tickets;
    assert.ok(unlocked.tiers.some((tier: Json) => tier.name === "Speaker"));
    assert.ok(!JSON.stringify(unlocked).includes("TALK-2026"));

    /* Free tickets ------------------------------------------------------- */

    // A bot's form, a hidden tier without its code and too many refused.
    const checkout = (body: Json, cookie?: string) =>
      call("POST", `/api/events/${slug}/checkout`, cookie, {
        ...human,
        buyer: { name: "Grace Hopper", email: `grace-${suffix}@example.com` },
        ...body,
      });
    assert.equal(
      (
        await checkout({
          elapsedMs: 200,
          lines: [{ tierId: community.id, quantity: 1 }],
        })
      ).status,
      400,
    );
    assert.equal(
      (await checkout({ lines: [{ tierId: speaker.id, quantity: 1 }] })).status,
      409,
    );
    assert.equal(
      (await checkout({ lines: [{ tierId: community.id, quantity: 3 }] }))
        .status,
      400,
    );
    // Made valid and emailed at once, one email per attendee.
    sent.length = 0;
    const free = await tickets.checkout(
      slug,
      {
        ...human,
        buyer: { name: "Grace Hopper", email: `grace-${suffix}@example.com` },
        lines: [{ tierId: community.id, quantity: 2 }],
        attendees: [
          { name: "", email: "" },
          { name: "Alan Turing", email: `alan-${suffix}@example.com` },
        ],
      },
      null,
    );
    assert.equal(free.kind, "free");
    assert.ok(free.kind === "free");
    assert.deepEqual(
      free.tickets.map((ticket) => ticket.name),
      ["Grace Hopper", "Alan Turing"],
    );
    assert.deepEqual(
      sent.map((message) => [message.kind, message.email]).sort(),
      [
        ["ticket", `alan-${suffix}@example.com`],
        ["ticket", `grace-${suffix}@example.com`],
      ],
    );
    assert.match(sent[0]?.subject ?? "", /^Your ticket for Conference/);
    assert.ok(
      JSON.stringify(sent).includes("/qr.gif"),
      "the email carries the QR image",
    );
    // The ticket's signed page, and its QR.
    const first = free.tickets[0];
    assert.ok(first);
    const pass = await ok(await call("GET", `/api/${first.href.slice(1)}`));
    assert.equal(pass.status, "valid");
    assert.equal(pass.name, "Grace Hopper");
    assert.equal(pass.tier, "Community");
    assert.match(pass.code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    assert.match(pass.qr, /^<svg/);
    assert.equal(pass.join, null);
    const gif = await call("GET", `/api/${first.href.slice(1)}/qr.gif`);
    assert.equal(gif.status, 200);
    assert.equal(gif.headers.get("content-type"), "image/gif");
    assert.equal(
      new TextDecoder().decode((await gif.arrayBuffer()).slice(0, 3)),
      "GIF",
    );
    // A token that isn't signed finds nothing.
    const forged = `${tokenOf(first.href).split(".")[0]}.forged`;
    assert.equal((await call("GET", `/api/tickets/${forged}`)).status, 404);
    // The admin's counts; the tier can't be removed now.
    const counted = await ok(await call("GET", ticketsPath, admin.cookie));
    assert.equal(counted.sold, 2);
    assert.equal(counted.tiers[0].sold, 2);
    assert.equal(
      (
        await call("PUT", ticketsPath, admin.cookie, {
          baseUpdatedAt: counted.updatedAt,
          tiers: counted.tiers
            .slice(1)
            .map(
              ({ sold, held, waiting, offered, state, ...tier }: Json) => tier,
            ),
        })
      ).status,
      409,
    );
    // Its places count on the page.
    assert.equal(
      (await ok(await call("GET", `/api/events/${slug}`))).placesLeft,
      2,
    );

    /* Paid tickets ------------------------------------------------------- */

    const bought = await ok(
      await checkout(
        {
          lines: [{ tierId: standard.id, quantity: 1 }],
          // A waitlist offer's link: its token mustn't be kept, as the
          // page goes to Meta and TikTok with the Purchase.
          pageUrl: `http://localhost:4300/events/${slug}?offer=signed.token#tickets`,
        },
        buyer.cookie,
      ),
    );
    assert.equal(bought.kind, "pay");
    const [boughtOrder] = await db
      .select({ attribution: schema.storeOrders.attribution })
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, bought.orderId));
    assert.equal(
      boughtOrder?.attribution?.pageUrl,
      `http://localhost:4300/events/${slug}`,
    );
    assert.equal(bought.total, 2500);
    assert.equal(bought.publishableKey, env.STRIPE_PUBLISHABLE_KEY);
    assert.ok(bought.clientSecret.startsWith("cs_test_tickets_"));
    const [held] = await ticketsOf({ orderId: bought.orderId });
    assert.equal(held?.status, "held");
    // A hold counts against the places while it lasts.
    const during = (await ok(await call("GET", `/api/events/${slug}/tickets`)))
      .tickets;
    assert.equal(
      during.tiers.find((tier: Json) => tier.name === "Standard").remaining,
      1,
    );
    sent.length = 0;
    await paid(bought.orderId, `pi_tickets_a_${suffix}`);
    const [issued] = await ticketsOf({ orderId: bought.orderId });
    assert.equal(issued?.status, "valid");
    await eventually(() => sent.length > 0);
    assert.deepEqual(
      sent.map((message) => message.kind),
      ["ticket"],
    );
    assert.equal(sent[0]?.email, `grace-${suffix}@example.com`);
    // The same webhook again changes nothing and sends nothing.
    await paid(bought.orderId, `pi_tickets_a_${suffix}`);
    assert.equal(sent.length, 1);
    // The buyer's orders link it.
    const mine = await ok(
      await call("GET", `/api/account/orders/${bought.orderId}`, buyer.cookie),
    );
    assert.deepEqual(
      mine.items[0].tickets.map((ticket: Json) => [ticket.tier, ticket.status]),
      [["Standard", "valid"]],
      "Account → Orders links the ticket",
    );
    assert.match(mine.items[0].tickets[0].href, /^\/tickets\//);

    // A full refund voids it.
    await deliver(
      stripeEvent("charge.refunded.store", `evt_refund_a_${suffix}`, {
        payment_intent: `pi_tickets_a_${suffix}`,
        amount: 2500,
        amount_captured: 2500,
        amount_refunded: 2500,
        refunded: true,
      }),
    );
    const [refunded] = await ticketsOf({ orderId: bought.orderId });
    assert.equal(refunded?.status, "void");
    assert.equal(refunded?.voidReason, "refunded");
    // Its page says so.
    const voidPass = await ok(
      await call(
        "GET",
        `/api/${ticketHref(env.BETTER_AUTH_SECRET, refunded.id).slice(1)}`,
      ),
    );
    assert.equal(voidPass.status, "void");
    assert.equal(voidPass.voidReason, "This ticket was refunded.");

    /* A lapsed checkout that lost its place ------------------------------ */

    // Two places left: one checkout holds both, lapses, and another buyer
    // takes them; the first is paid anyway and gets its money back.
    const late = await ok(
      await checkout({ lines: [{ tierId: standard.id, quantity: 2 }] }),
    );
    assert.equal(
      (await checkout({ lines: [{ tierId: standard.id, quantity: 1 }] }))
        .status,
      409,
      "held places aren't sold twice",
    );
    await db
      .update(schema.storeOrders)
      .set({ reservedUntil: new Date(Date.now() - 60_000) })
      .where(eq(schema.storeOrders.id, late.orderId));
    const taker = await ok(
      await checkout({ lines: [{ tierId: standard.id, quantity: 2 }] }),
    );
    sent.length = 0;
    await paid(late.orderId, `pi_tickets_late_${suffix}`);
    await eventually(() => sent.length > 0 && refunds.length > 0);
    const lost = await ticketsOf({ orderId: late.orderId });
    assert.deepEqual(
      lost.map((row) => [row.status, row.voidReason]),
      [
        ["void", "sold_out"],
        ["void", "sold_out"],
      ],
    );
    assert.deepEqual(refunds.at(-1), {
      paymentIntent: `pi_tickets_late_${suffix}`,
      amount: 5000,
      key: `ticket-sold-out-${late.orderId}`,
    });
    assert.equal(sent.length, 1);
    assert.match(sent[0]?.subject ?? "", /sold out: your payment is coming/);
    await eventually(async () =>
      Boolean(
        (
          await db
            .select({ id: schema.storeOrderEvents.id })
            .from(schema.storeOrderEvents)
            .where(
              and(
                eq(schema.storeOrderEvents.orderId, late.orderId),
                eq(schema.storeOrderEvents.kind, "refund_requested"),
              ),
            )
        ).length,
      ),
    );
    const [noted] = await db
      .select()
      .from(schema.storeOrderEvents)
      .where(
        and(
          eq(schema.storeOrderEvents.orderId, late.orderId),
          eq(schema.storeOrderEvents.kind, "refund_requested"),
        ),
      );
    assert.ok(noted, "the refund is on the order's timeline");

    /* An expired checkout ------------------------------------------------ */

    // The taker's hold lapses: the tick ends its session at Stripe, the
    // expired webhook closes the order and the tick voids its tickets.
    await db
      .update(schema.storeOrders)
      .set({ reservedUntil: new Date(Date.now() - 60_000) })
      .where(eq(schema.storeOrders.id, taker.orderId));
    await tickets.tick();
    assert.ok(expired.includes(sessionOf(taker.orderId).id));
    await deliver(
      stripeEvent("checkout.session.expired.store", `evt_exp_${suffix}`, {
        id: sessionOf(taker.orderId).id,
        metadata: { storeOrderId: taker.orderId },
      }),
    );
    await tickets.tick();
    const gone = await ticketsOf({ orderId: taker.orderId });
    assert.deepEqual(
      gone.map((row) => [row.status, row.voidReason]),
      [
        ["void", "expired"],
        ["void", "expired"],
      ],
    );
    const after = (await ok(await call("GET", `/api/events/${slug}/tickets`)))
      .tickets;
    assert.equal(
      after.tiers.find((tier: Json) => tier.name === "Standard").remaining,
      2,
      "the places are back",
    );

    /* The event ---------------------------------------------------------- */

    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/community/events/${event.id}`,
          admin.cookie,
        )
      ).status,
      409,
      "an event with tickets can't be deleted",
    );
    // Tiers with tickets stay: saving none is refused.
    const current = await ok(await call("GET", ticketsPath, admin.cookie));
    assert.equal(
      (
        await call("PUT", ticketsPath, admin.cookie, {
          baseUpdatedAt: current.updatedAt,
          tiers: [],
        })
      ).status,
      409,
      "tiers with tickets stay",
    );
  } finally {
    const orderIds = (
      await db
        .select({ id: schema.storeOrders.id })
        .from(schema.storeOrders)
        .where(
          sql`${schema.storeOrders.id} in (select ${schema.eventTickets.orderId} from ${schema.eventTickets} where ${inArray(schema.eventTickets.eventId, eventIds.length ? eventIds : ["-"])})`,
        )
    ).map((row) => row.id);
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
    if (eventIds.length)
      await db
        .delete(schema.communityEvents)
        .where(inArray(schema.communityEvents.id, eventIds));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
