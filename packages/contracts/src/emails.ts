/*
 * The emails the product sends (PRD 116). Each kind has a template in code
 * (packages/emails); the account stream sends them from `mail.`, the
 * newsletter from `news.`. Shared here so the server and the admin agree on
 * the list.
 */
import { z } from "zod";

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
  /** HTML made by the server (an order's table, a weekly report), shown in place of `body`. */
  html?: string;
  unsubscribeUrl?: string;
  title?: string;
  replyTo?: string;
};

/** The product an email comes from. */
export type EmailBrand = { name: string; origin: string };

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
};

/**
 * A `{{name}}` in a template, with the name captured. The save check, the
 * renderer and the editor's chips all read variables with this one pattern.
 * Use it with `matchAll` or `replace`, which don't keep its `lastIndex`.
 */
export const emailVariablePattern = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;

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
  const { allowed, required } = emailTemplateVariables[kind];
  const used = variablesInDoc(
    [draft.subject, draft.preview, draft.content],
    [],
  );
  const unknown = used.find((name) => !allowed.includes(name as EmailVariable));
  if (unknown)
    return `{{${unknown}}} isn't one of this email's variables. It can use ${allowed.map((name) => `{{${name}}}`).join(", ")}.`;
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
