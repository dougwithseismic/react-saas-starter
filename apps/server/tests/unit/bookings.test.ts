import assert from "node:assert/strict";
import test from "node:test";
import {
  bookingAvailabilityInputSchema,
  bookingBusySpans,
  bookingClashes,
  bookingCreateInputSchema,
  bookingCreditAdjustInputSchema,
  bookingCreditsLeftWords,
  bookingLengthWords,
  bookingLimits,
  bookingPackageExpiryWords,
  bookingPackageInputSchema,
  bookingPackageWords,
  bookingSlotDays,
  bookingSlots,
  bookingSlug,
  bookingSpansClash,
  bookingTypeInputSchema,
  bookingWeeklySchema,
  bookingWhenWords,
  defaultBookingWeekly,
  readBookingWeekly,
  sampleDataPrefix,
  zonedDay,
  zonedInstant,
} from "@repo/contracts";
import { hiddenInDemo, privacyFor } from "../../src/lib/demo-privacy.js";
import {
  bookingHref,
  bookingIdOf,
  bookingToken,
} from "../../src/modules/bookings/links.js";
import {
  bookingShown,
  creditShown,
} from "../../src/modules/bookings/privacy.js";

/*
 * Bookings (PRD 153, part A) without a database: the open slots of a
 * type from the host's weekly hours in their own time zone (across the
 * clocks changing), time off, notice, horizon and buffers; how a slot
 * reads in a booker's zone; the inputs' rules; the signed links; and a
 * read-only account's view of a booker. Part B2: a package's rules and
 * words, and a read-only account's view of its buyer.
 */

const type = {
  minutes: 30,
  bufferMinutes: 0,
  noticeMinutes: 0,
  horizonDays: 7,
};
const dayMs = 86_400_000;
const everyDay = (start: string, end: string) =>
  Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7"].map((day) => [day, [{ start, end }]]),
  ) as typeof defaultBookingWeekly;

test("a zone's wall clock to an instant and back, either side of the clocks changing", () => {
  // London in winter is UTC; in summer, an hour ahead.
  assert.equal(
    new Date(zonedInstant("2026-12-14", 9 * 60, "Europe/London")).toISOString(),
    "2026-12-14T09:00:00.000Z",
  );
  assert.equal(
    new Date(zonedInstant("2027-06-14", 9 * 60, "Europe/London")).toISOString(),
    "2027-06-14T08:00:00.000Z",
  );
  // New York is five hours behind London in winter.
  assert.equal(
    new Date(
      zonedInstant("2026-12-14", 9 * 60, "America/New_York"),
    ).toISOString(),
    "2026-12-14T14:00:00.000Z",
  );
  // The day the clocks go forward in London (28 March 2027): 09:00 is BST.
  assert.equal(
    new Date(zonedInstant("2027-03-28", 9 * 60, "Europe/London")).toISOString(),
    "2027-03-28T08:00:00.000Z",
  );
  // Kolkata's half hour.
  assert.equal(
    new Date(zonedInstant("2026-12-14", 9 * 60, "Asia/Kolkata")).toISOString(),
    "2026-12-14T03:30:00.000Z",
  );
  // An instant late in the evening in New York is the next day in London.
  assert.equal(
    zonedDay("2026-12-15T02:00:00Z", "America/New_York"),
    "2026-12-14",
  );
  assert.equal(zonedDay("2026-12-15T02:00:00Z", "Europe/London"), "2026-12-15");
});

test("slots follow the host's hours in their zone, across the clocks changing", () => {
  // Saturday 27 March 2027, the day before London's clocks go forward.
  const now = new Date("2027-03-27T00:00:00Z");
  const slots = bookingSlots({
    type: { ...type, minutes: 60, horizonDays: 2 },
    timeZone: "Europe/London",
    weekly: everyDay("09:00", "11:00"),
    timeOff: [],
    busy: [],
    now,
  });
  // An hour's session every half hour from 09:00 to 10:00: Saturday's in
  // GMT, Sunday's in BST. Monday is past the horizon (two days on).
  assert.deepEqual(slots, [
    "2027-03-27T09:00:00.000Z",
    "2027-03-27T09:30:00.000Z",
    "2027-03-27T10:00:00.000Z",
    "2027-03-28T08:00:00.000Z",
    "2027-03-28T08:30:00.000Z",
    "2027-03-28T09:00:00.000Z",
  ]);
});

test("a step of 30 minutes, or the length when it's shorter, inside each range", () => {
  const now = new Date("2026-12-14T00:00:00Z"); // a Monday
  const day = { ...type, horizonDays: 0 };
  const weekly = everyDay("09:00", "10:30");
  const half = bookingSlots({
    type: { ...day, minutes: 45 },
    timeZone: "UTC",
    weekly,
    timeOff: [],
    busy: [],
    now,
  });
  assert.deepEqual(half, []);
  const today = bookingSlots({
    type: { ...type, minutes: 45, horizonDays: 1 },
    timeZone: "UTC",
    weekly,
    timeOff: [],
    busy: [],
    now,
  }).filter((slot) => slot.startsWith("2026-12-14"));
  assert.deepEqual(today, [
    "2026-12-14T09:00:00.000Z",
    "2026-12-14T09:30:00.000Z",
  ]);
  const short = bookingSlots({
    type: { ...type, minutes: 15, horizonDays: 1 },
    timeZone: "UTC",
    weekly: everyDay("09:00", "10:00"),
    timeOff: [],
    busy: [],
    now,
  }).filter((slot) => slot.startsWith("2026-12-14"));
  assert.equal(short.length, 4);
  // Two ranges in a day, and a day with none.
  const split = bookingSlots({
    type: { ...type, minutes: 60, horizonDays: 1 },
    timeZone: "UTC",
    weekly: {
      ...defaultBookingWeekly,
      "1": [
        { start: "09:00", end: "10:00" },
        { start: "14:00", end: "15:00" },
      ],
      "2": [],
    },
    timeOff: [],
    busy: [],
    now,
  });
  assert.deepEqual(split, [
    "2026-12-14T09:00:00.000Z",
    "2026-12-14T14:00:00.000Z",
  ]);
});

test("notice, horizon and time off leave slots out", () => {
  const now = new Date("2026-12-14T08:00:00Z"); // Monday 08:00 in London
  const weekly = everyDay("09:00", "12:00");
  const all = (input: Partial<Parameters<typeof bookingSlots>[0]>) =>
    bookingSlots({
      type: { ...type, minutes: 60, horizonDays: 4 },
      timeZone: "Europe/London",
      weekly,
      timeOff: [],
      busy: [],
      now,
      ...input,
    });
  // Four hours' notice: Monday's first is 12:00, which doesn't fit.
  const notice = all({
    type: { ...type, minutes: 60, noticeMinutes: 240, horizonDays: 4 },
  });
  assert.ok(!notice.some((slot) => slot.startsWith("2026-12-14")));
  assert.equal(notice[0], "2026-12-15T09:00:00.000Z");
  // A day off, both ends included, in the host's zone.
  const off = all({
    timeOff: [{ startsOn: "2026-12-15", endsOn: "2026-12-16" }],
  });
  assert.ok(!off.some((slot) => /2026-12-1[56]/.test(slot)));
  assert.ok(off.some((slot) => slot.startsWith("2026-12-17")));
  // Nothing past the horizon.
  const horizon = all({
    type: { ...type, minutes: 60, horizonDays: 1 },
  });
  assert.ok(horizon.every((slot) => slot < "2026-12-15T08:00:01.000Z"));
});

test("a live booking and its buffer, the larger of the two, keep slots away", () => {
  const busy = [
    {
      startsAt: "2026-12-14T10:00:00Z",
      endsAt: "2026-12-14T10:30:00Z",
      bufferMinutes: 15,
    },
  ];
  // Overlapping and too close are clashes; a clear gap isn't.
  const at = (start: string, minutes = 30, bufferMinutes = 0) => ({
    start: Date.parse(start),
    end: Date.parse(start) + minutes * 60_000,
    bufferMinutes,
  });
  assert.equal(bookingClashes(busy, at("2026-12-14T10:00:00Z")), true);
  assert.equal(bookingClashes(busy, at("2026-12-14T10:30:00Z")), true);
  assert.equal(bookingClashes(busy, at("2026-12-14T09:30:00Z")), true);
  assert.equal(bookingClashes(busy, at("2026-12-14T10:45:00Z")), false);
  assert.equal(bookingClashes(busy, at("2026-12-14T09:15:00Z")), false);
  assert.equal(
    bookingClashes(busy, at("2026-12-14T10:45:00Z", 30, 30)),
    true,
    "the new session's own larger buffer counts too",
  );
  const slots = bookingSlots({
    type: { ...type, minutes: 30, horizonDays: 1 },
    timeZone: "UTC",
    weekly: everyDay("09:00", "12:00"),
    timeOff: [],
    busy,
    now: new Date("2026-12-14T00:00:00Z"),
  }).filter((slot) => slot.startsWith("2026-12-14"));
  assert.deepEqual(slots, [
    "2026-12-14T09:00:00.000Z",
    "2026-12-14T11:00:00.000Z",
    "2026-12-14T11:30:00.000Z",
  ]);
});

test("busy times read once as sorted, merged spans clash exactly as one by one", () => {
  // A seeded run of random busy times and sessions: the spans agree with
  // bookingClashes on every one, buffers on either side included.
  let seed = 153;
  const random = (below: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % below;
  };
  const base = Date.parse("2027-01-04T00:00:00Z");
  const minute = 60_000;
  for (let round = 0; round < 200; round++) {
    const busy = Array.from({ length: random(12) }, () => {
      const start = base + random(48 * 60) * minute;
      return {
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(start + (1 + random(120)) * minute).toISOString(),
        bufferMinutes: [0, 0, 5, 15, 30][random(5)] as number,
      };
    });
    const bufferMinutes = [0, 10, 15][random(3)] as number;
    const spans = bookingBusySpans(busy, bufferMinutes, {
      from: base - dayMs,
      to: base + 3 * dayMs,
    });
    for (let i = 0; i < 40; i++) {
      const start = base + random(48 * 60) * minute;
      const end = start + (5 + random(90)) * minute;
      assert.equal(
        bookingSpansClash(spans, start, end),
        bookingClashes(busy, { start, end, bufferMinutes }),
        `round ${round}, ${new Date(start).toISOString()}`,
      );
    }
  }
  // Touching spans merge; times outside the window are left out.
  const spans = bookingBusySpans(
    [
      {
        startsAt: "2027-01-04T10:00:00Z",
        endsAt: "2027-01-04T11:00:00Z",
        bufferMinutes: 0,
      },
      {
        startsAt: "2027-01-04T11:00:00Z",
        endsAt: "2027-01-04T12:00:00Z",
        bufferMinutes: 0,
      },
      {
        startsAt: "2026-01-04T10:00:00Z",
        endsAt: "2026-01-04T11:00:00Z",
        bufferMinutes: 0,
      },
    ],
    0,
    { from: base, to: base + dayMs },
  );
  assert.deepEqual(spans, {
    starts: [Date.parse("2027-01-04T10:00:00Z")],
    ends: [Date.parse("2027-01-04T12:00:00Z")],
  });
});

test("thousands of busy times from a calendar don't slow the page", () => {
  // 5,000 busy times over 180 days (a full calendar's worth) and a
  // 10-minute type open all day for 180 days: some 26,000 starts. One by
  // one that was 130 million comparisons.
  const now = new Date("2027-01-04T00:00:00Z");
  const busy = Array.from({ length: 5_000 }, (_, i) => {
    const start = now.getTime() + i * 50 * 60_000 + 7 * 60_000;
    return {
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(start + 20 * 60_000).toISOString(),
      bufferMinutes: 0,
    };
  });
  const input = {
    type: { ...type, minutes: 10, horizonDays: 180 },
    timeZone: "UTC",
    weekly: everyDay("00:00", "24:00"),
    timeOff: [],
    busy,
    now,
  };
  const started = performance.now();
  const slots = bookingSlots(input);
  const took = performance.now() - started;
  assert.ok(took < 1_000, `took ${took} ms`);
  // None clashes, checked the slow way on a sample.
  for (const slot of slots.filter((_, i) => i % 97 === 0)) {
    const start = Date.parse(slot);
    assert.equal(
      bookingClashes(busy, {
        start,
        end: start + 10 * 60_000,
        bufferMinutes: 0,
      }),
      false,
    );
  }
  // The first busy time is 00:07 to 00:27: 00:00 clashes, 00:30 doesn't.
  assert.equal(slots[0], "2027-01-04T00:30:00.000Z");
});

test("a slot reads in the booker's own zone, grouped by their days", () => {
  const booking = {
    startsAt: "2026-12-14T23:30:00Z",
    endsAt: "2026-12-15T00:00:00Z",
  };
  assert.equal(
    bookingWhenWords(booking, "Europe/London"),
    "Monday 14 December 2026, 23:30 to 00:00 (London time)",
  );
  assert.equal(
    bookingWhenWords(booking, "Asia/Tokyo"),
    "Tuesday 15 December 2026, 08:30 to 09:00 (Tokyo time)",
  );
  assert.equal(
    bookingWhenWords(booking, "America/New_York"),
    "Monday 14 December 2026, 18:30 to 19:00 (New York time)",
  );
  // The same three slots are one day in Tokyo and two in London.
  const slots = [
    "2026-12-14T22:00:00Z",
    "2026-12-14T23:30:00Z",
    "2026-12-15T09:00:00Z",
  ];
  assert.deepEqual(
    bookingSlotDays(slots, "Asia/Tokyo").map((day) => [
      day.day,
      day.slots.length,
    ]),
    [["2026-12-15", 3]],
  );
  assert.deepEqual(
    bookingSlotDays(slots, "Europe/London").map((day) => [
      day.label,
      day.slots.length,
    ]),
    [
      ["Monday 14 December", 2],
      ["Tuesday 15 December", 1],
    ],
  );
  assert.equal(bookingLengthWords(90), "1 hour 30 minutes");
  assert.equal(bookingLengthWords(30), "30 minutes");
  assert.equal(bookingSlug("Intro call: 30 mins!"), "intro-call-30-mins");
});

test("the inputs' rules", () => {
  // Overlapping ranges, an end before a start, a missing day.
  assert.equal(
    bookingWeeklySchema.safeParse({
      ...defaultBookingWeekly,
      "1": [
        { start: "09:00", end: "12:00" },
        { start: "11:00", end: "13:00" },
      ],
    }).success,
    false,
  );
  assert.equal(
    bookingWeeklySchema.safeParse({
      ...defaultBookingWeekly,
      "1": [{ start: "12:00", end: "09:00" }],
    }).success,
    false,
  );
  assert.deepEqual(readBookingWeekly({ "1": [] }), defaultBookingWeekly);
  assert.equal(
    bookingWeeklySchema.safeParse(everyDay("00:00", "24:00")).success,
    true,
  );
  // A zone must be a real one.
  assert.equal(
    bookingAvailabilityInputSchema.safeParse({
      timeZone: "Mars/Olympus",
      weekly: defaultBookingWeekly,
      notifyEmail: "",
    }).success,
    false,
  );
  // A meeting link is https; a price isn't negative.
  assert.equal(
    bookingTypeInputSchema.safeParse({
      title: "Call",
      minutes: 30,
      price: 0,
      meetingUrl: "http://meet.example.com/x",
    }).success,
    false,
  );
  assert.equal(
    bookingTypeInputSchema.safeParse({ title: "Call", minutes: 30, price: -1 })
      .success,
    false,
  );
  // A start says its offset.
  assert.equal(
    bookingCreateInputSchema.safeParse({
      startsAt: "2026-12-14T10:00:00",
      name: "Ada",
      email: "ada@example.com",
      timeZone: "Europe/London",
    }).success,
    false,
  );
});

test("a booking's link is signed: a changed one isn't a booking", () => {
  const secret = "test-secret-with-at-least-thirty-two-characters";
  const id = "0b7c2f4e-1a2b-4c3d-8e9f-000000000001";
  const token = bookingToken(secret, id);
  assert.equal(bookingIdOf(secret, token), id);
  assert.equal(
    bookingHref(secret, id),
    `/bookings/${encodeURIComponent(token)}`,
  );
  assert.equal(bookingIdOf(secret, `${token}x`), null);
  assert.equal(
    bookingIdOf("another-secret-with-thirty-two-characters!", token),
    null,
  );
  assert.equal(
    bookingIdOf(
      secret,
      token.replace(id, "0b7c2f4e-1a2b-4c3d-8e9f-000000000002"),
    ),
    null,
  );
});

test("a read-only account sees a booker's initials, a masked email and no note", () => {
  const row = {
    id: "booking-1",
    title: "Intro call",
    startsAt: "2026-12-14T10:00:00.000Z",
    endsAt: "2026-12-14T10:30:00.000Z",
    status: "confirmed" as const,
    cancelReason: null,
    name: "Grace Hopper",
    email: "grace@example.com",
    timeZone: "Europe/London",
    note: "About the compiler",
    price: 0,
    orderId: null,
    orderNumber: null,
    creditId: null,
    packageTitle: null,
    creditBack: false,
    createdAt: "2026-12-10T10:00:00.000Z",
    userId: "user-1",
  };
  const viewer = privacyFor({ id: "viewer-1", role: "viewer" });
  const shown = bookingShown(row, viewer);
  assert.equal(shown.name, "G. H.");
  assert.equal(shown.email, "g•••@e•••.com");
  assert.equal(shown.note, hiddenInDemo);
  assert.equal("userId" in shown, false);
  assert.equal(shown.startsAt, row.startsAt);
  // An admin sees it whole, and so does the viewer for the demo's own
  // sample bookings.
  assert.equal(
    bookingShown(row, privacyFor({ id: "admin-1", role: "admin" })).email,
    "grace@example.com",
  );
  const sample = bookingShown(
    { ...row, id: `${sampleDataPrefix}booking-1` },
    viewer,
  );
  assert.equal(sample.name, "Grace Hopper");
  assert.equal(sample.note, "About the compiler");
});

test("a read-only account sees a package's buyer by their initials and a masked email", () => {
  const row = {
    id: "credit-1",
    name: "Grace Hopper",
    email: "grace@example.com",
    state: "active" as const,
    sessions: 5,
    used: 2,
    added: 0,
    voided: 0,
    left: 3,
    expiresAt: null,
    boughtAt: "2026-12-10T10:00:00.000Z",
    orderId: "order-1",
    orderNumber: 1042,
    userId: "user-1",
  };
  const viewer = privacyFor({ id: "viewer-1", role: "viewer" });
  const shown = creditShown(row, viewer);
  assert.equal(shown.name, "G. H.");
  assert.equal(shown.email, "g•••@e•••.com");
  assert.equal(shown.left, 3);
  assert.equal(shown.orderNumber, 1042);
  assert.equal("userId" in shown, false);
  assert.equal(
    creditShown(row, privacyFor({ id: "admin-1", role: "admin" })).email,
    "grace@example.com",
  );
  assert.equal(
    creditShown({ ...row, id: `${sampleDataPrefix}credit-1` }, viewer).name,
    "Grace Hopper",
  );
});

test("a package's sessions read in words", () => {
  assert.equal(bookingPackageWords(5, 60), "5 × 1 hour");
  assert.equal(bookingPackageWords(3, 90), "3 × 1 hour 30 minutes");
  assert.equal(bookingCreditsLeftWords(1), "1 session left");
  assert.equal(bookingCreditsLeftWords(0), "0 sessions left");
  assert.equal(bookingPackageExpiryWords(null), "Doesn't run out");
  assert.equal(bookingPackageExpiryWords(90), "Lasts 90 days from purchase");
});

test("a package needs a price, a whole number of sessions and a sane expiry", () => {
  const ok = bookingPackageInputSchema.parse({
    title: "Five coaching calls",
    typeId: "type-1",
    sessions: 5,
    price: 40000,
  });
  assert.equal(ok.expiryDays, null);
  assert.equal(ok.status, "active");
  for (const bad of [
    { sessions: 0 },
    { sessions: 2.5 },
    { sessions: bookingLimits.packageSessions + 1 },
    { price: 0 },
    { expiryDays: 0 },
    { expiryDays: bookingLimits.packageExpiry + 1 },
  ])
    assert.equal(
      bookingPackageInputSchema.safeParse({
        title: "Five coaching calls",
        typeId: "type-1",
        sessions: 5,
        price: 40000,
        ...bad,
      }).success,
      false,
      JSON.stringify(bad),
    );
  assert.equal(
    bookingCreditAdjustInputSchema.safeParse({ change: 2 }).success,
    false,
  );
});
