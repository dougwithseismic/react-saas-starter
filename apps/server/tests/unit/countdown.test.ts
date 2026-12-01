import assert from "node:assert/strict";
import test from "node:test";
import {
  countdownBlockName,
  countdownDefaults,
  countdownLeft,
  countdownOver,
  countdownStart,
  countdownTarget,
  overlayCountdownEnd,
  overlayCountdownEnded,
  pageContentSchema,
} from "@repo/contracts";

test("a countdown's time is read on its own zone's clock, across a change of the clocks", () => {
  // 17:00 in London in winter is 17:00 UTC; in summer, 16:00 UTC.
  assert.equal(
    countdownTarget({ at: "2026-12-08T17:00", zone: "Europe/London" }),
    Date.parse("2026-12-08T17:00:00Z"),
  );
  assert.equal(
    countdownTarget({ at: "2026-07-08T17:00", zone: "Europe/London" }),
    Date.parse("2026-07-08T16:00:00Z"),
  );
  // New York, the day the clocks go back (1 November 2026): 09:00 is EST.
  assert.equal(
    countdownTarget({ at: "2026-11-01T09:00", zone: "America/New_York" }),
    Date.parse("2026-11-01T14:00:00Z"),
  );
  assert.equal(
    countdownTarget({ at: "2026-12-08T17:00", zone: "Asia/Tokyo" }),
    Date.parse("2026-12-08T08:00:00Z"),
  );
  // Unset, or not a time: nothing to count to.
  assert.equal(countdownTarget({ at: "", zone: "UTC" }), null);
  assert.equal(countdownTarget({ at: "next Tuesday", zone: "UTC" }), null);
  // An unknown zone reads as UTC rather than failing.
  assert.equal(
    countdownTarget({ at: "2026-12-08T17:00", zone: "Mars/Olympus" }),
    Date.parse("2026-12-08T17:00:00Z"),
  );
});

test("a new countdown starts a week ahead at 17:00 on the site's clock", () => {
  const now = Date.parse("2026-12-01T12:35:00Z");
  assert.equal(countdownStart(now, "UTC"), "2026-12-08T17:00");
  assert.equal(countdownStart(now, "Europe/London"), "2026-12-08T17:00");
  // Late on the 1st in UTC is already the 2nd in Tokyo: a week from there.
  const late = Date.parse("2026-12-01T20:00:00Z");
  assert.equal(countdownStart(late, "Asia/Tokyo"), "2026-12-09T17:00");
  assert.equal(countdownStart(late, "America/Los_Angeles"), "2026-12-08T17:00");
  // Always in the future.
  const target = countdownTarget({
    at: countdownStart(now, "Pacific/Kiritimati"),
    zone: "Pacific/Kiritimati",
  });
  assert.ok(target !== null && target > now);
});

test("what's left is whole days, hours, minutes and seconds, and none once it's over", () => {
  const target = Date.parse("2026-12-08T17:00:00Z");
  const now = target - (2 * 86_400 + 4 * 3600 + 13 * 60 + 5) * 1000 - 400;
  assert.deepEqual(countdownLeft(target, now), {
    over: false,
    days: 2,
    hours: 4,
    minutes: 13,
    seconds: 5,
  });
  assert.deepEqual(countdownLeft(target, target - 59_999), {
    over: false,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 59,
  });
  assert.deepEqual(countdownLeft(target, target), {
    over: true,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });
  assert.equal(countdownLeft(target, target + 60_000).over, true);
  assert.equal(countdownLeft(target, target + 60_000).seconds, 0);
  assert.equal(
    countdownOver({ at: "2026-12-08T17:00", zone: "UTC" }, target),
    true,
  );
  assert.equal(
    countdownOver({ at: "2026-12-08T17:00", zone: "UTC" }, target - 1),
    false,
  );
  assert.equal(countdownOver({ at: "", zone: "UTC" }, target), false);
});

const overlayWith = (
  countdowns: { at: string; zone?: string; ending: string }[],
) => ({
  ROOT: {
    type: { resolvedName: "Page" },
    isCanvas: true,
    props: {},
    nodes: countdowns.map((_, index) => `c${index}`),
    linkedNodes: {},
    parent: null,
  },
  ...Object.fromEntries(
    countdowns.map((props, index) => [
      `c${index}`,
      {
        type: { resolvedName: countdownBlockName },
        isCanvas: false,
        props: { ...countdownDefaults, zone: "UTC", ...props },
        nodes: [],
        linkedNodes: {},
        parent: "ROOT",
      },
    ]),
  ),
});

test("an overlay stops once a countdown set to stop it has run out, and only then", () => {
  const end = Date.parse("2026-12-08T17:00:00Z");
  const stops = overlayWith([{ at: "2026-12-08T17:00", ending: "overlay" }]);
  assert.equal(overlayCountdownEnd(stops), end);
  assert.equal(overlayCountdownEnded(stops, end - 1), false);
  assert.equal(overlayCountdownEnded(stops, end), true);
  // One that only says it's over, or hides, leaves the overlay be.
  for (const ending of ["text", "hide"]) {
    const stays = overlayWith([{ at: "2026-12-08T17:00", ending }]);
    assert.equal(overlayCountdownEnd(stays), null);
    assert.equal(overlayCountdownEnded(stays, end + 1), false);
  }
  // The soonest of several that stop it; an unset one is no end at all.
  const several = overlayWith([
    { at: "2026-12-10T09:00", ending: "overlay" },
    { at: "2026-12-08T17:00", zone: "Europe/Paris", ending: "overlay" },
    { at: "", ending: "overlay" },
  ]);
  assert.equal(overlayCountdownEnd(several), end - 3_600_000);
  assert.equal(overlayCountdownEnd(overlayWith([])), null);
  assert.equal(overlayCountdownEnd(null), null);
  assert.equal(overlayCountdownEnd("not content"), null);
});

test("pages accept the Countdown block", () => {
  const content = overlayWith([{ at: "2026-12-08T17:00", ending: "text" }]);
  assert.ok(pageContentSchema.safeParse(content).success);
});
