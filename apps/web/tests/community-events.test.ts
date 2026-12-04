import { expect, it } from "vitest";
import {
  dayKey,
  eventDays,
  eventZoneNote,
  monthFrom,
  monthStep,
  monthWeeks,
} from "../src/features/community/event-time";

// Local times, so the checks hold in whatever zone the run is in.
const local = (year: number, month: number, day: number, hour = 0) =>
  new Date(year, month, day, hour);

it("reads the month from the address, or falls back to this one", () => {
  const now = local(2026, 11, 3);
  expect(monthFrom("2027-02", now)).toEqual({ year: 2027, month: 1 });
  expect(monthFrom(null, now)).toEqual({ year: 2026, month: 11 });
  expect(monthFrom("2027-13", now)).toEqual({ year: 2026, month: 11 });
  expect(monthFrom("soon", now)).toEqual({ year: 2026, month: 11 });
  expect(monthStep(2026, 11, 1)).toBe("2027-01");
  expect(monthStep(2027, 0, -1)).toBe("2026-12");
});

it("lays a month out in whole weeks from Monday", () => {
  // December 2026 starts on a Tuesday and ends on a Thursday.
  const weeks = monthWeeks(2026, 11);
  expect(weeks).toHaveLength(5);
  for (const week of weeks) expect(week).toHaveLength(7);
  expect(dayKey(weeks[0]?.[0] as Date)).toBe("2026-11-30");
  expect(weeks[0]?.[0]?.getDay()).toBe(1);
  expect(dayKey(weeks[4]?.[6] as Date)).toBe("2027-01-03");
  // February 2027 starts on a Monday: no days from January.
  expect(dayKey(monthWeeks(2027, 1)[0]?.[0] as Date)).toBe("2027-02-01");
});

it("puts an event on every day it touches, but not the day it ends at midnight", () => {
  const iso = (year: number, month: number, day: number, hour = 0) =>
    local(year, month, day, hour).toISOString();
  expect(eventDays(iso(2026, 11, 4, 19), iso(2026, 11, 4, 20))).toEqual([
    "2026-12-04",
  ]);
  expect(eventDays(iso(2026, 11, 4, 23), iso(2026, 11, 5, 1))).toEqual([
    "2026-12-04",
    "2026-12-05",
  ]);
  expect(eventDays(iso(2026, 11, 4, 9), iso(2026, 11, 5, 0))).toEqual([
    "2026-12-04",
  ]);
  // A long one stops at 15 cells.
  expect(eventDays(iso(2026, 11, 1), iso(2027, 1, 1))).toHaveLength(15);
});

it("notes the event's own time only when it reads differently", () => {
  const startsAt = "2026-12-04T19:00:00.000Z";
  expect(eventZoneNote(startsAt, "Europe/London", "Europe/London")).toBeNull();
  // Lisbon keeps London's clock in winter.
  expect(eventZoneNote(startsAt, "Europe/London", "Europe/Lisbon")).toBeNull();
  expect(eventZoneNote(startsAt, "Europe/London", "Europe/Berlin")).toBe(
    "Fri 4 Dec, 19:00 GMT",
  );
});
