import { z } from "zod";
import { adminListQuerySchema } from "./admin.js";
import { toolSlugs } from "./tools.js";

// The audience (PRD 35): email signups with double opt-in, enquiries from
// the contact form, and downloads delivered by an emailed link. The site's
// blocks post here; Admin → Audience reads it.

export const audienceLimits = {
  // A human needs at least this long between seeing a form and sending it.
  // Faster posts are bots: they're answered as a success and stored nowhere.
  signupFillMs: 800,
  contactFillMs: 2500,
  // Posts one address may send to the public audience routes per window.
  publicPosts: 20,
  publicWindowMs: 10 * 60_000,
  // A pending address isn't emailed again within this long.
  resendMinutes: 2,
  // Days the admin sparkline covers.
  sparklineDays: 30,
  // Longest message a visitor can send.
  message: 5000,
} as const;

export const subscriberStatuses = [
  "pending",
  "confirmed",
  "unsubscribed",
] as const;
export const subscriberStatusSchema = z.enum(subscriberStatuses);
export type SubscriberStatus = z.infer<typeof subscriberStatusSchema>;
export const subscriberStatusLabels: Record<SubscriberStatus, string> = {
  pending: "Waiting to confirm",
  confirmed: "Confirmed",
  unsubscribed: "Unsubscribed",
};

export const enquiryStatuses = ["new", "handled"] as const;
export const enquiryStatusSchema = z.enum(enquiryStatuses);
export type EnquiryStatus = z.infer<typeof enquiryStatusSchema>;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Enter a valid email address")
  .pipe(z.email("Enter a valid email address"));
const text = (max: number) => z.string().trim().max(max);
// A short tag naming the block or download a signup came from: "footer",
// "home-hero", "download:pricing-guide".
export const audienceSourceSchema = z
  .string()
  .trim()
  .max(60)
  .regex(/^[a-z0-9][a-z0-9:_-]*$/i, "Use letters, numbers, - _ or :")
  .transform((value) => value.toLowerCase());

/**
 * Where a visitor was when they sent a form, read in the browser: the page,
 * the site that sent them and the campaign tags of the landing address.
 */
export const visitContextSchema = z.object({
  page: text(300).optional(),
  referrer: text(300).optional(),
  utm: z
    .object({
      source: text(100).optional(),
      medium: text(100).optional(),
      campaign: text(100).optional(),
      term: text(100).optional(),
      content: text(100).optional(),
    })
    .optional(),
});
export type VisitContext = z.infer<typeof visitContextSchema>;

// Every public form carries a honeypot (`nickname`, hidden from people) and
// how long the form was on screen before it was sent.
const botChecks = {
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
};

export const subscribeInputSchema = visitContextSchema.extend({
  email,
  source: audienceSourceSchema.default("site"),
  // The consent line the visitor saw next to the button, stored as proof.
  consent: text(500).min(1, "Agree to receive email to subscribe"),
  // A newsletter referral code from the landing address (`?friend=`, PRD
  // 100 part B). Nothing the visitor types; ignored while referrals are off.
  referral: text(40).optional(),
  ...botChecks,
});
export type SubscribeInput = z.input<typeof subscribeInputSchema>;

// `sent`: a confirmation email is on its way. `already`: the address is
// confirmed, so nothing changed.
export const subscribeResultSchema = z.object({
  result: z.enum(["sent", "already"]),
});
export type SubscribeResult = z.infer<typeof subscribeResultSchema>;

export const contactInputSchema = z.object({
  name: text(120).min(1, "Enter your name"),
  email,
  company: text(160).optional(),
  website: text(300).optional(),
  topic: text(120).optional(),
  message: text(audienceLimits.message).min(1, "Write a message"),
  page: text(300).optional(),
  ...botChecks,
});
export type ContactInput = z.input<typeof contactInputSchema>;

export const downloadRequestInputSchema = visitContextSchema.extend({
  slug: z.string().trim().min(1).max(80),
  email,
  source: audienceSourceSchema.optional(),
  // Set when the visitor also asked for email (the optional consent box).
  consent: text(500).optional(),
  ...botChecks,
});
export type DownloadRequestInput = z.input<typeof downloadRequestInputSchema>;

// "Email me this" on a free tool (PRD 42): the tool and its inputs as they
// are in the address. Ticking the consent box also signs the address up,
// crediting the newsletter referral code the visit came with, as a signup
// does.
export const toolResultEmailInputSchema = visitContextSchema.extend({
  slug: z.enum(toolSlugs),
  query: z.string().max(600).default(""),
  email,
  consent: text(500).optional(),
  referral: text(40).optional(),
  ...botChecks,
});
export type ToolResultEmailInput = z.input<typeof toolResultEmailInputSchema>;

export const okSchema = z.object({ ok: z.literal(true) });

// The links in emails carry a token; the landing pages post it back.
export const audienceTokenSchema = z.object({
  token: z.string().trim().min(16).max(200),
});

/**
 * Confirming, with `open` when the link was emailed from a paywall's "Free
 * with your email" (PRD 94, part B): a signed token for the browser the
 * address was given in, which then stays open for good.
 */
export const audienceConfirmSchema = audienceTokenSchema.extend({
  open: z.string().trim().min(16).max(200).optional(),
});

export const subscriptionStateSchema = z.object({
  email: z.string(),
  status: subscriberStatusSchema,
  /** On confirm: true only for the call that did the confirming. */
  confirmedNow: z.boolean().optional(),
  /**
   * On confirm with `open`: whether the paywall's browser is open for good
   * now. False for a link too old, or an address that has opened its share
   * of browsers today.
   */
  opened: z.boolean().optional(),
});
export type SubscriptionState = z.infer<typeof subscriptionStateSchema>;

export const openedDownloadSchema = z.object({
  title: z.string(),
  description: z.string(),
  url: z.string(),
  // Opening the link also confirmed a subscription the visitor asked for.
  confirmed: z.boolean(),
});
export type OpenedDownload = z.infer<typeof openedDownloadSchema>;

// Downloads: a file at an address, or a page on this site, by slug.
export const downloadSlugSchema = z
  .string()
  .trim()
  .min(1, "Give the download a slug")
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase words joined by hyphens");
export const downloadUrlSchema = z
  .string()
  .trim()
  .min(1, "Add the file's address or a page on this site")
  .max(1000)
  .refine(
    (value) => /^https?:\/\//.test(value) || /^\/(?![/\\])/.test(value),
    "Use an https:// address or a path on this site, like /guides/setup",
  );
export const downloadInputSchema = z.object({
  slug: downloadSlugSchema,
  title: text(160).min(1, "Give the download a title"),
  description: text(600).default(""),
  url: downloadUrlSchema,
});
export type DownloadInput = z.input<typeof downloadInputSchema>;
export const downloadUpdateSchema = downloadInputSchema.partial();

/**
 * The download the site template's guides page offers. Pages install
 * without it; Admin → Audience offers to add it while it is missing.
 */
export const templateDownload = {
  slug: "launch-checklist",
  title: "The launch checklist",
  description:
    "The checks we run before a product built on WithSeismic Starter goes live: auth, billing, email, analytics, the site and the deploy.",
  url: "/downloads/launch-checklist.html",
} as const satisfies DownloadInput;

export const downloadSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  url: z.string(),
  createdAt: z.string(),
  requests: z.number().int(),
  opened: z.number().int(),
});
export type Download = z.infer<typeof downloadSchema>;
export const downloadListSchema = z.object({
  downloads: z.array(downloadSchema),
});

export const downloadRequestSchema = z.object({
  id: z.string(),
  email: z.string(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  firstOpenedAt: z.string().nullable(),
});
export const downloadDetailSchema = downloadSchema.extend({
  recent: z.array(downloadRequestSchema),
});
export type DownloadDetail = z.infer<typeof downloadDetailSchema>;

/**
 * One thing a visitor told the site about themselves (PRD 95, part B): a
 * question's answer saved on their audience record under its key.
 */
export const audiencePropertySchema = z.object({
  // As people read it: "Founder or owner", "Other: a podcast".
  label: z.string(),
  // As answered: an option's value, a number, words or several options.
  value: z.union([z.string(), z.number(), z.array(z.string())]),
  // Whether the visitor typed it (a text answer, or Other's box).
  typed: z.boolean(),
  formId: z.string(),
  at: z.string(),
});
export type AudienceProperty = z.infer<typeof audiencePropertySchema>;
export const audiencePropertiesSchema = z.record(
  z.string(),
  audiencePropertySchema,
);
export type AudienceProperties = z.infer<typeof audiencePropertiesSchema>;

export const subscriberSchema = z.object({
  id: z.string(),
  email: z.string(),
  status: subscriberStatusSchema,
  source: z.string(),
  consentText: z.string().nullable(),
  consentAt: z.string().nullable(),
  firstPage: z.string().nullable(),
  referrer: z.string().nullable(),
  utmSource: z.string().nullable(),
  utmMedium: z.string().nullable(),
  utmCampaign: z.string().nullable(),
  utmTerm: z.string().nullable(),
  utmContent: z.string().nullable(),
  createdAt: z.string(),
  confirmedAt: z.string().nullable(),
  unsubscribedAt: z.string().nullable(),
  downloads: z.number().int(),
  // What they told the site (PRD 95, part B), from answers sent with this
  // address or signed in to an account with it.
  properties: audiencePropertiesSchema.optional(),
});
export type Subscriber = z.infer<typeof subscriberSchema>;

export const subscriberListQuerySchema = adminListQuerySchema.extend({
  status: subscriberStatusSchema.optional(),
  source: z.string().trim().max(60).optional(),
});
export type SubscriberListQuery = z.infer<typeof subscriberListQuerySchema>;
export const subscriberListSchema = z.object({
  subscribers: z.array(subscriberSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type SubscriberList = z.infer<typeof subscriberListSchema>;

export const enquirySchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  company: z.string().nullable(),
  website: z.string().nullable(),
  topic: z.string().nullable(),
  message: z.string(),
  page: z.string().nullable(),
  status: enquiryStatusSchema,
  createdAt: z.string(),
  handledAt: z.string().nullable(),
});
export type Enquiry = z.infer<typeof enquirySchema>;
export const enquiryListQuerySchema = adminListQuerySchema.extend({
  status: enquiryStatusSchema.optional(),
});
export type EnquiryListQuery = z.infer<typeof enquiryListQuerySchema>;
export const enquiryListSchema = z.object({
  enquiries: z.array(enquirySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type EnquiryList = z.infer<typeof enquiryListSchema>;
export const enquiryUpdateSchema = z.object({ status: enquiryStatusSchema });

export const audienceOverviewSchema = z.object({
  totals: z.object({
    confirmed: z.number().int(),
    pending: z.number().int(),
    unsubscribed: z.number().int(),
    newEnquiries: z.number().int(),
    enquiries: z.number().int(),
    downloadRequests: z.number().int(),
    downloadsOpened: z.number().int(),
  }),
  // One entry per UTC day, oldest first, over `audienceLimits.sparklineDays`.
  daily: z.array(
    z.object({
      day: z.string(),
      confirmed: z.number().int(),
      enquiries: z.number().int(),
      downloads: z.number().int(),
    }),
  ),
  // Every source a subscriber came from, for the filter.
  sources: z.array(z.string()),
  // Which emails can be sent, so the screen can warn.
  email: z.object({
    confirmation: z.boolean(),
    download: z.boolean(),
    enquiry: z.boolean(),
    // The link that opens a paywall's browser for a confirmed address.
    paywallLink: z.boolean(),
    // The server settings email still needs, for the provider chosen.
    settings: z.array(z.string()),
  }),
});
export type AudienceOverview = z.infer<typeof audienceOverviewSchema>;

/** Rows as a CSV file: quoted where needed, with formula injection defused. */
export function toCsv(rows: (string | number | null | undefined)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          let value = cell === null || cell === undefined ? "" : String(cell);
          // A cell starting like a formula is shown as text by spreadsheets.
          if (/^[=+\-@\t\r]/.test(value)) value = `'${value}`;
          return /[",\n\r]/.test(value)
            ? `"${value.replaceAll('"', '""')}"`
            : value;
        })
        .join(","),
    )
    .join("\r\n");
}
