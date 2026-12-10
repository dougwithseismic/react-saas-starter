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
import {
  ticketToken,
  waitlistToken,
} from "../../src/modules/events/ticket-links.js";
import { createTickets } from "../../src/modules/events/tickets.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

/*
 * Ticket options, part B2b (PRD 147), against a database, with Stripe
 * faked and its webhook fed signed fixtures (never Stripe, never Resend):
 * a members' tier shown to everyone and sold only to a signed-in member;
 * tiers that need the host's yes, free ones requested and a paid one's
 * card only authorised (charged on a yes, released on a no or after the
 * 7 days); a sold-out event's waitlist, its first in line offered a freed
 * place for 24 hours (held for them, passed on when it lapses or they
 * leave); and a cancelled event's requests released, its holders told
 * once, and every paid order refunded in full, never twice.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const webhookSecret = "whsec_starter_event_tickets_b2b_test";
function sign(payload: string) {
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/stripe/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
function stripeEvent(
  name: string,
  id: string,
  object: Record<string, unknown>,
) {
  const event = fixture(name);
  event.id = id;
  event.created = Math.floor(Date.now() / 1000);
  Object.assign(event.data.object, object);
  return JSON.stringify(event);
}

const hour = 3_600_000;
const day = 24 * hour;

test("event tickets B2b: members' tiers, approval, the waitlist, a cancelled event's refunds", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_event_tickets_b2b",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_event_tickets_b2b",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  const sessions: {
    id: string;
    orderId: string;
    total: number;
    captureLater: boolean;
    email: string | null;
    paymentIntent?: string;
  }[] = [];
  const refunds: { paymentIntent: string; amount: number; key?: string }[] = [];
  const captured: { paymentIntentId: string; idempotencyKey: string }[] = [];
  const released: { paymentIntentId: string; idempotencyKey: string }[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      const id = `cs_test_b2b_${suffix}_${sessions.length + 1}`;
      sessions.push({
        id,
        orderId: input.orderId,
        total: input.lines.reduce(
          (sum, line) => sum + line.unitAmount * line.quantity,
          0,
        ),
        captureLater: !!input.captureLater,
        email: input.email ?? null,
      });
      return { id, clientSecret: `${id}_secret_test` };
    },
    async expireSession() {
      return "expired";
    },
    async createDiscount(input) {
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
        id: `re_b2b_${suffix}_${refunds.length}`,
        status: "pending",
        amount: input.amount,
      };
    },
    async capturePayment(input) {
      captured.push(input);
    },
    async cancelPayment(input) {
      released.push(input);
    },
  };
  // The session a payment was made in, as Stripe would read it back once
  // an authorised card is charged: paid in full.
  const sessionObject = (orderId: string, paymentStatus: string) => {
    const session = sessions.find((each) => each.orderId === orderId);
    assert.ok(session, "a Stripe session was made for the order");
    const object = fixture("checkout.session.completed.store").data.object;
    return {
      ...object,
      id: session.id,
      customer_details: { ...object.customer_details, email: session.email },
      payment_status: paymentStatus,
      amount_subtotal: session.total,
      amount_total: session.total,
      payment_intent: session.paymentIntent ?? null,
      metadata: { storeOrderId: orderId },
      shipping_cost: null,
      collected_information: null,
      discounts: [],
      total_details: { amount_discount: 0, amount_shipping: 0, amount_tax: 0 },
    };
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
    async sessionForPayment(paymentIntentId) {
      const session = sessions.find(
        (each) => each.paymentIntent === paymentIntentId,
      );
      // biome-ignore lint/suspicious/noExplicitAny: a fixture as Stripe's type
      return session ? (sessionObject(session.orderId, "paid") as any) : null;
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
  // The same tickets with a sender and a log to read.
  const warned: Record<string, unknown>[] = [];
  const tickets = createTickets(db, {
    ...ticketDeps,
    logger: {
      warn: (details, message) => warned.push({ ...details, message }),
    },
  });

  const users: string[] = [];
  const eventIds: string[] = [];
  const courseId = `course_b2b_${suffix}`;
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
  const status = (code: number) => (error: unknown) =>
    (error as { status?: number }).status === code;
  const ticketsOf = (where: { orderId?: string; eventId?: string }) =>
    db
      .select()
      .from(schema.eventTickets)
      .where(
        where.orderId
          ? eq(schema.eventTickets.orderId, where.orderId)
          : eq(schema.eventTickets.eventId, where.eventId ?? ""),
      );
  const orderOf = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, id));
    assert.ok(row);
    return row;
  };
  const eventRow = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.communityEvents)
      .where(eq(schema.communityEvents.id, id));
    assert.ok(row);
    return row;
  };
  const waiterRow = async (eventId: string, email: string) => {
    const [row] = await db
      .select()
      .from(schema.eventTicketWaitlist)
      .where(
        and(
          eq(schema.eventTicketWaitlist.eventId, eventId),
          eq(schema.eventTicketWaitlist.email, email),
        ),
      );
    assert.ok(row);
    return row;
  };
  const mailTo = (email: string) => sent.filter((each) => each.email === email);
  const human = { elapsedMs: 8_000 };
  const buyer = (name: string) => ({
    name: `${name} Buyer`,
    email: `${name.toLowerCase()}-${suffix}@example.com`,
  });

  try {
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
      promotionCodes: true,
    });
    const admin = await signup("b2b-admin");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    const member = await signup("b2b-member");
    const outsider = await signup("b2b-outsider");
    await db.insert(schema.courses).values({
      id: courseId,
      slug: `b2b-course-${suffix}`,
      title: `Course ${suffix}`,
    });
    await db.insert(schema.courseEnrolments).values({
      id: crypto.randomUUID(),
      courseId,
      userId: member.id,
      source: "admin",
    });

    async function makeEvent(slug: string, capacity: number) {
      const startsAt = new Date(Date.now() + 10 * day);
      const event = await ok(
        await call("POST", "/api/admin/community/events", admin.cookie, {
          audience: "anyone",
          slug,
          title: `Night ${slug}`,
          summary: "An evening of talks.",
          startsAt: startsAt.toISOString(),
          endsAt: new Date(startsAt.getTime() + 3 * hour).toISOString(),
          timeZone: "Europe/London",
          place: "in_person",
          venueName: "The Hall",
          address: "1 High Street, London",
          capacity,
        }),
        201,
      );
      eventIds.push(event.id);
      return event as Json;
    }

    /* Members' tiers and approval: saved --------------------------------- */

    const slug = `b2b-${suffix}`;
    const event = await makeEvent(slug, 40);
    const ticketsPath = `/api/admin/events/${event.id}/tickets`;
    // A course that isn't one is refused.
    assert.equal(
      (
        await call("PUT", ticketsPath, admin.cookie, {
          baseUpdatedAt: null,
          tiers: [
            { name: "Members", price: 0, members: { course: "no-such" } },
          ],
        })
      ).status,
      400,
    );
    const saved = await ok(
      await call("PUT", ticketsPath, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [
          { name: "Members", price: 0, members: { course: courseId } },
          { name: "Ask", price: 0, approval: true },
          { name: "Paid ask", price: 3000, approval: true },
          { name: "Standard", price: 1000 },
        ],
      }),
    );
    assert.deepEqual(
      saved.tiers.map((tier: Json) => [tier.name, tier.members, tier.approval]),
      [
        ["Members", { course: courseId }, false],
        ["Ask", null, true],
        ["Paid ask", null, true],
        ["Standard", null, false],
      ],
    );
    assert.deepEqual(
      saved.memberChoices.courses.find((each: Json) => each.id === courseId),
      { id: courseId, name: `Course ${suffix}` },
    );
    const [membersTier, askTier, paidAskTier, standardTier] = saved.tiers.map(
      (tier: Json) => tier.id as string,
    );

    /* Members' tiers ------------------------------------------------------ */

    // Shown to everyone, with whose it is.
    const signedOut = await ok(
      await call("GET", `/api/events/${slug}/tickets`),
    );
    const shown = signedOut.tickets.tiers.find(
      (tier: Json) => tier.id === membersTier,
    );
    assert.deepEqual(shown.members, {
      label: `For people on Course ${suffix}`,
      you: false,
    });
    assert.equal(
      (
        await ok(
          await call("GET", `/api/events/${slug}/tickets`, member.cookie),
        )
      ).tickets.tiers.find((tier: Json) => tier.id === membersTier).members.you,
      true,
    );
    // Bought only by a signed-in member.
    const membersLine = {
      lines: [{ tierId: membersTier, quantity: 1 }],
      ...human,
    };
    const refused = await call(
      "POST",
      `/api/events/${slug}/checkout`,
      undefined,
      {
        ...membersLine,
        buyer: buyer("Anon"),
      },
    );
    assert.equal(refused.status, 403);
    assert.match((await refused.json()).error.message, /sign in to buy it/);
    assert.equal(
      (
        await call("POST", `/api/events/${slug}/checkout`, outsider.cookie, {
          ...membersLine,
          buyer: buyer("Outsider"),
        })
      ).status,
      403,
    );
    const membered = await ok(
      await call("POST", `/api/events/${slug}/checkout`, member.cookie, {
        ...membersLine,
        buyer: buyer("Member"),
      }),
    );
    assert.equal(membered.kind, "free");

    /* Free tickets that need the host's yes ------------------------------ */

    // Bought on their own.
    await assert.rejects(
      tickets.checkout(slug, {
        lines: [
          { tierId: askTier, quantity: 1 },
          { tierId: standardTier, quantity: 1 },
        ],
        buyer: buyer("Mixed"),
        ...human,
      }),
      status(400),
    );
    const ask = (name: string, quantity = 1) =>
      tickets.checkout(slug, {
        lines: [{ tierId: askTier, quantity }],
        buyer: buyer(name),
        ...human,
      });
    const requested = await ask("Ana", 2);
    assert.equal(requested.kind, "requested");
    assert.ok(requested.kind === "requested");
    assert.equal(requested.count, 2);
    const until = new Date(requested.until).getTime();
    assert.ok(Math.abs(until - (Date.now() + 7 * day)) < 60_000);
    // Its footer says they asked, not that tickets were bought for them.
    assert.deepEqual(
      mailTo(buyer("Ana").email).map((each) => [
        each.subject,
        each.ticketReason,
      ]),
      [[`Your request for Night ${slug} is with the host`, "request"]],
    );
    const pendingAna = (await ticketsOf({ eventId: event.id })).filter(
      (row) => row.email === buyer("Ana").email,
    );
    assert.deepEqual(
      pendingAna.map((row) => row.status),
      ["pending", "pending"],
    );
    // Their places are kept while they wait, counted as waiting for the
    // host's yes, not as in checkout.
    let view = await ok(await call("GET", ticketsPath, admin.cookie));
    const askCounts = view.tiers.find((tier: Json) => tier.id === askTier);
    assert.deepEqual(
      [askCounts.sold, askCounts.held, askCounts.waiting, askCounts.offered],
      [0, 0, 2, 0],
    );
    assert.equal(view.waiting, 2);
    assert.equal(view.held, 0);
    await ask("Bo");
    await ask("Cy");
    view = await ok(await call("GET", ticketsPath, admin.cookie));
    assert.deepEqual(
      view.requests.map((each: Json) => [
        each.email,
        each.tickets.length,
        each.total,
      ]),
      [
        [buyer("Ana").email, 2, 0],
        [buyer("Bo").email, 1, 0],
        [buyer("Cy").email, 1, 0],
      ],
    );
    const requestOf = (email: string) =>
      view.requests.find((each: Json) => each.email === email).id as string;
    const answer = (requestId: string, said: "approve" | "decline") =>
      call(
        "POST",
        `${ticketsPath}/requests/${requestId}/${said}`,
        admin.cookie,
      );
    // Only an admin answers.
    assert.equal(
      (
        await call(
          "POST",
          `${ticketsPath}/requests/${requestOf(buyer("Ana").email)}/approve`,
          member.cookie,
        )
      ).status,
      403,
    );
    const anaRequest = requestOf(buyer("Ana").email);
    assert.deepEqual(await ok(await answer(anaRequest, "approve")), {
      result: "approved",
      capturing: false,
    });
    assert.deepEqual(
      (await ticketsOf({ eventId: event.id }))
        .filter((row) => row.email === buyer("Ana").email)
        .map((row) => [row.status, row.approvalUntil]),
      [
        ["valid", null],
        ["valid", null],
      ],
    );
    // Answered once.
    assert.equal((await answer(anaRequest, "approve")).status, 404);
    assert.deepEqual(
      await ok(await answer(requestOf(buyer("Bo").email), "decline")),
      { result: "declined", capturing: false },
    );
    const [boTicket] = (await ticketsOf({ eventId: event.id })).filter(
      (row) => row.email === buyer("Bo").email,
    );
    assert.equal(boTicket?.status, "void");
    assert.equal(boTicket?.voidReason, "declined");
    // Not answered in 7 days: it lapses, and they're told.
    await db
      .update(schema.eventTickets)
      .set({ approvalUntil: new Date(Date.now() - 1000) })
      .where(eq(schema.eventTickets.email, buyer("Cy").email));
    await tickets.tick();
    const [cyTicket] = (await ticketsOf({ eventId: event.id })).filter(
      (row) => row.email === buyer("Cy").email,
    );
    assert.equal(cyTicket?.voidReason, "unanswered");
    assert.equal(
      mailTo(buyer("Cy").email).find(
        (each) => each.subject === `Your request for Night ${slug} lapsed`,
      )?.ticketReason,
      "request",
    );

    /* A paid ticket that needs the host's yes ---------------------------- */

    async function paidAsk(name: string, paymentIntent: string) {
      const made = await tickets.checkout(slug, {
        lines: [{ tierId: paidAskTier, quantity: 1 }],
        buyer: buyer(name),
        ...human,
      });
      assert.equal(made.kind, "pay");
      assert.ok(made.kind === "pay");
      assert.equal(made.approval, true);
      const session = sessions.find((each) => each.orderId === made.orderId);
      assert.ok(session);
      // Its card is only authorised.
      assert.equal(session.captureLater, true);
      session.paymentIntent = paymentIntent;
      await deliver(
        stripeEvent(
          "checkout.session.completed.store",
          `evt_authorised_${paymentIntent}`,
          {
            ...sessionObject(made.orderId, "unpaid"),
            payment_intent: paymentIntent,
          },
        ),
      );
      return made.orderId;
    }
    const piDee = `pi_b2b_dee_${suffix}`;
    const deeOrder = await paidAsk("Dee", piDee);
    assert.equal((await orderOf(deeOrder)).status, "processing");
    const [deePending] = await ticketsOf({ orderId: deeOrder });
    assert.equal(deePending?.status, "pending");
    assert.ok(deePending?.approvalUntil);
    view = await ok(await call("GET", ticketsPath, admin.cookie));
    const deeRequest = view.requests.find(
      (each: Json) => each.email === buyer("Dee").email,
    );
    assert.equal(deeRequest.total, 3000);
    assert.equal(deeRequest.charging, null);
    // Fewer places now than when it came in: refused before Stripe is
    // asked, so it's never charged only to be refunded as sold out.
    const setCapacity = (capacity: number) =>
      db
        .update(schema.communityEvents)
        .set({ capacity })
        .where(eq(schema.communityEvents.id, event.id));
    await setCapacity(1);
    const full = await answer(deeRequest.id, "approve");
    assert.equal(full.status, 409);
    assert.match((await full.json()).error.message, /enough places/);
    assert.equal(captured.length, 0);
    await setCapacity(40);
    // Yes: Stripe takes the payment, and its webhook makes the ticket.
    assert.deepEqual(await ok(await answer(deeRequest.id, "approve")), {
      result: "approved",
      capturing: true,
    });
    // Its key is this yes's: a retry after a failure gets its own.
    assert.equal(captured.length, 1);
    assert.equal(captured[0]?.paymentIntentId, piDee);
    assert.match(
      captured[0]?.idempotencyKey ?? "",
      new RegExp(`^ticket-approve-${deeOrder}-\\d+$`),
    );
    // Shown as being charged until Stripe's webhook pays the order.
    const chargingOf = async () =>
      (await ok(await call("GET", ticketsPath, admin.cookie))).requests.find(
        (each: Json) => each.email === buyer("Dee").email,
      )?.charging;
    assert.equal((await chargingOf()).late, false);
    // Half an hour without the webhook (its endpoint missing the payment
    // intent's events): said plainly, and logged once.
    await db
      .update(schema.eventTickets)
      .set({ approvedAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(schema.eventTickets.orderId, deeOrder));
    assert.equal((await chargingOf()).late, true);
    await tickets.tick();
    await tickets.tick();
    const lateWarnings = warned.filter((each) => each.orderId === deeOrder);
    assert.equal(lateWarnings.length, 1);
    assert.match(
      String(lateWarnings[0]?.message),
      /payment_intent\.succeeded and payment_intent\.canceled/,
    );
    // Not lapsed meanwhile: the payment was asked for.
    assert.equal(
      (await ticketsOf({ orderId: deeOrder }))[0]?.status,
      "pending",
    );
    await deliver(
      stripeEvent("payment_intent.succeeded.store", `evt_captured_${piDee}`, {
        id: piDee,
        metadata: { storeOrderId: deeOrder },
      }),
    );
    assert.equal((await orderOf(deeOrder)).status, "paid");
    assert.equal((await ticketsOf({ orderId: deeOrder }))[0]?.status, "valid");
    assert.equal(await chargingOf(), undefined);

    // No: the card's hold is released, and its webhook closes the order.
    const piEd = `pi_b2b_ed_${suffix}`;
    const edOrder = await paidAsk("Ed", piEd);
    view = await ok(await call("GET", ticketsPath, admin.cookie));
    assert.deepEqual(
      await ok(
        await answer(
          view.requests.find((each: Json) => each.email === buyer("Ed").email)
            .id,
          "decline",
        ),
      ),
      { result: "declined", capturing: false },
    );
    assert.deepEqual(released, [
      { paymentIntentId: piEd, idempotencyKey: `ticket-decline-${edOrder}` },
    ]);
    assert.equal(
      (await ticketsOf({ orderId: edOrder }))[0]?.voidReason,
      "declined",
    );
    await deliver(
      stripeEvent("payment_intent.canceled.store", `evt_released_${piEd}`, {
        id: piEd,
        metadata: { storeOrderId: edOrder },
      }),
    );
    assert.equal((await orderOf(edOrder)).status, "failed");

    /* The waitlist -------------------------------------------------------- */

    const small = await makeEvent(`b2b-small-${suffix}`, 1);
    await ok(
      await call("PUT", `/api/admin/events/${small.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [{ name: "Standard", price: 0 }],
        settings: { cancellation: { hoursBefore: 1 } },
      }),
    );
    const smallSlug = small.slug as string;
    const join = (name: string, extra: Json = {}) =>
      tickets.joinWaitlist(smallSlug, {
        name: `${name} Waiter`,
        email: buyer(name).email,
        ...human,
        ...extra,
      });
    // Not while there are tickets left.
    await assert.rejects(join("Early"), status(409));
    const bought = await tickets.checkout(smallSlug, {
      lines: [
        {
          tierId: (await tickets.adminView(small.id)).tiers[0]?.id ?? "",
          quantity: 1,
        },
      ],
      buyer: buyer("First"),
      ...human,
    });
    assert.equal(bought.kind, "free");
    const smallTier = (await tickets.adminView(small.id)).tiers[0]?.id ?? "";
    const visitor = async (offer?: string) =>
      tickets.forEvent(await eventRow(small.id), { offer });
    assert.equal((await visitor())?.waitlist, true);
    assert.deepEqual(await join("Fay"), { result: "joined" });
    assert.deepEqual(await join("Fay"), { result: "already" });
    assert.equal(
      mailTo(buyer("Fay").email).find(
        (each) =>
          each.subject === `You're on the waitlist for Night ${smallSlug}`,
      )?.ticketReason,
      "waitlist",
    );
    // A bot's sign-up is answered like any, and kept nowhere.
    assert.deepEqual(await join("Bot", { nickname: "bot" }), {
      result: "already",
    });
    assert.equal(
      (
        await db
          .select()
          .from(schema.eventTicketWaitlist)
          .where(eq(schema.eventTicketWaitlist.email, buyer("Bot").email))
      ).length,
      0,
    );
    await join("Gus");
    const fay = await waiterRow(small.id, buyer("Fay").email);
    const gus = await waiterRow(small.id, buyer("Gus").email);
    const fayLink = waitlistToken(env.BETTER_AUTH_SECRET, fay.id);
    const gusLink = waitlistToken(env.BETTER_AUTH_SECRET, gus.id);
    assert.equal((await visitor(gusLink))?.offer?.state, "waiting");

    // A place frees up: the first in line is offered it, and it's kept.
    const [firstTicket] = await ticketsOf({ eventId: small.id });
    assert.ok(firstTicket);
    await tickets.cancelTicket(
      ticketToken(env.BETTER_AUTH_SECRET, firstTicket.id),
    );
    assert.equal(
      (await waiterRow(small.id, buyer("Fay").email)).status,
      "offered",
    );
    assert.equal(
      (await waiterRow(small.id, buyer("Gus").email)).status,
      "waiting",
    );
    const offerMail = mailTo(buyer("Fay").email).find(
      (each) =>
        each.subject === `A place at Night ${smallSlug} is yours for 24 hours`,
    );
    assert.ok(offerMail);
    assert.equal(offerMail.ticketReason, "waitlist");
    assert.ok(offerMail.url?.includes(`?offer=${encodeURIComponent(fayLink)}`));
    const fayView = await visitor(fayLink);
    assert.equal(fayView?.offer?.state, "offered");
    assert.equal(fayView?.offer?.tierId, smallTier);
    // Held for them: nobody else can take it.
    await assert.rejects(
      tickets.checkout(smallSlug, {
        lines: [{ tierId: smallTier, quantity: 1 }],
        buyer: buyer("Late"),
        ...human,
      }),
      status(409),
    );
    // Its 24 hours run out: it lapses, and goes to the next.
    await db
      .update(schema.eventTicketWaitlist)
      .set({ offerUntil: new Date(Date.now() - 1000) })
      .where(eq(schema.eventTicketWaitlist.id, fay.id));
    await tickets.tick();
    assert.equal(
      (await waiterRow(small.id, buyer("Fay").email)).status,
      "lapsed",
    );
    assert.equal((await visitor(fayLink))?.offer?.state, "over");
    await assert.rejects(
      tickets.checkout(smallSlug, {
        lines: [{ tierId: smallTier, quantity: 1 }],
        buyer: buyer("Fay"),
        offer: fayLink,
        ...human,
      }),
      status(409),
    );
    assert.equal(
      (await waiterRow(small.id, buyer("Gus").email)).status,
      "offered",
    );
    // Their one kept ticket, bought with the link.
    await assert.rejects(
      tickets.checkout(smallSlug, {
        lines: [{ tierId: smallTier, quantity: 2 }],
        buyer: buyer("Gus"),
        offer: gusLink,
        ...human,
      }),
      status(400),
    );
    const gusBought = await tickets.checkout(smallSlug, {
      lines: [{ tierId: smallTier, quantity: 1 }],
      buyer: buyer("Gus"),
      offer: gusLink,
      ...human,
    });
    assert.equal(gusBought.kind, "free");
    assert.equal(
      (await waiterRow(small.id, buyer("Gus").email)).status,
      "bought",
    );
    // Leaving by the link; a link that isn't one is a 404.
    await join("Hal");
    const hal = await waiterRow(small.id, buyer("Hal").email);
    assert.deepEqual(
      await ok(
        await call(
          "POST",
          `/api/tickets/waitlist/${encodeURIComponent(waitlistToken(env.BETTER_AUTH_SECRET, hal.id))}/leave`,
        ),
      ),
      { left: true },
    );
    assert.equal(
      (await waiterRow(small.id, buyer("Hal").email)).status,
      "left",
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/tickets/waitlist/${encodeURIComponent(waitlistToken("another-secret-with-at-least-thirty-two-characters", hal.id))}/leave`,
        )
      ).status,
      404,
    );

    /* A cancelled event --------------------------------------------------- */

    // A request still waiting, and a paid one still authorised.
    await ask("Ivy");
    const piJo = `pi_b2b_jo_${suffix}`;
    const joOrder = await paidAsk("Jo", piJo);
    // Refund everyone is for a cancelled event.
    assert.equal(
      (await call("POST", `${ticketsPath}/refund`, admin.cookie)).status,
      409,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/community/events/${event.id}/cancel?applyTo=this&refundTickets=true`,
        admin.cookie,
      ),
    );
    // Requests are released, the card's hold too.
    const [ivyTicket] = (await ticketsOf({ eventId: event.id })).filter(
      (row) => row.email === buyer("Ivy").email,
    );
    assert.equal(ivyTicket?.voidReason, "event_cancelled");
    assert.ok(ivyTicket);
    // A request its cancel missed (made while the cancel was landing):
    // it can't be approved, and the tick ends it as the cancel would.
    await db
      .update(schema.eventTickets)
      .set({
        status: "pending",
        voidReason: null,
        voidedAt: null,
        approvalUntil: new Date(Date.now() + day),
      })
      .where(eq(schema.eventTickets.id, ivyTicket.id));
    const missed = await answer(ivyTicket.requestId ?? ivyTicket.id, "approve");
    assert.equal(missed.status, 409);
    assert.match((await missed.json()).error.message, /cancelled/);
    await tickets.tick();
    const [ivyEnded] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.id, ivyTicket.id));
    assert.equal(ivyEnded?.status, "void");
    assert.equal(ivyEnded?.voidReason, "event_cancelled");
    assert.equal(
      (await ticketsOf({ orderId: joOrder }))[0]?.voidReason,
      "event_cancelled",
    );
    assert.ok(
      released.some(
        (each) =>
          each.paymentIntentId === piJo &&
          each.idempotencyKey === `ticket-event-cancelled-${joOrder}`,
      ),
    );
    // Every paid order is refunded in full: Dee's 3000.
    assert.deepEqual(
      refunds.map((each) => [each.paymentIntent, each.amount, each.key]),
      [[piDee, 3000, `event-cancelled-${deeOrder}-0`]],
    );
    view = await ok(await call("GET", ticketsPath, admin.cookie));
    assert.equal(view.refundable, 1);
    await deliver(
      stripeEvent("charge.refunded.store", `evt_refund_${piDee}`, {
        payment_intent: piDee,
        amount: 3000,
        amount_captured: 3000,
        amount_refunded: 3000,
        refunded: true,
      }),
    );
    assert.equal(
      (await ticketsOf({ orderId: deeOrder }))[0]?.voidReason,
      "refunded",
    );
    // Asked again, nothing's refunded twice.
    assert.deepEqual(
      await ok(await call("POST", `${ticketsPath}/refund`, admin.cookie)),
      { refunded: 0, failed: 0, amount: 0, currency: "GBP" },
    );
    assert.equal(refunds.length, 1);
    // Holders who weren't told (the app here can't send email) are told by
    // the tick, once.
    await db
      .update(schema.communityEvents)
      .set({ cancelledAt: new Date(Date.now() - hour) })
      .where(eq(schema.communityEvents.id, event.id));
    await tickets.tick();
    await tickets.tick();
    const told = (email: string) =>
      mailTo(email).filter(
        (each) => each.subject === `Night ${slug} is cancelled`,
      ).length;
    assert.equal(told(buyer("Ana").email), 1);
    assert.equal(told(buyer("Member").email), 1);
    // A holder's tickets were bought for them: the footer's default.
    assert.equal(
      mailTo(buyer("Member").email).find(
        (each) => each.subject === `Night ${slug} is cancelled`,
      )?.ticketReason,
      undefined,
    );

    /* Paid after its request ended, or after its event was cancelled ------ */

    // What runs after the webhook's commit, given a moment.
    const soon = async (done: () => boolean) => {
      for (let tries = 0; tries < 100 && !done(); tries += 1)
        await new Promise((resolve) => setTimeout(resolve, 20));
      assert.ok(done());
    };
    const late = await makeEvent(`b2b-late-${suffix}`, 10);
    const lateSaved = await ok(
      await call("PUT", `/api/admin/events/${late.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [
          { name: "Paid ask", price: 2000, approval: true },
          { name: "Standard", price: 1500 },
        ],
      }),
    );
    const [lateAskTier, lateStandardTier] = lateSaved.tiers.map(
      (tier: Json) => tier.id as string,
    );
    const lateSlug = late.slug as string;
    const startPaying = async (
      name: string,
      tierId: string,
      paymentIntent: string,
    ) => {
      const made = await tickets.checkout(lateSlug, {
        lines: [{ tierId, quantity: 1 }],
        buyer: buyer(name),
        ...human,
      });
      assert.ok(made.kind === "pay");
      const session = sessions.find((each) => each.orderId === made.orderId);
      assert.ok(session);
      session.paymentIntent = paymentIntent;
      return made.orderId;
    };
    const completed = (orderId: string, paymentIntent: string, paid: string) =>
      deliver(
        stripeEvent(
          "checkout.session.completed.store",
          `evt_completed_${paymentIntent}`,
          { ...sessionObject(orderId, paid), payment_intent: paymentIntent },
        ),
      );
    // "Needs your yes" turned off while they paid: it's still a request,
    // as checkout made it.
    const piKit = `pi_b2b_kit_${suffix}`;
    const kitOrder = await startPaying("Kit", lateAskTier, piKit);
    await db
      .update(schema.eventTicketTiers)
      .set({ approval: false })
      .where(eq(schema.eventTicketTiers.id, lateAskTier));
    await completed(kitOrder, piKit, "unpaid");
    assert.equal(
      (await ticketsOf({ orderId: kitOrder }))[0]?.status,
      "pending",
    );
    await db
      .update(schema.eventTicketTiers)
      .set({ approval: true })
      .where(eq(schema.eventTicketTiers.id, lateAskTier));
    // Approved, then the event cancelled before Stripe's webhook came.
    const lateView = await ok(
      await call("GET", `/api/admin/events/${late.id}/tickets`, admin.cookie),
    );
    const kitRequest = lateView.requests.find(
      (each: Json) => each.email === buyer("Kit").email,
    );
    await ok(
      await call(
        "POST",
        `/api/admin/events/${late.id}/tickets/requests/${kitRequest.id}/approve`,
        admin.cookie,
      ),
    );
    // Two checkouts still open as it's cancelled: one asking, one paying.
    const piLu = `pi_b2b_lu_${suffix}`;
    const luOrder = await startPaying("Lu", lateAskTier, piLu);
    const piMo = `pi_b2b_mo_${suffix}`;
    const moOrder = await startPaying("Mo", lateStandardTier, piMo);
    await ok(
      await call(
        "POST",
        `/api/admin/community/events/${late.id}/cancel?applyTo=this`,
        admin.cookie,
      ),
    );
    // Kit's payment is taken all the same: nothing to issue, so it all
    // goes back.
    await deliver(
      stripeEvent("payment_intent.succeeded.store", `evt_captured_${piKit}`, {
        id: piKit,
        metadata: { storeOrderId: kitOrder },
      }),
    );
    assert.equal((await orderOf(kitOrder)).status, "paid");
    await soon(() =>
      refunds.some((each) => each.key === `ticket-unissued-${kitOrder}`),
    );
    assert.deepEqual(
      refunds
        .filter((each) => each.key === `ticket-unissued-${kitOrder}`)
        .map((each) => [each.paymentIntent, each.amount]),
      [[piKit, 2000]],
    );
    // Lu's card, authorised after: released, not asked.
    await completed(luOrder, piLu, "unpaid");
    assert.equal(
      (await ticketsOf({ orderId: luOrder }))[0]?.voidReason,
      "event_cancelled",
    );
    await soon(() =>
      released.some(
        (each) => each.idempotencyKey === `ticket-event-cancelled-${luOrder}`,
      ),
    );
    // Mo paid after: their ticket isn't issued, and it all goes back.
    await completed(moOrder, piMo, "paid");
    assert.equal(
      (await ticketsOf({ orderId: moOrder }))[0]?.voidReason,
      "event_cancelled",
    );
    await soon(() =>
      refunds.some((each) => each.key === `ticket-unissued-${moOrder}`),
    );

    /* No waitlist offer that can't be bought ------------------------------ */

    const pair = await makeEvent(`b2b-pair-${suffix}`, 2);
    const pairSaved = await ok(
      await call("PUT", `/api/admin/events/${pair.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [{ name: "Pair", price: 0, minPerOrder: 2 }],
      }),
    );
    const pairSlug = pair.slug as string;
    await tickets.checkout(pairSlug, {
      lines: [{ tierId: pairSaved.tiers[0].id, quantity: 2 }],
      buyer: buyer("Pat"),
      ...human,
    });
    assert.deepEqual(
      await tickets.joinWaitlist(pairSlug, {
        name: "Nia Waiter",
        email: buyer("Nia").email,
        ...human,
      }),
      { result: "joined" },
    );
    // One place frees up, but a Pair is two: nobody is offered it.
    const [patTicket] = await ticketsOf({ eventId: pair.id });
    await db
      .update(schema.eventTickets)
      .set({ status: "void", voidReason: "cancelled" })
      .where(eq(schema.eventTickets.id, patTicket?.id ?? ""));
    await tickets.tick();
    assert.equal(
      (await waiterRow(pair.id, buyer("Nia").email)).status,
      "waiting",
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
    await db.delete(schema.courses).where(eq(schema.courses.id, courseId));
    await db.delete(schema.storeSettings);
    if (settingsBefore)
      await db.insert(schema.storeSettings).values(settingsBefore);
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
