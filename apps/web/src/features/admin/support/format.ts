/*
 * Words and times Admin → Support shows (PRD 140): who a customer is, a
 * row's preview, short times, links in a message, and a course's progress.
 */
import type {
  SupportCustomer,
  SupportListItem,
  SupportSurface,
} from "@repo/contracts";

/** The customer's name, else their email, else "Visitor". */
export function customerName(customer: SupportCustomer) {
  return customer.name?.trim() || customer.email?.trim() || "Visitor";
}

/** Signed in (their account) or a visitor (the bubble's cookie). */
export const customerKind = (customer: SupportCustomer) =>
  customer.userId ? "Signed in" : "Visitor";

export const surfaceLabels: Record<SupportSurface, string> = {
  site: "Site",
  app: "App",
};

/** A row's last line: "Team:" for the team's reply, "Note:" for a note. */
export function previewText(
  item: Pick<SupportListItem, "preview" | "previewKind">,
) {
  const text = item.preview.replace(/\s+/g, " ").trim();
  if (item.previewKind === "team") return `Team: ${text}`;
  if (item.previewKind === "note") return `Note: ${text}`;
  return text;
}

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

/** Plain text split into words and web links (no HTML is ever read). */
export function linkParts(text: string) {
  const parts: { text: string; href?: string }[] = [];
  const pattern = /\bhttps?:\/\/[^\s<>"']+/gi;
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    let url = match[0];
    // Sentence punctuation after a link isn't part of it.
    const trailing = /[.,;:!?)\]}]+$/.exec(url)?.[0] ?? "";
    if (trailing) url = url.slice(0, -trailing.length);
    const at = match.index ?? 0;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: url, href: url });
    from = at + url.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** A course's progress (a share, 0–1) as a whole percent. */
export function percent(progress: number) {
  return Math.max(0, Math.min(100, Math.round(progress * 100)));
}
