/*
 * The host's calendar (PRD 153, part B): their private calendar address
 * (an iCal feed: Google's "Secret address in iCal format", Outlook's ICS
 * link, iCloud's public calendar), read on a schedule for its busy times,
 * which come off the open times on the booking page.
 *
 * The address is a secret: anyone holding it reads the whole calendar.
 * Nothing here logs it, and errors carry plain words for the host, never
 * the address. The host types it, so it's read like a webhook is sent:
 * through the webhooks' address guard (public addresses only, https on
 * 443 or 8443), the connection pinned to the address that was checked, a
 * redirect followed only after its own check, no cookies, at most 5 MB in
 * one 10-second deadline.
 *
 * Busy times: every event that isn't cancelled or marked free, all-day
 * ones as whole days in the host's time zone, recurring ones (RRULE with
 * EXDATE, and moved occurrences by RECURRENCE-ID) expanded over the next
 * months. A time with a time zone the file defines (VTIMEZONE) is read in
 * it; a TZID the file doesn't define is taken as the IANA zone of that
 * name; a time with no zone at all is the host's.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { isTimeZone, zonedInstant } from "@repo/contracts";
import ICAL from "ical.js";
import {
  type AddressPolicy,
  type ResolvedAddress,
  refusedAddress,
  resolveTarget,
  WebhookAddressError,
} from "../webhooks/address.js";

/** A busy time, as instants (ISO). */
export type CalendarBlock = { startsAt: string; endsAt: string };

/** Reads a calendar's address to its text; replaceable in tests. */
export type CalendarReader = (url: string) => Promise<string>;

export const calendarLimits = {
  /** The whole read, redirects included. */
  timeoutMs: 10_000,
  maxBytes: 5 * 1024 * 1024,
  redirects: 3,
  /** How often the server reads it. */
  everyMinutes: 15,
  /** How far ahead busy times are kept: past any type's horizon. */
  aheadDays: 190,
  /** The most busy times kept, soonest first. */
  maxBlocks: 5_000,
  /** The most occurrences walked, per event and in all. */
  perEvent: 20_000,
  total: 200_000,
} as const;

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

/** The address to read: `webcal://` is https. */
export const calendarTarget = (raw: string) =>
  raw.trim().replace(/^webcal:\/\//i, "https://");

class TimedOut extends Error {
  override name = "TimeoutError";
}

type Answer =
  | { kind: "moved"; location: string }
  | { kind: "status"; status: number }
  | { kind: "body"; text: string };

/** One GET to the pinned address, within `remainingMs`. */
function getOnce(
  url: URL,
  pinned: ResolvedAddress,
  remainingMs: number,
  maxBytes: number,
): Promise<Answer> {
  const lookup = ((_hostname, options, callback) => {
    if (options.all) callback(null, [pinned]);
    else callback(null, pinned.address, pinned.family);
  }) as LookupFunction;
  const send = url.protocol === "http:" ? httpRequest : httpsRequest;
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const request = send(
      url,
      {
        method: "GET",
        headers: {
          accept: "text/calendar, text/plain;q=0.8, */*;q=0.5",
          "user-agent": "Mozilla/5.0 (compatible; BookingCalendar/1.0)",
        },
        lookup,
        agent: false,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.destroy();
          settle(() => resolve({ kind: "moved", location }));
          return;
        }
        if (status < 200 || status >= 300) {
          response.destroy();
          settle(() => resolve({ kind: "status", status }));
          return;
        }
        const declared = Number(response.headers["content-length"]);
        const tooBig = () =>
          new CalendarError(
            "Your calendar is larger than 5 MB, more than we read. Share a calendar with fewer events.",
          );
        if (Number.isFinite(declared) && declared > maxBytes) {
          response.destroy();
          settle(() => reject(tooBig()));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        response.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            response.destroy();
            request.destroy();
            settle(() => reject(tooBig()));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () =>
          settle(() =>
            resolve({
              kind: "body",
              text: Buffer.concat(chunks).toString("utf8"),
            }),
          ),
        );
        response.on("error", (error) => settle(() => reject(error)));
      },
    );
    const timer = setTimeout(
      () => request.destroy(new TimedOut()),
      Math.max(1, remainingMs),
    );
    request.on("error", (error) => settle(() => reject(error)));
    request.end();
  });
}

const statusWords = (status: number) =>
  status === 401 || status === 403
    ? `Your calendar refused the address (HTTP ${status}). Copy its private address again: it may have been reset.`
    : status === 404 || status === 410
      ? `Nothing is at that address any more (HTTP ${status}). Copy your calendar's private address again.`
      : `Your calendar's server answered HTTP ${status}. We'll try again.`;

/**
 * A reader through the address guard. Throws CalendarError with words
 * for the host; never logs or returns the address.
 */
export function createCalendarReader(
  policy: AddressPolicy = {},
  limits: { timeoutMs?: number; maxBytes?: number } = {},
): CalendarReader {
  const timeoutMs = limits.timeoutMs ?? calendarLimits.timeoutMs;
  const maxBytes = limits.maxBytes ?? calendarLimits.maxBytes;
  return async (raw) => {
    const started = performance.now();
    const remaining = () =>
      Math.max(0, timeoutMs - (performance.now() - started));
    let address = calendarTarget(raw);
    for (let hop = 0; hop <= calendarLimits.redirects; hop++) {
      let target: Awaited<ReturnType<typeof resolveTarget>>;
      try {
        target = await resolveTarget(address, {
          ...policy,
          allowHttp: false,
          timeoutMs: remaining(),
        });
      } catch (error) {
        if (error instanceof WebhookAddressError)
          throw new CalendarError(
            error.message === refusedAddress
              ? "We can't read that address. Use your calendar's public https:// address"
              : error.message,
            true,
            error.detail,
          );
        throw error;
      }
      const [pinned] = target.addresses;
      if (!pinned) throw new CalendarError("We can't read that address", true);
      let answer: Answer;
      try {
        answer = await getOnce(target.url, pinned, remaining(), maxBytes);
      } catch (error) {
        if (error instanceof CalendarError) throw error;
        if (error instanceof TimedOut || remaining() <= 0)
          throw new CalendarError(
            "Your calendar took longer than 10 seconds to answer. We'll try again.",
            false,
            "timed out",
          );
        const code = (error as { code?: string }).code ?? "network error";
        throw new CalendarError(
          "We couldn't reach your calendar's server. We'll try again.",
          false,
          code,
        );
      }
      if (answer.kind === "moved") {
        const next = URL.parse(answer.location, target.url);
        if (!next)
          throw new CalendarError(statusWords(502), false, "bad redirect");
        address = next.href;
        continue;
      }
      if (answer.kind === "status")
        throw new CalendarError(
          statusWords(answer.status),
          false,
          `HTTP ${answer.status}`,
        );
      return answer.text;
    }
    throw new CalendarError(
      "Your calendar's address sent us on too many redirects.",
      false,
      "too many redirects",
    );
  };
}

/* Reading the file -------------------------------------------------------- */

const pad = (value: number) => String(value).padStart(2, "0");
const dayOf = (time: ICAL.Time) =>
  `${time.year}-${pad(time.month)}-${pad(time.day)}`;
const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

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

const notCalendar =
  "That address didn't send a calendar. Use your calendar's iCal (.ics) address.";

/**
 * The busy times in a calendar file between `from` and `to` (ms), merged
 * where they overlap, soonest first. Throws CalendarError when it isn't a
 * calendar.
 */
export function busyFromCalendar(
  text: string,
  { zone, from, to }: { zone: string; from: number; to: number },
): CalendarBlock[] {
  const body = text.replace(/^﻿/, "");
  if (!/^\s*BEGIN:VCALENDAR/i.test(body))
    throw new CalendarError(notCalendar, false, "not a calendar");
  let roots: ICAL.Component[];
  try {
    const parsed = ICAL.parse(body) as unknown[];
    const list = (typeof parsed[0] === "string" ? [parsed] : parsed) as never[];
    roots = list.map((jcal) => new ICAL.Component(jcal));
  } catch {
    throw new CalendarError(
      "Your calendar couldn't be read: it isn't a valid iCal file.",
      false,
      "unparseable",
    );
  }
  const events: ICAL.Event[] = [];
  for (const root of roots)
    for (const component of root.getAllSubcomponents("vevent")) {
      try {
        events.push(new ICAL.Event(component));
      } catch {
        // An event ical.js can't read is left out, not the whole calendar.
      }
    }
  // Moved or cancelled occurrences go to their series, by UID.
  const series = new Map<string, ICAL.Event>();
  for (const event of events)
    if (!event.isRecurrenceException() && event.uid)
      series.set(event.uid, event);
  const singles: ICAL.Event[] = [];
  for (const event of events) {
    if (!event.isRecurrenceException()) continue;
    const master = series.get(event.uid);
    if (master?.isRecurring()) {
      try {
        master.relateException(event);
        continue;
      } catch {
        // Unrelated: read it on its own.
      }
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

  let walked = 0;
  for (const event of [...series.values(), ...singles]) {
    if (!event.startDate) continue;
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate);
      continue;
    }
    const iterator = event.iterator();
    let count = 0;
    for (
      let next = iterator.next();
      next && count < calendarLimits.perEvent && walked < calendarLimits.total;
      next = iterator.next()
    ) {
      count++;
      walked++;
      // The series' own time for this occurrence: past the window, done.
      if (instantOf(next, tzidOf(event.startDate), zone) >= to + 86_400_000)
        break;
      const details = event.getOccurrenceDetails(next);
      add(details.item, details.startDate, details.endDate);
    }
  }

  raw.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of raw) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged.slice(0, calendarLimits.maxBlocks).map(([start, end]) => ({
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
  }));
}
