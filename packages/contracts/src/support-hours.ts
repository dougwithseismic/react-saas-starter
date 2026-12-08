/*
 * Office hours (PRD 140, part B1): whether the team is in, and when it's
 * next in, on the wall clock of the hours' time zone. A file of its own so
 * public pages, which load only the settings' shape, don't carry it.
 */
import {
  type SupportHours,
  type SupportWeekday,
  supportWeekdays,
} from "./support.js";

const minutesOf = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// One formatter per zone: building them is the slow part.
const clocks = new Map<string, Intl.DateTimeFormat>();
function clockOf(zone: string) {
  let clock = clocks.get(zone);
  if (!clock) {
    const options = {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    } as const;
    try {
      clock = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone });
    } catch {
      // A zone this runtime doesn't know (an older browser): UTC, rather
      // than failing the page.
      clock = new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
    }
    clocks.set(zone, clock);
  }
  return clock;
}

/** The weekday and minutes past midnight at `at` on the clocks of `zone`. */
function wallClock(at: Date, zone: string) {
  const parts = clockOf(zone).formatToParts(at);
  const part = (type: string) =>
    parts.find((each) => each.type === type)?.value ?? "";
  return {
    day: supportWeekdays.indexOf(
      part("weekday").slice(0, 3).toLowerCase() as SupportWeekday,
    ),
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

/** Whether the team is in at `at`. No office hours: always. */
export function supportOpenNow(hours: SupportHours | null, at = new Date()) {
  if (!hours) return true;
  const { day, minutes } = wallClock(at, hours.timezone);
  return hours.days.some(
    (window) =>
      supportWeekdays.indexOf(window.day) === day &&
      minutes >= minutesOf(window.open) &&
      minutes < minutesOf(window.close),
  );
}

/**
 * When the team is next in: `at` while it's in, null with no office hours
 * or no days in them.
 */
export function supportNextOpen(
  hours: SupportHours | null,
  at = new Date(),
): Date | null {
  if (!hours?.days.length) return null;
  if (supportOpenNow(hours, at)) return at;
  const { day, minutes } = wallClock(at, hours.timezone);
  let soonest: { ahead: number; open: number } | null = null;
  for (const window of hours.days) {
    const open = minutesOf(window.open);
    let ahead =
      ((supportWeekdays.indexOf(window.day) - day + 7) % 7) * 1440 +
      open -
      minutes;
    if (ahead <= 0) ahead += 7 * 1440;
    if (!soonest || ahead < soonest.ahead) soonest = { ahead, open };
  }
  if (!soonest) return null;
  const start = Math.floor(at.getTime() / 60_000) * 60_000;
  const next = new Date(start + soonest.ahead * 60_000);
  // Counted on the wall clock, so a change of the clocks (summer time)
  // in between moves it by the hour it gained or lost. Taken round the
  // clock face, so a change across midnight reads as an hour, not a day.
  const gap = soonest.open - wallClock(next, hours.timezone).minutes;
  const drift = ((((gap + 720) % 1440) + 1440) % 1440) - 720;
  return Math.abs(drift) <= 120
    ? new Date(next.getTime() + drift * 60_000)
    : next;
}

/**
 * Minutes in office hours from `from` to `to` (PRD 143), counted up to
 * `enough`: a wait over a weekend counts only the open minutes on either
 * side of it. No office hours: every minute counts.
 */
export function supportOpenMinutes(
  hours: SupportHours | null,
  from: Date,
  to: Date,
  enough = Number.POSITIVE_INFINITY,
) {
  const minute = 60_000;
  if (!hours) return Math.max(0, (to.getTime() - from.getTime()) / minute);
  let counted = 0;
  let at = from.getTime();
  while (at < to.getTime() && counted < enough) {
    if (supportOpenNow(hours, new Date(at))) {
      counted++;
      at += minute;
      continue;
    }
    // Closed: on to the next opening, a minute on when the clocks change.
    const next = supportNextOpen(hours, new Date(at))?.getTime();
    if (next === undefined) break;
    at = next > at ? next : at + minute;
  }
  return counted;
}
