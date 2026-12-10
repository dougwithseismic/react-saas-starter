import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bookingClock, zonedDay } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import Stripe from "stripe";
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
import { createBookings } from "../../src/modules/bookings/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

/*
 * Bookings (PRD 153, part A), against a database, with Stripe faked and
 * its webhook fed signed fixtures (never Stripe, never Resend): an admin
 * setting the host's hours in their own time zone, booking types (a paid
 * one gets an unlisted store product of kind booking), time off; the
 * booking page's slots inside those hours; a free booking confirmed and
 * emailed with its meeting link and calendar file; two people racing for
 * one slot, one of them told it's gone; a paid booking held through
 * checkout and confirmed by the paid webhook; a lapsed checkout whose slot
 * was taken refunded when it's paid anyway (the host not told), and one
 * paid just as it lapsed kept held for its webhook; moving and cancelling
 * by the booking's link (a paid one refunded what was paid, tax
 * included, with the booker's name and reason kept off the order's
 * timeline), refused past the cut-off; a refund Stripe refuses asked for
 * again by the ticker with the same key, the booker told it's on its way
 * and the host told to check it; the host cancelling; no emails for a
 * session that's over; a read-only account seeing bookers masked and
 * changing nothing; and the store refusing a booking's product in a cart.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const webhookSecret = "whsec_starter_bookings_test";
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
const hostZone = "America/New_York";
/** A list's item that the test needs there. */
function nth<T>(list: readonly T[], index: number): T {
  const item = list[index];
  assert.ok(item !== undefined, `item ${index} is there`);
  return item;
}
const everyDay = (start: string, end: string) =>
  Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7"].map((weekday) => [
      weekday,
      [{ start, end }],
    ]),
  );

test("bookings: hours, types, slots, free and paid bookings, the race, moving and cancelling", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_bookings",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_bookings",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  const sessions: { id: string; orderId: string; total: number }[] = [];
  const refunds: { paymentIntent: string; amount: number; key?: string }[] = [];
  const refundTries: string[] = [];
  // Stripe never answers (after the SDK's own retries), turns the ask
  // away as one too many, or answers no.
  let refundFails: "no answer" | "rate limited" | "refused" | null = null;
  // While set, a refund waits for it: Stripe taking its time.
  let refundGate: Promise<void> | null = null;
  const expired: string[] = [];
  // Sessions paid just as the ticker asks Stripe to end them.
  const completed = new Set<string>();
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      const id = `cs_test_bookings_${suffix}_${sessions.length + 1}`;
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
      return completed.has(id) ? "complete" : "expired";
    },
    async createDiscount(input) {
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund(input) {
      refundTries.push(input.idempotencyKey ?? "");
      if (refundGate) await refundGate;
      if (refundFails === "no answer")
        throw new Stripe.errors.StripeConnectionError({
          message: "Request aborted due to timeout being reached (10000ms)",
        });
      if (refundFails === "rate limited")
        throw new Stripe.errors.StripeRateLimitError({
          message: "Too many requests hit the API too quickly.",
        });
      if (refundFails === "refused")
        throw new Stripe.errors.StripeInvalidRequestError({
          type: "invalid_request_error",
          message: "Charge has already been refunded.",
        });
      refunds.push({
        paymentIntent: input.paymentIntentId,
        amount: input.amount,
        key: input.idempotencyKey,
      });
      return {
        id: `re_bookings_${suffix}_${refunds.length}`,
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
  const bookingDeps = {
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
        bookings: createBookings(db, bookingDeps).orderSide,
      }),
    ),
  });
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, undefined, billing);
  // The same bookings with a sender to read: the routes' own send nothing
  // here (no Resend key), so their emails wait for this one's tick.
  const bookings = createBookings(db, bookingDeps);

  const users: string[] = [];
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
  async function signup(name: string, role?: string) {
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
  const sessionOf = (orderId: string) => {
    const found = sessions.find((session) => session.orderId === orderId);
    assert.ok(found, "a Stripe session was made for the order");
    return found;
  };
  /** Stripe's paid webhook, with any tax Stripe added on top. */
  const paid = (orderId: string, paymentIntent: string, tax = 0) => {
    const session = sessionOf(orderId);
    return deliver(
      stripeEvent(
        "checkout.session.completed.store",
        `evt_paid_${paymentIntent}`,
        {
          id: session.id,
          amount_subtotal: session.total,
          amount_total: session.total + tax,
          payment_intent: paymentIntent,
          metadata: { storeOrderId: orderId },
          shipping_cost: null,
          collected_information: null,
          total_details: {
            amount_discount: 0,
            amount_shipping: 0,
            amount_tax: tax,
          },
        },
      ),
    );
  };
  const rowOf = async (href: string) => {
    const token = decodeURIComponent(href.split("/").pop() ?? "");
    const [row] = await db
      .select()
      .from(schema.bookings)
      .where(eq(schema.bookings.id, token.split(".")[0] ?? ""));
    assert.ok(row, "the booking was stored");
    return row;
  };
  const api = (href: string) => `/api${href}`;
  /** Waits for work the webhook leaves for after its transaction. */
  async function eventually(check: () => boolean | Promise<boolean>) {
    for (let tries = 0; tries < 100; tries++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail("what the webhook left for later didn't happen");
  }
  const human = { elapsedMs: 8_000 };
  const booker = (name: string, extra: Json = {}) => ({
    name: `${name} Tester`,
    email: `${name.toLowerCase()}-${suffix}@example.com`,
    timeZone: "Europe/London",
    note: "",
    ...human,
    ...extra,
  });
  async function wipe() {
    await db.delete(schema.bookings);
    await db.delete(schema.bookingCredits);
    await db.delete(schema.bookingPackages);
    await db.delete(schema.bookingTypes);
    await db.delete(schema.bookingTimeOff);
    await db.delete(schema.bookingSettings);
  }

  try {
    await wipe();
    await db.delete(schema.storeSettings);
    await db.insert(schema.storeSettings).values({
      id: "store",
      currency: "GBP",
      pricesIncludeTax: true,
      shippingZones: [],
    });
    const admin = await signup("bookings-admin", "admin");
    const viewer = await signup("bookings-viewer", "viewer");
    const member = await signup("bookings-member");

    /* Admin: hours and types --------------------------------------------- */

    const empty = await ok(
      await call("GET", "/api/admin/bookings/types", admin.cookie),
    );
    assert.deepEqual(empty.types, []);
    assert.equal(empty.checkout, true);
    assert.equal(empty.currency, "GBP");
    // A member can't read them; a read-only account can't change them.
    assert.equal(
      (await call("GET", "/api/admin/bookings/types", member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/bookings/types", viewer.cookie, {
          title: "Nope",
          minutes: 30,
          price: 0,
        })
      ).status,
      403,
    );

    // A new site's hours: weekdays nine to five, London.
    const fresh = await ok(
      await call("GET", "/api/admin/bookings/availability", admin.cookie),
    );
    assert.equal(fresh.timeZone, "Europe/London");
    assert.deepEqual(fresh.weekly["1"], [{ start: "09:00", end: "17:00" }]);
    // The host is in New York, open every day nine to five there.
    const hours = await ok(
      await call("PUT", "/api/admin/bookings/availability", admin.cookie, {
        timeZone: hostZone,
        weekly: everyDay("09:00", "17:00"),
        notifyEmail: `host-${suffix}@example.com`,
      }),
    );
    assert.equal(hours.timeZone, hostZone);
    assert.equal(
      (
        await call("PUT", "/api/admin/bookings/availability", admin.cookie, {
          timeZone: "Mars/Olympus",
          weekly: everyDay("09:00", "17:00"),
          notifyEmail: "",
        })
      ).status,
      400,
    );

    const intro = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Intro call ${suffix}`,
        description: "Thirty minutes to talk it through.",
        minutes: 30,
        price: 0,
        meetingUrl: "https://meet.example.com/intro",
        bufferMinutes: 15,
        noticeMinutes: 0,
        horizonDays: 14,
        cutoffHours: 24,
      }),
    );
    assert.equal(intro.slug, `intro-call-${suffix}`);
    assert.equal(intro.productId, null, "a free type has no product");
    const strategy = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Strategy session ${suffix}`,
        slug: `strategy-${suffix}`,
        minutes: 60,
        price: 9000,
        meetingUrl: "https://meet.example.com/strategy",
        noticeMinutes: 0,
        horizonDays: 14,
      }),
    );
    assert.ok(strategy.productId, "a paid type gets a product");
    const [product] = await db
      .select()
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, strategy.productId));
    assert.equal(product?.kind, "booking");
    assert.equal(product?.status, "active");
    // Kept out of the shop and its cart, and out of the store's editor.
    const shop = await ok(await call("GET", "/api/store/products"));
    assert.ok(!JSON.stringify(shop).includes(strategy.productId));
    assert.equal(
      (
        await call("POST", "/api/store/cart/items", undefined, {
          variantId: strategy.id,
          quantity: 1,
        })
      ).status,
      409,
      "a booking's product isn't for the cart",
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/store/products/${strategy.productId}`,
          admin.cookie,
        )
      ).status,
      400,
    );
    // A taken address is refused.
    assert.equal(
      (
        await call("POST", "/api/admin/bookings/types", admin.cookie, {
          title: "Copy",
          slug: `strategy-${suffix}`,
          minutes: 30,
          price: 0,
        })
      ).status,
      409,
    );
    // Audited.
    const audited = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "booking.type_created"),
          eq(schema.auditLog.targetId, strategy.id),
        ),
      );
    assert.equal(audited.length, 1, "adding a booking type is audited");

    /* The booking page --------------------------------------------------- */

    const list = await ok(await call("GET", "/api/book"));
    assert.deepEqual(
      list.types.map((type: Json) => [type.slug, type.price]),
      [
        [intro.slug, 0],
        [strategy.slug, 9000],
      ],
    );
    const introPage = async () =>
      ok(await call("GET", `/api/book/${intro.slug}`));
    const page = await ok(await call("GET", `/api/book/${intro.slug}`));
    assert.equal(page.hostTimeZone, hostZone);
    assert.equal(page.payable, true);
    assert.ok(page.slots.length > 20);
    // Every slot is inside the host's hours in New York, whatever the
    // booker's zone.
    for (const slot of page.slots as string[]) {
      const clock = bookingClock(slot, hostZone);
      assert.ok(
        clock >= "09:00" && clock <= "16:30",
        `${slot} is ${clock} in New York`,
      );
    }
    assert.ok(
      (page.slots as string[]).every(
        (slot, index, all) => index === 0 || (all[index - 1] ?? "") < slot,
      ),
      "earliest first",
    );
    // Slots two days on and later, so the cut-off (24 hours) allows
    // moving and cancelling; each on a different day so buffers don't
    // touch.
    const later = (page.slots as string[]).filter(
      (slot) => Date.parse(slot) > Date.now() + 2 * day,
    );
    // Whole days only: the day two days from now is cut short by the clock
    // in the afternoon, and a slot an hour on would fall after closing.
    const cutShort = zonedDay(
      new Date(Date.now() + 2 * day).toISOString(),
      hostZone,
    );
    const byDay = new Map<string, string[]>();
    for (const slot of later) {
      const key = zonedDay(slot, hostZone);
      if (key === cutShort) continue;
      byDay.set(key, [...(byDay.get(key) ?? []), slot]);
    }
    const days = [...byDay.values()];
    assert.ok(days.length >= 8, "over a week of days to book");
    const [d1, d2, d3, d4, d5, d6, d7, d8] = days as [
      string[],
      string[],
      string[],
      string[],
      string[],
      string[],
      string[],
      string[],
    ];

    /* A free booking ----------------------------------------------------- */

    const s1 = nth(d1, 2);
    const free = await ok(
      await call("POST", `/api/book/${intro.slug}`, undefined, {
        startsAt: s1,
        ...booker("Ada", { note: "About the launch" }),
      }),
    );
    assert.equal(free.kind, "booked");
    assert.match(free.href, /^\/bookings\//);
    const freeRow = await rowOf(free.href);
    assert.equal(freeRow.status, "confirmed");
    assert.equal(freeRow.orderId, null);
    assert.equal(freeRow.startsAt.toISOString(), s1);
    const freeView = await ok(await call("GET", api(free.href)));
    assert.equal(freeView.status, "confirmed");
    assert.equal(freeView.meetingUrl, "https://meet.example.com/intro");
    assert.match(freeView.calendar, /^\/api\/bookings\/.+\/ics$/);
    assert.equal(freeView.timeZone, "Europe/London");
    assert.equal(freeView.hostTimeZone, hostZone);
    assert.ok(freeView.changeUntil, "it can be moved or cancelled for now");
    // Its slot is gone, and the one straight after it (inside its 15
    // minutes' buffer); an hour after is still open.
    const afterFree = (await introPage()).slots as string[];
    assert.ok(!afterFree.includes(s1));
    const plus30 = new Date(Date.parse(s1) + 30 * 60_000).toISOString();
    const plus60 = new Date(Date.parse(s1) + 60 * 60_000).toISOString();
    assert.ok(!afterFree.includes(plus30), "the buffer keeps the next away");
    assert.ok(afterFree.includes(plus60));
    // A time that isn't one of the slots is refused.
    assert.equal(
      (
        await call("POST", `/api/book/${intro.slug}`, undefined, {
          startsAt: new Date(Date.parse(s1) + 7 * 60_000).toISOString(),
          ...booker("Odd"),
        })
      ).status,
      409,
    );
    // A form sent faster than a person fills it is refused.
    assert.equal(
      (
        await call("POST", `/api/book/${intro.slug}`, undefined, {
          startsAt: d1[5],
          ...booker("Bot", { elapsedMs: 200 }),
        })
      ).status,
      400,
    );

    // Its emails: the booker's, in their own zone, with the meeting link
    // and calendar file; and the host's, in the host's.
    await bookings.mailDue();
    const confirmed = sent.find(
      (message) => message.email === `ada-${suffix}@example.com`,
    );
    assert.ok(confirmed, "the booker is emailed");
    assert.equal(confirmed.kind, "booking");
    assert.match(confirmed.subject ?? "", /^You're booked: Intro call/);
    assert.match(confirmed.body ?? "", /\(London time\)/);
    const links = JSON.stringify(confirmed.blocks);
    assert.ok(links.includes("https://meet.example.com/intro"));
    assert.match(links, /\/api\/bookings\/[^"]+\/ics/);
    assert.equal(confirmed.url, `${env.APP_ORIGIN}${free.href}`);
    const toHost = sent.find(
      (message) => message.email === `host-${suffix}@example.com`,
    );
    assert.ok(toHost, "the host hears of it");
    assert.match(toHost.body ?? "", /\(New York time\)/);
    assert.match(toHost.body ?? "", /About the launch/);
    // The calendar file.
    const ics = await call("GET", freeView.calendar);
    assert.equal(ics.status, 200);
    assert.match(ics.headers.get("content-type") ?? "", /text\/calendar/);
    const file = await ics.text();
    assert.match(file, /BEGIN:VEVENT/);
    assert.match(file, /meet\.example\.com\/intro/);
    // A changed link isn't a booking.
    assert.equal((await call("GET", `${api(free.href)}x`)).status, 404);

    /* Two people, one slot ----------------------------------------------- */

    const s2 = nth(d2, 1);
    const race = await Promise.all([
      call("POST", `/api/book/${intro.slug}`, undefined, {
        startsAt: s2,
        ...booker("Grace"),
      }),
      call("POST", `/api/book/${intro.slug}`, undefined, {
        startsAt: s2,
        ...booker("Linus"),
      }),
      call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: s2,
        ...booker("Ken"),
      }),
    ]);
    assert.deepEqual(
      race.map((response) => response.status).sort(),
      [200, 409, 409],
      "one slot, one booking",
    );
    const lost = race.find((response) => response.status === 409);
    assert.match((await lost?.json())?.error?.message ?? "", /just gone/);
    const atS2 = await db
      .select()
      .from(schema.bookings)
      .where(eq(schema.bookings.startsAt, new Date(s2)));
    assert.equal(atS2.length, 1);

    /* A paid booking ----------------------------------------------------- */

    const s3 = nth(d3, 0);
    const pay = await ok(
      await call("POST", `/api/book/${strategy.slug}`, member.cookie, {
        startsAt: s3,
        ...booker("Barbara"),
      }),
    );
    assert.equal(pay.kind, "pay");
    assert.equal(pay.total, 9000);
    assert.equal(pay.currency, "GBP");
    assert.equal(pay.publishableKey, env.STRIPE_PUBLISHABLE_KEY);
    assert.ok(Date.parse(pay.reservedUntil) > Date.now() + 10 * 60_000);
    const held = await rowOf(pay.href);
    assert.equal(held.status, "held");
    assert.equal(held.userId, member.id);
    assert.ok(held.orderId);
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, held.orderId));
    assert.equal(order?.status, "pending");
    assert.equal(order?.stripeSessionId, sessionOf(held.orderId).id);
    const [line] = await db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, held.orderId));
    assert.equal(line?.kind, "booking");
    assert.match(line?.variantTitle ?? "", /New York time/);
    // Held: nobody else gets it, free or paid, while it's being paid for.
    assert.equal(
      (
        await call("POST", `/api/book/${intro.slug}`, undefined, {
          startsAt: s3,
          ...booker("Dennis"),
        })
      ).status,
      409,
    );
    const heldView = await ok(await call("GET", api(pay.href)));
    assert.equal(heldView.status, "held");
    assert.equal(heldView.meetingUrl, null, "no link before it's paid");
    assert.ok(heldView.reservedUntil);
    // Stripe's webhook confirms it, and its email goes. Stripe added
    // £18 of tax at checkout.
    await paid(held.orderId, `pi_bookings_a_${suffix}`, 1800);
    assert.equal((await rowOf(pay.href)).status, "confirmed");
    await eventually(() =>
      sent.some(
        (message) =>
          message.email === `barbara-${suffix}@example.com` &&
          /^You're booked/.test(message.subject ?? ""),
      ),
    );
    const paidView = await ok(await call("GET", api(pay.href)));
    assert.equal(paidView.status, "confirmed");
    assert.equal(paidView.meetingUrl, "https://meet.example.com/strategy");
    const mine = await ok(
      await call("GET", "/api/account/orders", member.cookie),
    );
    assert.ok(
      JSON.stringify(mine).includes(held.orderId),
      "a signed-in booker finds the order in Account → Orders",
    );

    /* A lapsed checkout whose slot went ---------------------------------- */

    const s4 = nth(d4, 0);
    const slow = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: s4,
        ...booker("Edsger"),
      }),
    );
    const slowRow = await rowOf(slow.href);
    await db
      .update(schema.storeOrders)
      .set({ reservedUntil: new Date(Date.now() - 60_000) })
      .where(eq(schema.storeOrders.id, slowRow.orderId ?? ""));
    // The tick ends its session at Stripe and gives the slot back.
    await bookings.tick();
    assert.ok(expired.includes(sessionOf(slowRow.orderId ?? "").id));
    assert.equal((await rowOf(slow.href)).status, "expired");
    assert.ok(((await introPage()).slots as string[]).includes(s4));
    const lapsedView = await ok(await call("GET", api(slow.href)));
    assert.match(lapsedView.cancelReason ?? "", /ran out/);
    // Someone else takes it.
    const taker = await ok(
      await call("POST", `/api/book/${intro.slug}`, undefined, {
        startsAt: s4,
        ...booker("Frances"),
      }),
    );
    assert.equal(taker.kind, "booked");
    // The first is paid anyway: cancelled, its line taken back, refunded.
    await paid(slowRow.orderId ?? "", `pi_bookings_b_${suffix}`);
    const takenRow = await rowOf(slow.href);
    assert.equal(takenRow.status, "cancelled");
    assert.equal(takenRow.cancelReason, "taken");
    await eventually(() =>
      refunds.some((made) => made.key === `booking-taken-${slowRow.id}`),
    );
    assert.equal(
      refunds.find((made) => made.key === `booking-taken-${slowRow.id}`)
        ?.amount,
      9000,
    );
    const [takenLine] = await db
      .select()
      .from(schema.storeOrderItems)
      .where(eq(schema.storeOrderItems.orderId, slowRow.orderId ?? ""));
    assert.ok(takenLine?.revokedAt, "its line is taken back");
    await eventually(() =>
      sent.some(
        (message) =>
          message.email === `edsger-${suffix}@example.com` &&
          /taken/.test(message.subject ?? ""),
      ),
    );
    const takenMail = sent.find(
      (message) =>
        message.email === `edsger-${suffix}@example.com` &&
        /taken/.test(message.subject ?? ""),
    );
    assert.match(takenMail?.body ?? "", /refunded £90\.00 to your card/);
    assert.equal((await rowOf(slow.href)).refundKey, null);
    assert.equal((await rowOf(slow.href)).refunded, 9000);
    // Refunded, it isn't the host's news.
    assert.ok(
      !sent.some(
        (message) =>
          message.email === `host-${suffix}@example.com` &&
          (message.subject ?? "").includes("Edsger"),
      ),
      "the host isn't told of a time taken while it was paid for",
    );
    assert.equal((await rowOf(taker.href)).status, "confirmed");

    /* Paid just as it lapsed --------------------------------------------- */

    const s8 = nth(d8, 0);
    const late = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: s8,
        ...booker("Grace"),
      }),
    );
    const lateOrder = (await rowOf(late.href)).orderId ?? "";
    await db
      .update(schema.storeOrders)
      .set({ reservedUntil: new Date(Date.now() - 60_000) })
      .where(eq(schema.storeOrders.id, lateOrder));
    completed.add(sessionOf(lateOrder).id);
    // Stripe says it's paid: the slot stays held for the webhook.
    await bookings.tick();
    assert.ok(expired.includes(sessionOf(lateOrder).id));
    const [stillHeld] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, lateOrder));
    assert.ok(
      (stillHeld?.reservedUntil?.getTime() ?? 0) > Date.now() + 23 * hour,
      "held a day more for the webhook",
    );
    assert.equal((await rowOf(late.href)).status, "held");
    assert.ok(!((await introPage()).slots as string[]).includes(s8));
    await paid(lateOrder, `pi_bookings_c_${suffix}`);
    assert.equal((await rowOf(late.href)).status, "confirmed");

    /* Moving ------------------------------------------------------------- */

    const moveSlots = await ok(await call("GET", `${api(free.href)}/slots`));
    assert.equal(moveSlots.hostTimeZone, hostZone);
    assert.ok(!moveSlots.slots.includes(s1), "not its own time");
    assert.ok(!moveSlots.slots.includes(s2), "not a taken one");
    const s5 = nth(d5, 3);
    assert.ok(moveSlots.slots.includes(s5));
    // To a taken time: refused.
    assert.equal(
      (
        await call("POST", `${api(free.href)}/move`, undefined, {
          startsAt: s2,
        })
      ).status,
      409,
    );
    const moved = await ok(
      await call("POST", `${api(free.href)}/move`, undefined, {
        startsAt: s5,
      }),
    );
    assert.equal(moved.startsAt, s5);
    const movedRow = await rowOf(free.href);
    assert.equal(movedRow.version, 1);
    assert.ok(movedRow.movedAt);
    const freed = (await introPage()).slots as string[];
    assert.ok(freed.includes(s1), "the old time is open again");
    assert.ok(!freed.includes(s5));
    await bookings.mailDue();
    assert.ok(
      sent.some(
        (message) =>
          message.email === `ada-${suffix}@example.com` &&
          /^New time/.test(message.subject ?? ""),
      ),
      "the booker is emailed the new time",
    );

    /* Cancelling --------------------------------------------------------- */

    // A paid booking cancelled by its link is refunded in full. Its emails
    // wait for the refund's first ask, however long Stripe takes, so they
    // say what happened to the money.
    const payKey = `booking-cancel-${(await rowOf(pay.href)).id}`;
    let answer = () => {};
    refundGate = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const cancelling = call("POST", `${api(pay.href)}/cancel`, undefined, {
      reason: "Something came up",
    });
    await eventually(() => refundTries.includes(payKey));
    await bookings.tick();
    await bookings.mailDue();
    assert.ok(
      !sent.some(
        (message) =>
          /^Cancelled/.test(message.subject ?? "") &&
          (message.email === `barbara-${suffix}@example.com` ||
            (message.subject ?? "").includes("Barbara")),
      ),
      "no cancellation email before the refund's first ask is answered",
    );
    refundGate = null;
    answer();
    const cancelled = await ok(await cancelling);
    assert.equal(cancelled.status, "cancelled");
    assert.match(cancelled.cancelReason ?? "", /You cancelled/);
    const paidRow = await rowOf(pay.href);
    const refunded = refunds.find(
      (made) => made.key === `booking-cancel-${paidRow.id}`,
    );
    // What was paid, the tax Stripe added included.
    assert.equal(refunded?.amount, 10800);
    assert.equal(refunded?.paymentIntent, `pi_bookings_a_${suffix}`);
    assert.equal(paidRow.refunded, 10800);
    assert.equal(paidRow.refundKey, null);
    assert.match(paidRow.note, /Something came up/, "the reason is kept");
    assert.ok(((await introPage()).slots as string[]).includes(s3));
    await bookings.mailDue();
    const cancelMail = sent.find(
      (message) =>
        message.email === `barbara-${suffix}@example.com` &&
        /^Cancelled/.test(message.subject ?? ""),
    );
    assert.match(cancelMail?.body ?? "", /refunded £108\.00 to your card/);
    // The order's timeline says it was cancelled from its page, never who
    // by or why: a read-only account reads it.
    const timeline = await db
      .select()
      .from(schema.storeOrderEvents)
      .where(eq(schema.storeOrderEvents.orderId, paidRow.orderId ?? ""));
    assert.ok(
      timeline.some((event) => /cancelled from its page/.test(event.message)),
    );
    for (const event of timeline) {
      assert.ok(!event.message.includes("Barbara"), event.message);
      assert.ok(!event.message.includes("Something came up"), event.message);
    }
    const viewerOrder = await ok(
      await call(
        "GET",
        `/api/admin/store/orders/${paidRow.orderId}`,
        viewer.cookie,
      ),
    );
    assert.ok(!JSON.stringify(viewerOrder).includes("Barbara"));
    assert.ok(!JSON.stringify(viewerOrder).includes("Something came up"));
    // Twice: refused.
    assert.equal(
      (
        await call("POST", `${api(pay.href)}/cancel`, undefined, {
          reason: "",
        })
      ).status,
      409,
    );

    /* A refund Stripe never answers -------------------------------------- */

    const s7 = nth(d7, 0);
    const unlucky = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: s7,
        ...booker("Hedy"),
      }),
    );
    const unluckyOrder = (await rowOf(unlucky.href)).orderId ?? "";
    await paid(unluckyOrder, `pi_bookings_d_${suffix}`);
    refundFails = "no answer";
    await ok(
      await call("POST", `${api(unlucky.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    const owedRow = await rowOf(unlucky.href);
    const owedKey = `booking-cancel-${owedRow.id}`;
    const triesOf = (key: string) =>
      refundTries.filter((tried) => tried === key).length;
    assert.equal(owedRow.status, "cancelled");
    assert.equal(owedRow.refundState, "retrying");
    assert.equal(owedRow.refundKey, owedKey, "kept to ask again");
    assert.equal(owedRow.refunded, 0);
    await bookings.mailDue();
    const owedMail = sent.find(
      (message) =>
        message.email === `hedy-${suffix}@example.com` &&
        /^Cancelled/.test(message.subject ?? ""),
    );
    assert.match(owedMail?.body ?? "", /Your £90\.00 refund is on its way/);
    assert.doesNotMatch(owedMail?.body ?? "", /refunded/);
    const hostOwed = sent.find(
      (message) =>
        message.email === `host-${suffix}@example.com` &&
        /^Cancelled/.test(message.subject ?? "") &&
        (message.subject ?? "").includes("Hedy"),
    );
    assert.match(
      hostOwed?.body ?? "",
      /Stripe couldn't take the refund of their £90\.00 yet/,
    );
    assert.ok(
      (hostOwed?.url ?? "").endsWith(`/admin/store/orders/${unluckyOrder}`),
      "the host is sent to the order",
    );
    const backdate = (id: string) =>
      db
        .update(schema.bookings)
        .set({ refundTriedAt: new Date(Date.now() - 11 * 60_000) })
        .where(eq(schema.bookings.id, id));
    // The ticker waits ten minutes, then asks again with the same key,
    // for as long as Stripe doesn't answer.
    await bookings.tick();
    assert.equal(triesOf(owedKey), 1);
    await backdate(owedRow.id);
    await bookings.tick();
    assert.equal(triesOf(owedKey), 2);
    assert.equal((await rowOf(unlucky.href)).refundState, "retrying");
    // Turned away as one too many: Stripe doesn't save a 429 against the
    // key, so it's the same.
    refundFails = "rate limited";
    await backdate(owedRow.id);
    await bookings.tick();
    assert.equal(triesOf(owedKey), 3);
    assert.equal((await rowOf(unlucky.href)).refundKey, owedKey);
    assert.equal((await rowOf(unlucky.href)).refundState, "retrying");
    refundFails = null;
    await backdate(owedRow.id);
    await bookings.tick();
    const settled = await rowOf(unlucky.href);
    assert.equal(settled.refundState, "refunded");
    assert.equal(settled.refundKey, null);
    assert.equal(settled.refunded, 9000);
    assert.equal(triesOf(owedKey), 4, "asked four times, with the same key");
    assert.equal(refunds.find((made) => made.key === owedKey)?.amount, 9000);
    // Taken once, never asked for again.
    await backdate(owedRow.id);
    await bookings.tick();
    assert.equal(triesOf(owedKey), 4);

    /* A refund Stripe refuses -------------------------------------------- */

    // Stripe gives the same answer to the same key for a day, so a refund
    // it refused is never asked for again: the host refunds it by hand.
    const refusing = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: nth(d7, 4),
        ...booker("Katherine"),
      }),
    );
    const refusedOrder = (await rowOf(refusing.href)).orderId ?? "";
    await paid(refusedOrder, `pi_bookings_e_${suffix}`);
    refundFails = "refused";
    await ok(
      await call("POST", `${api(refusing.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    const refusedRow = await rowOf(refusing.href);
    const refusedKey = `booking-cancel-${refusedRow.id}`;
    assert.equal(refusedRow.refundState, "manual");
    assert.equal(refusedRow.refundKey, null);
    assert.equal(refusedRow.refunded, 0);
    assert.equal(triesOf(refusedKey), 1);
    await bookings.mailDue();
    const refusedMail = sent.find(
      (message) =>
        message.email === `katherine-${suffix}@example.com` &&
        /^Cancelled/.test(message.subject ?? ""),
    );
    assert.match(refusedMail?.body ?? "", /Your £90\.00 refund is on its way/);
    const hostRefused = sent.find(
      (message) =>
        message.email === `host-${suffix}@example.com` &&
        /^Cancelled/.test(message.subject ?? "") &&
        (message.subject ?? "").includes("Katherine"),
    );
    assert.match(
      hostRefused?.body ?? "",
      /The refund of their £90\.00 didn't go through: refund order #\d+ from Admin → Store → Orders\./,
    );
    assert.ok(
      (hostRefused?.url ?? "").endsWith(`/admin/store/orders/${refusedOrder}`),
    );
    const refusedTimeline = await db
      .select()
      .from(schema.storeOrderEvents)
      .where(eq(schema.storeOrderEvents.orderId, refusedOrder));
    assert.ok(
      refusedTimeline.some(
        (event) =>
          event.kind === "note" &&
          /Stripe refused to refund £90\.00/.test(event.message),
      ),
      "its timeline says to refund it",
    );
    await backdate(refusedRow.id);
    await bookings.tick();
    assert.equal(triesOf(refusedKey), 1, "never asked again");

    // Stripe didn't answer, then answered no: the host is emailed then.
    const wavering = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: nth(d7, 8),
        ...booker("Mary"),
      }),
    );
    const laterOrder = (await rowOf(wavering.href)).orderId ?? "";
    await paid(laterOrder, `pi_bookings_f_${suffix}`);
    refundFails = "no answer";
    await ok(
      await call("POST", `${api(wavering.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    const laterRow = await rowOf(wavering.href);
    const laterKey = `booking-cancel-${laterRow.id}`;
    await bookings.mailDue();
    assert.equal((await rowOf(wavering.href)).mailPending, null);
    refundFails = "refused";
    await backdate(laterRow.id);
    await bookings.tick();
    const gaveUp = await rowOf(wavering.href);
    assert.equal(gaveUp.refundState, "manual");
    assert.equal(gaveUp.refundKey, null);
    assert.equal(triesOf(laterKey), 2);
    const byHand = sent.find(
      (message) =>
        message.email === `host-${suffix}@example.com` &&
        /^Refund needed/.test(message.subject ?? "") &&
        (message.subject ?? "").includes("Mary"),
    );
    assert.match(
      byHand?.body ?? "",
      /didn't go through: refund order #\d+ from Admin → Store → Orders\./,
    );
    assert.ok(
      (byHand?.url ?? "").endsWith(`/admin/store/orders/${laterOrder}`),
    );
    refundFails = null;

    /* A refund still out as its day ends --------------------------------- */

    // Asked again just before the 23 hours ran out, and still out (on
    // another server): the cut-off leaves it to finish, as Stripe may take
    // it yet.
    const lingering = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: nth(d7, 12),
        ...booker("Rosalind"),
      }),
    );
    const lingeringOrder = (await rowOf(lingering.href)).orderId ?? "";
    await paid(lingeringOrder, `pi_bookings_g_${suffix}`);
    refundFails = "no answer";
    await ok(
      await call("POST", `${api(lingering.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    await bookings.mailDue();
    const lingeringRow = await rowOf(lingering.href);
    const lingeringKey = `booking-cancel-${lingeringRow.id}`;
    await db
      .update(schema.bookings)
      .set({
        cancelledAt: new Date(Date.now() - 23 * hour - 60_000),
        refundTriedAt: new Date(Date.now() - 30_000),
      })
      .where(eq(schema.bookings.id, lingeringRow.id));
    const refundNeeded = (name: string) =>
      sent.some(
        (message) =>
          message.email === `host-${suffix}@example.com` &&
          /^Refund needed/.test(message.subject ?? "") &&
          (message.subject ?? "").includes(name),
      );
    await bookings.tick();
    assert.equal((await rowOf(lingering.href)).refundState, "retrying");
    assert.equal(triesOf(lingeringKey), 1, "not asked again past its day");
    assert.ok(!refundNeeded("Rosalind"), "no alarm while an ask is out");
    // Once that ask has had time to finish, it's the host's to refund.
    await db
      .update(schema.bookings)
      .set({ refundTriedAt: new Date(Date.now() - 3 * 60_000) })
      .where(eq(schema.bookings.id, lingeringRow.id));
    await bookings.tick();
    const leftOver = await rowOf(lingering.href);
    assert.equal(leftOver.refundState, "manual");
    assert.equal(leftOver.refundKey, null);
    assert.ok(refundNeeded("Rosalind"));
    refundFails = null;

    /* A first ask whose answer was lost ---------------------------------- */

    // The server stopped mid-ask after Stripe took the refund, and its
    // webhook came. Asked again, nothing's owed: Stripe isn't asked, and the
    // email says what the order had refunded.
    const crashed = await ok(
      await call("POST", `/api/book/${strategy.slug}`, undefined, {
        startsAt: nth(d7, 2),
        ...booker("Lise"),
      }),
    );
    const lostOrder = (await rowOf(crashed.href)).orderId ?? "";
    await paid(lostOrder, `pi_bookings_h_${suffix}`);
    refundFails = "no answer";
    await ok(
      await call("POST", `${api(crashed.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    refundFails = null;
    const lostRow = await rowOf(crashed.href);
    const lostKey = `booking-cancel-${lostRow.id}`;
    await db
      .update(schema.bookings)
      .set({
        refundState: "asking",
        refundTriedAt: new Date(Date.now() - 11 * 60_000),
      })
      .where(eq(schema.bookings.id, lostRow.id));
    await db
      .update(schema.storeOrders)
      .set({ amountRefunded: 9000 })
      .where(eq(schema.storeOrders.id, lostOrder));
    const lostMailOf = () =>
      sent.find(
        (message) =>
          message.email === `lise-${suffix}@example.com` &&
          /^Cancelled/.test(message.subject ?? ""),
      );
    assert.equal(lostMailOf(), undefined, "its emails waited for the ask");
    await bookings.tick();
    const found = await rowOf(crashed.href);
    assert.equal(found.refundState, "refunded");
    assert.equal(found.refundKey, null);
    assert.equal(found.refunded, 9000);
    assert.equal(triesOf(lostKey), 1, "Stripe isn't asked for nothing");
    assert.match(lostMailOf()?.body ?? "", /refunded £90\.00 to your card/);

    /* The cut-off -------------------------------------------------------- */

    // The first slot is within a day: booked, but not moved or cancelled
    // by the link.
    const soonest = (await introPage()).slots[0] as string;
    assert.ok(Date.parse(soonest) < Date.now() + day);
    const soon = await ok(
      await call("POST", `/api/book/${intro.slug}`, undefined, {
        startsAt: soonest,
        ...booker("Alan"),
      }),
    );
    const soonView = await ok(await call("GET", api(soon.href)));
    assert.equal(soonView.changeUntil, null);
    assert.equal(
      (
        await call("POST", `${api(soon.href)}/cancel`, undefined, {
          reason: "",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call("POST", `${api(soon.href)}/move`, undefined, {
          startsAt: s1,
        })
      ).status,
      409,
    );
    assert.deepEqual(
      (await ok(await call("GET", `${api(soon.href)}/slots`))).slots,
      [],
    );

    /* Admin → Bookings, and a read-only account -------------------------- */

    const upcoming = await ok(
      await call("GET", "/api/admin/bookings?when=upcoming", admin.cookie),
    );
    assert.equal(upcoming.hostTimeZone, hostZone);
    const names = upcoming.bookings.map((row: Json) => row.name);
    assert.ok(names.includes("Ada Tester"));
    assert.ok(names.includes("Alan Tester"));
    assert.ok(
      (upcoming.bookings as Json[]).every(
        (row, index, all) =>
          index === 0 || (all[index - 1]?.startsAt ?? "") <= row.startsAt,
      ),
      "soonest first",
    );
    const masked = await ok(
      await call("GET", "/api/admin/bookings?when=upcoming", viewer.cookie),
    );
    assert.equal(masked.bookings.length, upcoming.bookings.length);
    const ada = (masked.bookings as Json[]).find(
      (row) => row.id === movedRow.id,
    );
    assert.equal(ada?.name, "A. T.");
    assert.equal(ada?.email, "a•••@e•••.com");
    assert.notEqual(ada?.note, "About the launch");
    assert.ok(
      !JSON.stringify(masked).includes(`@example.com`),
      "no booker's email reaches a read-only account",
    );
    const maskedHours = await ok(
      await call("GET", "/api/admin/bookings/availability", viewer.cookie),
    );
    assert.equal(maskedHours.notifyEmail, "h•••@e•••.com");
    const past = await ok(
      await call("GET", "/api/admin/bookings?when=past", admin.cookie),
    );
    assert.ok(
      (past.bookings as Json[]).some((row) => row.id === paidRow.id),
      "a cancelled booking is under past",
    );
    // A read-only account cancels nothing.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/bookings/${movedRow.id}/cancel`,
          viewer.cookie,
        )
      ).status,
      403,
    );
    // The host cancels, any time.
    const soonRow = await rowOf(soon.href);
    await ok(
      await call(
        "POST",
        `/api/admin/bookings/${soonRow.id}/cancel`,
        admin.cookie,
      ),
    );
    assert.equal((await rowOf(soon.href)).cancelReason, "host");
    const [hostAudit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "booking.cancelled"),
          eq(schema.auditLog.targetId, soonRow.id),
        ),
      );
    assert.ok(hostAudit, "the host's cancelling is audited");
    assert.ok(
      !JSON.stringify(hostAudit).includes("Alan"),
      "the audit names the booking, not the booker",
    );
    // Its email still to send when the session's over: dropped.
    await db
      .update(schema.bookings)
      .set({
        startsAt: new Date(Date.now() - 2 * hour),
        endsAt: new Date(Date.now() - hour),
      })
      .where(eq(schema.bookings.id, soonRow.id));
    assert.equal((await rowOf(soon.href)).mailPending, "cancelled");
    await bookings.mailDue();
    assert.equal((await rowOf(soon.href)).mailPending, null);
    assert.ok(
      !sent.some((message) => message.email === `alan-${suffix}@example.com`),
      "no emails for a session that's over",
    );

    /* Time off and hiding a type ----------------------------------------- */

    const off = zonedDay(nth(d6, 0), hostZone);
    const withOff = await ok(
      await call("POST", "/api/admin/bookings/time-off", admin.cookie, {
        startsOn: off,
        endsOn: off,
        note: "Away",
      }),
    );
    assert.equal(withOff.timeOff.length, 1);
    assert.ok(
      !((await introPage()).slots as string[]).some(
        (slot) => zonedDay(slot, hostZone) === off,
      ),
      "a day off in the host's zone has no slots",
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/bookings/time-off/${withOff.timeOff[0].id}`,
        admin.cookie,
      ),
    );
    assert.ok(
      ((await introPage()).slots as string[]).some(
        (slot) => zonedDay(slot, hostZone) === off,
      ),
    );
    // A type with bookings to come can't go; hidden, it can't be booked.
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/bookings/types/${intro.id}`,
          admin.cookie,
        )
      ).status,
      409,
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/bookings/types/${intro.id}`,
        admin.cookie,
        {
          title: intro.title,
          minutes: 30,
          price: 0,
          status: "hidden",
        },
      ),
    );
    assert.equal((await call("GET", `/api/book/${intro.slug}`)).status, 404);
    assert.ok(
      !JSON.stringify(await ok(await call("GET", "/api/book"))).includes(
        intro.slug,
      ),
    );
    // A paid type made free has its product archived.
    await ok(
      await call(
        "PATCH",
        `/api/admin/bookings/types/${strategy.id}`,
        admin.cookie,
        { title: strategy.title, minutes: 60, price: 0 },
      ),
    );
    const [archived] = await db
      .select({ status: schema.storeProducts.status })
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, strategy.productId));
    assert.equal(archived?.status, "archived");
  } finally {
    const orderIds = (
      await db
        .select({ id: schema.bookings.orderId })
        .from(schema.bookings)
        .where(sql`${schema.bookings.orderId} is not null`)
    )
      .map((row) => row.id)
      .filter((id): id is string => !!id);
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
    const productIds = (
      await db
        .select({ id: schema.bookingTypes.productId })
        .from(schema.bookingTypes)
    )
      .map((row) => row.id)
      .filter((id): id is string => !!id);
    await wipe();
    if (productIds.length)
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
