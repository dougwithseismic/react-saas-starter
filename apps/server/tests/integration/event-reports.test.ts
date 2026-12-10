import assert from "node:assert/strict";
import test from "node:test";
import type { EventReport, EventsReport } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { recordingEmail } from "../fixtures/email.js";
import { testIp } from "./client-ip.js";

const day = 86_400_000;

// Event reports (PRD 147, part C3), against a database: an ended event's
// tickets from five orders and a free registration, with a code, a group
// discount, a partial and a full refund, a door sale, check-ins, and
// buyers from a UTM tag, a referring site, a first visit and nowhere. The
// report adds up by tier, day, discount and source to the totals; the CSV
// says the same; Analytics → Events counts the window's sales; and the
// demo viewer reads the very same numbers while a member is refused.
test("event reports: sales by tier, day, discount and source, check-in, CSV and across events", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const auth = createAuth(db, env, undefined, undefined, undefined, {
    sendEmail: recordingEmail(env).send,
  });
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const orderIds: string[] = [];
  const eventId = `report-event-${suffix}`;
  const productId = `report-product-${suffix}`;
  const visitor = `report-visitor-${suffix}`;

  async function call(path: string, cookie?: string) {
    return app.request(path, {
      headers: {
        origin: env.APP_ORIGIN,
        "x-forwarded-for": testIp(),
        ...(cookie ? { cookie } : {}),
      },
    });
  }
  async function ok<T>(response: Response): Promise<T> {
    assert.equal(response.status, 200, await response.clone().text());
    return response.json() as Promise<T>;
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
    return cookie;
  }

  const now = Date.now();
  // Noon UTC, so a day is the same in London.
  const noon = (daysAgo: number) =>
    new Date(Math.floor((now - daysAgo * day) / day) * day + 12 * 3_600_000);
  const visit = (
    referrer: string | null,
    utm: Record<string, string> = {},
  ) => ({
    referrer,
    utm,
  });
  let tickets = 0;
  async function order(
    key: string,
    values: Partial<typeof schema.storeOrders.$inferInsert>,
  ) {
    const id = `report-order-${key}-${suffix}`;
    orderIds.push(id);
    await db.insert(schema.storeOrders).values({
      id,
      status: "paid",
      currency: "gbp",
      subtotal: values.total ?? 0,
      total: 0,
      email: `buyer-${key}-${suffix}@example.com`,
      name: "A buyer",
      paidAt: noon(10),
      ...values,
    });
    return id;
  }
  async function ticket(
    tier: "general" | "vip",
    values: Partial<typeof schema.eventTickets.$inferInsert>,
  ) {
    tickets += 1;
    await db.insert(schema.eventTickets).values({
      id: `report-ticket-${tickets}-${suffix}`,
      eventId,
      tierId: `${productId}-${tier}`,
      tierName: tier === "vip" ? "VIP" : "General",
      buyerEmail: `holder-${tickets}-${suffix}@example.com`,
      name: "A holder",
      email: `holder-${tickets}-${suffix}@example.com`,
      status: "valid",
      code: `R${suffix.slice(0, 6)}${tickets}`.toUpperCase(),
      issuedAt: noon(10),
      createdAt: noon(10),
      ...values,
    });
  }

  try {
    const admin = await signup("reports-admin", "admin");
    const viewer = await signup("reports-viewer", "viewer");
    const member = await signup("reports-member");

    await db.insert(schema.storeProducts).values({
      id: productId,
      slug: productId,
      title: "Report night",
      status: "active",
      price: 2500,
    });
    await db.insert(schema.storeVariants).values([
      { id: `${productId}-general`, productId, stock: 100 },
      { id: `${productId}-vip`, productId, stock: 10 },
    ]);
    await db.insert(schema.communityEvents).values({
      id: eventId,
      audience: "anyone",
      slug: eventId,
      title: "Report night",
      startsAt: new Date(now - 2 * day),
      endsAt: new Date(now - day),
      timeZone: "Europe/London",
      place: "in_person",
      publishedAt: new Date(now - 20 * day),
    });
    await db.insert(schema.eventTicketTiers).values([
      { id: `${productId}-general`, eventId, name: "General", position: 0 },
      { id: `${productId}-vip`, eventId, name: "VIP", position: 1 },
    ]);
    await db.insert(schema.firstTouches).values({
      visitorId: visitor,
      landingPath: "/events",
      referrer: "news.ycombinator.com",
      utm: {},
      firstSeenAt: new Date(now - 30 * day),
    });

    // A: two General with a code, from a newsletter campaign; one came.
    const tagged = visit(null, {
      utm_source: "Newsletter",
      utm_campaign: "launch",
    });
    const a = await order("a", {
      total: 5000,
      discount: 500,
      promotionCodes: ["EARLY"],
    });
    for (const came of [true, false])
      await ticket("general", {
        orderId: a,
        price: 2250,
        fee: 250,
        discountCode: "EARLY",
        visit: tagged,
        checkedInAt: came ? new Date(now - 2 * day) : null,
      });
    // B: one VIP from Google, part refunded; came.
    const b = await order("b", {
      total: 9000,
      amountRefunded: 1000,
      status: "partially_refunded",
    });
    await ticket("vip", {
      orderId: b,
      price: 9000,
      visit: visit("www.google.com"),
      checkedInAt: new Date(now - 2 * day),
    });
    // C: refunded whole, so its ticket is void and isn't sold.
    const c = await order("c", {
      total: 2500,
      amountRefunded: 2500,
      status: "refunded",
    });
    await ticket("general", {
      orderId: c,
      price: 2500,
      status: "void",
      voidReason: "refunded",
    });
    // D: sold at the door on the night, and let in.
    const d = await order("d", {
      total: 3000,
      doorPayment: "cash",
      paidAt: noon(2),
    });
    await ticket("general", {
      orderId: d,
      price: 3000,
      issuedAt: noon(2),
      checkedInAt: noon(2),
    });
    // E: three General with the group discount, from a first visit.
    const e = await order("e", {
      total: 5400,
      discount: 600,
      paidAt: noon(5),
      visitorId: visitor,
    });
    for (let n = 0; n < 3; n++)
      await ticket("general", {
        orderId: e,
        price: 1800,
        issuedAt: noon(5),
        visitorId: visitor,
      });
    // A free registration from nowhere.
    await ticket("general", { price: 0, issuedAt: noon(5) });

    const report = await ok<EventReport>(
      await call(`/api/admin/community/events/${eventId}/report`, admin),
    );
    assert.equal(report.event.ended, true);
    assert.deepEqual(report.totals, {
      tickets: 8,
      orders: 4,
      revenue: 21_400,
      free: 1,
      refunded: 3500,
      door: { tickets: 1, orders: 1, revenue: 3000 },
    });
    assert.deepEqual(
      report.tiers.map((tier) => [
        tier.name,
        tier.tickets,
        tier.orders,
        tier.revenue,
        tier.checkedIn,
      ]),
      [
        ["General", 7, 3, 13_400, 2],
        ["VIP", 1, 1, 8000, 1],
      ],
    );
    assert.deepEqual(report.discounts, [
      { code: "Group discount", group: true, tickets: 3, orders: 1, off: 600 },
      { code: "EARLY", group: false, tickets: 2, orders: 1, off: 500 },
    ]);
    assert.deepEqual(
      report.sources.map((source) => [
        source.source,
        source.via,
        source.tickets,
        source.orders,
        source.revenue,
      ]),
      [
        ["google.com", "referrer", 1, 1, 8000],
        ["news.ycombinator.com", "first_visit", 3, 1, 5400],
        ["newsletter", "utm", 2, 1, 5000],
        ["At the door", "door", 1, 1, 3000],
        ["Direct", "direct", 1, 0, 0],
      ],
    );
    assert.deepEqual(report.campaigns, [
      { campaign: "launch", tickets: 2, orders: 1, revenue: 5000 },
    ]);
    assert.deepEqual(report.checkIn, {
      valid: 8,
      checkedIn: 3,
      rate: 3 / 8,
      noShows: 5,
    });
    // Every day from the first sale to the last, in London's days.
    assert.equal(report.days.length, 9);
    assert.equal(report.days[0]?.day, noon(10).toISOString().slice(0, 10));
    assert.deepEqual(
      [report.days[0]?.tickets, report.days[0]?.revenue],
      [3, 13_000],
    );
    assert.equal(
      report.days.reduce((sum, each) => sum + each.tickets, 0),
      8,
    );
    assert.equal(
      report.days.reduce((sum, each) => sum + each.revenue, 0),
      21_400,
    );

    // The viewer reads the same numbers; a member doesn't.
    assert.deepEqual(
      await ok<EventReport>(
        await call(`/api/admin/community/events/${eventId}/report`, viewer),
      ),
      report,
    );
    assert.equal(
      (await call(`/api/admin/community/events/${eventId}/report`, member))
        .status,
      403,
    );
    assert.equal(
      (await call(`/api/admin/community/events/${eventId}/report`)).status,
      401,
    );
    assert.equal(
      (
        await call(
          `/api/admin/community/events/missing-${suffix}/report`,
          admin,
        )
      ).status,
      404,
    );

    // The CSV says the same, the viewer's too: it has nobody in it.
    const csv = await call(
      `/api/admin/community/events/${eventId}/report.csv`,
      viewer,
    );
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /text\/csv/);
    const lines = (await csv.text()).split(/\r?\n/);
    assert.ok(
      lines.includes("Total,Tickets sold,8,4,214.00,,3"),
      String(lines[1]),
    );
    assert.ok(lines.includes("Tier,General,7,3,134.00,,2"));
    assert.ok(lines.includes("Discount,EARLY,2,1,,5.00,"));
    assert.ok(lines.includes("Source,google.com,1,1,80.00,,"));
    assert.ok(lines.includes("Check-in,No-shows,5,,,,"));
    assert.ok(!lines.some((line) => line.includes("@example.com")));

    // Across events: the last 30 days hold every sale; the last 7, the
    // door sale, the group's three and the free one.
    const month = await ok<EventsReport>(
      await call("/api/admin/analytics/events?days=30", viewer),
    );
    assert.equal(month.window, 30);
    assert.equal(month.days.length, 30);
    const ours = month.events.find((each) => each.id === eventId);
    assert.deepEqual(
      ours && [ours.tickets, ours.orders, ours.revenue, ours.checkIn.rate],
      [8, 4, 21_400, 3 / 8],
    );
    assert.ok(month.totals.tickets >= 8);
    assert.ok(month.checkIn.valid >= 8);
    const week = await ok<EventsReport>(
      await call("/api/admin/analytics/events?days=7", admin),
    );
    const thisWeek = week.events.find((each) => each.id === eventId);
    assert.deepEqual(
      thisWeek && [thisWeek.tickets, thisWeek.orders, thisWeek.revenue],
      [5, 2, 8400],
    );
    assert.equal(
      (await call("/api/admin/analytics/events?days=7", member)).status,
      403,
    );
  } finally {
    await db
      .delete(schema.communityEvents)
      .where(eq(schema.communityEvents.id, eventId));
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
    await db
      .delete(schema.storeProducts)
      .where(eq(schema.storeProducts.id, productId));
    await db
      .delete(schema.firstTouches)
      .where(eq(schema.firstTouches.visitorId, visitor));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
