import assert from "node:assert/strict";
import test from "node:test";
import {
  type SupportHours,
  supportHoursSchema,
  supportNextOpen,
  supportOpenMinutes,
  supportOpenNow,
  supportPagesSchema,
  supportPathShows,
} from "@repo/contracts";

/*
 * Support chat's office hours and page rules (PRD 140, part B1), shared by
 * the server and the bubble, so both agree on whether the team is in.
 */

const london: SupportHours = {
  timezone: "Europe/London",
  days: [
    { day: "mon", open: "09:00", close: "17:00" },
    { day: "tue", open: "09:00", close: "12:00" },
    { day: "tue", open: "13:00", close: "17:00" },
  ],
};

test("office hours: in and out on the zone's own clock", () => {
  // Monday 8 June 2026, 10:00 in London (summer time, UTC+1).
  assert.equal(supportOpenNow(london, new Date("2026-06-08T09:00:00Z")), true);
  // 17:00 London is closed: a window runs up to its close.
  assert.equal(supportOpenNow(london, new Date("2026-06-08T16:00:00Z")), false);
  // Tuesday's lunch, between its two windows.
  assert.equal(supportOpenNow(london, new Date("2026-06-09T11:30:00Z")), false);
  // Sunday: no window.
  assert.equal(supportOpenNow(london, new Date("2026-06-07T10:00:00Z")), false);
  // No office hours: always in.
  assert.equal(supportOpenNow(null), true);
});

test("office hours: when the team is next in", () => {
  const inside = new Date("2026-06-08T09:00:00Z");
  assert.equal(supportNextOpen(london, inside), inside);
  // Monday evening: Tuesday 09:00 London.
  assert.equal(
    supportNextOpen(london, new Date("2026-06-08T18:30:00Z"))?.toISOString(),
    "2026-06-09T08:00:00.000Z",
  );
  // Tuesday's lunch: 13:00 the same day.
  assert.equal(
    supportNextOpen(london, new Date("2026-06-09T11:30:00Z"))?.toISOString(),
    "2026-06-09T12:00:00.000Z",
  );
  // Saturday: Monday 09:00.
  assert.equal(
    supportNextOpen(london, new Date("2026-06-13T12:00:00Z"))?.toISOString(),
    "2026-06-15T08:00:00.000Z",
  );
  // Across the clocks going back (25 October 2026): Friday evening in
  // summer time, Monday 09:00 in winter time (UTC+0).
  const winter: SupportHours = {
    timezone: "Europe/London",
    days: [{ day: "mon", open: "09:00", close: "17:00" }],
  };
  assert.equal(
    supportNextOpen(winter, new Date("2026-10-23T18:00:00Z"))?.toISOString(),
    "2026-10-26T09:00:00.000Z",
  );
  // A change of the clocks that lands across midnight.
  const onlyDay = (day: SupportHours["days"][number]["day"], open: string) => ({
    timezone: "Europe/London",
    days: [{ day, open, close: "23:59" }],
  });
  assert.equal(
    supportNextOpen(
      onlyDay("mon", "00:30"),
      new Date("2026-10-24T12:00:00Z"),
    )?.toISOString(),
    "2026-10-26T00:30:00.000Z",
  );
  assert.equal(
    supportNextOpen(
      onlyDay("sun", "23:30"),
      new Date("2026-03-28T12:00:00Z"),
    )?.toISOString(),
    "2026-03-29T22:30:00.000Z",
  );
  assert.equal(supportNextOpen(null), null);
  assert.equal(supportNextOpen({ timezone: "UTC", days: [] }), null);
});

test("office hours: what a save accepts", () => {
  assert.ok(supportHoursSchema.safeParse(london).success);
  for (const wrong of [
    { timezone: "Mars/Olympus", days: [] },
    { timezone: "UTC", days: [{ day: "mon", open: "17:00", close: "09:00" }] },
    { timezone: "UTC", days: [{ day: "mon", open: "9:00", close: "17:00" }] },
    {
      timezone: "UTC",
      days: [{ day: "funday", open: "09:00", close: "17:00" }],
    },
  ])
    assert.equal(supportHoursSchema.safeParse(wrong).success, false);
});

test("which pages show the bubble", () => {
  const only = { mode: "only" as const, paths: ["/pricing", "/docs*"] };
  assert.equal(supportPathShows(only, "/pricing"), true);
  assert.equal(supportPathShows(only, "/pricing/"), true);
  assert.equal(supportPathShows(only, "/docs"), true);
  assert.equal(supportPathShows(only, "/docs/billing"), true);
  assert.equal(supportPathShows(only, "/blog"), false);
  assert.equal(supportPathShows(only, "/pricing-old"), false);
  const except = { mode: "except" as const, paths: ["/checkout*", "/"] };
  assert.equal(supportPathShows(except, "/"), false);
  assert.equal(supportPathShows(except, "/checkout/pay"), false);
  assert.equal(supportPathShows(except, "/about"), true);
  assert.equal(supportPathShows({ mode: "all", paths: [] }, "/any"), true);
  assert.equal(
    supportPagesSchema.safeParse({ mode: "only", paths: ["pricing"] }).success,
    false,
  );
});

test("office hours: the minutes a wait counts (PRD 143)", () => {
  const minutes = (from: string, to: string, enough?: number) =>
    supportOpenMinutes(london, new Date(from), new Date(to), enough);
  // Monday 16:50 to Tuesday 09:05 London: ten before close, five after open.
  assert.equal(minutes("2026-06-08T15:50:00Z", "2026-06-09T08:05:00Z"), 15);
  // It stops counting at enough.
  assert.equal(minutes("2026-06-08T15:50:00Z", "2026-06-09T08:05:00Z", 10), 10);
  // Over Tuesday's lunch: 11:55 to 13:03.
  assert.equal(minutes("2026-06-09T10:55:00Z", "2026-06-09T12:03:00Z"), 8);
  // A Saturday counts nothing.
  assert.equal(minutes("2026-06-13T09:00:00Z", "2026-06-13T17:00:00Z"), 0);
  // No office hours: every minute.
  assert.equal(
    supportOpenMinutes(
      null,
      new Date("2026-06-13T09:00:00Z"),
      new Date("2026-06-13T09:30:00Z"),
    ),
    30,
  );
});
