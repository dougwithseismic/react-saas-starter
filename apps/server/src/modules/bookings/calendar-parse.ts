/*
 * Reading a calendar file for its busy times (PRD 153, part B). No
 * network and no database: calendar.ts runs this in a worker thread
 * (calendar-worker.ts) that it ends after a few seconds, because one
 * repeating event can keep ical.js busy for ever.
 *
 * Busy times: every event that isn't cancelled or marked free, all-day
 * ones as whole days in the host's time zone, recurring ones (RRULE with
 * EXDATE, and moved occurrences by RECURRENCE-ID) expanded over the next
 * months. A time with a time zone the file defines (VTIMEZONE) is read in
 * it; a TZID the file doesn't define is taken as the IANA zone of that
 * name; a time with no zone at all is the host's.
 *
 * One event that can't be read doesn't fail the rest: it's left out and
 * counted (`skipped`), and the host is told how many. That's an event
 * ical.js refuses, a rule that can never match, a series with too many
 * repeats before the window, or the series still waiting when the time
 * for reading runs out.
 */
import { isTimeZone, zonedInstant } from "@repo/contracts";
import ICAL from "ical.js";

/** A busy time, as instants (ISO). */
export type CalendarBlock = { startsAt: string; endsAt: string };

/** A calendar's busy times, and how many of its events couldn't be read. */
export type CalendarRead = { busy: CalendarBlock[]; skipped: number };

export const parseLimits = {
  /** The most busy times kept, soonest first. */
  maxBlocks: 5_000,
  /** The most occurrences walked, per series and in all. */
  perEvent: 20_000,
  total: 200_000,
  /**
   * Time for the whole read, after which the series still waiting are
   * left out and counted. The worker's own limit (calendar.ts) is longer:
   * it's for a rule that never returns from ical.js at all.
   */
  budgetMs: 3_000,
} as const;

export type ParseOptions = {
  zone: string;
  /** The window, as instants (ms). */
  from: number;
  to: number;
  budgetMs?: number;
  /**
   * Leave out rules that can never match before walking them (on unless
   * a test turns it off to reach the worker's time limit).
   */
  precheck?: boolean;
};

/**
 * Why a calendar couldn't be read, in words for its host. `refused`: the
 * address itself isn't allowed (not https, private, credentials in it),
 * so it's never saved. `detail` is for the server's log, and never holds
 * the address.
 */
export class CalendarError extends Error {
  override name = "CalendarError";
  readonly refused: boolean;
  readonly detail: string;
  constructor(message: string, refused = false, detail: string = message) {
    super(message);
    this.refused = refused;
    this.detail = detail;
  }
}

/** What calendar-worker.ts is given, and what it answers. */
export type CalendarWorkerInput = { text: string; options: ParseOptions };
export type CalendarWorkerMessage =
  | { kind: "started" }
  | { kind: "read"; read: CalendarRead }
  | { kind: "failed"; message: string; detail: string };

const day = 86_400_000;
const pad = (value: number) => String(value).padStart(2, "0");
const dayOf = (time: ICAL.Time) =>
  `${time.year}-${pad(time.month)}-${pad(time.day)}`;
const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + day).toISOString().slice(0, 10);

/**
 * An iCal time as an instant (ms). All-day: midnight in the host's zone.
 * A zone the file defines, or UTC: as it says. A TZID it doesn't define:
 * that IANA zone, else the host's; no zone at all: the host's.
 */
function instantOf(time: ICAL.Time, tzid: string | undefined, zone: string) {
  if (time.isDate) return zonedInstant(dayOf(time), 0, zone);
  const named = time.zone?.tzid;
  if (named && named !== "floating") return time.toUnixTime() * 1000;
  const where = tzid && isTimeZone(tzid) ? tzid : zone;
  return (
    zonedInstant(dayOf(time), time.hour * 60 + time.minute, where) +
    time.second * 1000
  );
}

/**
 * The TZID a time was written with, which ical.js keeps (untyped) when the
 * file doesn't define that zone; an occurrence's own time loses it.
 */
const tzidOf = (time: ICAL.Time | null | undefined) =>
  (time as { timezone?: string } | null | undefined)?.timezone;

const propertyOf = (event: ICAL.Event, name: string) =>
  String(event.component.getFirstPropertyValue(name) ?? "").toUpperCase();
/** Not busy: cancelled, or marked free ("Show as: free"). */
const free = (event: ICAL.Event) =>
  propertyOf(event, "status") === "CANCELLED" ||
  propertyOf(event, "transp") === "TRANSPARENT";

const notCalendar = () =>
  new CalendarError(
    "That address didn't send a calendar. Use your calendar's iCal (.ics) address.",
    false,
    "not a calendar",
  );
const unparseable = () =>
  new CalendarError(
    "Your calendar couldn't be read: it isn't a valid iCal file.",
    false,
    "unparseable",
  );

function rootsOf(text: string) {
  const parsed = ICAL.parse(text) as unknown[];
  const list = (typeof parsed[0] === "string" ? [parsed] : parsed) as never[];
  return list.map((jcal) => new ICAL.Component(jcal));
}

/**
 * The file's events. ical.js refuses a whole file for one value it can't
 * read (a rule with a month 13): then each event is read on its own, with
 * the calendar's time zones, and the ones it still refuses are counted.
 */
function eventsOf(text: string): {
  components: ICAL.Component[];
  skipped: number;
} {
  try {
    return {
      components: rootsOf(text).flatMap((root) =>
        root.getAllSubcomponents("vevent"),
      ),
      skipped: 0,
    };
  } catch {
    // Read each event on its own, below.
  }
  const outside: string[] = [];
  const blocks: string[][] = [];
  let block: string[] | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^BEGIN:VEVENT\s*$/i.test(line)) block = [line];
    else if (block) {
      block.push(line);
      if (/^END:VEVENT\s*$/i.test(line)) {
        blocks.push(block);
        block = null;
      }
    } else outside.push(line);
  }
  const end = outside.findIndex((line) => /^END:VCALENDAR\s*$/i.test(line));
  let head = (end >= 0 ? outside.slice(0, end) : outside).join("\r\n");
  try {
    rootsOf(`${head}\r\nEND:VCALENDAR`);
  } catch {
    head = "BEGIN:VCALENDAR\r\nVERSION:2.0";
  }
  const components: ICAL.Component[] = [];
  let skipped = 0;
  for (const lines of blocks)
    try {
      for (const root of rootsOf(
        `${head}\r\n${lines.join("\r\n")}\r\nEND:VCALENDAR`,
      ))
        components.push(...root.getAllSubcomponents("vevent"));
    } catch {
      skipped++;
    }
  if (!components.length) throw unparseable();
  return { components, skipped };
}

/** The longest each month gets (February in a leap year). */
const monthDays = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/**
 * A rule that can never match: its months and days of the month never
 * meet (February 30th). ical.js walks such a DAILY or HOURLY rule for
 * ever; it only notices for MONTHLY and YEARLY.
 */
function neverMatches(rule: ICAL.Recur) {
  const months = rule.parts.BYMONTH;
  const days = rule.parts.BYMONTHDAY;
  if (!months?.length || !days?.length) return false;
  return !months.some((month) =>
    days.some(
      (date) => date !== 0 && Math.abs(date) <= (monthDays[month] ?? 0),
    ),
  );
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * How many whole days the rule's pattern repeats over, for moving its
 * start on by a whole number of them: DAILY, WEEKLY, HOURLY and MINUTELY.
 * MONTHLY and YEARLY reach any window in a few hundred steps anyway.
 */
function cycleOf(rule: ICAL.Recur) {
  const every = Math.max(1, Math.trunc(rule.interval || 1));
  switch (rule.freq) {
    case "DAILY":
      return { days: every, perCycle: 1 };
    case "WEEKLY":
      return { days: 7 * every, perCycle: 1 };
    case "HOURLY": {
      const days = every / gcd(every, 24);
      return { days, perCycle: (days * 24) / every };
    }
    case "MINUTELY": {
      const days = every / gcd(every, 1440);
      return { days, perCycle: (days * 1440) / every };
    }
    default:
      return null;
  }
}

/**
 * Where to start walking a series: ical.js walks from DTSTART, one step at
 * a time, so a daily event from 1970 would spend every step before today.
 * A simple rule starts a whole number of its cycles later instead, still
 * a cycle and the event's length before the window, so the occurrences
 * it lands on are the series' own. A COUNT is cut by the occurrences
 * passed, when each cycle holds a known number of them (no BY parts).
 * `over`: the series ended before the window. Unset: start at DTSTART.
 */
function startNear(
  event: ICAL.Event,
  rules: ICAL.Recur[],
  { zone, from }: { zone: string; from: number },
): ICAL.Time | "over" | undefined {
  const [rule] = rules;
  if (!rule || rules.length > 1) return undefined;
  const cycle = cycleOf(rule);
  if (!cycle) return undefined;
  const parts = Object.values(rule.parts ?? {}).some((list) => list?.length);
  if (rule.count && (parts || event.component.hasProperty("rdate")))
    return undefined;
  const tzid = tzidOf(event.startDate);
  const begin = instantOf(event.startDate, tzid, zone);
  const end = event.endDate
    ? instantOf(event.endDate, tzidOf(event.endDate) ?? tzid, zone)
    : begin;
  // Two days more, for time zones and clock changes.
  const spare = Math.max(0, end - begin) + (cycle.days + 2) * day;
  const cycles = Math.floor((from - spare - begin) / (cycle.days * day));
  if (!(cycles > 0)) return undefined;
  if (rule.count) {
    const passed = cycles * cycle.perCycle;
    if (passed >= rule.count) return "over";
    // The expansion reads this same rule object: it counts what's left.
    rule.count -= passed;
  }
  const start = event.startDate.clone();
  start.adjust(cycles * cycle.days, 0, 0, 0);
  return start;
}

/**
 * The busy times in a calendar file between `from` and `to` (ms), merged
 * where they overlap, soonest first, and how many events were left out.
 * Throws CalendarError when it isn't a calendar at all.
 */
export function busyFromCalendar(
  text: string,
  options: ParseOptions,
): CalendarRead {
  const { zone, from, to } = options;
  const budgetMs = options.budgetMs ?? parseLimits.budgetMs;
  const started = performance.now();
  const late = () => performance.now() - started > budgetMs;
  const body = text.replace(/^﻿/, "");
  if (!/^\s*BEGIN:VCALENDAR/i.test(body)) throw notCalendar();
  const read = eventsOf(body);
  let skipped = read.skipped;

  // No exceptions related on their own: ical.js would give every series
  // every moved occurrence in the file, whatever its UID.
  const masters: ICAL.Event[] = [];
  const moved: ICAL.Event[] = [];
  for (const component of read.components)
    try {
      const event = new ICAL.Event(component, { exceptions: [] });
      (event.isRecurrenceException() ? moved : masters).push(event);
    } catch {
      skipped++;
    }

  // Moved or cancelled occurrences go to their series by UID. Series that
  // share a UID are all kept; an occurrence goes to the one that started
  // last before it.
  const byUid = new Map<string, ICAL.Event[]>();
  const singles: ICAL.Event[] = [];
  const series: ICAL.Event[] = [];
  for (const event of masters) {
    if (!event.isRecurring()) {
      singles.push(event);
      continue;
    }
    series.push(event);
    if (!event.uid) continue;
    const same = byUid.get(event.uid);
    if (same) same.push(event);
    else byUid.set(event.uid, [event]);
  }
  const related = new Map<ICAL.Event, ICAL.Event[]>();
  for (const event of moved) {
    try {
      const candidates = event.uid ? (byUid.get(event.uid) ?? []) : [];
      let master = candidates[0];
      if (candidates.length > 1) {
        const at = event.recurrenceId.toUnixTime();
        const startOf = (each: ICAL.Event) => each.startDate.toUnixTime();
        const before = candidates.filter((each) => startOf(each) <= at);
        master = before.reduce<ICAL.Event | undefined>(
          (latest, each) =>
            latest && startOf(latest) >= startOf(each) ? latest : each,
          undefined,
        );
        master ??= candidates[0];
      }
      if (master) {
        master.relateException(event);
        const list = related.get(master);
        if (list) list.push(event);
        else related.set(master, [event]);
        continue;
      }
    } catch {
      // Not related: read it on its own.
    }
    singles.push(event);
  }

  const raw: [number, number][] = [];
  const add = (
    item: ICAL.Event,
    startTime: ICAL.Time,
    endTime: ICAL.Time | null,
  ) => {
    if (free(item)) return;
    const start = instantOf(startTime, tzidOf(item.startDate), zone);
    let end = endTime
      ? instantOf(endTime, tzidOf(item.endDate) ?? tzidOf(item.startDate), zone)
      : start;
    // An all-day event with no end is that one day.
    if (startTime.isDate && end <= start)
      end = zonedInstant(nextDay(dayOf(startTime)), 0, zone);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
      return;
    if (end > from && start < to) raw.push([start, end]);
  };

  for (const event of singles)
    try {
      if (!event.startDate) skipped++;
      else add(event, event.startDate, event.endDate);
    } catch {
      skipped++;
    }

  let walked = 0;
  /** Walks a series; false when it stopped before the window's end. */
  const walk = (event: ICAL.Event) => {
    const rules = event.component
      .getAllProperties("rrule")
      .map((property) => property.getFirstValue() as ICAL.Recur);
    if (options.precheck !== false && rules.some(neverMatches)) return false;
    const pending = related.get(event) ?? [];
    const reached = new Set<ICAL.Event>();
    let complete = true;
    const start = startNear(event, rules, { zone, from });
    if (start !== "over") {
      complete = false;
      const iterator = event.iterator(start);
      const tzid = tzidOf(event.startDate);
      for (let count = 0; ; count++) {
        if (
          count >= parseLimits.perEvent ||
          walked >= parseLimits.total ||
          late()
        )
          break;
        const next = iterator.next();
        walked++;
        // The series' own time for this occurrence: past the window, done.
        if (!next || instantOf(next, tzid, zone) >= to + day) {
          complete = true;
          break;
        }
        const details = event.getOccurrenceDetails(next);
        if (details.item !== event) reached.add(details.item);
        add(details.item, details.startDate, details.endDate);
      }
    }
    // A moved occurrence the walk didn't reach (moved from before where it
    // started, or from past the window) is busy where it was moved to.
    for (const occurrence of pending)
      if (!reached.has(occurrence))
        add(occurrence, occurrence.startDate, occurrence.endDate);
    return complete;
  };
  for (const [index, event] of series.entries()) {
    if (late() || walked >= parseLimits.total) {
      skipped += series.length - index;
      break;
    }
    try {
      if (!event.startDate || !walk(event)) skipped++;
    } catch {
      skipped++;
    }
  }

  raw.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of raw) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return {
    busy: merged.slice(0, parseLimits.maxBlocks).map(([start, end]) => ({
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(end).toISOString(),
    })),
    skipped,
  };
}
