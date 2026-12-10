import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { zonedDay } from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { SendEmail } from "../../src/modules/auth/email.js";
import {
  createCalendarReader,
  parseInWorker,
} from "../../src/modules/bookings/calendar.js";
import { createBookings } from "../../src/modules/bookings/service.js";
import { testIp } from "./client-ip.js";

/*
 * Bookings, part B (PRD 153), against a database. Never a real calendar:
 * a local stub serves the host's calendar file, allowed only because the
 * test server runs on localhost with WEBHOOKS_ALLOW_LOCAL on.
 *
 * The host's calendar: an address that doesn't read is refused and not
 * saved; one that reads takes its busy times (a timed event, an all-day
 * one) off the booking page's open times; a read that fails keeps them
 * and says why; the ticker reads it again every 15 minutes; removing it
 * opens the times again. The address never comes back from the API (its
 * host only, and not that for the read-only demo), nor reaches the audit
 * or the log; a viewer changes nothing. Events that can't be read are
 * left out and counted, the rest kept; a file that hangs the reader has
 * its worker ended, which is a failed read; the booking page is rate
 * limited.
 *
 * Reminders: sent at a type's times to the booker and, when asked, the
 * host; one whose time came before the booking was made isn't sent; none
 * for a cancelled booking; a moved one gets reminders for its new time,
 * not its old. Agent tools: bookings listed and read (masked for a
 * viewer), the availability with its calendar, and a cancel that's off
 * until enabled and then waits for an admin's approval.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const hostZone = "America/New_York";
const everyDay = (start: string, end: string) =>
  Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7"].map((weekday) => [
      weekday,
      [{ start, end }],
    ]),
  );
function nth<T>(list: readonly T[], index: number): T {
  const item = list[index];
  assert.ok(item !== undefined, `item ${index} is there`);
  return item;
}

/** A calendar file with these events. */
const ics = (...events: string[][]) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Starter tests//EN",
    ...events.flat(),
    "END:VCALENDAR",
    "",
  ].join("\r\n");
const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const timed = (uid: string, starts: string, minutes: number) => [
  "BEGIN:VEVENT",
  `UID:${uid}`,
  "DTSTAMP:20261201T000000Z",
  `DTSTART:${stamp(starts)}`,
  `DTEND:${stamp(new Date(Date.parse(starts) + minutes * minute).toISOString())}`,
  "SUMMARY:Dentist, private",
  "END:VEVENT",
];
const allDay = (uid: string, date: string) => [
  "BEGIN:VEVENT",
  `UID:${uid}`,
  "DTSTAMP:20261201T000000Z",
  `DTSTART;VALUE=DATE:${date.replaceAll("-", "")}`,
  `DTEND;VALUE=DATE:${new Date(Date.parse(`${date}T00:00:00Z`) + day)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "")}`,
  "SUMMARY:Away",
  "END:VEVENT",
];

async function setUp() {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    // The stub calendar is on 127.0.0.1: allowed only like this.
    WEBHOOKS_ALLOW_LOCAL: "on",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const users: string[] = [];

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
  const booker = (name: string) => ({
    name: `${name} Tester`,
    email: `${name.toLowerCase()}-${suffix}@example.com`,
    timeZone: "Europe/London",
    note: `A note from ${name}`,
    elapsedMs: 8_000,
  });
  async function wipe() {
    await db.delete(schema.bookings);
    await db.delete(schema.bookingCredits);
    await db.delete(schema.bookingPackages);
    await db.delete(schema.bookingTypes);
    await db.delete(schema.bookingTimeOff);
    await db.delete(schema.bookingSettings);
    await db.delete(schema.bookingCalendar);
  }
  async function tearDown() {
    await wipe();
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
  /** Open hours every day nine to five in New York, and a free type. */
  async function host(admin: string, type: Json = {}) {
    await ok(
      await call("PUT", "/api/admin/bookings/availability", admin, {
        timeZone: hostZone,
        weekly: everyDay("09:00", "17:00"),
        notifyEmail: `host-${suffix}@example.com`,
      }),
    );
    return ok(
      await call("POST", "/api/admin/bookings/types", admin, {
        title: `Intro call ${suffix}`,
        minutes: 30,
        price: 0,
        meetingUrl: "https://meet.example.com/intro",
        bufferMinutes: 0,
        noticeMinutes: 0,
        horizonDays: 14,
        cutoffHours: 24,
        ...type,
      }),
    );
  }
  return {
    env,
    db,
    app,
    suffix,
    call,
    ok,
    signup,
    booker,
    wipe,
    tearDown,
    host,
  };
}

test("bookings: the host's calendar takes its busy times off, kept secret, kept when a read fails", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, suffix, call, ok, signup, booker, wipe, tearDown, host } =
    await setUp();
  const secret = `secret-token-${suffix}`;
  let answer: "ok" | "broken" = "ok";
  let file = ics();
  const server = createServer((request, response) => {
    if (request.url !== `/${secret}/basic.ics`) {
      response.statusCode = 404;
      response.end();
    } else if (answer === "broken") {
      response.statusCode = 500;
      response.end("down");
    } else {
      response.setHeader("content-type", "text/calendar");
      response.end(file);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const address = `http://127.0.0.1:${port}/${secret}/basic.ics`;
  const logged: string[] = [];

  try {
    await wipe();
    const admin = await signup("calendar-admin", "admin");
    const viewer = await signup("calendar-viewer", "viewer");
    const member = await signup("calendar-member");
    const intro = await host(admin.cookie);
    const slots = async () =>
      (await ok(await call("GET", `/api/book/${intro.slug}`)))
        .slots as string[];

    // Whole days two and more ahead, by the host's day, so nothing's too
    // soon. The day two days from now is left out: the clock cuts it short
    // in the afternoon, and its fifth slot would be near closing.
    const cutShort = zonedDay(
      new Date(Date.now() + 2 * day).toISOString(),
      hostZone,
    );
    const byDay = new Map<string, string[]>();
    for (const slot of await slots())
      if (Date.parse(slot) > Date.now() + 2 * day) {
        const key = zonedDay(slot, hostZone);
        if (key === cutShort) continue;
        byDay.set(key, [...(byDay.get(key) ?? []), slot]);
      }
    const days = [...byDay.entries()];
    assert.ok(days.length >= 5, "days to book");
    const [, first] = nth(days, 0);
    const [awayDay] = nth(days, 2);
    const [, later] = nth(days, 3);
    // 11:00 to 12:00 New York is busy; 10:30 and 12:00 stay open.
    const busyAt = nth(first, 4);
    const plus = (iso: string, minutes: number) =>
      new Date(Date.parse(iso) + minutes * minute).toISOString();
    file = ics(
      timed("dentist", busyAt, 60),
      allDay("away", awayDay),
      // Free time (TRANSP:TRANSPARENT) isn't busy.
      [
        "BEGIN:VEVENT",
        "UID:free",
        "DTSTAMP:20261201T000000Z",
        `DTSTART:${stamp(nth(later, 2))}`,
        `DTEND:${stamp(plus(nth(later, 2), 60))}`,
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      ],
    );

    /* Connecting ---------------------------------------------------------- */

    const none = await ok(
      await call("GET", "/api/admin/bookings/calendar", admin.cookie),
    );
    assert.equal(none.connected, false);
    assert.equal(none.address, null);
    // A member can't read it; the read-only demo can't change it.
    assert.equal(
      (await call("GET", "/api/admin/bookings/calendar", member.cookie)).status,
      403,
    );
    for (const [method, path, body] of [
      ["PUT", "/api/admin/bookings/calendar", { url: address }],
      ["POST", "/api/admin/bookings/calendar/sync", undefined],
      ["DELETE", "/api/admin/bookings/calendar", undefined],
    ] as const)
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        `a viewer's ${method} ${path}`,
      );
    // Not an address; one that doesn't read: refused with why, not saved.
    assert.equal(
      (
        await call("PUT", "/api/admin/bookings/calendar", admin.cookie, {
          url: "calendar.example.com",
        })
      ).status,
      400,
    );
    answer = "broken";
    const unread = await call(
      "PUT",
      "/api/admin/bookings/calendar",
      admin.cookie,
      { url: address },
    );
    assert.equal(unread.status, 400);
    const unreadText = await unread.text();
    assert.match(unreadText, /answered HTTP 500/);
    assert.ok(!unreadText.includes(secret));
    assert.equal(
      (
        await ok(
          await call("GET", "/api/admin/bookings/calendar", admin.cookie),
        )
      ).connected,
      false,
    );
    answer = "ok";

    const saved = await call(
      "PUT",
      "/api/admin/bookings/calendar",
      admin.cookie,
      { url: address },
    );
    const savedText = await saved.clone().text();
    const connected = await ok(saved);
    assert.equal(connected.connected, true);
    assert.equal(connected.address, `127.0.0.1:${port}/…`, "its host only");
    assert.ok(!savedText.includes(secret), "the address never comes back");
    assert.equal(connected.busy, 2, "the timed event and the day away");
    assert.equal(connected.error, null);
    assert.ok(connected.syncedAt);
    assert.equal(connected.everyMinutes, 15);
    assert.deepEqual(connected.next[0], {
      startsAt: busyAt,
      endsAt: plus(busyAt, 60),
    });

    // Its busy times are off the booking page: the hour, and the whole
    // day away; free time and the times either side stay open.
    let open = await slots();
    assert.ok(!open.includes(busyAt));
    assert.ok(!open.includes(plus(busyAt, 30)));
    assert.ok(open.includes(plus(busyAt, -30)));
    assert.ok(open.includes(plus(busyAt, 60)));
    assert.deepEqual(
      open.filter((slot) => zonedDay(slot, hostZone) === awayDay),
      [],
    );
    assert.ok(open.includes(nth(later, 2)), "free time isn't busy");
    // A booking for a busy time is refused.
    assert.equal(
      (
        await call("POST", `/api/book/${intro.slug}`, undefined, {
          startsAt: busyAt,
          ...booker("Ada"),
        })
      ).status,
      409,
    );

    // The read-only demo reads it, without even its host.
    const shown = await ok(
      await call("GET", "/api/admin/bookings/calendar", viewer.cookie),
    );
    assert.equal(shown.address, "Hidden in the demo");
    assert.equal(shown.busy, 2);

    /* A read that fails, and the ticker ---------------------------------- */

    answer = "broken";
    const failed = await ok(
      await call("POST", "/api/admin/bookings/calendar/sync", admin.cookie),
    );
    assert.match(failed.error, /answered HTTP 500/);
    assert.equal(failed.busy, 2, "the last good read's busy times stay");
    assert.equal(failed.syncedAt, connected.syncedAt);
    assert.ok(Date.parse(failed.triedAt) >= Date.parse(connected.triedAt));
    assert.ok(!(await slots()).includes(busyAt), "and still count");

    // The ticker reads it again once 15 minutes have passed since it last
    // tried, not before; a read that works clears the error.
    answer = "ok";
    let clock = new Date();
    const ticker = createBookings(db, {
      origin: "http://localhost:4300",
      secret: "test-secret-with-at-least-thirty-two-characters",
      readCalendar: createCalendarReader({ allowLocal: true }),
      now: () => clock,
      logger: {
        warn: (details, message) =>
          logged.push(`${message} ${JSON.stringify(details)}`),
      },
    });
    file = ics(timed("moved", plus(busyAt, 120), 30));
    assert.equal((await ticker.tick()).calendarRead, false, "not yet");
    clock = new Date(Date.now() + 16 * minute);
    assert.equal((await ticker.tick()).calendarRead, true);
    assert.equal((await ticker.tick()).calendarRead, false, "claimed");
    const reread = await ok(
      await call("GET", "/api/admin/bookings/calendar", admin.cookie),
    );
    assert.equal(reread.error, null);
    assert.equal(reread.busy, 1);
    open = await slots();
    assert.ok(open.includes(busyAt), "the old busy time is open again");
    assert.ok(!open.includes(plus(busyAt, 120)));
    // A read the ticker can't make is logged without the address.
    answer = "broken";
    clock = new Date(Date.now() + 32 * minute);
    assert.equal((await ticker.tick()).calendarRead, true);
    assert.ok(logged.some((line) => line.includes("HTTP 500")));
    assert.ok(logged.every((line) => !line.includes(secret)));
    answer = "ok";

    /* Removing ------------------------------------------------------------ */

    const removed = await ok(
      await call("DELETE", "/api/admin/bookings/calendar", admin.cookie),
    );
    assert.equal(removed.connected, false);
    assert.ok((await slots()).includes(plus(busyAt, 120)));
    assert.equal(
      (await call("POST", "/api/admin/bookings/calendar/sync", admin.cookie))
        .status,
      404,
    );

    // Audited, with the host and counts only: never the address.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          like(schema.auditLog.action, "booking.calendar_%"),
        ),
      );
    assert.deepEqual(audited.map((row) => row.action).sort(), [
      "booking.calendar_removed",
      "booking.calendar_saved",
      "booking.calendar_synced",
    ]);
    assert.deepEqual(
      audited.find((row) => row.action === "booking.calendar_saved")?.details,
      { host: `127.0.0.1:${port}/…`, busy: 2 },
    );
    assert.deepEqual(
      audited.find((row) => row.action === "booking.calendar_synced")?.details,
      { busy: 2, failed: true },
    );
    const anywhere = await db
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(sql`${schema.auditLog.details}::text like ${`%${secret}%`}`);
    assert.deepEqual(anywhere, [], "no audit entry holds the address");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await tearDown();
  }
});

test("bookings: reminders at a type's times, none stale or cancelled, a moved booking's for its new time; agent tools", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, suffix, call, ok, signup, booker, wipe, tearDown, host } =
    await setUp();
  const sent: Parameters<SendEmail>[0][] = [];
  const keys: string[] = [];
  let clock = new Date();
  const reminders = createBookings(db, {
    origin: "http://localhost:4300",
    secret: "test-secret-with-at-least-thirty-two-characters",
    sendEmail: async (message, options) => {
      sent.push(message);
      keys.push(options?.idempotencyKey ?? "");
    },
    emailReady: true,
    now: () => clock,
  });
  const remindersTo = (email: string) =>
    sent.filter(
      (message) =>
        message.kind === "bookingReminder" && message.email === email,
    );
  const tools = [
    "list_bookings",
    "get_booking",
    "list_booking_types",
    "get_booking_availability",
    "list_booking_packages",
    "cancel_booking",
  ];

  try {
    await wipe();
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, tools));
    const admin = await signup("reminders-admin", "admin");
    const viewer = await signup("reminders-viewer", "viewer");
    const member = await signup("reminders-member");
    // A type reminding a day and an hour before, the host too.
    const intro = await host(admin.cookie, {
      reminders: [60, 1440],
      remindHost: true,
    });
    assert.deepEqual(intro.reminders, [1440, 60], "furthest first");
    assert.equal(intro.remindHost, true);
    // More than three, the same twice, or under ten minutes: refused.
    const input = {
      title: intro.title,
      slug: intro.slug,
      minutes: intro.minutes,
      price: intro.price,
      noticeMinutes: 0,
      horizonDays: 14,
      remindHost: true,
    };
    await ok(
      await call(
        "PATCH",
        `/api/admin/bookings/types/${intro.id}`,
        admin.cookie,
        { ...input, reminders: [1440, 60] },
      ),
    );
    for (const wrong of [[60, 120, 180, 240], [60, 60], [5]])
      assert.equal(
        (
          await call(
            "PATCH",
            `/api/admin/bookings/types/${intro.id}`,
            admin.cookie,
            { ...input, reminders: wrong },
          )
        ).status,
        400,
        `reminders ${wrong.join(", ")}`,
      );

    const page = (await ok(await call("GET", `/api/book/${intro.slug}`)))
      .slots as string[];
    const at = Date.now();
    // One today or tomorrow: booked inside a day, so its day-before
    // reminder's time has passed.
    const soon = page.find(
      (slot) =>
        Date.parse(slot) > at + 2 * hour && Date.parse(slot) < at + 22 * hour,
    );
    assert.ok(soon, "a time within the day");
    // Whole days only: the day three days from now is cut short by the
    // clock in the afternoon, too short for its fifth slot.
    const cutShort = zonedDay(new Date(at + 3 * day).toISOString(), hostZone);
    const byDay = new Map<string, string[]>();
    for (const slot of page)
      if (Date.parse(slot) > at + 3 * day) {
        const key = zonedDay(slot, hostZone);
        if (key === cutShort) continue;
        byDay.set(key, [...(byDay.get(key) ?? []), slot]);
      }
    const days = [...byDay.values()];
    assert.ok(days.length >= 5);
    const ahead = nth(nth(days, 0), 4);
    // An hour before it on the same day: to be cancelled.
    const cancelled = nth(nth(days, 0), 2);
    const movedTo = nth(nth(days, 3), 4);

    const book = async (startsAt: string, name: string) => {
      const made = await ok(
        await call("POST", `/api/book/${intro.slug}`, undefined, {
          startsAt,
          ...booker(name),
        }),
      );
      return { href: made.href as string, email: booker(name).email };
    };
    const ada = await book(ahead, "Ada");
    const bea = await book(soon, "Bea");
    const cy = await book(cancelled, "Cy");
    const hostEmail = `host-${suffix}@example.com`;
    const tick = async (when: number) => {
      clock = new Date(when);
      return (await reminders.tick()).reminded;
    };

    // Bea's day-before time came before she booked: not sent.
    assert.equal(await tick(at + minute), 0);
    assert.deepEqual(remindersTo(bea.email), []);
    // Her hour-before is, to her and the host, saying the time left
    // (59 minutes reads as an hour).
    assert.equal(await tick(Date.parse(soon) - 59 * minute), 1);
    const [toBea] = remindersTo(bea.email);
    assert.match(toBea?.subject ?? "", /^Reminder: Intro call .+ in 1 hour$/);
    assert.match(toBea?.body ?? "", /\(London time\)/);
    assert.equal(toBea?.title, "See your booking");
    assert.match(toBea?.url ?? "", /^http:\/\/localhost:4300\/bookings\//);
    const [toHost] = remindersTo(hostEmail);
    assert.match(toHost?.subject ?? "", /with Bea Tester in 1 hour$/);
    assert.match(toHost?.body ?? "", /\(New York time\)/);
    // Once only.
    assert.equal(await tick(Date.parse(soon) - 50 * minute), 0);
    assert.equal(remindersTo(bea.email).length, 1);

    // Cy cancels: no reminders. Ada's day-before goes, as "24 hours".
    await ok(
      await call("POST", `/api${cy.href}/cancel`, undefined, { reason: "" }),
    );
    assert.equal(await tick(Date.parse(ahead) - 1439 * minute), 1);
    assert.deepEqual(remindersTo(cy.email), []);
    assert.match(nth(remindersTo(ada.email), 0).subject ?? "", /in 24 hours$/);

    // Ada moves three days on: nothing at her old time; her new one gets
    // its own reminders.
    await ok(
      await call("POST", `/api${ada.href}/move`, undefined, {
        startsAt: movedTo,
      }),
    );
    assert.equal(await tick(Date.parse(ahead) - 59 * minute), 0);
    assert.equal(remindersTo(ada.email).length, 1);
    assert.equal(await tick(Date.parse(movedTo) - 1439 * minute), 1);
    assert.equal(remindersTo(ada.email).length, 2);
    assert.equal(
      new Set(keys.filter((key) => key.includes("-reminder-"))).size,
      keys.filter((key) => key.includes("-reminder-")).length,
      "each reminder its own key",
    );
    assert.equal(remindersTo(cy.email).length, 0);

    /* Agent tools --------------------------------------------------------- */

    const run = async (name: string, input: unknown, as: string) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, as, {
        input,
      });
      return { status: reply.status, body: (await reply.json()) as Json };
    };
    const adaId = decodeURIComponent(ada.href.split("/").pop() ?? "").split(
      ".",
    )[0];
    assert.ok(adaId);

    const listed = await run("list_bookings", {}, admin.cookie);
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    assert.deepEqual(
      listed.body.result.bookings.map((row: Json) => row.name).sort(),
      ["Ada Tester", "Bea Tester"],
    );
    const past = await run("list_bookings", { when: "past" }, admin.cookie);
    assert.deepEqual(
      past.body.result.bookings.map((row: Json) => row.name),
      ["Cy Tester"],
    );
    const read = await run("get_booking", { bookingId: adaId }, admin.cookie);
    assert.equal(read.body.result.booking.startsAt, movedTo);
    assert.equal(read.body.result.booking.email, ada.email);
    assert.equal(read.body.result.hostTimeZone, hostZone);
    assert.equal(
      (await run("get_booking", { bookingId: "nope" }, admin.cookie)).status,
      404,
    );
    assert.equal(
      (await run("get_booking", { id: adaId }, admin.cookie)).status,
      400,
      "bad input",
    );
    const types = await run("list_booking_types", {}, admin.cookie);
    assert.deepEqual(types.body.result.types[0].reminders, [1440, 60]);
    const availability = await run(
      "get_booking_availability",
      { type: intro.slug },
      admin.cookie,
    );
    assert.equal(availability.status, 200, JSON.stringify(availability.body));
    assert.equal(availability.body.result.timeZone, hostZone);
    assert.equal(availability.body.result.calendar.connected, false);
    assert.ok(availability.body.result.open.slots.length > 0);
    assert.ok(!availability.body.result.open.slots.includes(movedTo));
    // A member can't; a viewer reads bookers masked.
    assert.equal((await run("list_bookings", {}, member.cookie)).status, 403);
    const masked = await run("list_bookings", {}, viewer.cookie);
    assert.equal(masked.status, 200);
    const maskedText = JSON.stringify(masked.body);
    assert.ok(!maskedText.includes("Ada Tester"));
    assert.ok(!maskedText.includes(ada.email));
    assert.ok(!maskedText.includes("A note from Ada"));
    const maskedOne = await run(
      "get_booking",
      { bookingId: adaId },
      viewer.cookie,
    );
    assert.ok(!JSON.stringify(maskedOne.body).includes(ada.email));

    // Cancelling is off until enabled, can't be switched straight on,
    // and then waits for an admin's approval.
    assert.equal(
      (await run("cancel_booking", { bookingId: adaId }, admin.cookie)).status,
      404,
    );
    assert.equal(
      (
        await call(
          "PATCH",
          "/api/admin/agent-tools/cancel_booking",
          admin.cookie,
          {
            mode: "on",
          },
        )
      ).status,
      400,
    );
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/cancel_booking",
        admin.cookie,
        {
          mode: "approval",
        },
      ),
    );
    assert.notEqual(
      (await run("cancel_booking", { bookingId: adaId }, viewer.cookie)).status,
      200,
      "never for a viewer",
    );
    const queued = await run(
      "cancel_booking",
      { bookingId: adaId },
      admin.cookie,
    );
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.equal(queued.body.result.status, "pending");
    const [waiting] = await db
      .select({ status: schema.bookings.status })
      .from(schema.bookings)
      .where(eq(schema.bookings.id, adaId));
    assert.equal(waiting?.status, "confirmed", "nothing before approval");
    const approved = await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.body.result.proposalId}/approve`,
        admin.cookie,
      ),
    );
    assert.equal(approved.status, "approved", JSON.stringify(approved));
    const [gone] = await db
      .select({
        status: schema.bookings.status,
        cancelReason: schema.bookings.cancelReason,
      })
      .from(schema.bookings)
      .where(eq(schema.bookings.id, adaId));
    assert.deepEqual(gone, { status: "cancelled", cancelReason: "host" });
    const audit = await db
      .select({ actorId: schema.auditLog.actorId })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "booking.cancelled"),
          eq(schema.auditLog.targetId, adaId),
        ),
      );
    assert.deepEqual(audit, [{ actorId: admin.id }], "audited as the admin");
    // The booker's told the host cancelled it; no reminder for it after.
    await reminders.mailDue();
    assert.ok(
      sent.some(
        (message) =>
          message.email === ada.email &&
          message.kind !== "bookingReminder" &&
          /cancel/i.test(message.subject ?? ""),
      ),
    );
    assert.equal(await tick(Date.parse(movedTo) - 59 * minute), 0);
  } finally {
    await db
      .delete(schema.agentToolProposals)
      .where(inArray(schema.agentToolProposals.tool, tools));
    await db
      .delete(schema.agentToolCalls)
      .where(inArray(schema.agentToolCalls.tool, tools));
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, tools));
    await tearDown();
  }
});

test("bookings: a calendar's unreadable events are left out and counted, one that hangs the reader is ended and its last read kept; the page is rate limited", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { env, db, app, suffix, call, ok, signup, wipe, tearDown, host } =
    await setUp();
  const secret = `secret-token-${suffix}`;
  let file = ics();
  const server = createServer((request, response) => {
    if (request.url !== `/${secret}/basic.ics`) {
      response.statusCode = 404;
      response.end();
    } else {
      response.setHeader("content-type", "text/calendar");
      response.end(file);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const address = `http://127.0.0.1:${port}/${secret}/basic.ics`;
  const logged: string[] = [];

  try {
    await wipe();
    const admin = await signup("hurt-admin", "admin");
    const intro = await host(admin.cookie);
    const slots = async () =>
      (await ok(await call("GET", `/api/book/${intro.slug}`)))
        .slots as string[];
    const busyAt = (await slots()).find(
      (slot) => Date.parse(slot) > Date.now() + 2 * day,
    );
    assert.ok(busyAt);
    const plus = (iso: string, minutes: number) =>
      new Date(Date.parse(iso) + minutes * minute).toISOString();
    const repeating = (uid: string, rule: string) => [
      "BEGIN:VEVENT",
      `UID:${uid}`,
      "DTSTAMP:20261201T000000Z",
      `DTSTART:${stamp(busyAt)}`,
      "DURATION:PT1H",
      `RRULE:${rule}`,
      "END:VEVENT",
    ];
    file = ics(
      timed("dentist", busyAt, 60),
      // ical.js throws walking this one: left out, the rest read.
      repeating("weekly", "FREQ=WEEKLY;BYMONTHDAY=1"),
      // And never returns from this one: left out before it's walked.
      repeating("february-30", "FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30"),
      // No UID: still busy.
      [
        "BEGIN:VEVENT",
        "DTSTAMP:20261201T000000Z",
        `DTSTART:${stamp(plus(busyAt, 120))}`,
        "DURATION:PT30M",
        "END:VEVENT",
      ],
    );

    // Read in the server's own worker, as it is in production.
    const connected = await ok(
      await call("PUT", "/api/admin/bookings/calendar", admin.cookie, {
        url: address,
      }),
    );
    assert.equal(connected.error, null);
    assert.equal(connected.busy, 2, "the dentist and the event with no UID");
    assert.equal(connected.skipped, 2, "the two that couldn't be read");
    let open = await slots();
    assert.ok(!open.includes(busyAt));
    assert.ok(!open.includes(plus(busyAt, 120)));

    // The never-returning rule with the check before walking turned off,
    // and a second to read: the worker is ended, the server answers all
    // the while, and the last good read stays with the error to show.
    let clock = new Date(Date.now() + 16 * minute);
    const ticker = createBookings(db, {
      origin: "http://localhost:4300",
      secret: "test-secret-with-at-least-thirty-two-characters",
      readCalendar: createCalendarReader({ allowLocal: true }),
      parseCalendar: (text, options) =>
        parseInWorker({ parseMs: 1_000 })(text, {
          ...options,
          precheck: false,
        }),
      now: () => clock,
      logger: {
        warn: (details, message) =>
          logged.push(`${message} ${JSON.stringify(details)}`),
      },
    });
    let done = false;
    const ticking = ticker.tick().finally(() => {
      done = true;
    });
    let answered = 0;
    while (!done) {
      const response = await call("GET", `/api/book/${intro.slug}`);
      if (!done && response.status === 200) answered++;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal((await ticking).calendarRead, true);
    assert.ok(answered >= 5, `${answered} pages served while it spun`);
    const failed = await ok(
      await call("GET", "/api/admin/bookings/calendar", admin.cookie),
    );
    assert.match(failed.error, /took longer than a second to read/);
    assert.equal(failed.busy, 2, "the last good read's busy times stay");
    assert.equal(failed.skipped, 2);
    assert.equal(failed.syncedAt, connected.syncedAt);
    open = await slots();
    assert.ok(!open.includes(busyAt), "and still count");
    assert.ok(logged.some((line) => line.includes("took too long to read")));
    assert.ok(logged.every((line) => !line.includes(secret)));

    // A read that works again clears the error and the count.
    file = ics(timed("dentist", busyAt, 60));
    clock = new Date(clock.getTime() + 16 * minute);
    assert.equal((await ticker.tick()).calendarRead, true);
    const fixed = await ok(
      await call("GET", "/api/admin/bookings/calendar", admin.cookie),
    );
    assert.equal(fixed.error, null);
    assert.equal(fixed.busy, 1);
    assert.equal(fixed.skipped, 0);

    // The booking page: 120 reads in ten minutes from one address, then
    // a 429 with when to try again. Another address still gets it.
    const from = "198.51.100.153";
    const page = () =>
      app.request(`/api/book/${intro.slug}`, {
        headers: { origin: env.APP_ORIGIN, [CLIENT_IP_HEADER]: from },
      });
    for (let i = 0; i < 120; i++)
      assert.equal((await page()).status, 200, `read ${i + 1}`);
    const limited = await page();
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) > 0);
    assert.equal((await call("GET", `/api/book/${intro.slug}`)).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await tearDown();
  }
});
