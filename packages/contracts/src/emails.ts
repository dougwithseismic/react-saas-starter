/*
 * The emails the product sends (PRD 116). Each kind has a template in code
 * (packages/emails); the account stream sends them from `mail.`, the
 * newsletter from `news.`. Shared here so the server and the admin agree on
 * the list.
 */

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
