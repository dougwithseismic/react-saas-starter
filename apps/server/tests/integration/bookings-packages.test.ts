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
import { createBookings } from "../../src/modules/bookings/service.js";
import { storeOrderHooks } from "../../src/modules/store/orders.js";
import { testIp } from "./client-ip.js";

/*
 * Packages of sessions (PRD 153, part B2), against a database, with
 * Stripe faked and its webhook fed signed fixtures (never Stripe, never
 * Resend): an admin adding a package (an unlisted store product of kind
 * booking), audited; a signed-in buyer paying for it through the store's
 * checkout, its sessions on once the webhook says so, the buyer and host
 * emailed; booking from it with no checkout; two bookings racing for the
 * last session, one of them refused; cancelling giving the session back
 * and moving keeping it; an admin adding and taking off a session,
 * audited; a full refund cancelling what's left while booked sessions
 * stay; a checkout closed unpaid lapsing; the agent tools; a read-only
 * account seeing buyers masked and changing nothing; and the guards on
 * deleting a bought package or the type a package sells.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const webhookSecret = "whsec_starter_booking_packages_test";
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
const hostZone = "Europe/London";
const everyDay = (start: string, end: string) =>
  Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7"].map((weekday) => [
      weekday,
      [{ start, end }],
    ]),
  );

test("booking packages: bought, booked from, raced, given back, adjusted, refunded, run out", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    STRIPE_SECRET_KEY: "sk_test_starter_booking_packages",
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PUBLISHABLE_KEY: "pk_test_starter_booking_packages",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);

  const sessions: { id: string; orderId: string; total: number }[] = [];
  const storeGateway: StoreCheckoutGateway = {
    async createSession(input) {
      const id = `cs_test_packages_${suffix}_${sessions.length + 1}`;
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
    async expireSession() {
      return "expired";
    },
    async createDiscount(input) {
      return { couponId: `coupon_${input.code}` };
    },
    async retirePromotionCode() {},
    async refund(input) {
      return {
        id: `re_packages_${suffix}`,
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
  const keys: string[] = [];
  const sendEmail: SendEmail = async (message, options) => {
    sent.push(message);
    keys.push(options?.idempotencyKey ?? "");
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
  async function refused(response: Response, status: number) {
    const text = await response.text();
    assert.equal(response.status, status, text);
    return (JSON.parse(text) as Json).error?.message as string;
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
    return {
      cookie,
      id: result.user.id as string,
      name: `${name} ${suffix}`,
      email: `${name}-${suffix}@example.com`,
    };
  }
  const sessionOf = (orderId: string) => {
    const found = sessions.find((session) => session.orderId === orderId);
    assert.ok(found, "a Stripe session was made for the order");
    return found;
  };
  /** Stripe's paid webhook, with the email and name the buyer gave it. */
  const paid = (
    orderId: string,
    paymentIntent: string,
    who: { email: string; name: string },
  ) => {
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
          customer_details: {
            email: who.email,
            name: who.name,
            phone: null,
            address: null,
            tax_exempt: "none",
            tax_ids: [],
          },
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
  const creditOf = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.bookingCredits)
      .where(eq(schema.bookingCredits.id, id));
    assert.ok(row, "the credit is stored");
    return row;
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
  async function eventually(check: () => boolean | Promise<boolean>) {
    for (let tries = 0; tries < 100; tries++) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail("what the webhook left for later didn't happen");
  }
  const booking = (who: { name: string; email: string }, extra: Json = {}) => ({
    name: who.name,
    email: who.email,
    timeZone: "Europe/London",
    note: "",
    elapsedMs: 8_000,
    ...extra,
  });
  const run = async (name: string, input: unknown, as: string) => {
    const reply = await call("POST", `/api/agent/tools/${name}`, as, {
      input,
    });
    return { status: reply.status, body: (await reply.json()) as Json };
  };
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
    const admin = await signup("packages-admin", "admin");
    const viewer = await signup("packages-viewer", "viewer");
    const buyer = await signup("packages-buyer");
    const other = await signup("packages-other");
    const hostEmail = `host-${suffix}@example.com`;

    await ok(
      await call("PUT", "/api/admin/bookings/availability", admin.cookie, {
        timeZone: hostZone,
        weekly: everyDay("09:00", "17:00"),
        notifyEmail: hostEmail,
      }),
    );
    const coachingInput = {
      title: `Coaching ${suffix}`,
      slug: `coaching-${suffix}`,
      minutes: 60,
      price: 6000,
      meetingUrl: "https://meet.example.com/coaching",
      noticeMinutes: 0,
      horizonDays: 14,
      cutoffHours: 24,
    };
    const coaching = await ok(
      await call(
        "POST",
        "/api/admin/bookings/types",
        admin.cookie,
        coachingInput,
      ),
    );

    /* Admin: packages ---------------------------------------------------- */

    const none = await ok(
      await call("GET", "/api/admin/bookings/packages", admin.cookie),
    );
    assert.deepEqual(none.packages, []);
    assert.equal(none.checkout, true);
    assert.equal(
      (await call("GET", "/api/admin/bookings/packages", buyer.cookie)).status,
      403,
      "a member can't read them",
    );
    const input = {
      title: `Three coaching calls ${suffix}`,
      typeId: coaching.id,
      sessions: 3,
      price: 15000,
      expiryDays: 90,
    };
    assert.equal(
      (await call("POST", "/api/admin/bookings/packages", viewer.cookie, input))
        .status,
      403,
      "a read-only account can't add one",
    );
    assert.equal(
      (
        await call("POST", "/api/admin/bookings/packages", admin.cookie, {
          ...input,
          sessions: 0,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/bookings/packages", admin.cookie, {
          ...input,
          typeId: "missing",
        })
      ).status,
      400,
    );
    // A free session needs no package.
    const free = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Free chat ${suffix}`,
        minutes: 30,
        price: 0,
        noticeMinutes: 0,
      }),
    );
    assert.equal(
      await refused(
        await call("POST", "/api/admin/bookings/packages", admin.cookie, {
          ...input,
          typeId: free.id,
        }),
        400,
      ),
      "That session is free, so it needs no package: choose a paid one",
    );
    const three = await ok(
      await call("POST", "/api/admin/bookings/packages", admin.cookie, input),
    );
    assert.equal(three.typeTitle, coaching.title);
    assert.equal(three.minutes, 60);
    assert.equal(three.buyers, 0);
    assert.ok(three.productId, "a package gets a product");
    const [product] = await db
      .select()
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, three.productId));
    assert.equal(product?.kind, "booking");
    assert.equal(product?.status, "active");
    const [variant] = await db
      .select()
      .from(schema.storeVariants)
      .where(eq(schema.storeVariants.id, three.id));
    assert.equal(variant?.price, 15000, "its variant is the package");
    // Kept out of the shop, as a type's is.
    assert.ok(
      !JSON.stringify(
        await ok(await call("GET", "/api/store/products")),
      ).includes(three.productId),
    );
    const [created] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "booking.package_created"),
          eq(schema.auditLog.targetId, three.id),
        ),
      );
    assert.ok(created, "adding a package is audited");
    const spare = await ok(
      await call("POST", "/api/admin/bookings/packages", admin.cookie, {
        ...input,
        title: `Spare ${suffix}`,
        expiryDays: null,
      }),
    );

    /* On sale on /book ---------------------------------------------------- */

    const list = await ok(await call("GET", "/api/book"));
    const listed = list.packages.find((pkg: Json) => pkg.id === three.id);
    assert.deepEqual(listed, {
      id: three.id,
      title: input.title,
      sessions: 3,
      price: 15000,
      expiryDays: 90,
      type: { slug: coaching.slug, title: coaching.title, minutes: 60 },
    });
    // Buying takes an account; a read-only one can't.
    assert.equal(
      (await call("POST", `/api/book/packages/${three.id}`)).status,
      401,
    );
    assert.equal(
      (await call("POST", `/api/book/packages/${three.id}`, viewer.cookie))
        .status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/book/packages/missing", buyer.cookie)).status,
      404,
    );

    /* Bought ------------------------------------------------------------- */

    const checkout = await ok(
      await call("POST", `/api/book/packages/${three.id}`, buyer.cookie),
    );
    assert.equal(checkout.total, 15000);
    assert.equal(checkout.publishableKey, env.STRIPE_PUBLISHABLE_KEY);
    assert.equal(checkout.href, "/account?tab=orders");
    assert.match(checkout.clientSecret, /_secret_test$/);
    const orderId = nth(sessions, 0).orderId;
    const [credit] = await db
      .select()
      .from(schema.bookingCredits)
      .where(eq(schema.bookingCredits.orderId, orderId));
    assert.ok(credit);
    assert.equal(credit.status, "pending");
    assert.equal(credit.userId, buyer.id);
    // Account shows it waiting; its buyers don't list it yet; nothing to
    // book from.
    const waiting = await ok(
      await call("GET", "/api/account/booking-packages", buyer.cookie),
    );
    assert.equal(waiting.credits[0].state, "paying");
    assert.equal(waiting.credits[0].bookHref, null);
    // Paid by a method that takes days to settle (a bank debit), and two
    // days on: still there, still being paid for.
    await db
      .update(schema.storeOrders)
      .set({ status: "processing" })
      .where(eq(schema.storeOrders.id, orderId));
    await db
      .update(schema.bookingCredits)
      .set({ createdAt: new Date(Date.now() - 2 * day) })
      .where(eq(schema.bookingCredits.id, credit.id));
    const settling = await ok(
      await call("GET", "/api/account/booking-packages", buyer.cookie),
    );
    assert.equal(settling.credits.length, 1, "a settling payment stays");
    assert.equal(settling.credits[0].state, "paying");
    await db
      .update(schema.storeOrders)
      .set({ status: "pending" })
      .where(eq(schema.storeOrders.id, orderId));
    assert.deepEqual(
      (
        await ok(
          await call(
            "GET",
            `/api/admin/bookings/packages/${three.id}`,
            admin.cookie,
          ),
        )
      ).buyers,
      [],
    );
    const before = await ok(
      await call("GET", `/api/book/${coaching.slug}`, buyer.cookie),
    );
    assert.deepEqual(before.credits, []);

    await paid(orderId, `pi_packages_a_${suffix}`, buyer);
    const active = await creditOf(credit.id);
    assert.equal(active.status, "active");
    assert.ok(active.paidAt && active.expiresAt);
    assert.equal(
      active.expiresAt.getTime() - active.paidAt.getTime(),
      90 * day,
      "its sessions last 90 days from the payment",
    );
    // The buyer and the host are emailed, once each.
    await eventually(() =>
      sent.some((message) => message.email === buyer.email),
    );
    const boughtMail = sent.find((message) => message.email === buyer.email);
    assert.equal(boughtMail?.subject, `Your ${input.title}: 3 sessions left`);
    assert.match(boughtMail?.url ?? "", new RegExp(`/book/${coaching.slug}$`));
    await eventually(() =>
      sent.some(
        (message) =>
          message.email === hostEmail &&
          /^Package bought/.test(message.subject ?? ""),
      ),
    );
    assert.ok(keys.includes(`booking-credit-${credit.id}-bought`));
    const account = await ok(
      await call("GET", "/api/account/booking-packages", buyer.cookie),
    );
    assert.equal(account.credits[0].state, "active");
    assert.equal(account.credits[0].left, 3);
    assert.equal(account.credits[0].bookHref, `/book/${coaching.slug}`);

    /* Booked from it ------------------------------------------------------ */

    const page = await ok(
      await call("GET", `/api/book/${coaching.slug}`, buyer.cookie),
    );
    assert.deepEqual(page.credits, [
      {
        id: credit.id,
        title: input.title,
        left: 3,
        expiresAt: active.expiresAt.toISOString(),
      },
    ]);
    assert.deepEqual(
      (await ok(await call("GET", `/api/book/${coaching.slug}`))).credits,
      [],
      "a visitor has none",
    );
    // One slot a day, two days on and later: each can be moved or
    // cancelled by its link.
    const days = new Map<string, string>();
    for (const slot of page.slots as string[])
      if (
        Date.parse(slot) > Date.now() + 2 * day &&
        !days.has(slot.slice(0, 10))
      )
        days.set(slot.slice(0, 10), slot);
    const open = [...days.values()];
    assert.ok(open.length >= 6, "enough days to book on");
    const [s1, s2, s3, s4, s5, s6] = open as [
      string,
      string,
      string,
      string,
      string,
      string,
    ];

    // Signed out, or someone else's: refused.
    assert.equal(
      (
        await call(
          "POST",
          `/api/book/${coaching.slug}`,
          undefined,
          booking(buyer, { startsAt: s1, creditId: credit.id }),
        )
      ).status,
      403,
    );
    assert.equal(
      await refused(
        await call(
          "POST",
          `/api/book/${coaching.slug}`,
          other.cookie,
          booking(other, { startsAt: s1, creditId: credit.id }),
        ),
        409,
      ),
      "That package has no sessions left to book",
    );
    const first = await ok(
      await call(
        "POST",
        `/api/book/${coaching.slug}`,
        buyer.cookie,
        booking(buyer, { startsAt: s1, creditId: credit.id }),
      ),
    );
    assert.equal(first.kind, "booked", "no checkout");
    const firstRow = await rowOf(first.href);
    assert.equal(firstRow.status, "confirmed");
    assert.equal(firstRow.price, 0);
    assert.equal(firstRow.orderId, null);
    assert.equal(firstRow.creditId, credit.id);
    assert.equal((await creditOf(credit.id)).used, 1);
    const view = await ok(await call("GET", api(first.href)));
    assert.deepEqual(view.credit, {
      title: input.title,
      back: false,
      returns: true,
    });
    assert.equal(view.price, 0);
    // Its confirmation says what's left; the host's, where it came from.
    await bookings.tick();
    const confirmed = sent.find(
      (message) =>
        message.email === buyer.email &&
        /^You.re booked/.test(message.subject ?? ""),
    );
    assert.match(
      confirmed?.body ?? "",
      new RegExp(`It's from your ${input.title}: 2 sessions left\\.`),
    );
    assert.ok(
      sent.some(
        (message) =>
          message.email === hostEmail &&
          (message.body ?? "").includes(`Booked from their ${input.title}.`),
      ),
    );
    const adminRows = await ok(
      await call("GET", "/api/admin/bookings", admin.cookie),
    );
    const firstAdmin = adminRows.bookings.find(
      (row: Json) => row.id === firstRow.id,
    );
    assert.equal(firstAdmin?.creditId, credit.id);
    assert.equal(firstAdmin?.packageTitle, input.title);

    const second = await ok(
      await call(
        "POST",
        `/api/book/${coaching.slug}`,
        buyer.cookie,
        booking(buyer, { startsAt: s2, creditId: credit.id }),
      ),
    );

    /* The race for the last one ------------------------------------------ */

    // One session left, two bookings at once: one is booked, the other
    // told plainly, and the package never goes below none.
    const raced = await Promise.all(
      [s3, s4].map((startsAt) =>
        call(
          "POST",
          `/api/book/${coaching.slug}`,
          buyer.cookie,
          booking(buyer, { startsAt, creditId: credit.id }),
        ),
      ),
    );
    const statuses = raced.map((response) => response.status).sort();
    assert.deepEqual(statuses, [200, 409]);
    const loser = raced.find((response) => response.status === 409);
    assert.ok(loser);
    assert.equal(
      ((await loser.json()) as Json).error.message,
      "That package has no sessions left to book",
    );
    const winner = (await raced
      .find((response) => response.status === 200)
      ?.json()) as Json;
    const spent = await creditOf(credit.id);
    assert.equal(spent.used, 3);
    const [{ booked } = { booked: 0 }] = await db
      .select({ booked: sql<number>`count(*)::int` })
      .from(schema.bookings)
      .where(eq(schema.bookings.creditId, credit.id));
    assert.equal(booked, 3, "three sessions, three bookings");
    assert.deepEqual(
      (await ok(await call("GET", `/api/book/${coaching.slug}`, buyer.cookie)))
        .credits,
      [],
      "nothing left to book from",
    );

    /* Given back, kept --------------------------------------------------- */

    // Cancelled by its link (before the cut-off): the session goes back.
    await ok(
      await call("POST", `${api(first.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    assert.equal((await creditOf(credit.id)).used, 2);
    assert.equal((await rowOf(first.href)).creditBack, true);
    const cancelledView = await ok(await call("GET", api(first.href)));
    assert.deepEqual(cancelledView.credit, {
      title: input.title,
      back: true,
      returns: false,
    });
    // Moved: it stays spent.
    await ok(
      await call("POST", `${api(second.href)}/move`, undefined, {
        startsAt: s5,
      }),
    );
    assert.equal((await creditOf(credit.id)).used, 2);
    assert.equal((await rowOf(second.href)).creditId, credit.id);
    // The host cancels one: back too.
    const winnerRow = await rowOf(winner.href);
    await ok(
      await call(
        "POST",
        `/api/admin/bookings/${winnerRow.id}/cancel`,
        admin.cookie,
      ),
    );
    assert.equal((await creditOf(credit.id)).used, 1);
    assert.equal((await rowOf(winner.href)).creditBack, true);
    await bookings.tick();
    assert.ok(
      sent.some(
        (message) =>
          message.email === buyer.email &&
          (message.body ?? "").includes(
            `The session is back in your ${input.title}: 2 sessions left.`,
          ),
      ),
    );

    /* Adjusted by an admin ----------------------------------------------- */

    const adjust = (change: number, cookie = admin.cookie) =>
      call("POST", `/api/admin/bookings/credits/${credit.id}/adjust`, cookie, {
        change,
      });
    assert.equal((await adjust(1, viewer.cookie)).status, 403);
    assert.equal((await adjust(2)).status, 400);
    const added = await ok(await adjust(1));
    assert.equal(added.buyers[0].left, 3);
    assert.equal(added.buyers[0].added, 1);
    const takenOff = await ok(await adjust(-1));
    assert.equal(takenOff.buyers[0].left, 2);
    assert.equal(takenOff.package.creditsLeft, 2);
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "booking.credits_adjusted"),
          eq(schema.auditLog.targetId, credit.id),
        ),
      )
      .orderBy(schema.auditLog.createdAt);
    assert.deepEqual(
      audits.map((row) => row.details),
      [
        { change: 1, before: 2, left: 3 },
        { change: -1, before: 3, left: 2 },
      ],
    );
    assert.equal(audits[0]?.targetType, "booking_credit");
    assert.ok(
      !JSON.stringify(audits).includes(buyer.email),
      "the audit names the package, not the buyer",
    );
    await ok(await adjust(-1));
    await ok(await adjust(-1));
    assert.equal(
      await refused(await adjust(-1), 409),
      "It has no sessions left to take off",
    );
    await ok(await adjust(1));
    assert.equal(leftOf(await creditOf(credit.id)), 1);

    /* Read-only and agents ------------------------------------------------ */

    const buyers = await ok(
      await call(
        "GET",
        `/api/admin/bookings/packages/${three.id}`,
        admin.cookie,
      ),
    );
    assert.equal(buyers.package.buyers, 1);
    assert.equal(buyers.buyers[0].email, buyer.email);
    assert.equal(buyers.buyers[0].name, buyer.name);
    assert.equal(buyers.buyers[0].state, "active");
    const masked = await call(
      "GET",
      `/api/admin/bookings/packages/${three.id}`,
      viewer.cookie,
    );
    const maskedText = await masked.text();
    assert.equal(masked.status, 200, maskedText);
    assert.ok(!maskedText.includes(buyer.email));
    assert.ok(!maskedText.includes(buyer.name));
    assert.equal(JSON.parse(maskedText).buyers[0].left, 1, "numbers stay");

    const tools = await run("list_booking_packages", {}, admin.cookie);
    assert.equal(tools.status, 200, JSON.stringify(tools.body));
    assert.deepEqual(
      tools.body.result.packages.map((pkg: Json) => pkg.id).sort(),
      [three.id, spare.id].sort(),
    );
    const toolBuyers = await run(
      "list_booking_packages",
      { packageId: three.id },
      admin.cookie,
    );
    assert.equal(toolBuyers.body.result.buyers[0].email, buyer.email);
    const toolMasked = await run(
      "list_booking_packages",
      { packageId: three.id },
      viewer.cookie,
    );
    assert.equal(toolMasked.status, 200);
    assert.ok(!JSON.stringify(toolMasked.body).includes(buyer.email));
    assert.equal(
      (await run("list_booking_packages", {}, buyer.cookie)).status,
      403,
    );
    const toolBookings = await run("list_bookings", {}, admin.cookie);
    const secondId = (await rowOf(second.href)).id;
    const fromPackage = toolBookings.body.result.bookings.find(
      (row: Json) => row.id === secondId,
    );
    assert.equal(fromPackage?.packageTitle, input.title);
    assert.equal(fromPackage?.price, 0);
    const toolOne = await run(
      "get_booking",
      { bookingId: firstRow.id },
      admin.cookie,
    );
    assert.equal(toolOne.body.result.booking.creditId, credit.id);
    assert.equal(toolOne.body.result.booking.creditBack, true);

    /* Guards ------------------------------------------------------------- */

    // A type a package sells keeps a price.
    assert.equal(
      await refused(
        await call(
          "PATCH",
          `/api/admin/bookings/types/${coaching.id}`,
          admin.cookie,
          { ...coachingInput, price: 0 },
        ),
        409,
      ),
      "A package sells this session, so it keeps a price: remove the package first",
    );
    // A free session's page offers no package, and booking it with one
    // spends none.
    const freePage = await ok(
      await call("GET", `/api/book/${free.slug}`, buyer.cookie),
    );
    assert.deepEqual(freePage.credits, []);
    // Not on the day kept for the package that runs out.
    const freeSlot = (freePage.slots as string[]).find(
      (slot) =>
        Date.parse(slot) > Date.now() + 2 * day &&
        slot.slice(0, 10) !== s6.slice(0, 10),
    );
    assert.ok(freeSlot);
    const usedBefore = (await creditOf(credit.id)).used;
    const freeBooked = await ok(
      await call(
        "POST",
        `/api/book/${free.slug}`,
        buyer.cookie,
        booking(buyer, { startsAt: freeSlot, creditId: credit.id }),
      ),
    );
    assert.equal((await rowOf(freeBooked.href)).creditId, null);
    assert.equal((await creditOf(credit.id)).used, usedBefore);

    // A type whose address is `packages` is a booking page like any other:
    // open signed out, and each booking counted once against the limit.
    const named = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Packages ${suffix}`,
        slug: "packages",
        minutes: 30,
        price: 0,
        noticeMinutes: 0,
      }),
    );
    assert.equal(named.slug, "packages");
    const namedPage = await ok(await call("GET", "/api/book/packages"));
    assert.equal(namedPage.type.slug, "packages");
    const oneAddress = testIp();
    const tries: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++)
      tries.push(
        (
          await app.request("/api/book/packages", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              origin: env.APP_ORIGIN,
              [CLIENT_IP_HEADER]: oneAddress,
              cookie: buyer.cookie,
            },
            body: "{}",
          })
        ).status,
      );
    assert.deepEqual(
      tries,
      [...Array(10).fill(400), 429],
      "ten tries, each counted once, then the limit",
    );

    // A type a package sells stays until the package goes.
    const other30 = await ok(
      await call("POST", "/api/admin/bookings/types", admin.cookie, {
        title: `Short call ${suffix}`,
        minutes: 30,
        price: 3000,
        noticeMinutes: 0,
      }),
    );
    const shortPack = await ok(
      await call("POST", "/api/admin/bookings/packages", admin.cookie, {
        ...input,
        title: `Two short calls ${suffix}`,
        typeId: other30.id,
        sessions: 2,
      }),
    );
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/bookings/packages/${three.id}`,
          admin.cookie,
          { ...input, typeId: other30.id },
        )
      ).status,
      409,
      "a bought package's sessions stay of their type",
    );
    assert.equal(
      await refused(
        await call(
          "DELETE",
          `/api/admin/bookings/types/${other30.id}`,
          admin.cookie,
        ),
        409,
      ),
      "A package is of its sessions: remove the package first, or hide it instead",
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/bookings/packages/${shortPack.id}`,
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "DELETE",
        `/api/admin/bookings/types/${other30.id}`,
        admin.cookie,
      ),
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/bookings/packages/${three.id}`,
          admin.cookie,
        )
      ).status,
      409,
      "a bought package is switched off, not deleted",
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/bookings/packages/${three.id}`,
          viewer.cookie,
        )
      ).status,
      403,
    );
    // Switched off: off /book, its product archived, its buyers keep it.
    const off = await ok(
      await call(
        "PATCH",
        `/api/admin/bookings/packages/${three.id}`,
        admin.cookie,
        { ...input, status: "hidden" },
      ),
    );
    assert.equal(off.status, "hidden");
    const [archived] = await db
      .select({ status: schema.storeProducts.status })
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, three.productId));
    assert.equal(archived?.status, "archived");
    assert.ok(
      !(await ok(await call("GET", "/api/book"))).packages.some(
        (pkg: Json) => pkg.id === three.id,
      ),
    );
    assert.equal(
      (await call("POST", `/api/book/packages/${three.id}`, buyer.cookie))
        .status,
      404,
    );
    assert.equal(
      (await ok(await call("GET", `/api/book/${coaching.slug}`, buyer.cookie)))
        .credits[0]?.left,
      1,
      "the buyer still books from it",
    );
    // One nobody bought goes, its product archived.
    await ok(
      await call(
        "DELETE",
        `/api/admin/bookings/packages/${spare.id}`,
        admin.cookie,
      ),
    );
    const [spareProduct] = await db
      .select({ status: schema.storeProducts.status })
      .from(schema.storeProducts)
      .where(eq(schema.storeProducts.id, spare.productId));
    assert.equal(spareProduct?.status, "archived");

    /* A checkout closed unpaid ------------------------------------------- */

    await ok(
      await call(
        "PATCH",
        `/api/admin/bookings/packages/${three.id}`,
        admin.cookie,
        input,
      ),
    );
    const lapsing = await ok(
      await call("POST", "/api/admin/bookings/packages", admin.cookie, {
        ...input,
        title: `Lapsing ${suffix}`,
      }),
    );
    await ok(
      await call("POST", `/api/book/packages/${lapsing.id}`, other.cookie),
    );
    const lapsedOrder = nth(sessions, 1).orderId;
    await db
      .update(schema.storeOrders)
      .set({ status: "expired" })
      .where(eq(schema.storeOrders.id, lapsedOrder));
    await bookings.tick();
    const [lapsed] = await db
      .select()
      .from(schema.bookingCredits)
      .where(eq(schema.bookingCredits.orderId, lapsedOrder));
    assert.equal(lapsed?.status, "lapsed");
    assert.deepEqual(
      (
        await ok(
          await call("GET", "/api/account/booking-packages", other.cookie),
        )
      ).credits,
      [],
    );
    // A late payment would still turn it on, so the package stays.
    assert.equal(
      await refused(
        await call(
          "DELETE",
          `/api/admin/bookings/packages/${lapsing.id}`,
          admin.cookie,
        ),
        409,
      ),
      "Someone has bought it, or started to: switch it off instead, so nobody new can buy it",
    );

    /* Refunded ------------------------------------------------------------ */

    // A full refund cancels what's left; the session booked stays.
    const stillBooked = await rowOf(second.href);
    await deliver(
      stripeEvent("charge.refunded.store", `evt_refund_${suffix}`, {
        payment_intent: `pi_packages_a_${suffix}`,
        amount: 15000,
        amount_captured: 15000,
        amount_refunded: 15000,
        refunded: true,
      }),
    );
    const refundedCredit = await creditOf(credit.id);
    assert.equal(refundedCredit.status, "refunded");
    assert.equal(refundedCredit.voided, 1);
    assert.equal(leftOf(refundedCredit), 0);
    assert.equal((await rowOf(second.href)).status, "confirmed");
    assert.equal(stillBooked.status, "confirmed");
    assert.deepEqual(
      (await ok(await call("GET", `/api/book/${coaching.slug}`, buyer.cookie)))
        .credits,
      [],
    );
    assert.equal(
      await refused(await adjust(1), 409),
      "Its order was refunded, so its sessions were cancelled",
    );
    const refundedAccount = await ok(
      await call("GET", "/api/account/booking-packages", buyer.cookie),
    );
    assert.equal(refundedAccount.credits[0].state, "refunded");
    assert.equal(refundedAccount.credits[0].left, 0);
    assert.equal(refundedAccount.credits[0].bookHref, null);
    // Cancelling a session booked from it now gives nothing back.
    await ok(
      await call("POST", `${api(second.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    assert.equal((await rowOf(second.href)).creditBack, false);
    assert.equal((await creditOf(credit.id)).used, 1);

    /* Run out ------------------------------------------------------------- */

    // Bought, one session booked, then its time runs out.
    await ok(
      await call("POST", `/api/book/packages/${three.id}`, other.cookie),
    );
    const lateOrder = nth(sessions, 2).orderId;
    await paid(lateOrder, `pi_packages_b_${suffix}`, other);
    const [late] = await db
      .select()
      .from(schema.bookingCredits)
      .where(eq(schema.bookingCredits.orderId, lateOrder));
    assert.ok(late);
    assert.equal(late.status, "active");
    const lastOne = await ok(
      await call(
        "POST",
        `/api/book/${coaching.slug}`,
        other.cookie,
        booking(other, { startsAt: s6, creditId: late.id }),
      ),
    );
    assert.equal((await creditOf(late.id)).used, 1);
    await db
      .update(schema.bookingCredits)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.bookingCredits.id, late.id));
    // Its page doesn't promise the session back.
    assert.deepEqual((await ok(await call("GET", api(lastOne.href)))).credit, {
      title: input.title,
      back: false,
      returns: false,
    });
    // Nothing added to it or taken off.
    const adjustLate = (change: number) =>
      call(
        "POST",
        `/api/admin/bookings/credits/${late.id}/adjust`,
        admin.cookie,
        {
          change,
        },
      );
    const runOut =
      "It has run out, so its sessions can't be booked: nothing to add or take off";
    assert.equal(await refused(await adjustLate(1), 409), runOut);
    assert.equal(await refused(await adjustLate(-1), 409), runOut);
    const lateBuyers = await ok(
      await call(
        "GET",
        `/api/admin/bookings/packages/${three.id}`,
        admin.cookie,
      ),
    );
    assert.equal(
      lateBuyers.buyers.find((row: Json) => row.id === late.id)?.state,
      "expired",
      "read as run out, though it has sessions left",
    );
    // Cancelled: the session doesn't go back, and no email says it did.
    const sentBefore = sent.length;
    await ok(
      await call("POST", `${api(lastOne.href)}/cancel`, undefined, {
        reason: "",
      }),
    );
    assert.equal((await rowOf(lastOne.href)).creditBack, false);
    assert.equal((await creditOf(late.id)).used, 1);
    await bookings.tick();
    const cancelMail = sent
      .slice(sentBefore)
      .filter((message) => /^Cancelled/.test(message.subject ?? ""));
    assert.ok(cancelMail.length > 0, "its cancellation emails went");
    assert.ok(
      cancelMail.every(
        (message) =>
          !(message.body ?? "").includes("back in your") &&
          !(message.body ?? "").includes("went back to their"),
      ),
    );
  } finally {
    const orderIds = (
      await db
        .select({ id: schema.bookingCredits.orderId })
        .from(schema.bookingCredits)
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
    const productIds = [
      ...(
        await db
          .select({ id: schema.bookingTypes.productId })
          .from(schema.bookingTypes)
      ).map((row) => row.id),
      ...(
        await db
          .select({ id: schema.bookingPackages.productId })
          .from(schema.bookingPackages)
      ).map((row) => row.id),
      ...(
        await db
          .select({ id: schema.storeProducts.id })
          .from(schema.storeProducts)
          .where(sql`${schema.storeProducts.slug} like 'booking-package-%'`)
      ).map((row) => row.id),
    ].filter((id): id is string => !!id);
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

/** A list's item that the test needs there. */
function nth<T>(list: readonly T[], index: number): T {
  const item = list[index];
  assert.ok(item !== undefined, `item ${index} is there`);
  return item;
}

/** What a credit has left to book. */
function leftOf(row: {
  sessions: number;
  added: number;
  used: number;
  voided: number;
}) {
  return Math.max(0, row.sessions + row.added - row.used - row.voided);
}
