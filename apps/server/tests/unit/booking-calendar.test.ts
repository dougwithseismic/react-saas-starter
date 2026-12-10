import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  bookingCalendarAddress,
  bookingCalendarInputSchema,
  bookingReminderWords,
  bookingTypeInputSchema,
} from "@repo/contracts";
import {
  busyFromCalendar,
  CalendarError,
  calendarTarget,
  createCalendarReader,
} from "../../src/modules/bookings/calendar.js";

/*
 * The host's calendar (PRD 153, part B) without a database or the
 * internet: busy times read from iCal files (timed events in UTC, in a
 * zone the file defines, in an IANA TZID it doesn't, and with no zone;
 * all-day events; weekly and daily recurrences with EXDATE, a moved and a
 * cancelled occurrence; events marked free or cancelled), and the reader:
 * a local stub server allowed only with allowLocal, private addresses,
 * plain http and credentials refused, a size cap, a timeout, redirects
 * re-checked, and errors that never carry the address. Plus reminders'
 * rules and words.
 */

const zone = "America/New_York";
const from = Date.parse("2027-01-01T00:00:00Z");
const to = Date.parse("2027-03-01T00:00:00Z");
const ics = (...lines: string[]) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//Bookings//EN",
    ...lines,
    "END:VCALENDAR",
  ].join("\r\n");
const event = (...lines: string[]) => [
  "BEGIN:VEVENT",
  ...lines,
  "DTSTAMP:20261201T000000Z",
  "END:VEVENT",
];
const iso = (value: string) => new Date(value).toISOString();
const read = (text: string, window = { from, to }) =>
  busyFromCalendar(text, { zone, ...window });

test("timed events: UTC, an IANA TZID, a zone the file defines, and none", () => {
  const busy = read(
    ics(
      ...event(
        "UID:utc",
        "DTSTART:20270108T120000Z",
        "DURATION:PT30M",
        "SUMMARY:Dentist",
      ),
      ...event(
        "UID:iana",
        "DTSTART;TZID=Europe/Berlin:20270111T090000",
        "DTEND;TZID=Europe/Berlin:20270111T100000",
      ),
      "BEGIN:VTIMEZONE",
      "TZID:W. Europe Standard Time",
      "BEGIN:STANDARD",
      "DTSTART:16010101T030000",
      "TZOFFSETFROM:+0200",
      "TZOFFSETTO:+0100",
      "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10",
      "END:STANDARD",
      "BEGIN:DAYLIGHT",
      "DTSTART:16010101T020000",
      "TZOFFSETFROM:+0100",
      "TZOFFSETTO:+0200",
      "RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3",
      "END:DAYLIGHT",
      "END:VTIMEZONE",
      ...event(
        "UID:windows",
        "DTSTART;TZID=W. Europe Standard Time:20270112T090000",
        "DTEND;TZID=W. Europe Standard Time:20270112T093000",
      ),
      // No zone at all: the host's.
      ...event(
        "UID:floating",
        "DTSTART:20270113T090000",
        "DTEND:20270113T100000",
      ),
    ),
  );
  assert.deepEqual(busy, [
    {
      startsAt: iso("2027-01-08T12:00:00Z"),
      endsAt: iso("2027-01-08T12:30:00Z"),
    },
    {
      startsAt: iso("2027-01-11T08:00:00Z"),
      endsAt: iso("2027-01-11T09:00:00Z"),
    },
    {
      startsAt: iso("2027-01-12T08:00:00Z"),
      endsAt: iso("2027-01-12T08:30:00Z"),
    },
    {
      startsAt: iso("2027-01-13T14:00:00Z"),
      endsAt: iso("2027-01-13T15:00:00Z"),
    },
  ]);
  // Nothing of what the events say is kept: only times.
  assert.ok(!JSON.stringify(busy).includes("Dentist"));
});

test("all-day events are whole days in the host's zone, the end day not included", () => {
  const busy = read(
    ics(
      ...event(
        "UID:trip",
        "DTSTART;VALUE=DATE:20270105",
        "DTEND;VALUE=DATE:20270107",
      ),
      // No end: that one day.
      ...event("UID:holiday", "DTSTART;VALUE=DATE:20270120"),
    ),
  );
  assert.deepEqual(busy, [
    // New York is 5 hours behind UTC in January.
    {
      startsAt: iso("2027-01-05T05:00:00Z"),
      endsAt: iso("2027-01-07T05:00:00Z"),
    },
    {
      startsAt: iso("2027-01-20T05:00:00Z"),
      endsAt: iso("2027-01-21T05:00:00Z"),
    },
  ]);
});

test("weekly and daily recurrences, with EXDATE, a moved and a cancelled occurrence", () => {
  const busy = read(
    ics(
      // Mondays and Wednesdays at 9 in New York, from 4 January, but not
      // Wednesday 6 January; Monday 11 January moved to 15:00; Monday 18
      // January cancelled.
      ...event(
        "UID:standup",
        "DTSTART;TZID=America/New_York:20270104T090000",
        "DTEND;TZID=America/New_York:20270104T093000",
        "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270121T000000Z",
        "EXDATE;TZID=America/New_York:20270106T090000",
      ),
      ...event(
        "UID:standup",
        "RECURRENCE-ID;TZID=America/New_York:20270111T090000",
        "DTSTART;TZID=America/New_York:20270111T150000",
        "DTEND;TZID=America/New_York:20270111T153000",
      ),
      ...event(
        "UID:standup",
        "RECURRENCE-ID;TZID=America/New_York:20270118T090000",
        "DTSTART;TZID=America/New_York:20270118T090000",
        "DTEND;TZID=America/New_York:20270118T093000",
        "STATUS:CANCELLED",
      ),
      // Every day at 07:00 UTC for three days.
      ...event(
        "UID:gym",
        "DTSTART:20270201T070000Z",
        "DTEND:20270201T080000Z",
        "RRULE:FREQ=DAILY;COUNT=3",
      ),
    ),
  );
  assert.deepEqual(
    busy.map((block) => block.startsAt),
    [
      iso("2027-01-04T14:00:00Z"),
      iso("2027-01-11T20:00:00Z"),
      iso("2027-01-13T14:00:00Z"),
      iso("2027-01-20T14:00:00Z"),
      iso("2027-02-01T07:00:00Z"),
      iso("2027-02-02T07:00:00Z"),
      iso("2027-02-03T07:00:00Z"),
    ],
  );
});

test("a recurrence across the clocks changing keeps its wall time", () => {
  const busy = read(
    ics(
      ...event(
        "UID:weekly",
        "DTSTART;TZID=America/New_York:20270308T090000",
        "DTEND;TZID=America/New_York:20270308T100000",
        "RRULE:FREQ=WEEKLY;COUNT=2",
      ),
    ),
    { from, to: Date.parse("2027-04-01T00:00:00Z") },
  );
  // 9:00 EST is 14:00 UTC; after 14 March, 9:00 EDT is 13:00 UTC.
  assert.deepEqual(
    busy.map((block) => block.startsAt),
    [iso("2027-03-08T14:00:00Z"), iso("2027-03-15T13:00:00Z")],
  );
});

test("free, cancelled and out-of-window events aren't busy; overlaps merge", () => {
  const busy = read(
    ics(
      ...event(
        "UID:free",
        "DTSTART:20270110T120000Z",
        "DTEND:20270110T130000Z",
        "TRANSP:TRANSPARENT",
      ),
      ...event(
        "UID:off",
        "DTSTART:20270110T140000Z",
        "DTEND:20270110T150000Z",
        "STATUS:CANCELLED",
      ),
      ...event("UID:old", "DTSTART:20261210T120000Z", "DTEND:20261210T130000Z"),
      ...event("UID:far", "DTSTART:20270610T120000Z", "DTEND:20270610T130000Z"),
      ...event("UID:a", "DTSTART:20270115T120000Z", "DTEND:20270115T130000Z"),
      ...event("UID:b", "DTSTART:20270115T123000Z", "DTEND:20270115T140000Z"),
      // An endless daily series from years ago stops at the window.
      ...event(
        "UID:forever",
        "DTSTART:20200101T060000Z",
        "DTEND:20200101T061500Z",
        "RRULE:FREQ=DAILY",
      ),
    ),
    { from, to: Date.parse("2027-01-16T00:00:00Z") },
  );
  const merged = busy.find(
    (block) => block.startsAt === iso("2027-01-15T12:00:00Z"),
  );
  assert.equal(merged?.endsAt, iso("2027-01-15T14:00:00Z"));
  assert.ok(!busy.some((block) => block.startsAt.startsWith("2027-01-10T1")));
  assert.ok(!busy.some((block) => block.startsAt.startsWith("2026")));
  assert.ok(!busy.some((block) => block.startsAt.startsWith("2027-06")));
  // 1 to 15 January: fifteen 06:00 blocks, and the merged one.
  assert.equal(
    busy.filter((block) => block.startsAt.endsWith("T06:00:00.000Z")).length,
    15,
  );
});

test("not a calendar, or not one that reads: an error in words", () => {
  assert.throws(
    () => read("<!doctype html><title>Sign in</title>"),
    (error: unknown) =>
      error instanceof CalendarError &&
      /iCal \(\.ics\) address/.test(error.message),
  );
  assert.throws(
    () => read("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:nonsense"),
    (error: unknown) => error instanceof CalendarError,
  );
});

test("the address: https or webcal, its host only shown, and a secret", () => {
  const secret =
    "webcal://calendar.google.com/calendar/ical/me%40example.com/private-abc123/basic.ics";
  assert.equal(calendarTarget(secret).slice(0, 8), "https://");
  assert.equal(bookingCalendarAddress(secret), "calendar.google.com/…");
  assert.ok(bookingCalendarInputSchema.safeParse({ url: secret }).success);
  assert.ok(
    !bookingCalendarInputSchema.safeParse({ url: "calendar.google.com/x" })
      .success,
  );
  assert.ok(
    !bookingCalendarInputSchema.safeParse({ url: "ftp://example.com/a.ics" })
      .success,
  );
  assert.ok(
    !bookingCalendarInputSchema.safeParse({ url: secret, extra: 1 }).success,
  );
});

/** A local stub calendar: never a real one. */
async function stub(
  handler: Parameters<typeof createServer>[1],
): Promise<{ server: Server; base: string }> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, base: `http://127.0.0.1:${port}` };
}
const close = (server: Server) =>
  new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
const refusedWith = (pattern: RegExp, refused?: boolean) => (error: unknown) =>
  error instanceof CalendarError &&
  pattern.test(error.message) &&
  (refused === undefined || error.refused === refused) &&
  !/secret-token/.test(`${error.message} ${error.detail}`);

test("the reader: a local stub only with allowLocal, a cap, a timeout and redirects re-checked", async (t) => {
  const body = ics(
    ...event("UID:x", "DTSTART:20270108T120000Z", "DURATION:PT30M"),
  );
  const { server, base } = await stub((request, response) => {
    if (request.url === "/secret-token/basic.ics") {
      response.setHeader("content-type", "text/calendar");
      response.end(body);
    } else if (request.url === "/big.ics") {
      response.setHeader("content-type", "text/calendar");
      response.write("BEGIN:VCALENDAR\r\n");
      response.end("X".repeat(4096));
    } else if (request.url === "/slow.ics") {
      setTimeout(() => response.end(body), 2_000);
    } else if (request.url === "/moved.ics") {
      response.statusCode = 302;
      response.setHeader("location", "/secret-token/basic.ics");
      response.end();
    } else if (request.url === "/outside.ics") {
      response.statusCode = 302;
      response.setHeader("location", "https://10.0.0.5/secret-token.ics");
      response.end();
    } else if (request.url === "/gone.ics") {
      response.statusCode = 404;
      response.end();
    } else {
      response.statusCode = 403;
      response.end();
    }
  });
  t.after(() => close(server));
  const local = createCalendarReader(
    { allowLocal: true },
    { timeoutMs: 500, maxBytes: 2048 },
  );

  assert.equal(await local(`${base}/secret-token/basic.ics`), body);
  assert.equal(
    await local(`${base}/moved.ics`),
    body,
    "a redirect is followed",
  );
  await assert.rejects(
    local(`${base}/big.ics`),
    refusedWith(/larger than 5 MB/, false),
  );
  await assert.rejects(
    local(`${base}/slow.ics`),
    refusedWith(/took longer/, false),
  );
  await assert.rejects(
    local(`${base}/gone.ics`),
    refusedWith(/HTTP 404/, false),
  );
  await assert.rejects(
    local(`${base}/private.ics`),
    refusedWith(/HTTP 403/, false),
  );
  await assert.rejects(
    local(`${base}/outside.ics`),
    refusedWith(/can't read that address/, true),
    "a redirect to a private address is refused",
  );

  // Without allowLocal (production): loopback, private addresses, plain
  // http and credentials are refused before anything is sent.
  const guarded = createCalendarReader(
    {
      lookup: async (host) =>
        host === "intranet.example.com"
          ? [{ address: "192.168.1.20", family: 4 }]
          : [{ address: "127.0.0.1", family: 4 }],
    },
    { timeoutMs: 500 },
  );
  await assert.rejects(
    guarded(`${base}/secret-token/basic.ics`),
    refusedWith(/https:\/\//, true),
  );
  await assert.rejects(
    guarded("https://intranet.example.com/secret-token.ics"),
    refusedWith(/can't read that address/, true),
  );
  await assert.rejects(
    guarded("https://localhost/secret-token.ics"),
    refusedWith(/can't read that address/, true),
  );
  await assert.rejects(
    guarded("https://me:secret-token@calendar.example.com/a.ics"),
    refusedWith(/user name and password/, true),
  );
  await assert.rejects(
    guarded("https://169.254.169.254/latest/meta-data"),
    refusedWith(/can't read that address/, true),
  );
});

test("reminders: up to three, each 10 minutes to a week ahead, furthest first", () => {
  const base = { title: "Intro call", minutes: 30, price: 0 };
  const parsed = bookingTypeInputSchema.parse({
    ...base,
    reminders: [60, 1440],
  });
  assert.deepEqual(parsed.reminders, [1440, 60]);
  assert.equal(parsed.remindHost, false);
  assert.deepEqual(bookingTypeInputSchema.parse(base).reminders, []);
  for (const reminders of [[5], [20_000], [60, 60], [15, 30, 60, 120], [1.5]])
    assert.ok(
      !bookingTypeInputSchema.safeParse({ ...base, reminders }).success,
      `${reminders} is refused`,
    );
  assert.equal(bookingReminderWords(1440), "1 day");
  assert.equal(bookingReminderWords(2880), "2 days");
  assert.equal(bookingReminderWords(10_080), "1 week");
  assert.equal(bookingReminderWords(60), "1 hour");
  assert.equal(bookingReminderWords(30), "30 minutes");
});
