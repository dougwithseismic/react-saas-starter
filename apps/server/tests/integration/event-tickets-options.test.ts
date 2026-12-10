import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ticketPassedOnMessage } from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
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
import {
  ticketHref,
  ticketToken,
} from "../../src/modules/events/ticket-links.js";
import { createTickets } from "../../src/modules/events/tickets.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { usableDiscounts } from "../../src/modules/store/promos.js";
import { testIp } from "./client-ip.js";

/*
 * Ticket options (PRD 147, part B2a), against a database, with Stripe faked
 * and its webhook fed signed fixtures (never Stripe, never Resend): the
 * options saved with the tiers; discount codes made for an event or some of
 * its tiers (refused by the cart, kept off the shop's code blocks); the
 * event's page pricing a code, the group discount (the better of the two)
 * and the booking fee as checkout does, Stripe handed the order's own
 * coupon and the webhook keeping the code; questions per order and per
 * ticket, unnamed tickets answered later; and on a ticket's page, its
 * holder changing the name and answers, passing it on (the old link then
 * gone) and cancelling it, refunded its price without the fee, up to the
 * event's cut-off. And what review found: a code's limit counts checkouts
 * still being paid for (one paid after its hold lapsed is kept, noted); a
 * ticket passed on gets a new door code and drops off its buyer's order
 * page; a cancel that would refund an order in full while its other
 * tickets stand isn't refunded; and a holder's changes are rate-limited.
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

test("event tickets B2a: codes, group discount, fee, questions, transfers, cancelling", {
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

  const sessions: {
    id: string;
    orderId: string;
    total: number;
    coupon: string | null;
    lines: { name: string; unitAmount: number; quantity: number }[];
  }[] = [];
  const coupons: {
    discountId: string;
    code: string;
    amountOff: number | null;
    percentOff: number | null;
    maxRedemptions: number | null;
  }[] = [];
  const refunds: { paymentIntent: string; amount: number; key?: string }[] = [];
  const expired: string[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      const id = `cs_test_tickets_${suffix}_${sessions.length + 1}`;
      const off =
        coupons.find((each) => `coupon_${each.discountId}` === input.coupon)
          ?.amountOff ?? 0;
      sessions.push({
        id,
        orderId: input.orderId,
        total:
          input.lines.reduce(
            (sum, line) => sum + line.unitAmount * line.quantity,
            0,
          ) - off,
        coupon: input.coupon ?? null,
        lines: input.lines.map((line) => ({
          name: line.name,
          unitAmount: line.unitAmount,
          quantity: line.quantity,
        })),
      });
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession(id) {
      expired.push(id);
      return "expired";
    },
    async createDiscount(input) {
      coupons.push({
        discountId: input.discountId,
        code: input.code,
        amountOff: input.amountOff,
        percentOff: input.percentOff,
        maxRedemptions: input.maxRedemptions,
      });
      return { couponId: `coupon_${input.discountId}` };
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
    const before = session.lines.reduce(
      (sum, line) => sum + line.unitAmount * line.quantity,
      0,
    );
    return deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_paid_${paymentIntent}`,
        {
          id: session.id,
          amount_subtotal: before,
          amount_total: session.total,
          payment_intent: paymentIntent,
          metadata: { storeOrderId: orderId },
          shipping_cost: null,
          collected_information: null,
          discounts: session.coupon ? [{ coupon: session.coupon }] : [],
          total_details: {
            amount_discount: before - session.total,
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
  const notesOf = async (orderId: string) =>
    (
      await db
        .select({ message: schema.storeOrderEvents.message })
        .from(schema.storeOrderEvents)
        .where(eq(schema.storeOrderEvents.orderId, orderId))
    ).map((row) => row.message);
  const ticketRow = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.id, id));
    assert.ok(row);
    return row;
  };

  const human = { elapsedMs: 8_000 };

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
      promotionCodes: true,
    });
    const admin = await signup("options-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const slug = `options-${suffix}`;
    const startsAt = new Date(Date.now() + 10 * day);
    const event = await ok(
      await call("POST", "/api/admin/community/events", admin.cookie, {
        audience: "anyone",
        slug,
        title: `Summit ${suffix}`,
        summary: "A day of talks.",
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + 8 * hour).toISOString(),
        timeZone: "Europe/London",
        place: "in_person",
        venueName: "The Hall",
        address: "1 High Street, London",
        capacity: 40,
      }),
      201,
    );
    eventIds.push(event.id);
    const ticketsPath = `/api/admin/events/${event.id}/tickets`;
    const questions = [
      {
        id: "diet",
        label: "Dietary needs",
        kind: "choice",
        options: ["None", "Vegetarian", "Vegan"],
        required: true,
        per: "ticket",
      },
      { id: "company", label: "Company", kind: "text", per: "order" },
    ];
    const settings = {
      groupDiscount: { minTickets: 3, percentOff: 10 },
      bookingFee: { fixed: 100, percent: 2.5 },
      transfers: true,
      cancellation: { hoursBefore: 48 },
      questions,
    };

    /* Admin: options saved with the tiers ---------------------------------- */

    // A choice needs two answers to choose from.
    assert.equal(
      (
        await call("PUT", ticketsPath, admin.cookie, {
          baseUpdatedAt: null,
          tiers: [{ name: "Standard", price: 2000 }],
          settings: {
            ...settings,
            questions: [{ ...questions[0], options: ["Only"] }],
          },
        })
      ).status,
      400,
    );
    const saved = await ok(
      await call("PUT", ticketsPath, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [
          { name: "Standard", price: 2000 },
          { name: "VIP", price: 5000 },
          { name: "Community", price: 0 },
        ],
        settings,
      }),
    );
    assert.deepEqual(saved.settings.groupDiscount, settings.groupDiscount);
    assert.deepEqual(saved.settings.bookingFee, settings.bookingFee);
    assert.deepEqual(saved.settings.cancellation, { hoursBefore: 48 });
    assert.deepEqual(
      saved.settings.questions.map((question: Json) => [
        question.id,
        question.per,
        question.required,
        question.options.length,
      ]),
      [
        ["diet", "ticket", true, 3],
        ["company", "order", false, 0],
      ],
    );
    const [standard, vip, community] = saved.tiers as Json[];
    assert.ok(standard && vip && community);

    /* Discount codes for the event ----------------------------------------- */

    const discountsPath = "/api/admin/store/discounts";
    const listed = await ok(await call("GET", discountsPath, admin.cookie));
    const open = listed.events.find((each: Json) => each.id === event.id);
    assert.ok(open, "the event is offered under Only for");
    assert.deepEqual(
      open.tiers.map((tier: Json) => tier.name),
      ["Standard", "VIP", "Community"],
    );
    // Tiers need their event; another event's tiers are refused.
    assert.equal(
      (
        await call("POST", discountsPath, admin.cookie, {
          code: `NOEV${suffix}`,
          kind: "percent",
          value: 10,
          tierIds: [vip.id],
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", discountsPath, admin.cookie, {
          code: `ODD${suffix}`,
          kind: "percent",
          value: 10,
          eventId: event.id,
          tierIds: ["tier-of-another-event"],
        })
      ).status,
      400,
    );
    const vipCode = `VIP${suffix}`.toUpperCase();
    const made = await ok(
      await call("POST", discountsPath, admin.cookie, {
        code: vipCode,
        kind: "percent",
        value: 20,
        eventId: event.id,
        tierIds: [vip.id],
      }),
      201,
    );
    assert.deepEqual(made.event, { id: event.id, title: event.title });
    assert.deepEqual(made.tiers, [{ id: vip.id, name: "VIP" }]);
    const shopCode = `SHOP${suffix}`.toUpperCase();
    await ok(
      await call("POST", discountsPath, admin.cookie, {
        code: shopCode,
        kind: "percent",
        value: 10,
      }),
      201,
    );
    const compCode = `COMP${suffix}`.toUpperCase();
    await ok(
      await call("POST", discountsPath, admin.cookie, {
        code: compCode,
        kind: "percent",
        value: 100,
        eventId: event.id,
        tierIds: [standard.id],
        maxRedemptions: 1,
      }),
      201,
    );
    // The cart refuses an event's code, and the shop's code blocks skip it.
    const cart = await call("PUT", "/api/store/cart/discount", undefined, {
      code: vipCode,
    });
    assert.equal(cart.status, 400);
    assert.match((await cart.json()).error.message, /event's tickets/);
    const usable = await usableDiscounts(db)([vipCode, shopCode]);
    assert.deepEqual([...usable.keys()], [shopCode]);

    /* The event's page: what it prices ------------------------------------- */

    const shown = (await ok(await call("GET", `/api/events/${slug}/tickets`)))
      .tickets;
    assert.deepEqual(shown.fee, { fixed: 100, percent: 2.5 });
    assert.deepEqual(shown.groupDiscount, settings.groupDiscount);
    assert.equal(shown.takesCodes, true, "a code box: the event has codes");
    assert.equal(shown.transfers, true);
    assert.deepEqual(shown.cancellation, { hoursBefore: 48 });
    assert.equal(shown.questions.length, 2);
    assert.equal(shown.discount, null);
    const withCode = (code: string) =>
      call("GET", `/api/events/${slug}/tickets?code=${code}`).then(
        async (response) => (await ok(response)).tickets,
      );
    const coded = await withCode(vipCode.toLowerCase());
    assert.deepEqual(coded.discount, {
      code: vipCode,
      kind: "percent",
      value: 20,
      tierIds: [vip.id],
      minimum: null,
    });
    assert.equal(coded.codeIssue, null);
    assert.equal((await withCode(shopCode)).discount, null);
    assert.equal(
      (await withCode(shopCode)).codeIssue,
      "That code isn't for these tickets",
    );
    assert.equal((await withCode("NOPE")).codeIssue, "That code isn't valid");

    /* Paid: the code, the fee, the answers --------------------------------- */

    const buyer = {
      name: "Grace Hopper",
      email: `grace-${suffix}@example.com`,
    };
    const checkout = (body: Json) =>
      call("POST", `/api/events/${slug}/checkout`, undefined, {
        ...human,
        buyer,
        ...body,
      });
    // Ticket 1's answer is needed; a named ticket 2's too.
    const unanswered = await checkout({
      lines: [{ tierId: vip.id, quantity: 1 }],
      attendees: [{ name: "", email: "", answers: {} }],
    });
    assert.equal(unanswered.status, 400);
    assert.match((await unanswered.json()).error.message, /Dietary needs/);
    const secondUnanswered = await checkout({
      lines: [{ tierId: standard.id, quantity: 2 }],
      attendees: [
        { name: "", email: "", answers: { diet: "Vegan" } },
        { name: "Sam Lee", email: `sam-${suffix}@example.com`, answers: {} },
      ],
    });
    assert.equal(secondUnanswered.status, 400);
    assert.match((await secondUnanswered.json()).error.message, /^Ticket 2:/);
    assert.equal(
      (
        await checkout({
          lines: [{ tierId: vip.id, quantity: 1 }],
          attendees: [{ name: "", email: "", answers: { diet: "Pizza" } }],
        })
      ).status,
      400,
      "a choice is one of its answers",
    );

    // VIP and Standard with the VIP code: 20% off the VIP only, and each
    // ticket's fee (£1 + 2.5%) on its price before the discount.
    const bought = await ok(
      await checkout({
        lines: [
          { tierId: vip.id, quantity: 1 },
          { tierId: standard.id, quantity: 1 },
        ],
        attendees: [
          { name: "", email: "", answers: { diet: "Vegan" } },
          { name: "", email: "", answers: {} },
        ],
        answers: { company: "Acme" },
        code: vipCode,
      }),
    );
    assert.equal(bought.kind, "pay");
    assert.equal(bought.total, 7000 - 1000 + 225 + 150);
    const [paidOrder] = await db
      .select()
      .from(schema.storeOrders)
      .where(
        sql`${schema.storeOrders.id} = (select ${schema.eventTickets.orderId} from ${schema.eventTickets} where ${schema.eventTickets.eventId} = ${event.id} and ${schema.eventTickets.orderId} is not null limit 1)`,
      );
    assert.ok(paidOrder);
    assert.equal(paidOrder.subtotal, 7000 + 375);
    assert.equal(paidOrder.discount, 1000);
    assert.equal(paidOrder.total, 6375);
    assert.deepEqual(paidOrder.promotionCodes, [vipCode]);
    const session = sessionOf(paidOrder.id);
    assert.deepEqual(
      session.lines.map((line) => line.unitAmount),
      [5225, 2150],
      "Stripe's lines carry the fee",
    );
    const coupon = coupons.find(
      (each) => `coupon_${each.discountId}` === session.coupon,
    );
    assert.deepEqual(
      coupon && [coupon.code, coupon.amountOff, coupon.maxRedemptions],
      [vipCode, 1000, 1],
      "the order's own coupon, for what was taken off",
    );
    const held = await ticketsOf({ orderId: paidOrder.id });
    const heldVip = held.find((row) => row.tierId === vip.id);
    const heldStandard = held.find((row) => row.tierId === standard.id);
    assert.ok(heldVip && heldStandard);
    assert.deepEqual(
      [heldVip.price, heldVip.fee, heldVip.discountCode],
      [4000, 225, vipCode],
    );
    assert.deepEqual(
      [heldStandard.price, heldStandard.fee, heldStandard.discountCode],
      [2000, 150, null],
    );
    assert.deepEqual(heldVip.answers, { company: "Acme", diet: "Vegan" });
    assert.deepEqual(heldStandard.answers, { company: "Acme" });
    await paid(paidOrder.id, `pi_options_${suffix}`);
    const [afterPaid] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, paidOrder.id));
    assert.equal(afterPaid?.status, "paid");
    assert.deepEqual(
      afterPaid?.promotionCodes,
      [vipCode],
      "the webhook keeps the code Stripe only knows as a coupon",
    );
    const counted = await ok(await call("GET", ticketsPath, admin.cookie));
    const vipRow = counted.codes.find((each: Json) => each.code === vipCode);
    assert.deepEqual(vipRow && [vipRow.tiers, vipRow.used], [["VIP"], 1]);

    // Three Standard with the VIP code: it's not for them, so the group
    // discount (10%) applies and no code is kept.
    const group = await ok(
      await checkout({
        lines: [{ tierId: standard.id, quantity: 3 }],
        attendees: [{ name: "", email: "", answers: { diet: "None" } }],
        code: vipCode,
      }),
    );
    assert.equal(group.kind, "pay");
    assert.equal(group.total, 6000 - 600 + 450);
    const groupCoupon = coupons.at(-1);
    assert.deepEqual(groupCoupon && [groupCoupon.code, groupCoupon.amountOff], [
      "Group discount",
      600,
    ]);

    // A code that makes them free: no fee, nothing to pay, its use counted.
    const comped = await tickets.checkout(
      slug,
      {
        ...human,
        buyer: { name: "Ada Lovelace", email: `ada-${suffix}@example.com` },
        lines: [{ tierId: standard.id, quantity: 1 }],
        attendees: [{ name: "", email: "", answers: { diet: "None" } }],
        answers: {},
        code: compCode,
      },
      null,
    );
    assert.equal(comped.kind, "free");
    const compUsed = (
      await ok(await call("GET", discountsPath, admin.cookie))
    ).discounts.find((each: Json) => each.code === compCode);
    assert.equal(compUsed?.used, 1);
    assert.equal(
      (
        await checkout({
          lines: [{ tierId: standard.id, quantity: 1 }],
          attendees: [{ name: "", email: "", answers: { diet: "None" } }],
          code: compCode,
        })
      ).status,
      409,
      "a code used up says so",
    );

    /* A code's limit counts checkouts still being paid for ----------------- */

    const oneCode = `ONE${suffix}`.toUpperCase();
    await ok(
      await call("POST", discountsPath, admin.cookie, {
        code: oneCode,
        kind: "percent",
        value: 10,
        eventId: event.id,
        tierIds: [vip.id],
        maxRedemptions: 1,
      }),
      201,
    );
    const vipWith = (name: string) =>
      checkout({
        buyer: { name, email: `${name.toLowerCase()}-${suffix}@example.com` },
        lines: [{ tierId: vip.id, quantity: 1 }],
        attendees: [{ name: "", email: "", answers: { diet: "None" } }],
        code: oneCode,
      });
    const holding = await ok(await vipWith("Kay"));
    assert.equal(holding.total, 5000 - 500 + 225);
    const refused = await vipWith("Lee");
    assert.equal(refused.status, 409, "the first checkout holds its one use");
    assert.match((await refused.json()).error.message, /used up/);
    assert.equal(
      (await withCode(oneCode)).codeIssue,
      "That code has been used up",
    );
    // Its hold lapses unpaid: the use is free again.
    await db
      .update(schema.storeOrders)
      .set({ reservedUntil: new Date(Date.now() - 60_000) })
      .where(eq(schema.storeOrders.id, holding.orderId));
    const taken = await ok(await vipWith("Lee"));
    await paid(taken.orderId, `pi_one_b_${suffix}`);
    // The first is paid after all: the sale stands, and its order says so.
    await paid(holding.orderId, `pi_one_a_${suffix}`);
    const [latePaid] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, holding.orderId));
    assert.equal(latePaid?.status, "paid");
    assert.ok(
      (await notesOf(holding.orderId)).some((message) =>
        /used 2 times, past its limit of 1/.test(message),
      ),
      "the order paid past the code's limit is noted",
    );
    assert.ok(
      !(await notesOf(taken.orderId)).some((message) =>
        /past its limit/.test(message),
      ),
    );

    /* Free tickets, one named later ---------------------------------------- */

    sent.length = 0;
    const free = await tickets.checkout(
      slug,
      {
        ...human,
        buyer,
        lines: [{ tierId: community.id, quantity: 2 }],
        attendees: [
          { name: "", email: "", answers: { diet: "Vegetarian" } },
          { name: "", email: "", answers: {} },
        ],
        answers: { company: "Navy" },
      },
      null,
    );
    assert.ok(free.kind === "free");
    assert.match(
      JSON.stringify(sent),
      /put the attendee.s name on it/,
      "the email says unnamed tickets can be named",
    );
    const [mine, spare] = free.tickets;
    assert.ok(mine && spare);
    const pass = await ok(await call("GET", `/api/${mine.href.slice(1)}`));
    assert.equal(pass.fee, 0);
    assert.deepEqual(
      pass.answers.map((answer: Json) => [answer.label, answer.value]),
      [
        ["Dietary needs", "Vegetarian"],
        ["Company", "Navy"],
      ],
    );
    assert.deepEqual(
      pass.questions.map((question: Json) => question.id),
      ["diet"],
      "a holder answers the attendee's questions",
    );
    assert.equal(pass.editable, true);
    assert.equal(pass.transferable, true);
    assert.equal(pass.cancellation.refund, 0);
    assert.equal(pass.cancelHours, 48);

    // The spare is named, and answered, later.
    const sparePath = `/api/${spare.href.slice(1)}`;
    assert.equal(
      (
        await call("PATCH", sparePath, undefined, {
          name: "Sam Lee",
          answers: {},
        })
      ).status,
      400,
    );
    const named = await ok(
      await call("PATCH", sparePath, undefined, {
        name: "Sam Lee",
        answers: { diet: "None" },
      }),
    );
    assert.equal(named.name, "Sam Lee");
    assert.deepEqual(
      named.answers.map((answer: Json) => answer.value),
      ["None", "Navy"],
      "the order's answers stay",
    );

    /* Passing one on ------------------------------------------------------- */

    const minePath = `/api/${mine.href.slice(1)}`;
    // The app here sends no email, so it can't pass a ticket on.
    assert.equal(
      (
        await call("POST", `${minePath}/transfer`, undefined, {
          name: "Lin Wei",
          email: `lin-${suffix}@example.com`,
        })
      ).status,
      503,
    );
    const status = (expected: number) => (error: unknown) =>
      (error as { status?: number }).status === expected;
    await assert.rejects(
      tickets.transferTicket(tokenOf(mine.href), {
        name: "Grace",
        email: buyer.email,
      }),
      status(400),
      "passing it to its own holder",
    );
    sent.length = 0;
    const moved = await tickets.transferTicket(tokenOf(mine.href), {
      name: "Lin Wei",
      email: `LIN-${suffix}@example.com`,
    });
    assert.equal(moved.sentTo, `lin-${suffix}@example.com`);
    const gone = await call("GET", minePath);
    assert.equal(gone.status, 410);
    assert.equal((await gone.json()).error.message, ticketPassedOnMessage);
    assert.equal((await call("GET", `${minePath}/qr.gif`)).status, 404);
    const [mineRow] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.email, `lin-${suffix}@example.com`));
    assert.equal(mineRow?.version, 1);
    const newPath = `/api${ticketHref(env.BETTER_AUTH_SECRET, mineRow?.id ?? "", 1)}`;
    const theirs = await ok(await call("GET", newPath));
    assert.equal(theirs.name, "Lin Wei");
    assert.deepEqual(
      theirs.answers.map((answer: Json) => answer.label),
      ["Company"],
      "their own answers are theirs to give",
    );
    assert.deepEqual(
      sent.map((message) => message.email).sort(),
      [buyer.email, `lin-${suffix}@example.com`].sort(),
      "the new holder gets it, the old one hears it went",
    );

    /* Cancelling ----------------------------------------------------------- */

    const cancelled = await ok(
      await call("POST", `${sparePath}/cancel`, undefined, {}),
    );
    assert.equal(cancelled.refund, 0);
    const voided = await ok(await call("GET", sparePath));
    assert.equal(voided.status, "void");
    assert.equal(voided.voidReason, "This ticket was cancelled.");
    assert.equal(
      (await call("POST", `${sparePath}/cancel`, undefined, {})).status,
      409,
    );
    // A paid one is refunded its price, not its fee.
    const standardHref = ticketHref(env.BETTER_AUTH_SECRET, heldStandard.id);
    const vipHref = ticketHref(env.BETTER_AUTH_SECRET, heldVip.id);
    refunds.length = 0;
    const refunded = await ok(
      await call("POST", `/api${standardHref}/cancel`, undefined, {}),
    );
    assert.equal(refunded.refund, 2000);
    assert.deepEqual(
      refunds.map((each) => [each.amount, each.key]),
      [[2000, `ticket-cancel-${heldStandard.id}`]],
    );
    const [vipStill] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.id, heldVip.id));
    assert.equal(vipStill?.status, "valid", "the rest of the order stands");

    /* Passed on: a new code, and off the buyer's order page ---------------- */

    const pair = await ok(
      await checkout({
        buyer: { name: "Max Planck", email: `max-${suffix}@example.com` },
        lines: [{ tierId: standard.id, quantity: 2 }],
        attendees: [
          { name: "", email: "", answers: { diet: "None" } },
          {
            name: "Nia Long",
            email: `nia-${suffix}@example.com`,
            answers: { diet: "Vegan" },
          },
        ],
      }),
    );
    assert.equal(pair.total, 4000 + 300);
    await paid(pair.orderId, `pi_pair_${suffix}`);
    const pairRows = await ticketsOf({ orderId: pair.orderId });
    const kept = pairRows.find((row) => row.name === "Max Planck");
    const given = pairRows.find((row) => row.name === "Nia Long");
    assert.ok(kept && given);
    sent.length = 0;
    await tickets.transferTicket(
      ticketToken(env.BETTER_AUTH_SECRET, given.id),
      {
        name: "Omar Diaz",
        email: `omar-${suffix}@example.com`,
      },
    );
    const givenNow = await ticketRow(given.id);
    assert.equal(givenNow.version, 1);
    assert.notEqual(givenNow.code, given.code, "a new door code");
    assert.match(
      JSON.stringify(sent),
      new RegExp(`its old code \\(${given.code}\\) doesn't get in`),
      "its last holder hears the old code is gone",
    );
    const completion = await ok(
      await call(
        "GET",
        `/api/store/orders/session/${sessionOf(pair.orderId).id}`,
      ),
    );
    assert.deepEqual(
      (completion.items[0].tickets as Json[])
        .map((each) => [each.name, each.passedOn, each.href === null])
        .sort((a, b) => Number(a[1]) - Number(b[1])),
      [
        ["Max Planck", false, false],
        ["", true, true],
      ],
      "the buyer's order page doesn't open the ticket they passed on",
    );

    /* Cancelling never refunds an order in full under its other tickets ---- */

    // A refund by amount took most of the order back: cancelling one now
    // would refund it in full and void the other, so it isn't refunded.
    await db
      .update(schema.storeOrders)
      .set({ amountRefunded: 3000, status: "partially_refunded" })
      .where(eq(schema.storeOrders.id, pair.orderId));
    refunds.length = 0;
    const keptCancel = await ok(
      await call(
        "POST",
        `/api${ticketHref(env.BETTER_AUTH_SECRET, kept.id)}/cancel`,
        undefined,
        {},
      ),
    );
    assert.equal(keptCancel.refund, 0);
    assert.equal(refunds.length, 0, "nothing asked of Stripe");
    assert.equal((await ticketRow(given.id)).status, "valid", "it stands");
    assert.ok(
      (await notesOf(pair.orderId)).some((message) =>
        /\(Max Planck\) was cancelled from its page and is owed £20\.00, but only £13\.00 .* wasn't refunded/.test(
          message,
        ),
      ),
    );
    // The last ticket standing gets what's left, noted before Stripe's asked.
    const lastCancel = await ok(
      await call(
        "POST",
        `/api${ticketHref(env.BETTER_AUTH_SECRET, given.id, 1)}/cancel`,
        undefined,
        {},
      ),
    );
    assert.equal(lastCancel.refund, 1300);
    assert.deepEqual(
      refunds.map((each) => [each.amount, each.key]),
      [[1300, `ticket-cancel-${given.id}`]],
    );
    assert.ok(
      (await notesOf(pair.orderId)).some((message) =>
        /\(Omar Diaz\) was cancelled from its page and is owed £13\.00: asking Stripe to refund it$/.test(
          message,
        ),
      ),
    );

    /* A holder's changes are rate-limited ---------------------------------- */

    const spares = await tickets.checkout(
      slug,
      {
        ...human,
        buyer: { name: "Rae Smith", email: `rae-${suffix}@example.com` },
        lines: [{ tierId: community.id, quantity: 4 }],
        attendees: [
          { name: "", email: "", answers: { diet: "None" } },
          { name: "", email: "", answers: {} },
          { name: "", email: "", answers: {} },
          { name: "", email: "", answers: {} },
        ],
        answers: {},
      },
      null,
    );
    assert.ok(spares.kind === "free");
    const [one, two, three, four] = spares.tickets;
    assert.ok(one && two && three && four);
    const passOn = (href: string, ip: string) =>
      app.request(`/api${href}/transfer`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: env.APP_ORIGIN,
          [CLIENT_IP_HEADER]: ip,
        },
        body: JSON.stringify({
          name: "Someone",
          email: `target-${suffix}@example.com`,
        }),
      });
    // From one address, ten an hour whatever the ticket (this app can't
    // send email, so the ones let through stop at 503).
    const here = testIp();
    const statuses: number[] = [];
    for (const each of [one, one, one, two, two, two, three, three, three])
      statuses.push((await passOn(each.href, here)).status);
    statuses.push((await passOn(four.href, here)).status);
    statuses.push((await passOn(four.href, here)).status);
    assert.deepEqual(statuses, [...Array(10).fill(503), 429]);
    // One link, three a day from anywhere.
    assert.equal((await passOn(one.href, testIp())).status, 429);
    // A link that isn't the ticket's current one (an old holder's, or one
    // made up) spends only its own budget, never the holder's.
    const token = four.href.split("/").pop() ?? "";
    const id = token.split(".")[0];
    const forged: number[] = [];
    for (let tries = 0; tries < 4; tries++)
      forged.push((await passOn(`/tickets/${id}.7.forged`, testIp())).status);
    assert.equal(forged.at(-1), 429);
    assert.equal((await passOn(four.href, testIp())).status, 503);

    // Inside the cut-off, it can't be cancelled.
    await db
      .update(schema.communityEvents)
      .set({ startsAt: new Date(Date.now() + 24 * hour) })
      .where(eq(schema.communityEvents.id, event.id));
    const late = await ok(await call("GET", `/api${vipHref}`));
    assert.equal(late.cancellation, null);
    assert.equal(
      (await call("POST", `/api${vipHref}/cancel`, undefined, {})).status,
      409,
    );

    // Transfers switched off.
    const current = await ok(await call("GET", ticketsPath, admin.cookie));
    await ok(
      await call("PUT", ticketsPath, admin.cookie, {
        baseUpdatedAt: current.updatedAt,
        tiers: current.tiers.map((tier: Json) => ({
          id: tier.id,
          name: tier.name,
          price: tier.price,
        })),
        settings: { ...settings, transfers: false },
      }),
    );
    await assert.rejects(
      tickets.transferTicket(tokenOf(vipHref), {
        name: "Someone",
        email: `someone-${suffix}@example.com`,
      }),
      status(409),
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
      .delete(schema.storeDiscounts)
      .where(
        sql`${schema.storeDiscounts.code} like ${`%${suffix.toUpperCase()}`}`,
      );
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
