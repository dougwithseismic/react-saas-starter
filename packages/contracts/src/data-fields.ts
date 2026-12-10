/*
 * Fields from our own data in a page's layers (PRD 155). A design for an
 * event's page holds `{event.title}` in a Text's words, `{event.cover}` as an
 * Image's picture or `{event.register}` as a Button's link, and the page
 * fills each in from the event it's showing: on the server, on the site and
 * on the editor's canvas, which previews a chosen event.
 *
 * Sources are our typed data, defined here in code (no CMS collections,
 * 2026-11-29): an admin designs how an event looks, not what an event is.
 * This list is the one the editor's pickers, the renderers and the checks
 * all read.
 *
 * The functions read the event's helpers only when called, so this file can
 * sit anywhere in the contracts' import graph.
 */
import { markdownText } from "./answers.js";
import { eventPlaceLabels } from "./community-events.js";
import {
  eventClock,
  eventDay,
  eventFormat,
  eventWhenWords,
  eventZoneName,
  type PublicEvent,
} from "./events.js";
import { escapeInlineMarkdown } from "./inline-markdown.js";
import { formatPrice } from "./store.js";

/** What a field holds, which says where it can go. */
export type DataFieldKind =
  /** Words: a Text's, a Heading's, a Button's label, an alt text. */
  | "text"
  /** Formatted words (Markdown): best in an Article; plain words elsewhere. */
  | "rich"
  /** A picture's address: an Image, a box's background. */
  | "image"
  /** An address: a Button's or a box's link. */
  | "link";

export type DataField = {
  key: string;
  label: string;
  group: string;
  kind: DataFieldKind;
  /** Said under the field in the pickers. */
  hint?: string;
  /** How an item without it reads: "has no doors time" (default "has no <label>"). */
  empty?: string;
  /** A picture's: the field that describes it, set as its alt text. */
  alt?: string;
};

export const dataSourceIds = ["event"] as const;
export type DataSourceId = (typeof dataSourceIds)[number];

/** The items a page is showing, by source. */
export type PageData = { event?: PublicEvent | null };

const field = (
  key: string,
  label: string,
  group: string,
  kind: DataFieldKind = "text",
  hint?: string,
  empty?: string,
): DataField => ({
  key,
  label,
  group,
  kind,
  ...(hint ? { hint } : {}),
  ...(empty ? { empty } : {}),
});

/** An event's fields, in the pickers' order. */
export const eventFields: readonly DataField[] = [
  field("title", "Title", "Event"),
  field("summary", "Summary", "Event"),
  field("description", "Description", "Event", "rich"),
  field("category", "Category", "Event"),
  field("tags", "Tags", "Event", "text", "Joined with commas"),
  field("format", "Online or in person", "Event"),
  field(
    "cancelled",
    "Cancelled",
    "Event",
    "text",
    "Shows only on a cancelled event",
    "isn't cancelled",
  ),
  field(
    "status",
    "On now or ended",
    "Event",
    "text",
    "On now while it's on, Ended once it's over",
    "isn't on now or over",
  ),
  field(
    "soldOut",
    "Sold out",
    "Event",
    "text",
    "Shows only when no places are left",
    "isn't sold out",
  ),
  field(
    "repeats",
    "Repeats",
    "Event",
    "text",
    "Every week on Thursday",
    "doesn't repeat",
  ),
  field("when", "When", "When", "text", "Thu 14 Jan 2027, 18:30 – 21:00 GMT"),
  field("date", "Date", "When", "text", "Thu 14 Jan 2027"),
  field("weekday", "Weekday", "When", "text", "Thursday"),
  field("day", "Day", "When", "text", "14"),
  field("month", "Month", "When", "text", "Jan"),
  field("year", "Year", "When"),
  field("starts", "Start time", "When", "text", "18:30"),
  field("ends", "End time", "When", "text", "21:00"),
  field("timeZone", "Time zone", "When", "text", "GMT"),
  field("doors", "Doors open", "When", "text", "18:00", "has no doors time"),
  field("where", "Where", "Where", "text", "The venue's name, or Online"),
  field("venue", "Venue", "Where"),
  field("address", "Address", "Where"),
  field(
    "directions",
    "Getting there",
    "Where",
    "text",
    undefined,
    "has no directions",
  ),
  field(
    "accessibility",
    "Accessibility",
    "Where",
    "text",
    undefined,
    "has no accessibility notes",
  ),
  field(
    "price",
    "Price",
    "Places and price",
    "text",
    "Free, £20 or From £10",
    "has no tickets on show",
  ),
  field(
    "placesLeft",
    "Places left",
    "Places and price",
    "text",
    undefined,
    "has no limit on places",
  ),
  field("going", "Going", "Places and price"),
  field(
    "capacity",
    "Places",
    "Places and price",
    "text",
    undefined,
    "has no limit on places",
  ),
  field("refundPolicy", "Refund policy", "Places and price"),
  field(
    "action",
    "Register button's words",
    "Places and price",
    "text",
    "Register, Join the waitlist, Get tickets or Sold out",
    "takes no registrations now",
  ),
  field(
    "host",
    "First host's name",
    "Hosts",
    "text",
    undefined,
    "has no hosts",
  ),
  field(
    "hostLine",
    "First host's line",
    "Hosts",
    "text",
    undefined,
    "has no line for its first host",
  ),
  {
    ...field(
      "hostPhoto",
      "First host's photo",
      "Hosts",
      "image",
      undefined,
      "has no photo of its first host",
    ),
    alt: "host",
  },
  { ...field("cover", "Cover", "Pictures", "image"), alt: "coverAlt" },
  field(
    "coverAlt",
    "Cover's description",
    "Pictures",
    "text",
    undefined,
    "has no cover description",
  ),
  field(
    "register",
    "Register or tickets",
    "Links",
    "link",
    "Jumps to the form or the tickets",
  ),
  field("url", "The event's page", "Links", "link"),
  field("googleCalendar", "Add to Google Calendar", "Links", "link"),
  field("calendarFile", "Calendar file (Apple, Outlook)", "Links", "link"),
  field("map", "Map", "Links", "link", undefined, "has no map link"),
  field("replay", "Replay", "Links", "link", undefined, "has no replay yet"),
];

export const dataSources: Record<
  DataSourceId,
  { label: string; fields: readonly DataField[] }
> = {
  event: { label: "Event", fields: eventFields },
};

/** The token a field is written as: `{event.title}`. */
export const fieldToken = (source: DataSourceId, key: string) =>
  `{${source}.${key}}`;

const tokenPattern = /\{(event)\.([A-Za-z]+)\}/g;

const fieldsByToken = new Map(
  dataSourceIds.flatMap((source) =>
    dataSources[source].fields.map((item) => [`${source}.${item.key}`, item]),
  ),
);

export const dataField = (source: string, key: string) =>
  fieldsByToken.get(`${source}.${key}`);

/** Other words a field is found by, when typing one or mistyping it. */
const fieldAliases: Record<string, readonly string[]> = {
  title: ["name", "heading"],
  summary: ["subtitle", "tagline", "intro"],
  description: ["about", "body", "details"],
  starts: ["start", "time", "begins"],
  ends: ["end", "finish"],
  where: ["location", "place"],
  venue: ["location", "place"],
  price: ["cost", "fee", "tickets"],
  placesLeft: ["spots", "seats", "remaining"],
  host: ["speaker", "organiser", "organizer"],
  cover: ["image", "photo", "picture"],
  register: ["signup", "rsvp", "book"],
  action: ["button", "cta"],
  url: ["link", "page"],
};
export const fieldKeywords = (item: DataField): readonly string[] =>
  fieldAliases[item.key] ?? [];

/** How many letters to add, drop or change to turn one word into another. */
function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * The field someone most likely meant by a key the source hasn't got: one
 * it's also called (`name` for Title), one that starts the same, or one a
 * typo or two away. Undefined when none is close.
 */
export function closestField(
  source: DataSourceId,
  key: string,
): DataField | undefined {
  const typed = key.toLowerCase();
  if (!typed) return undefined;
  const fields = dataSources[source].fields;
  const near = fields
    .map((item) => ({
      item,
      distance: editDistance(typed, item.key.toLowerCase()),
    }))
    .filter((entry) => entry.distance <= Math.min(2, typed.length - 1))
    .sort((a, b) => a.distance - b.distance)[0]?.item;
  return (
    fields.find((item) => fieldKeywords(item).includes(typed)) ??
    fields.find((item) => item.key.toLowerCase().startsWith(typed)) ??
    near
  );
}

export type FieldUse = {
  source: DataSourceId;
  key: string;
  token: string;
  /** Undefined when the source has no such field. */
  field: DataField | undefined;
};

/** Every field token in some words, in order, known or not. */
export function fieldTokensIn(text: string): FieldUse[] {
  if (!text.includes("{event.")) return [];
  return [...text.matchAll(tokenPattern)].map((match) => ({
    source: match[1] as DataSourceId,
    key: match[2] ?? "",
    token: match[0],
    field: dataField(match[1] ?? "", match[2] ?? ""),
  }));
}

/** The field a prop is bound to: its whole value is one token. */
export function boundField(value: unknown): FieldUse | undefined {
  if (typeof value !== "string") return undefined;
  const whole = value.trim();
  const [use] = fieldTokensIn(whole);
  return use?.token === whole ? use : undefined;
}

/**
 * What the button to the registration or tickets box says: Register, Join
 * the waitlist, Get tickets or Sold out, and nothing once none is open (a
 * cancelled or ended event, registration closed).
 */
export function eventActionWords(event: PublicEvent) {
  if (event.tickets)
    return event.status === "cancelled" || event.status === "ended"
      ? ""
      : event.tickets.soldOut
        ? "Sold out"
        : "Get tickets";
  if (!event.registration.open) return "";
  return event.placesLeft === 0 ? "Join the waitlist" : "Register";
}

function priceWords(event: PublicEvent) {
  const tickets = event.tickets;
  if (!tickets) return "Free";
  const { from, to, currency } = tickets;
  if (from === null || to === null) return "";
  if (from === to) return from === 0 ? "Free" : formatPrice(from, currency);
  if (from === 0) return `Free to ${formatPrice(to, currency)}`;
  return `From ${formatPrice(from, currency)}`;
}

const part = (
  at: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
) => eventFormat(timeZone, options).format(new Date(at));

/**
 * An event's value for a field, as words or an address: "" when the event
 * has none (no doors time, no cover), undefined when there's no such field.
 */
export function eventFieldValue(
  event: PublicEvent,
  key: string,
): string | undefined {
  const zone = event.timeZone;
  const host = event.hosts[0];
  switch (key) {
    case "title":
      return event.title;
    case "summary":
      return event.summary;
    case "description":
      return event.description;
    case "category":
      return event.category;
    case "tags":
      return event.tags.join(", ");
    case "format":
      return eventPlaceLabels[event.place];
    case "cancelled":
      return event.status === "cancelled" ? "Cancelled" : "";
    case "status":
      return event.status === "live"
        ? "On now"
        : event.status === "ended"
          ? "Ended"
          : "";
    case "soldOut":
      return event.full || event.tickets?.soldOut ? "Sold out" : "";
    case "repeats":
      return event.repeats ?? "";
    case "when":
      return eventWhenWords(event);
    case "date":
      return eventDay(event.startsAt, zone);
    case "weekday":
      return part(event.startsAt, zone, { weekday: "long" });
    case "day":
      return part(event.startsAt, zone, { day: "numeric" });
    case "month":
      return part(event.startsAt, zone, { month: "short" });
    case "year":
      return part(event.startsAt, zone, { year: "numeric" });
    case "starts":
      return eventClock(event.startsAt, zone);
    case "ends":
      return eventClock(event.endsAt, zone);
    case "timeZone":
      return eventZoneName(event.startsAt, zone);
    case "doors":
      return event.doorsOpenAt ? eventClock(event.doorsOpenAt, zone) : "";
    case "where":
      return event.place === "online" ? "Online" : event.where;
    case "venue":
      return event.venue?.name ?? "";
    case "address":
      return event.venue?.address ?? "";
    case "directions":
      return event.venue?.directions ?? "";
    case "accessibility":
      return event.venue?.accessibility ?? "";
    case "price":
      return priceWords(event);
    case "placesLeft":
      return event.placesLeft === null ? "" : String(event.placesLeft);
    case "going":
      return String(event.going);
    case "capacity":
      return event.capacity === null ? "" : String(event.capacity);
    case "refundPolicy":
      return event.refundPolicy;
    case "host":
      return host?.name ?? "";
    case "hostLine":
      return host?.line ?? "";
    case "hostPhoto":
      return host?.photo?.src ?? "";
    case "cover":
      return event.cover?.src ?? "";
    case "coverAlt":
      return event.cover?.alt ?? "";
    case "action":
      return eventActionWords(event);
    case "register":
      return "#register";
    case "url":
      return event.href;
    case "googleCalendar":
      return event.calendar.google;
    case "calendarFile":
      return event.calendar.ics;
    case "map":
      return event.venue?.mapUrl ?? "";
    case "replay":
      return event.replay?.href ?? "";
    default:
      return undefined;
  }
}

/**
 * A field's value on the page, or undefined when the page has nothing to
 * fill it from (no event here, or no such field): it then shows as typed.
 */
export function fieldValue(
  use: Pick<FieldUse, "source" | "key">,
  data: PageData | undefined,
): string | undefined {
  const event = use.source === "event" ? data?.event : undefined;
  if (!event) return undefined;
  // Every layer on the page reads the same event's fields, each render.
  let values = valuesOf.get(event);
  if (!values) {
    values = new Map();
    valuesOf.set(event, values);
  }
  if (!values.has(use.key))
    values.set(use.key, eventFieldValue(event, use.key));
  return values.get(use.key);
}

const valuesOf = new WeakMap<PublicEvent, Map<string, string | undefined>>();

/**
 * How the words around a field are read: plain text, inline Markdown (a
 * formatted Text), or whole Markdown (an Article).
 */
export type FieldWordsMode = "plain" | "inline" | "markdown";

/**
 * Words with their fields filled in from the page's data. A formatted field
 * (an event's description) keeps its Markdown only in whole Markdown, and is
 * its plain words elsewhere; other values are escaped in Markdown, so an
 * event called "*Launch*" doesn't turn italic. Fields the page can't fill
 * stay as typed, as unknown plan tokens do.
 */
export function resolveFieldTokens(
  text: string,
  data: PageData | undefined,
  mode: FieldWordsMode = "plain",
): string {
  if (!data?.event || !text.includes("{event.")) return text;
  return text.replace(tokenPattern, (token, source: string, key: string) => {
    const known = dataField(source, key);
    const value = known
      ? fieldValue({ source: source as DataSourceId, key }, data)
      : undefined;
    if (value === undefined || !known) return token;
    if (known.kind === "rich") {
      if (mode === "markdown") return value;
      const words = markdownText(value);
      return mode === "inline" ? escapeInlineMarkdown(words) : words;
    }
    if (mode === "plain") return value;
    return mode === "inline"
      ? escapeInlineMarkdown(value)
      : escapeMarkdownWords(value);
  });
}

/**
 * A value set into whole Markdown as the words they are: no HTML, no
 * strike-through or table, no heading, quote or list where a line starts.
 */
const escapeMarkdownWords = (value: string) =>
  escapeInlineMarkdown(value)
    .replace(/[<>~|#]/g, "\\$&")
    .replace(/^(\s*)([-+])(?=\s)/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)])(?=\s)/gm, "$1\\$2");

/**
 * The fields in some words that the page's item leaves empty: a layer that
 * uses one isn't drawn on the site (a "Doors open {event.doors}" line on an
 * event with no doors time). Empty when the page has nothing to fill from.
 */
export function emptyFieldsIn(
  text: string,
  data: PageData | undefined,
): DataField[] {
  if (!data?.event) return [];
  const empty: DataField[] = [];
  for (const use of fieldTokensIn(text)) {
    if (!use.field) continue;
    if (fieldValue(use, data) === "" && !empty.includes(use.field))
      empty.push(use.field);
  }
  return empty;
}

/**
 * "Hidden on the site: this event has no doors time.", from the empty
 * fields, or what a block says the event lacks ("has no hosts").
 */
export function hiddenNote(lacks: readonly (DataField | string)[]) {
  const said = lacks.map((item) =>
    typeof item === "string"
      ? item
      : (item.empty ?? `has no ${item.label.toLowerCase()}`),
  );
  const unique = [...new Set(said)];
  const list =
    unique.length > 1
      ? `${unique.slice(0, -1).join(", ")} or ${unique.at(-1)}`
      : (unique[0] ?? "");
  return `Hidden on the site: this event ${list}.`;
}
