/*
 * Times the support chat shows (PRD 140), in the bubble and in Admin →
 * Support alike: a list's short time, a message's time of day, the day
 * between messages.
 */

const minute = 60_000;
const day = 24 * 60 * minute;

const startOfDay = (at: number) => {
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
  const days = Math.round((startOfDay(now) - startOfDay(at)) / day);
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
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

/** A day between messages: "Today", "Yesterday", else the date. */
export function dayLabel(iso: string, now = Date.now()) {
  const days = Math.round(
    (startOfDay(now) - startOfDay(Date.parse(iso))) / day,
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

export const sameDay = (a: string, b: string) =>
  startOfDay(Date.parse(a)) === startOfDay(Date.parse(b));

export const fullTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
