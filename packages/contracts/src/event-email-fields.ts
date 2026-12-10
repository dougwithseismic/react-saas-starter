/*
 * An event's fields in its emails (PRD 155, part E). The emails an event
 * sends (a registration's confirmation, its reminders and changes, its
 * tickets, the after-event email) and its messages to attendees can hold
 * `{{event.title}}`, `{{event.when}}` and the rest of part A's fields
 * (data-fields.ts, the one list), filled in from the event each email is
 * about with the page's formatting: dates in the event's time zone. A kind
 * has one design, filled per event.
 *
 * Pictures aren't among them: an email's picture is one chosen for it. A
 * field the event leaves empty, or a name that isn't a field, arrives
 * blank, as any value an email isn't given does; never as braces.
 */
import { z } from "zod";
import { markdownText } from "./answers.js";
import {
  closestField,
  type DataField,
  eventFields,
  eventFieldValue,
} from "./data-fields.js";
import {
  type EmailTree,
  type EmailTreeSlots,
  fillEmailTree,
} from "./email-builder.js";
import type { PublicEvent } from "./events.js";
import { escapeInlineMarkdown } from "./inline-markdown.js";

/** An event's fields an email can hold: its words and its links. */
export const eventEmailFields: readonly DataField[] = eventFields.filter(
  (item) => item.kind !== "image",
);

/** A field's name in an email's braces: `event.title`. */
export const eventEmailName = (key: string) => `event.${key}`;

/** Every event field's name, in the pickers' order. */
export const eventEmailVariables = eventEmailFields.map((item) =>
  eventEmailName(item.key),
);

/** The ones that are addresses: a button's link can be one, whole. */
export const eventEmailLinks = eventEmailFields
  .filter((item) => item.kind === "link")
  .map((item) => eventEmailName(item.key));

/**
 * The longest a value can be. A description holds 20,000 characters, and
 * the Google Calendar link carries the title, a 1,500-character excerpt
 * and the address percent-encoded: each character outside Latin letters
 * becomes 6 to 12, so a Cyrillic event's link runs past 10,000 and a
 * Japanese one's to nearly 18,000.
 */
export const eventEmailValueMax = 100_000;

/** A field's name in braces: `event.` and its key (`start_time` too). */
const fieldName = String.raw`event\.[\w-]+`;

/**
 * The previewed event's values, sent with a canvas's preview or test so it
 * arrives as the canvas draws it: only those its words use.
 */
export const eventEmailValuesSchema = z
  .record(
    z
      .string()
      .max(60)
      .regex(new RegExp(`^${fieldName}$`)),
    z.string().max(eventEmailValueMax),
  )
  .refine((values) => Object.keys(values).length <= 100, {
    message: "Too many fields",
  });

/** Whether some words, a design or an edit hold an event's field. */
export const usesEventFields = (value: unknown) =>
  /\{\{\s*event\./.test(
    typeof value === "string" ? value : JSON.stringify(value ?? ""),
  );

/** An address a reader can follow: the site's own made absolute. */
function absolute(site: string, href: string) {
  if (/^(https?:\/\/|mailto:)/i.test(href)) return href;
  return /^\/(?![/\\])/.test(href) ? `${site}${href}` : "";
}

/**
 * An event's value for each field, by name (`event.when`): words as plain
 * text (a description's Markdown as its words), links absolute on the site
 * at `origin`, and "" for what the event hasn't got.
 */
export function eventEmailValues(
  event: PublicEvent,
  origin: string,
): Record<string, string> {
  const site = origin.replace(/\/+$/, "");
  const page = absolute(site, event.href);
  return Object.fromEntries(
    eventEmailFields.map((item) => {
      const value = eventFieldValue(event, item.key) ?? "";
      return [
        eventEmailName(item.key),
        item.key === "register"
          ? page && `${page}#register`
          : item.kind === "link"
            ? absolute(site, value)
            : item.kind === "rich"
              ? markdownText(value)
              : value,
      ];
    }),
  );
}

/**
 * The fields as a read-only demo account sees a real event: its words
 * hidden (`note`, as the events admin hides a title) and no links.
 */
export function hiddenEventEmailValues(note: string): Record<string, string> {
  return Object.fromEntries(
    eventEmailFields.map((item) => [
      eventEmailName(item.key),
      item.kind === "link" ? "" : note,
    ]),
  );
}

const fieldPattern = new RegExp(String.raw`\{\{\s*(${fieldName})\s*\}\}`, "g");

/**
 * Words with the event's fields filled in, escaped for inline Markdown
 * when they're a text's; a field the event hasn't got is blank. Other
 * `{{name}}` values (a first name) are left for their own filling.
 */
export function fillEventFields(
  text: string,
  values: Record<string, string>,
  markdown = false,
) {
  if (!text.includes("{{")) return text;
  return text.replace(fieldPattern, (_, name: string) => {
    const value = values[name] ?? "";
    return markdown ? escapeInlineMarkdown(value) : value;
  });
}

/**
 * Of an event's values, those an email's subject, preview text or design
 * names: what its canvas sends with a preview or a test, so a long
 * description or calendar link travels only when the email holds it.
 */
export function eventEmailValuesUsed(
  values: Record<string, string>,
  email: { subject?: string; preheader?: string; design?: EmailTree | null },
): Record<string, string> {
  const named = new Set<string>();
  const read = (text: string) => {
    for (const match of text.matchAll(fieldPattern)) named.add(match[1] ?? "");
    return text;
  };
  read(email.subject ?? "");
  read(email.preheader ?? "");
  if (email.design) fillEmailTree(email.design, read);
  return Object.fromEntries(
    Object.entries(values).filter(([name]) => named.has(name)),
  );
}

/** A design with the event's fields filled in, its links' too. */
export function fillEventFieldsInTree(
  tree: EmailTree,
  values: Record<string, string>,
): EmailTree {
  return fillEmailTree(tree, (value, kind) =>
    fillEventFields(value, values, kind === "markdown"),
  );
}

/**
 * The field `{{event.titel}}` most likely meant: `event.title`. A name of
 * words (`start_time`, `places-left`, `day2`) is tried whole, as one
 * camelCase key, then word by word: `event.starts`, `event.placesLeft`.
 */
export function nearEventEmailField(name: string): string | undefined {
  if (!name.startsWith("event.")) return undefined;
  const key = name.slice("event.".length);
  const words = key.split(/[^a-zA-Z]+/).filter(Boolean);
  const camel = words
    .map((word, index) =>
      index ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : word,
    )
    .join("");
  for (const each of [key, camel, ...words]) {
    const near = closestField("event", each);
    if (near && near.kind !== "image") return eventEmailName(near.key);
  }
  return undefined;
}

/**
 * What an email about an event is given, for its checks: its own values
 * (`first_name`, `url`…) and the event's fields, its links as links.
 */
export function withEventFields(slots: EmailTreeSlots): EmailTreeSlots {
  return {
    ...slots,
    variables: [...slots.variables, ...eventEmailVariables],
    links: [...(slots.links ?? []), ...eventEmailLinks],
    near: nearEventEmailField,
  };
}

/**
 * A message to an event's attendees: their first name and the event's
 * fields, in its subject and preview text too. Another `{{name}}` is left
 * as braces.
 */
export const eventMessageSlots: EmailTreeSlots = withEventFields({
  variables: ["first_name"],
  required: [],
  envelope: true,
});
