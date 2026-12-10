import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  createDoor,
  doorLinkOf,
  doorQr,
  doorToken,
} from "../../src/modules/events/door.js";
import { ticketToken } from "../../src/modules/events/ticket-links.js";
import { testIp } from "./client-ip.js";

/*
 * The door (PRD 147, part C1), against a database (never Stripe, never
 * Resend): who opens it (an admin by role, door staff by a signed link
 * that a new link or turning it off shuts, the read-only demo masked and
 * unable to admit or sell), each ticket admitted once whatever order the
 * scans arrive in (a scan sent again is the same scan, a second phone is
 * told when and by whom), taking a check-in back, the page's reads since
 * its last, sales at the door kept as paid orders the store shows and
 * Stripe never writes, and the attendee list with check-ins, filtered and
 * as CSV.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const hour = 3_600_000;
const day = 24 * hour;

test("event door: check-in, offline scans, door sales and the attendee list", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const secret = env.BETTER_AUTH_SECRET;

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
    if (role)
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
    };
  }
  const ticketRow = async (id: string) => {
    const [row] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.id, id));
    assert.ok(row);
    return row;
  };
  const human = { elapsedMs: 8_000 };
  const scan = (
    ticketId: string,
    key: string,
    at = new Date(),
    kind: "admit" | "undo" = "admit",
    of?: string,
  ) => ({
    key: `scan-${key}-${suffix}`,
    ticketId,
    kind,
    at: at.toISOString(),
    of,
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
    const admin = await signup("door-admin", "admin");
    const viewer = await signup("door-viewer", "viewer");
    const member = await signup("door-member");

    async function makeEvent(slug: string, capacity: number) {
      const startsAt = new Date(Date.now() + 2 * hour);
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

    const slug = `door-${suffix}`;
    const event = await makeEvent(slug, 6);
    const saved = await ok(
      await call("PUT", `/api/admin/events/${event.id}/tickets`, admin.cookie, {
        baseUpdatedAt: null,
        tiers: [
          { name: "Free", price: 0 },
          // Ended online: the door sells it anyway.
          {
            name: "Standard",
            price: 1500,
            salesEnd: new Date(Date.now() - hour).toISOString(),
          },
          { name: "Pay what you want", price: 500, payWhatYouWant: true },
        ],
        settings: {
          groupDiscount: null,
          bookingFee: null,
          transfers: true,
          cancellation: null,
          questions: [
            {
              id: "diet",
              label: "Dietary needs",
              kind: "text",
              required: false,
              per: "ticket",
            },
          ],
        },
      }),
    );
    const [freeTier, standardTier, pwywTier] = saved.tiers.map(
      (tier: Json) => tier.id as string,
    );
    const bought = await ok(
      await call("POST", `/api/events/${slug}/checkout`, undefined, {
        lines: [{ tierId: freeTier, quantity: 2 }],
        buyer: { name: "Ann Archer", email: `ann-${suffix}@example.com` },
        attendees: [
          { name: "Ann Archer", answers: { diet: "Vegan" } },
          { name: "Bo Baker", email: `bo-${suffix}@example.com` },
        ],
        ...human,
      }),
    );
    assert.equal(bought.kind, "free");
    const madeTickets = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.eventId, event.id))
      .orderBy(schema.eventTickets.name);
    const ann = madeTickets.find((row) => row.name === "Ann Archer");
    const bo = madeTickets.find((row) => row.name === "Bo Baker");
    assert.ok(ann && bo);
    const doorUrl = `/api/door/${event.id}`;

    /* Who opens the door ------------------------------------------------- */

    assert.equal((await call("GET", doorUrl)).status, 401);
    assert.equal((await call("GET", doorUrl, member.cookie)).status, 403);
    const first = await ok(await call("GET", doorUrl, admin.cookie));
    assert.equal(first.access, "admin");
    assert.equal(first.full, true);
    assert.equal(first.sells, true);
    assert.equal(first.currency, "GBP");
    assert.deepEqual(first.counts, { admitted: 0, total: 2 });
    assert.deepEqual(
      first.tickets.map((ticket: Json) => ticket.name),
      ["Ann Archer", "Bo Baker"],
    );
    const annSeen = first.tickets.find((ticket: Json) => ticket.id === ann.id);
    // Matched by a hash of its link's token, which never leaves the server.
    assert.equal(annSeen.qr, doorQr(ticketToken(secret, ann.id, 0)));
    assert.equal(annSeen.code, ann.code);
    assert.ok(!JSON.stringify(first).includes(ticketToken(secret, ann.id, 0)));
    assert.deepEqual(
      first.tiers.map((tier: Json) => [tier.name, tier.price, tier.left]),
      [
        ["Free", 0, 4],
        ["Standard", 1500, 4],
        ["Pay what you want", 500, 4],
      ],
    );

    // The read-only demo: masked, and it can't let anyone in or sell.
    const masked = await ok(await call("GET", doorUrl, viewer.cookie));
    assert.equal(masked.access, "viewer");
    const annMasked = masked.tickets.find(
      (ticket: Json) => ticket.id === ann.id,
    );
    assert.equal(annMasked.name, "A. A.");
    assert.equal(annMasked.code, "····-····");
    assert.equal(annMasked.qr, "");
    assert.ok(!JSON.stringify(masked).includes("Archer"));
    assert.equal(
      (
        await call("POST", `${doorUrl}/scans`, viewer.cookie, {
          scans: [scan(ann.id, "viewer")],
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("POST", `${doorUrl}/sales`, viewer.cookie, {
          id: crypto.randomUUID(),
          tierId: freeTier,
          quantity: 1,
          name: "Demo",
          payment: "cash",
        })
      ).status,
      403,
    );
    assert.equal((await ticketRow(ann.id)).checkedInAt, null);

    // The door staff link: none yet; made; the demo never sees it.
    const linkUrl = `/api/admin/events/${event.id}/door-link`;
    assert.deepEqual(await ok(await call("GET", linkUrl, admin.cookie)), {
      href: null,
      adminHref: `/door/${event.id}`,
    });
    const link = await ok(await call("POST", linkUrl, admin.cookie));
    const token = doorToken(secret, event.id, 1);
    assert.equal(link.href, `/door/${encodeURIComponent(token)}`);
    assert.deepEqual(doorLinkOf(secret, token), {
      eventId: event.id,
      version: 1,
    });
    assert.equal(doorLinkOf(secret, `${token}x`), null);
    assert.equal((await call("GET", linkUrl, viewer.cookie)).status, 403);
    assert.equal((await call("POST", linkUrl, viewer.cookie)).status, 403);
    assert.equal((await call("POST", linkUrl, member.cookie)).status, 403);
    const staffUrl = `/api/door/${encodeURIComponent(token)}`;
    const staffed = await ok(await call("GET", staffUrl));
    assert.equal(staffed.access, "staff");
    assert.equal(staffed.event.id, event.id);
    // A forged link, or one for another event, opens nothing.
    const other = await makeEvent(`door-other-${suffix}`, 10);
    assert.equal(
      (
        await call(
          "GET",
          `/api/door/${encodeURIComponent(`${other.id}.1.${token.split(".")[2]}`)}`,
        )
      ).status,
      404,
    );

    /* Each ticket admitted once ------------------------------------------ */

    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000);
    const firstScan = scan(ann.id, "a1", tenMinutesAgo);
    // Two phones, one offline: the first in wins; the second is told.
    const scanned = await ok(
      await call("POST", `${staffUrl}/scans`, undefined, {
        scans: [firstScan, scan(ann.id, "a2")],
        by: "Sam at the door",
      }),
    );
    assert.deepEqual(
      scanned.results.map((each: Json) => [each.result, each.checkedInBy]),
      [
        ["admitted", "Sam at the door"],
        ["already", "Sam at the door"],
      ],
    );
    // The scan's own time, from while it was offline.
    assert.equal(
      scanned.results[0].checkedInAt,
      new Date(firstScan.at).toISOString(),
    );
    assert.deepEqual(scanned.counts, { admitted: 1, total: 2 });
    // The same scan sent again (its answer lost) is the one that let them in.
    const again = await ok(
      await call("POST", `${staffUrl}/scans`, undefined, {
        scans: [firstScan],
      }),
    );
    assert.equal(again.results[0].result, "admitted");
    const annIn = await ticketRow(ann.id);
    assert.equal(annIn.checkedInName, "Sam at the door");
    assert.equal(annIn.checkedInBy, null);
    assert.equal(annIn.checkInKey, firstScan.key);

    assert.equal(scanned.results[0].checkInKey, firstScan.key);
    // The second phone learns which check-in it is, for an undo to name.
    assert.equal(scanned.results[1].checkInKey, firstScan.key);
    // An undo must name the check-in it takes back.
    assert.equal(
      (
        await call("POST", `${staffUrl}/scans`, undefined, {
          scans: [scan(ann.id, "a2b", new Date(), "undo")],
        })
      ).status,
      400,
    );

    // Taken back by an admin, then admitted by them; a time ahead of now
    // (a phone's wrong clock) is taken as now.
    const undone = await ok(
      await call("POST", `${doorUrl}/scans`, admin.cookie, {
        scans: [
          scan(ann.id, "a3", new Date(), "undo", firstScan.key),
          scan(ann.id, "a4", new Date(Date.now() + day)),
        ],
      }),
    );
    assert.deepEqual(
      undone.results.map((each: Json) => [each.result, each.checkedInBy]),
      [
        ["undone", null],
        ["admitted", admin.name],
      ],
    );
    const readmitted = await ticketRow(ann.id);
    assert.equal(readmitted.checkedInBy, admin.id);
    assert.ok((readmitted.checkedInAt?.getTime() ?? 0) <= Date.now());
    // An undo of the first check-in arriving late (a phone that was
    // offline, or a lost answer sent again) leaves the later one alone.
    const late = await ok(
      await call("POST", `${staffUrl}/scans`, undefined, {
        scans: [scan(ann.id, "a3", new Date(), "undo", firstScan.key)],
      }),
    );
    assert.deepEqual(
      late.results.map((each: Json) => [
        each.result,
        each.checkedInBy,
        each.checkInKey,
      ]),
      [["already", admin.name, scan(ann.id, "a4").key]],
    );
    assert.equal((await ticketRow(ann.id)).checkedInBy, admin.id);

    // Not this event's, made up, or void.
    const strangers = await ok(
      await call("POST", `${doorUrl}/scans`, admin.cookie, {
        scans: [scan("no-such-ticket", "x1"), scan(bo.id, "x2")],
      }),
    );
    assert.equal(strangers.results[0].result, "unknown");
    assert.equal(strangers.results[1].result, "admitted");
    assert.equal(
      (
        await ok(
          await call("POST", `/api/door/${other.id}/scans`, admin.cookie, {
            scans: [scan(ann.id, "x3")],
          }),
        )
      ).results[0].result,
      "unknown",
    );
    await db
      .update(schema.eventTickets)
      .set({ checkedInAt: null, checkInKey: null, checkedInName: null })
      .where(eq(schema.eventTickets.id, bo.id));
    await db
      .update(schema.eventTickets)
      .set({
        status: "void",
        voidReason: "cancelled",
        voidedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(schema.eventTickets.id, bo.id));
    assert.equal(
      (
        await ok(
          await call("POST", `${doorUrl}/scans`, admin.cookie, {
            scans: [scan(bo.id, "x4")],
          }),
        )
      ).results[0].result,
      "void",
    );
    // Too many at once is refused whole.
    assert.equal(
      (
        await call("POST", `${doorUrl}/scans`, admin.cookie, {
          scans: Array.from({ length: 201 }, (_, n) => scan(ann.id, `m${n}`)),
        })
      ).status,
      400,
    );

    // Its holder can't change a ticket that's been used.
    const changed = await call(
      "PATCH",
      `/api/tickets/${encodeURIComponent(ticketToken(secret, ann.id, 0))}`,
      undefined,
      { name: "Someone Else", answers: {} },
    );
    assert.equal(changed.status, 409, await changed.clone().text());
    assert.match((await changed.json()).error.message, /used at the door/);

    // The page's next read: only what changed since, the void one too.
    const since = await ok(
      await call(
        "GET",
        `${doorUrl}?since=${encodeURIComponent(first.at)}`,
        admin.cookie,
      ),
    );
    assert.equal(since.full, false);
    assert.deepEqual(
      since.tickets.map((ticket: Json) => [ticket.name, ticket.status]).sort(),
      [
        ["Ann Archer", "valid"],
        ["Bo Baker", "void"],
      ],
    );
    assert.deepEqual(since.counts, { admitted: 1, total: 1 });

    /* The staff link moved on, and turned off ---------------------------- */

    const second = await ok(await call("POST", linkUrl, admin.cookie));
    assert.equal(
      second.href,
      `/door/${encodeURIComponent(doorToken(secret, event.id, 2))}`,
    );
    assert.equal((await call("GET", staffUrl)).status, 404);
    await ok(await call("DELETE", linkUrl, admin.cookie));
    assert.equal(
      (await ok(await call("GET", linkUrl, admin.cookie))).href,
      null,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/door/${encodeURIComponent(doorToken(secret, event.id, 2))}`,
        )
      ).status,
      404,
    );
    // A link made after it's a new one: neither old link opens again.
    const third = await ok(await call("POST", linkUrl, admin.cookie));
    const thirdToken = doorToken(secret, event.id, 3);
    assert.equal(third.href, `/door/${encodeURIComponent(thirdToken)}`);
    assert.equal((await call("GET", staffUrl)).status, 404);
    const staffNow = `/api/door/${encodeURIComponent(thirdToken)}`;

    /* Sales at the door -------------------------------------------------- */

    const saleId = crypto.randomUUID();
    const sale = {
      id: saleId,
      tierId: standardTier,
      quantity: 2,
      name: "Cy Cooper",
      payment: "cash",
      by: "Sam at the door",
    };
    const sold = await ok(
      await call("POST", `${staffNow}/sales`, undefined, sale),
    );
    assert.equal(sold.orderId, saleId);
    assert.equal(sold.total, 3000);
    assert.equal(sold.currency, "GBP");
    assert.equal(sold.tickets.length, 2);
    assert.ok(
      sold.tickets.every(
        (ticket: Json) =>
          ticket.status === "valid" &&
          ticket.checkedInBy === "Sam at the door" &&
          ticket.checkedInAt,
      ),
    );
    assert.deepEqual(sold.counts, { admitted: 3, total: 3 });
    const [order] = await db
      .select()
      .from(schema.storeOrders)
      .where(eq(schema.storeOrders.id, saleId));
    assert.ok(order);
    assert.equal(order.status, "paid");
    assert.equal(order.doorPayment, "cash");
    assert.equal(order.stripeSessionId, null);
    assert.equal(order.total, 3000);
    assert.ok(order.paidAt);
    const soldRows = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.orderId, saleId));
    // Nobody to email them to: never mailed.
    assert.ok(soldRows.every((row) => row.emailedAt && row.price === 1500));
    // Sent again (its answer lost): the same order, nothing more.
    const resent = await ok(
      await call("POST", `${staffNow}/sales`, undefined, sale),
    );
    assert.equal(resent.orderId, saleId);
    assert.deepEqual(
      resent.tickets.map((ticket: Json) => ticket.id).sort(),
      sold.tickets.map((ticket: Json) => ticket.id).sort(),
    );
    assert.equal(
      (
        await db
          .select({ id: schema.eventTickets.id })
          .from(schema.eventTickets)
          .where(eq(schema.eventTickets.orderId, saleId))
      ).length,
      2,
    );
    // The store keeps it as a paid order, paid at the door: no refund
    // through Stripe, which never saw it.
    const adminOrder = await ok(
      await call("GET", `/api/admin/store/orders/${saleId}`, admin.cookie),
    );
    assert.equal(adminOrder.status, "paid");
    assert.equal(adminOrder.payment.door, "cash");
    assert.equal(adminOrder.payment.paymentIntent, null);
    assert.equal(adminOrder.actions.refund, false);
    assert.ok(
      adminOrder.timeline.some(
        (each: Json) =>
          each.kind === "paid" &&
          each.message === "Paid at the door in cash, sold by Sam at the door",
      ),
    );
    // Pay what you want: at least its price; the places are the online ones.
    assert.equal(
      (
        await call("POST", `${doorUrl}/sales`, admin.cookie, {
          id: crypto.randomUUID(),
          tierId: pwywTier,
          quantity: 1,
          amount: 100,
          name: "Dee",
          payment: "card",
        })
      ).status,
      400,
    );
    const tooMany = await call("POST", `${doorUrl}/sales`, admin.cookie, {
      id: crypto.randomUUID(),
      tierId: freeTier,
      quantity: 4,
      name: "Big Group",
      payment: "cash",
    });
    assert.equal(tooMany.status, 409);
    assert.match((await tooMany.json()).error.message, /Only 3 Free are left/);
    // Not let in yet, paid by card, an address to email them to.
    const later = await ok(
      await call("POST", `${doorUrl}/sales`, admin.cookie, {
        id: crypto.randomUUID(),
        tierId: pwywTier,
        quantity: 1,
        amount: 800,
        name: "Dee Dunn",
        email: `DEE-${suffix}@example.com`,
        payment: "card",
        admit: false,
      }),
    );
    assert.equal(later.total, 800);
    assert.equal(later.tickets[0].checkedInAt, null);
    const [deeRow] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.orderId, later.orderId));
    assert.equal(deeRow?.email, `dee-${suffix}@example.com`);
    assert.equal(deeRow?.checkedInBy, null);
    // The same id is the same sale, whatever else it says; another
    // event's door refuses it.
    assert.equal(
      (
        await call("POST", `${doorUrl}/sales`, admin.cookie, {
          ...sale,
          tierId: freeTier,
          id: later.orderId,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("POST", `/api/door/${other.id}/sales`, admin.cookie, {
          ...sale,
          id: later.orderId,
        })
      ).status,
      409,
    );

    // The door's own module emails a sale's tickets when given an address.
    const mailed: string[][] = [];
    const door = createDoor(db, {
      secret,
      mailTickets: async ({ ids }) => {
        mailed.push(ids);
      },
    });
    const emailed = await door.sell(
      event.id,
      {
        id: crypto.randomUUID(),
        tierId: freeTier,
        quantity: 1,
        name: "Eve Evans",
        email: `eve-${suffix}@example.com`,
        payment: "cash",
      },
      { userId: admin.id, name: admin.name },
    );
    assert.deepEqual(mailed, [emailed.tickets.map((ticket) => ticket.id)]);
    const [eveRow] = await db
      .select()
      .from(schema.eventTickets)
      .where(eq(schema.eventTickets.orderId, emailed.orderId));
    assert.equal(eveRow?.emailedAt, null);
    assert.equal(eveRow?.checkedInBy, admin.id);

    /* The attendee list -------------------------------------------------- */

    const attendees = await ok(
      await call(
        "GET",
        `/api/admin/community/events/${event.id}/attendees`,
        admin.cookie,
      ),
    );
    const annListed = attendees.attendees.find(
      (row: Json) => row.ticket?.id === ann.id,
    );
    assert.equal(annListed.ticket.checkedInBy, admin.name);
    assert.equal(annListed.came, annListed.ticket.checkedInAt);
    assert.deepEqual(annListed.ticket.answers, [
      { label: "Dietary needs", value: "Vegan" },
    ]);
    const cyListed = attendees.attendees.filter(
      (row: Json) => row.name === "Cy Cooper",
    );
    assert.equal(cyListed.length, 2);
    assert.equal(cyListed[0].ticket.door, "cash");
    // The demo: masked, door staff's name too.
    const maskedList = await ok(
      await call(
        "GET",
        `/api/admin/community/events/${event.id}/attendees`,
        viewer.cookie,
      ),
    );
    const cyMasked = maskedList.attendees.find(
      (row: Json) => row.ticket?.id === cyListed[0].ticket.id,
    );
    assert.equal(cyMasked.name, "C. C.");
    assert.equal(cyMasked.ticket.checkedInBy, "S. A. T.");
    const annMaskedRow = maskedList.attendees.find(
      (row: Json) => row.ticket?.id === ann.id,
    );
    assert.equal(annMaskedRow.ticket.answers[0].value, "Hidden in the demo");

    // As CSV, filtered: who's in, by tier, by name.
    const csvUrl = `/api/admin/community/events/${event.id}/attendees.csv`;
    const csv = await call("GET", `${csvUrl}?in=yes`, admin.cookie);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /text\/csv/);
    const lines = (await csv.text()).trim().split("\r\n");
    assert.equal(
      lines[0],
      "Name,Email,Answer,Ticket,Door code,Came (UTC),Let in by,Sold at the door,Newsletter,Registered (UTC),Dietary needs",
    );
    // Ann, Cy twice and Eve are in; Dee isn't, Bo's ticket is void.
    assert.equal(lines.length, 5);
    assert.ok(lines.some((line) => line.startsWith("Ann Archer,")));
    assert.ok(lines.some((line) => line.endsWith(",Vegan")));
    assert.ok(!lines.some((line) => line.startsWith("Dee Dunn,")));
    const notIn = (
      await (await call("GET", `${csvUrl}?in=no`, admin.cookie)).text()
    )
      .trim()
      .split("\r\n");
    assert.equal(notIn.length, 2);
    assert.ok(notIn[1]?.startsWith("Dee Dunn,"));
    const byTier = (
      await (
        await call(
          "GET",
          `${csvUrl}?tier=${encodeURIComponent("Standard")}&q=cooper`,
          admin.cookie,
        )
      ).text()
    )
      .trim()
      .split("\r\n");
    assert.equal(byTier.length, 3);
    assert.ok(byTier[1]?.includes(",Cash,"));
    // People's details whole: the demo is refused it.
    assert.equal((await call("GET", csvUrl, viewer.cookie)).status, 403);

    /* A cancelled event sells nothing at the door ------------------------ */

    await db
      .update(schema.communityEvents)
      .set({ cancelledAt: new Date() })
      .where(eq(schema.communityEvents.id, event.id));
    const cancelled = await ok(await call("GET", doorUrl, admin.cookie));
    assert.equal(cancelled.sells, false);
    assert.equal(cancelled.event.status, "cancelled");
    assert.equal(
      (
        await call("POST", `${doorUrl}/sales`, admin.cookie, {
          ...sale,
          id: crypto.randomUUID(),
        })
      ).status,
      409,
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
    if (orderIds.length)
      await db
        .delete(schema.storeOrders)
        .where(inArray(schema.storeOrders.id, orderIds));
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
