/*
 * Times the support chat shows (PRD 140), in the bubble and in Admin →
 * Support alike: a list's short time, a message's time of day, the day
 * between messages, and when the team is back; and how a conversation
 * stands, in the customer's words.
 */
import type { SupportCustomerStatus } from "@repo/contracts";

const minute = 60_000;
export const dayMs = 24 * 60 * minute;

export const startOfDay = (at: number) => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/** A list's time: "now", "5m", "3h", "Yesterday", "Mon", "2 Dec", "2 Dec 2025". */
export function shortTime(iso: string, now = Date.now()) {
  const at = Date.parse(iso);
  const elapsed = now - at;
  if (elapsed < minute) return "now";
  if (elapsed < 60 * minute) return `${Math.floor(elapsed / minute)}m`;
  const days = Math.round((startOfDay(now) - startOfDay(at)) / dayMs);
  if (days === 0) return `${Math.floor(elapsed / (60 * minute))}h`;
  if (days === 1) return "Yesterday";
  const date = new Date(at);
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year:
      date.getFullYear() === new Date(now).getFullYear()
        ? undefined
        : "numeric",
  });
}

/** A message's time of day. */
export const clock = (at: string | Date) =>
  new Date(at).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

/** A day between messages: "Today", "Yesterday", else the date. */
export function dayLabel(iso: string, now = Date.now()) {
  const days = Math.round(
    (startOfDay(now) - startOfDay(Date.parse(iso))) / dayMs,
  );
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const date = new Date(iso);
  return date.toLocaleDateString(undefined, {
    weekday: days < 7 ? "long" : undefined,
    day: "numeric",
    month: "long",
    year:
      date.getFullYear() === new Date(now).getFullYear()
        ? undefined
        : "numeric",
  });
}

/**
 * When the team is back, in the reader's own time and words: "today at
 * 9:00", "tomorrow at 9:00", "Monday at 9:00", else "on 14 Dec at 9:00".
 */
export function backLabel(back: Date, now = Date.now()) {
  const time = clock(back);
  const days = Math.round(
    (startOfDay(back.getTime()) - startOfDay(now)) / dayMs,
  );
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  if (days < 7)
    return `${back.toLocaleDateString(undefined, { weekday: "long" })} at ${time}`;
  return `on ${back.toLocaleDateString(undefined, { day: "numeric", month: "short" })} at ${time}`;
}

export const sameDay = (a: string, b: string) =>
  startOfDay(Date.parse(a)) === startOfDay(Date.parse(b));

/** A time to come: "15:00", "Tomorrow 9:00", "Mon 9:00" or "2 Jan 9:00". */
export function laterTime(iso: string, now = Date.now()) {
  const time = clock(iso);
  const days = Math.round(
    (startOfDay(Date.parse(iso)) - startOfDay(now)) / dayMs,
  );
  if (days <= 0) return time;
  if (days === 1) return `Tomorrow ${time}`;
  const date = new Date(iso);
  if (days < 7)
    return `${date.toLocaleDateString(undefined, { weekday: "short" })} ${time}`;
  return `${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

export const fullTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** How a conversation stands, as its customer reads it. */
export const supportStatusWords: Record<SupportCustomerStatus, string> = {
  open: "Open",
  waiting: "Answered",
  resolved: "Resolved",
};
