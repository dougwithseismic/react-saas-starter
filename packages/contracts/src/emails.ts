/*
 * The emails the product sends (PRD 116). Each kind has a template in code
 * (packages/emails); the account stream sends them from `mail.`, the
 * newsletter from `news.`. Shared here so the server and the admin agree on
 * the list.
 */
import { z } from "zod";
import type { DataSourceId } from "./data-fields.js";
import type { EmailDesign } from "./email-design.js";
import { eventEmailVariables } from "./event-email-fields.js";

export const emailKinds = [
  "resetPassword",
  "verifyEmail",
  "invitation",
  "magicLink",
  "affiliate",
  "notice",
  "confirmSubscription",
  "download",
  "enquiry",
  "toolResult",
  "paywallLink",
  "formNotification",
  "formReply",
  "order",
  "course",
  "gift",
  "review",
  "event",
  "ticket",
  "eventFollowUp",
  "booking",
  "bookingReminder",
] as const;

export type EmailKind = (typeof emailKinds)[number];

/** The two kinds of mail, each from its own subdomain and tagged with it. */
export const emailStreams = ["account", "newsletter"] as const;
export type EmailStream = (typeof emailStreams)[number];

/** What a template is given. Kinds use the fields they need. */
export type EmailData = {
  url: string;
  name: string;
  organizationName?: string;
  subject?: string;
  /** Plain text; blank lines start paragraphs. */
  body?: string;
  /** HTML made by the server (an order's table, a form's reply), shown in place of `body`. */
  html?: string;
  /**
   * Words in parts the email draws in its brand (a weekly report, a site
   * audit), shown in place of `html` and `body`.
   */
  blocks?: EmailBlock[];
  unsubscribeUrl?: string;
  title?: string;
  replyTo?: string;
  /**
   * Why a ticket email came, for its footer (PRD 147): tickets were bought
   * for them (the default), they asked the host for some, or they joined
   * the event's waitlist.
   */
  ticketReason?: TicketEmailReason;
  /**
   * The values of the fields of what it's about, by name: an event's
   * email's `event.title`, `event.when`… (PRD 155, part E).
   */
  fields?: Record<string, string>;
};

export const ticketEmailReasons = ["bought", "request", "waitlist"] as const;
export type TicketEmailReason = (typeof ticketEmailReasons)[number];

/** The product an email comes from, and the design it's drawn in (PRD 145). */
export type EmailBrand = { name: string; origin: string; design?: EmailDesign };

/**
 * A part of an email's words that the frame draws in the brand: a heading,
 * a paragraph (`quiet` for a note), a list, a table whose first column is
 * a name and the rest figures, or a link.
 */
export type EmailBlock =
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string; quiet?: boolean }
  | { type: "list"; items: { text: string; quiet?: boolean }[] }
  | {
      type: "table";
      rows: string[][];
      /** The column drawn in bold, if any. */
      strong?: number;
    }
  | { type: "link"; href: string; label: string }
  /** A picture at an absolute address (a ticket's QR code), drawn centred. */
  | { type: "image"; src: string; alt: string; width?: number }
  /**
   * A row of links side by side, each a choice (an event's "How was it?",
   * 1 to 5), drawn as small buttons.
   */
  | { type: "choices"; options: { label: string; href: string }[] };

/** An `EmailBlock` as data, for a sample message the editor's canvas draws. */
export const emailBlockSchema: z.ZodType<EmailBlock> = z.discriminatedUnion(
  "type",
  [
    z.object({ type: z.literal("heading"), text: z.string() }),
    z.object({
      type: z.literal("paragraph"),
      text: z.string(),
      quiet: z.boolean().optional(),
    }),
    z.object({
      type: z.literal("list"),
      items: z.array(
        z.object({ text: z.string(), quiet: z.boolean().optional() }),
      ),
    }),
    z.object({
      type: z.literal("table"),
      rows: z.array(z.array(z.string())),
      strong: z.number().int().optional(),
    }),
    z.object({ type: z.literal("link"), href: z.string(), label: z.string() }),
    z.object({
      type: z.literal("image"),
      src: z.string(),
      alt: z.string(),
      width: z.number().int().positive().optional(),
    }),
    z.object({
      type: z.literal("choices"),
      options: z.array(z.object({ label: z.string(), href: z.string() })),
    }),
  ],
);

/* Templates edited in the admin (PRD 116, part B) ------------------------ */

/**
 * What an edited template can show, written `{{name}}` in its subject,
 * preview line, text and links. `body` is the message a kind carries (an
 * order's table, a notice's text); on a line of its own it keeps its
 * paragraphs.
 */
export const emailVariables = {
  name: "Their name",
  url: "The link",
  organizationName: "Organisation",
  title: "What they asked for",
  subject: "Subject",
  body: "Message",
  replyTo: "Reply-to address",
  siteName: "Site name",
} as const;

export type EmailVariable = keyof typeof emailVariables;

type KindVariables = {
  /** Every variable the kind is given. */
  allowed: readonly EmailVariable[];
  /** The ones it's useless without: saving refuses a template missing one. */
  required: readonly EmailVariable[];
  /**
   * Our data it's about, whose fields it can hold too: an event's email
   * fills `{{event.title}}` from its event (PRD 155, part E).
   */
  sources?: readonly DataSourceId[];
};

const linkKind = (...more: EmailVariable[]): KindVariables => ({
  allowed: ["name", "url", "siteName", ...more],
  required: ["url"],
});
const messageKind = (...more: EmailVariable[]): KindVariables => ({
  allowed: ["subject", "body", "url", "siteName", ...more],
  required: ["body"],
});

export const emailTemplateVariables: Record<EmailKind, KindVariables> = {
  resetPassword: linkKind(),
  verifyEmail: linkKind(),
  invitation: linkKind("organizationName"),
  magicLink: linkKind(),
  affiliate: messageKind("name"),
  notice: messageKind(),
  confirmSubscription: linkKind(),
  download: linkKind("title"),
  enquiry: messageKind("name", "replyTo"),
  toolResult: linkKind("title"),
  paywallLink: linkKind("title"),
  formNotification: messageKind("replyTo"),
  formReply: messageKind(),
  order: messageKind(),
  course: messageKind("name"),
  // A gift membership (PRD 121): its message and the link that redeems it.
  gift: {
    allowed: ["subject", "body", "url", "name", "siteName"],
    required: ["url"],
  },
  // Verified reviews (PRD 129): the ask, and a moderator's reason.
  review: messageKind("name"),
  // Events (PRD 147): a registration's confirmation, reminders and changes.
  // Each of an event's emails holds its fields too (PRD 155, part E).
  event: { ...messageKind("name"), sources: ["event"] },
  // Tickets (PRD 147, part B): an attendee's tickets, with their QR codes;
  // `title` is the button's words ("Open your ticket", "See the event").
  ticket: { ...messageKind("name", "title"), sources: ["event"] },
  // After an event (PRD 147, part C2): the thank-you, or a sorry we missed
  // you; `title` is the button's words ("Watch the replay").
  eventFollowUp: { ...messageKind("name", "title"), sources: ["event"] },
  // Bookings (PRD 153): a session booked, moved or cancelled, with its
  // meeting link and calendar file; `title` is the button's words.
  booking: messageKind("name", "title"),
  // A reminder before a booked session (PRD 153, part B), at the times its
  // type sets; `title` is the button's words.
  bookingReminder: messageKind("name", "title"),
};

/** Each kind as the admin lists it. */
export const emailKindLabels: Record<
  EmailKind,
  { label: string; description: string }
> = {
  resetPassword: {
    label: "Reset password",
    description: "The link to choose a new password.",
  },
  verifyEmail: {
    label: "Verify email",
    description: "The link that confirms a new account's address.",
  },
  invitation: {
    label: "Invitation",
    description: "An invitation to join an organisation.",
  },
  magicLink: {
    label: "Sign-in link",
    description: "The one-time link that signs someone in.",
  },
  affiliate: {
    label: "Affiliate notice",
    description: "Approvals, commissions and payouts for affiliates.",
  },
  notice: {
    label: "Notice",
    description: "Alerts, digests and reports to admins and members.",
  },
  confirmSubscription: {
    label: "Confirm subscription",
    description: "The double opt-in link for a new subscriber.",
  },
  download: {
    label: "Download",
    description: "The link to a download someone asked for.",
  },
  enquiry: {
    label: "Enquiry",
    description: "A contact form's message, to the team.",
  },
  toolResult: {
    label: "Tool result",
    description: "The link back to a free tool's result.",
  },
  paywallLink: {
    label: "Paywall link",
    description: "The link that unlocks a metered article.",
  },
  formNotification: {
    label: "Form notification",
    description: "A form's answers, to the team.",
  },
  formReply: {
    label: "Form reply",
    description: "The reply a form sends to whoever filled it in.",
  },
  order: {
    label: "Order",
    description:
      "Receipts, downloads, refunds and back in stock emails from the store.",
  },
  course: {
    label: "Course",
    description: "Welcomes, new lessons and completions for students.",
  },
  gift: {
    label: "Gift",
    description: "A gift membership, to the person it was given to.",
  },
  review: {
    label: "Review",
    description:
      "The ask for a review after an order or a finished course, and the note when a moderator hides one.",
  },
  event: {
    label: "Event",
    description:
      "A registration's confirmation, its reminders, a waitlist place, a cancellation or a new time.",
  },
  ticket: {
    label: "Ticket",
    description:
      "An attendee's tickets for an event, each with its QR code and its page, and a refund when the event sold out first.",
  },
  eventFollowUp: {
    label: "After an event",
    description:
      "The thank-you after an event, with the replay, how it went and what's next; a ticket holder who wasn't let in gets a sorry we missed you.",
  },
  booking: {
    label: "Booking",
    description:
      "A booked session's confirmation with its meeting link and calendar file, a new time, a cancellation, and the host's note of each.",
  },
  bookingReminder: {
    label: "Booking reminder",
    description:
      "A reminder before a booked session, at the times its type sets (a day and an hour before, say), with when it is, the meeting link and the booking's page to move or cancel it.",
  },
};

/** A value's name: `siteName`, or a dotted field's, `event.start_time`. */
const variableName = String.raw`[a-zA-Z]+(?:\.[\w-]+)?`;

/**
 * A `{{name}}` in a template, with the name captured. The save check, the
 * renderer and the editor's chips all read variables with this one pattern.
 * Use it with `matchAll` or `replace`, which don't keep its `lastIndex`.
 */
export const emailVariablePattern = new RegExp(
  String.raw`\{\{\s*(${variableName})\s*\}\}`,
  "g",
);

/**
 * Whether account mail reads a name as a value, so one it isn't given
 * arrives blank; any other `{{…}}` (`{{first_name}}`) arrives as braces.
 */
export const emailReadsVariable = (name: string) =>
  new RegExp(`^${variableName}$`).test(name);

/**
 * Every name a kind's `{{…}}` can hold: its variables, then the fields of
 * what it's about (`event.title`).
 */
export function emailKindNames(kind: EmailKind): readonly string[] {
  const { allowed, sources } = emailTemplateVariables[kind];
  return sources?.includes("event")
    ? [...allowed, ...eventEmailVariables]
    : allowed;
}

/** The `{{name}}` variables in a piece of text, in order. */
export function emailVariablesIn(text: string): string[] {
  return [...text.matchAll(emailVariablePattern)].map(
    (match) => match[1] ?? "",
  );
}

/** Every `{{name}}` in a value's text and string attributes. */
function variablesInDoc(value: unknown, into: string[]) {
  if (typeof value === "string") into.push(...emailVariablesIn(value));
  else if (Array.isArray(value))
    for (const item of value) variablesInDoc(item, into);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) variablesInDoc(item, into);
  return into;
}

/** A template's TipTap document, as the editor saves it. */
export const emailTemplateDocSchema = z
  .object({ type: z.literal("doc"), content: z.array(z.unknown()).max(500) })
  .catchall(z.unknown())
  .refine((doc) => JSON.stringify(doc).length <= 200_000, {
    message: "That template is too long to save",
  });
export type EmailTemplateDoc = z.infer<typeof emailTemplateDocSchema>;

export const emailTemplateDraftSchema = z.object({
  subject: z.string().trim().min(1, "Add a subject").max(300),
  preview: z.string().trim().max(300),
  content: emailTemplateDocSchema,
});
export type EmailTemplateDraft = z.infer<typeof emailTemplateDraftSchema>;

/**
 * Why a draft can't be saved for its kind, or null: a required variable
 * that's missing, or one the kind isn't given.
 */
export function emailTemplateProblem(
  kind: EmailKind,
  draft: EmailTemplateDraft,
): string | null {
  const { allowed, required, sources } = emailTemplateVariables[kind];
  const used = variablesInDoc(
    [draft.subject, draft.preview, draft.content],
    [],
  );
  const names = emailKindNames(kind);
  const unknown = used.find((name) => !names.includes(name));
  if (unknown)
    return `{{${unknown}}} isn't one of this email's variables. It can use ${allowed.map((name) => `{{${name}}}`).join(", ")}${sources?.includes("event") ? ", and its event's fields, like {{event.title}}" : ""}.`;
  const missing = required.filter((name) => !used.includes(name));
  if (missing.length)
    return `Add ${missing.map((name) => `{{${name}}}`).join(" and ")}: this email is no use without ${missing.length > 1 ? "them" : "it"}.`;
  return null;
}

export const emailKindSchema = z.enum(emailKinds);

export const emailTemplateSummarySchema = z.object({
  kind: emailKindSchema,
  label: z.string(),
  description: z.string(),
  /** Whether an admin's edit is what sends. */
  edited: z.boolean(),
  version: z.number().int().nullable(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export type EmailTemplateSummary = z.infer<typeof emailTemplateSummarySchema>;

export const emailTemplateListSchema = z.object({
  templates: z.array(emailTemplateSummarySchema),
});

export const emailTemplateVersionSchema = z.object({
  version: z.number().int(),
  /** A Reset: the kind went back to its template in code. */
  reset: z.boolean(),
  subject: z.string().nullable(),
  preview: z.string().nullable(),
  createdAt: z.string(),
  author: z.string().nullable(),
});
export type EmailTemplateVersion = z.infer<typeof emailTemplateVersionSchema>;

/** One version's words, fetched when it's loaded into the editor. */
export const emailTemplateVersionWordsSchema = z.object({
  version: z.number().int(),
  /** Null for a Reset: the template in code. */
  edit: emailTemplateDraftSchema.nullable(),
});

/** An email as it would arrive, with sample values. */
export const emailRenderedSchema = z.object({
  subject: z.string(),
  html: z.string(),
  /** The HTML's size, for Gmail's clip. */
  bytes: z.number().int(),
});
export type EmailRendered = z.infer<typeof emailRenderedSchema>;

export const emailTemplateDetailSchema = emailTemplateSummarySchema.extend({
  variables: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      required: z.boolean(),
    }),
  ),
  /** The template in code: what the editor starts from, and what Reset returns to. */
  default: z.object({
    subject: z.string(),
    preview: z.string(),
    /** Its words as editor HTML, with `{{name}}` where values go. */
    html: z.string(),
  }),
  /** What sends now, with sample values. */
  sample: emailRenderedSchema,
  /** The latest edit, when one is what sends. */
  current: emailTemplateDraftSchema.nullable(),
  versions: z.array(emailTemplateVersionSchema),
});
export type EmailTemplateDetail = z.infer<typeof emailTemplateDetailSchema>;

export const emailTemplateTestSchema = z.object({
  /** Test this draft; without one, what sends now. */
  draft: emailTemplateDraftSchema.optional(),
});
export const emailTemplateTestResultSchema = z.object({ to: z.string() });

/* Every email the product sends (PRD 145, part A) ------------------------ */

/** Admin → Emails' groups, in the order it lists them. */
export const emailCatalogStreams = [
  "account",
  "newsletter",
  "automations",
  "reports",
] as const;
export type EmailCatalogStream = (typeof emailCatalogStreams)[number];
export const emailCatalogStreamLabels: Record<
  EmailCatalogStream,
  { label: string; description: string }
> = {
  account: {
    label: "Account",
    description:
      "From your mail. address, to one person about something they did. Never marketing.",
  },
  newsletter: {
    label: "Newsletter",
    description:
      "From your news. address, to confirmed subscribers, with one-click unsubscribe.",
  },
  automations: {
    label: "Automations",
    description:
      "The emails in Admin → Automations' journeys, from your news. address.",
  },
  reports: {
    label: "Reports",
    description: "What Admin → Automations' recipes send to your admins.",
  },
};

/** Who gets each account email, and what sends it. */
export const emailKindSenders: Record<
  EmailKind,
  { to: string; sentBy: string }
> = {
  resetPassword: {
    to: "The member who asked",
    sentBy: "Forgot password, on the sign-in page",
  },
  verifyEmail: {
    to: "A new member, or one changing their address",
    sentBy: "Sign-up, a resend from Account, or an email change",
  },
  invitation: {
    to: "The person invited",
    sentBy: "An organisation's Members page",
  },
  magicLink: {
    to: "The member signing in",
    sentBy: "Email me a link, on the sign-in page",
  },
  affiliate: {
    to: "An affiliate",
    sentBy: "Affiliate approvals, commissions and payouts",
  },
  notice: {
    to: "Admins, or a member",
    sentBy: "Experiments, mentions, data exports and other notices",
  },
  confirmSubscription: {
    to: "A new subscriber",
    sentBy: "A sign-up form's double opt-in",
  },
  download: {
    to: "Whoever asked for it",
    sentBy: "A gated download",
  },
  enquiry: {
    to: "Your contact address, or every admin",
    sentBy: "The contact form",
  },
  toolResult: {
    to: "Whoever used the tool",
    sentBy: "A free tool's Email me this",
  },
  paywallLink: {
    to: "A reader on another browser",
    sentBy: "A paywall's emailed link",
  },
  formNotification: {
    to: "Your team",
    sentBy: "A form's Email the team",
  },
  formReply: {
    to: "Whoever filled in the form",
    sentBy: "A form's Reply to the sender",
  },
  order: {
    to: "The buyer",
    sentBy: "The store's orders, shipping and refunds",
  },
  course: {
    to: "A student",
    sentBy: "Course welcomes, new lessons, completions and imports",
  },
  gift: {
    to: "A gift's recipient",
    sentBy: "A gift membership, on the giver's chosen day",
  },
  review: {
    to: "A buyer or a student",
    sentBy: "The ask for a review, and a moderator's note",
  },
  event: {
    to: "Whoever registered",
    sentBy: "Registering for an event, its reminders and changes",
  },
  ticket: {
    to: "Each attendee",
    sentBy: "Buying tickets for an event, and its reminders",
  },
  eventFollowUp: {
    to: "Each attendee",
    sentBy: "Two hours after an event ends",
  },
  booking: {
    to: "Whoever booked, and the host",
    sentBy: "Booking a session, moving it or cancelling it",
  },
  bookingReminder: {
    to: "Whoever booked, and the host when the type says",
    sentBy: "Before a booked session, at the times its type sets",
  },
};

/** The emails outside account mail, each with the admin page that owns it. */
export const emailCatalogOthers = {
  "newsletter.post": {
    stream: "newsletter",
    label: "Newsletter post",
    description:
      "A post sent to your subscribers, whole or up to its paywall break.",
    to: "Confirmed subscribers",
    sentBy: "Send or schedule, in a post in Admin → Newsletter",
    open: { to: "/admin/newsletter", label: "Open the newsletter" },
  },
  "newsletter.welcome": {
    stream: "newsletter",
    label: "Welcome email",
    description:
      "The emails a new subscriber gets, in order, after confirming.",
    to: "New subscribers",
    sentBy: "Welcome emails, in Admin → Newsletter → Grow",
    open: { to: "/admin/newsletter/grow", label: "Open welcome emails" },
  },
  "automations.email": {
    stream: "automations",
    label: "Automation email",
    description:
      "An email step in a journey, with a one-click unsubscribe and an open pixel.",
    to: "The people a journey reaches",
    sentBy: "An email step in Admin → Automations for people",
    open: { to: "/admin/automations/people", label: "Open journeys" },
  },
  "reports.weekly-report": {
    stream: "reports",
    label: "Weekly report",
    description:
      "Visitors, top pages, sign-ups and revenue for the last 7 days.",
    to: "The admins the recipe picks",
    sentBy: "The weekly report recipe, on Mondays",
    open: {
      to: "/admin/automations?recipe=weekly-report",
      label: "Open the recipe",
    },
  },
  "reports.site-audit": {
    stream: "reports",
    label: "Site audit",
    description:
      "Broken links, missing alt text and descriptions, slow pages and pages to refresh.",
    to: "The admins the recipe picks",
    sentBy: "The site audit recipe, on its schedule",
    open: {
      to: "/admin/automations?recipe=site-audit",
      label: "Open the recipe",
    },
  },
  "reports.publish-notification": {
    stream: "reports",
    label: "Publish notification",
    description: "Who published which page, with a link.",
    to: "The admins the recipe picks",
    sentBy: "The publish notification recipe, on each publish",
    open: {
      to: "/admin/automations?recipe=publish-notification",
      label: "Open the recipe",
    },
  },
} as const satisfies Record<
  string,
  {
    stream: EmailCatalogStream;
    label: string;
    description: string;
    to: string;
    sentBy: string;
    open: { to: string; label: string };
  }
>;
export type EmailCatalogOther = keyof typeof emailCatalogOthers;

/** An account email's id in the list: `account.<kind>`. */
export const accountEmailId = (kind: EmailKind) => `account.${kind}` as const;
export type EmailCatalogId =
  | ReturnType<typeof accountEmailId>
  | EmailCatalogOther;

/** Every email's id, in the order the admin lists them. */
export const emailCatalogIds = [
  ...emailKinds.map(accountEmailId),
  ...(Object.keys(emailCatalogOthers) as EmailCatalogOther[]),
] as [EmailCatalogId, ...EmailCatalogId[]];
export const emailCatalogIdSchema = z.enum(emailCatalogIds);

export const emailCatalogEntrySchema = z.object({
  id: emailCatalogIdSchema,
  stream: z.enum(emailCatalogStreams),
  label: z.string(),
  description: z.string(),
  to: z.string(),
  sentBy: z.string(),
  /** Whether it sends now. */
  on: z.boolean(),
  /** "On", or why it isn't. */
  status: z.string(),
  /** An account email an admin reworded. */
  edited: z.boolean(),
  /** Its editor, or the page that owns it. */
  open: z.object({ to: z.string(), label: z.string() }),
});
export type EmailCatalogEntry = z.infer<typeof emailCatalogEntrySchema>;

export const emailCatalogSchema = z.object({
  emails: z.array(emailCatalogEntrySchema),
});
export type EmailCatalog = z.infer<typeof emailCatalogSchema>;
