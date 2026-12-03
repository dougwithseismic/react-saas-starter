/*
 * Events' times as a member reads them (PRD 102, part B): in their own
 * time zone, with the event's own when that tells them something, and the
 * month a calendar shows, kept in the address as `month`.
 */
import { eventWhen, zonedPickerValue } from "@repo/contracts";

const pad = (value: number) => String(value).padStart(2, "0");

/** A local day's key: "2026-12-04". */
export const dayKey = (at: Date) =>
  `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;

/** A month's key: "2026-12". */
export const monthKey = (at: Date) =>
  `${at.getFullYear()}-${pad(at.getMonth() + 1)}`;

/** The month in the address ("2026-12"), or this one. */
export function monthFrom(value: string | null | undefined, now = new Date()) {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? "");
  const month = match ? Number(match[2]) : 0;
  if (!match || month < 1 || month > 12)
    return { year: now.getFullYear(), month: now.getMonth() };
  return { year: Number(match[1]), month: month - 1 };
}

/** The month before or after, as its key. */
export const monthStep = (year: number, month: number, step: number) =>
  monthKey(new Date(year, month + step, 1));

/**
 * A month's grid: whole weeks from Monday, each day a local date. The days
 * from the months either side fill the first and last weeks.
 */
export function monthWeeks(year: number, month: number): Date[][] {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const cursor = new Date(year, month, 1 - ((first.getDay() + 6) % 7));
  const weeks: Date[][] = [];
  while (cursor <= last) {
    const week: Date[] = [];
    for (let day = 0; day < 7; day++) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/** Every local day an event touches, for the calendar's cells. */
export function eventDays(startsAt: string, endsAt: string): string[] {
  const start = new Date(startsAt);
  // An event that ends at midnight doesn't reach the next day.
  const end = new Date(new Date(endsAt).getTime() - 1);
  const days: string[] = [];
  const cursor = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  );
  while (cursor <= end && days.length < 15) {
    days.push(dayKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days.length ? days : [dayKey(start)];
}

const time = (at: Date, locale?: string) =>
  at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
const day = (at: Date, locale?: string) =>
  at.toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

/**
 * When, in the member's own time: "Thu 4 Dec, 19:00 – 20:00", or with both
 * days when it runs past midnight.
 */
export function eventRange(startsAt: string, endsAt: string, locale?: string) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const sameDay = dayKey(start) === dayKey(end);
  return sameDay
    ? `${day(start, locale)}, ${time(start, locale)} – ${time(end, locale)}`
    : `${day(start, locale)}, ${time(start, locale)} – ${day(end, locale)}, ${time(end, locale)}`;
}

/** The start's time alone, for a calendar cell. */
export const startTime = (startsAt: string, locale?: string) =>
  time(new Date(startsAt), locale);

/** The member's own time zone. */
export const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * The start in the event's own time zone, when that reads differently
 * from the member's: "Thu 4 Dec, 19:00 GMT". Null when it's the same.
 */
export function eventZoneNote(
  startsAt: string,
  timeZone: string,
  zone = ownZone(),
) {
  if (
    timeZone === zone ||
    zonedPickerValue(startsAt, timeZone) === zonedPickerValue(startsAt, zone)
  )
    return null;
  return eventWhen(startsAt, timeZone);
}
