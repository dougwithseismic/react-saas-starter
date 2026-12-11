import { z } from "zod";
import { answerSlugSchema, topicRefSchema } from "./answers.js";
import { subscriberStatusSchema } from "./audience.js";
import {
  type EmailTree,
  emailTreeHasPaywallBreak,
  emailTreeProblems,
  emailTreeSchema,
} from "./email-builder.js";
import { postCoverSchema, publicPostSchema } from "./newsletter-site.js";
import { type AccessRule, accessRuleSchema } from "./paywalls.js";
import { episodeSchema, isPaidEpisode } from "./podcast.js";
import { pollInputSchema, pollSchema, pollTallySchema } from "./polls.js";

/*
 * The newsletter (PRD 100). A post is written in the rich text editor and
 * stored as Markdown, in two parts: what everyone reads, and an optional
 * part below the paywall break that only readers who pass its lock get, on
 * the web and in their inbox. Published posts live at /newsletter/<slug>,
 * listed at /newsletter, and go out by email to the audience's confirmed
 * subscribers through a broadcast provider (Resend or Amazon SES). The list,
 * suppressions and send log stay in Postgres; the provider only delivers.
 */

export const newsletterLimits = {
  title: 160,
  subtitle: 300,
  subject: 150,
  preheader: 200,
  /** Markdown, each part. */
  body: 100_000,
  authors: 4,
  topics: 6,
  seoTitle: 70,
  seoDescription: 200,
  search: 100,
  testEmails: 10,
  postalAddress: 300,
  fromName: 80,
  replyTo: 200,
  /** One provider call. Resend's batch endpoint takes 100. */
  batchSize: 100,
  /** Admin lists. */
  pageSize: 25,
  /** The archive's first page and each Load more. */
  archivePage: 12,
  /** Retries of a soft bounce before the address is suppressed. */
  softBounces: 3,
  /** Gmail clips a message's HTML past about 102 KB. */
  clipBytes: 102_000,
  /** Warn a little before the clip. */
  clipWarnBytes: 90_000,
} as const;

/* Posts ----------------------------------------------------------------- */

export const postStatuses = [
  "draft",
  "scheduled",
  "published",
  "archived",
] as const;
export type PostStatus = (typeof postStatuses)[number];
export const postStatusLabels: Record<PostStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  published: "Published",
  archived: "Archived",
};

/**
 * A post, or a campaign (PRD 145, part C): one email to a segment of
 * people, email only, kept out of the posts list and off the site.
 */
export const postKinds = ["post", "campaign"] as const;
export type PostKind = (typeof postKinds)[number];

/** Where a post goes when it's published. */
export const postDeliveries = ["both", "web", "email"] as const;
export type PostDelivery = (typeof postDeliveries)[number];
export const postDeliveryLabels: Record<PostDelivery, string> = {
  both: "Web and email",
  web: "Web only",
  email: "Email only",
};
export const sendsEmail = (delivery: PostDelivery) => delivery !== "web";
export const showsOnWeb = (delivery: PostDelivery) => delivery !== "email";
/** A post anyone can read on the site: published, and not email only. */
export const postOnSite = (post: { status: string; delivery: string }) =>
  post.status === "published" && showsOnWeb(post.delivery as PostDelivery);

export const postSlugSchema = answerSlugSchema;

/**
 * The paywall break's lock (PRD 94's rules): who reads below it, and the
 * paywall the rest see in its place (null for the site's default).
 */
export const postAccessSchema = z.strictObject({
  // Not "Bought a product" (PRD 94, part C): a send can't tell who bought
  // what, so buyers would be emailed the cut-down copy.
  rule: accessRuleSchema.refine(
    (rule) => !("products" in rule),
    "A post can't be locked to buyers of a product. Choose a plan or Free with your email.",
  ),
  paywall: z.string().min(1).max(200).nullable().default(null),
});
export type PostAccess = z.infer<typeof postAccessSchema>;
export const defaultPostAccess: PostAccess = {
  rule: { paid: true },
  paywall: null,
};
/** The line the break shows, in the editor, on the web and in email. */
export const paywallBreakLine = "Paid subscribers only below this line";

/* Who gets it ----------------------------------------------------------- */

/**
 * Which subscribers a send goes to: everyone, those who don't pass the
 * post's lock (free), or those who do (paid); narrowed to subscribers who
 * chose these topics (someone who chose none gets every topic), and to a
 * saved segment of people when one is picked (PRD 123, part B).
 */
export const segmentAudiences = ["all", "free", "paid"] as const;
export type SegmentAudience = (typeof segmentAudiences)[number];
export const segmentAudienceLabels: Record<SegmentAudience, string> = {
  all: "All subscribers",
  free: "Free subscribers",
  paid: "Paid subscribers",
};
export const segmentSchema = z.strictObject({
  audience: z.enum(segmentAudiences).default("all"),
  topics: z.array(z.string().min(1).max(200)).max(20).default([]),
  /** A saved segment of people (segments.ts), or null for no narrowing. */
  segmentId: z.string().min(1).max(200).nullable().default(null),
});
export type Segment = z.infer<typeof segmentSchema>;
export const everyoneSegment: Segment = {
  audience: "all",
  topics: [],
  segmentId: null,
};

/**
 * A subject line test (part B): both subjects go to a sample of the list,
 * split evenly, and after `waitHours` the subject with more clickers (not
 * opens) goes to everyone else. A tie keeps the first subject.
 */
export const subjectTestLimits = {
  sample: { min: 10, max: 50, default: 20 },
  waitHours: { min: 1, max: 72, default: 4 },
} as const;
export const subjectTestSchema = z.strictObject({
  /** The percent of the list both subjects go to, half each. */
  sample: z
    .number()
    .int()
    .min(subjectTestLimits.sample.min)
    .max(subjectTestLimits.sample.max)
    .default(subjectTestLimits.sample.default),
  waitHours: z
    .number()
    .int()
    .min(subjectTestLimits.waitHours.min)
    .max(subjectTestLimits.waitHours.max)
    .default(subjectTestLimits.waitHours.default),
});
export type SubjectTest = z.infer<typeof subjectTestSchema>;
export const subjectVariants = ["a", "b"] as const;
export type SubjectVariant = (typeof subjectVariants)[number];

export const postInputSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1, "Give the post a title")
    .max(newsletterLimits.title),
  slug: postSlugSchema,
  subtitle: z.string().trim().max(newsletterLimits.subtitle).default(""),
  cover: postCoverSchema.nullable().default(null),
  body: z.string().max(newsletterLimits.body).default(""),
  /** Below the paywall break; empty for a post without one. */
  paidBody: z.string().max(newsletterLimits.body).default(""),
  /** The break's lock; null for a post without a break. */
  access: postAccessSchema.nullable().default(null),
  authorIds: z
    .array(z.string().min(1).max(200))
    .max(newsletterLimits.authors)
    .default([]),
  topicIds: z
    .array(z.string().min(1).max(200))
    .max(newsletterLimits.topics)
    .default([]),
  delivery: z.enum(postDeliveries).default("both"),
  /** The email's subject; empty uses the title. */
  subject: z.string().trim().max(newsletterLimits.subject).default(""),
  /** A subject line test's second subject (part B). */
  subjectB: z.string().trim().max(newsletterLimits.subject).default(""),
  /** The subject line test; null sends the one subject to everyone. */
  subjectTest: subjectTestSchema.nullable().default(null),
  /** The inbox's preview line; empty uses the subtitle. */
  preheader: z.string().trim().max(newsletterLimits.preheader).default(""),
  seoTitle: z.string().trim().max(newsletterLimits.seoTitle).default(""),
  seoDescription: z
    .string()
    .trim()
    .max(newsletterLimits.seoDescription)
    .default(""),
  segment: segmentSchema.default(everyoneSegment),
  /** Members comment on it (PRD 101, part B), while comments are on. */
  comments: z.boolean().default(true),
  /** Its audio, which makes it a podcast episode (PRD 122, part A). */
  episode: episodeSchema.nullable().default(null),
  /** A poll after the free part (PRD 120); null for none. */
  poll: pollInputSchema.nullable().default(null),
  /**
   * A campaign or post built on the canvas (PRD 146): the email's blocks,
   * sent and shown in place of the body; null for one that's written. A
   * post with a paywall break can't have one yet.
   */
  design: emailTreeSchema.nullable().default(null),
});
export type PostInput = z.infer<typeof postInputSchema>;

/** Whether a post's episode (PRD 122) is one only readers past its lock hear. */
export const paidEpisode = (post: {
  access: unknown;
  episode?: unknown;
}): boolean => !!post.access && isPaidEpisode(post.episode);

/**
 * A post has a part only some readers get once its break has a lock and
 * words below it, or a paid episode under the lock; otherwise the whole
 * post is free.
 */
export const hasPaidPart = (post: {
  access: unknown;
  paidBody: string;
  episode?: unknown;
  design?: unknown;
}): boolean =>
  (!!post.access &&
    (!!post.paidBody.trim() ||
      emailTreeHasPaywallBreak(post.design as EmailTree | null | undefined))) ||
  paidEpisode(post);

/** Why a post with a paywall break can't be designed on the canvas yet (PRD 146, part C). */
export const designedWithBreak =
  "A post with a paywall break can't be designed on the canvas yet. Remove the break first, or keep writing it.";
/** Why a post designed on the canvas can't take a paywall break yet. */
export const breakInDesigned =
  "A post designed on the canvas can't have a paywall break yet. Write it in Markdown again to add one.";

export const postCreateSchema = z.strictObject({
  title: postInputSchema.shape.title,
  slug: postSlugSchema.optional(),
  /**
   * What it starts from (PRD 145, part B): a template's subject line,
   * preview line and words. Without it, a post starts empty.
   */
  start: z
    .strictObject({
      subject: postInputSchema.shape.subject,
      preheader: postInputSchema.shape.preheader,
      body: postInputSchema.shape.body,
      /** A template built in Design (PRD 146) starts its design. */
      design: emailTreeSchema.nullable().optional(),
    })
    .optional(),
});
export type PostCreate = z.input<typeof postCreateSchema>;
/**
 * The input's fields with their defaults taken off: `.partial()` alone
 * still fills a missing field with its default, so saving only the body
 * would reset the delivery, the lock and the segment.
 */
const postFieldsWithoutDefaults = Object.fromEntries(
  Object.entries(postInputSchema.shape).map(([key, field]) => [
    key,
    field instanceof z.ZodDefault ? field.removeDefault() : field,
  ]),
) as {
  [K in keyof typeof postInputSchema.shape]: (typeof postInputSchema.shape)[K] extends z.ZodDefault<
    infer Inner
  >
    ? Inner
    : (typeof postInputSchema.shape)[K];
};
/** Only the fields sent change. */
export const postUpdateSchema = z
  .strictObject({
    ...postFieldsWithoutDefaults,
    /** The `updatedAt` the editor loaded; an older copy is refused. */
    baseUpdatedAt: z.string(),
  })
  .partial();
export type PostUpdate = z.infer<typeof postUpdateSchema>;

/**
 * Why a post can't go out, or null. A paid part needs a lock, and back; a
 * subject line test needs a second subject that differs from the first.
 */
export function postIssues(post: {
  title: string;
  body: string;
  paidBody: string;
  access: PostAccess | null;
  subject?: string;
  subjectB?: string;
  subjectTest?: SubjectTest | null;
  episode?: { paid: boolean } | null;
  /** A campaign needs the segment it goes to. */
  campaign?: { segmentId: string | null };
  /** A campaign or post built on the canvas (PRD 146), sent in place of the body. */
  design?: unknown;
}): string | null {
  if (post.campaign) {
    if (!post.title.trim()) return "Name the campaign before sending it.";
    if (post.design) {
      const problem = designIssue(post.design);
      if (problem) return problem;
    } else if (!post.body.trim()) return "Write the email before sending it.";
    if (!post.campaign.segmentId)
      return "Pick the segment it goes to before sending it.";
  }
  if (!post.title.trim()) return "Give the post a title before publishing.";
  if (post.design && !post.campaign) {
    const problem = designIssue(post.design);
    if (problem) return problem;
  }
  // An episode's audio is the post: its words may be a line of notes.
  if (
    !post.design &&
    !post.body.trim() &&
    !post.paidBody.trim() &&
    !post.episode
  )
    return "Write the post before publishing.";
  if (post.episode?.paid && !post.access)
    return "A paid episode needs a lock: add the paywall break, or make the episode free.";
  if (post.access && !post.paidBody.trim() && !post.episode?.paid)
    return "Write something below the paywall break, or remove the break.";
  if (post.subjectTest) {
    const second = post.subjectB?.trim() ?? "";
    if (!second)
      return "Write the second subject line, or turn off the subject test.";
    const first = subjectOf({ subject: post.subject ?? "", title: post.title });
    if (second.toLowerCase() === first.trim().toLowerCase())
      return "The two subject lines are the same. Change one, or turn off the subject test.";
  }
  return null;
}

/** A design's first error, which holds it as the pre-send check's do (PRD 146). */
function designIssue(given: unknown): string | null {
  const design = emailTreeSchema.safeParse(given);
  if (!design.success)
    return "The design can't be read. Reload the editor and save it again.";
  return (
    emailTreeProblems(design.data).find((each) => each.level === "error")
      ?.message ?? null
  );
}

/** The subject an email goes out with. */
export const subjectOf = (post: { subject: string; title: string }) =>
  post.subject.trim() || post.title;

/**
 * How far off a schedule must be. Admin asks for a new time inside it; the
 * server refuses only inside half of it, which leaves the click's trip and
 * a slightly wrong clock room.
 */
export const scheduleLeadMs = 60_000;

export const publishInputSchema = z.strictObject({
  /** A time in the future schedules it; without one it goes now. */
  at: z.iso.datetime({ offset: true }).optional(),
});

/* Sends ----------------------------------------------------------------- */

export const sendStatuses = [
  "queued",
  "sending",
  "paused",
  "sent",
  "cancelled",
] as const;
export type SendStatus = (typeof sendStatuses)[number];
export const sendStatusLabels: Record<SendStatus, string> = {
  queued: "Queued",
  sending: "Sending",
  paused: "Paused",
  sent: "Sent",
  cancelled: "Cancelled",
};

export const sendSummarySchema = z.object({
  id: z.string(),
  status: z.enum(sendStatuses),
  recipients: z.number().int(),
  sent: z.number().int(),
  queued: z.number().int(),
  failed: z.number().int(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  pausedReason: z.string().nullable(),
});
export type SendSummary = z.infer<typeof sendSummarySchema>;

/* Admin DTOs ------------------------------------------------------------ */

export const adminPostSchema = postInputSchema.extend({
  id: z.string(),
  kind: z.enum(postKinds),
  /** As kept: the poll and each answer have their ids. */
  poll: pollSchema.nullable(),
  status: z.enum(postStatuses),
  scheduledAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Written by an agent and not yet edited by a person. */
  agentDrafted: z.boolean(),
  /** An agent asked for it to go out then; an admin confirms in the editor. */
  scheduleRequest: z.object({ at: z.string() }).nullable(),
  send: sendSummarySchema.nullable(),
});
export type AdminPost = z.infer<typeof adminPostSchema>;

export const adminPostRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  status: z.enum(postStatuses),
  delivery: z.enum(postDeliveries),
  paid: z.boolean(),
  scheduledAt: z.string().nullable(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  agentDrafted: z.boolean(),
  scheduleRequested: z.boolean(),
  send: sendSummarySchema.nullable(),
  /** Unique clickers, and opens (includes Apple Mail privacy opens). */
  clicks: z.number().int(),
  opens: z.number().int(),
});
export type AdminPostRow = z.infer<typeof adminPostRowSchema>;

export const postListQuerySchema = z.object({
  status: z.enum(postStatuses).optional(),
  q: z.string().trim().max(newsletterLimits.search).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type PostListQuery = z.infer<typeof postListQuerySchema>;

export const adminPostListSchema = z.object({
  posts: z.array(adminPostRowSchema),
  total: z.number().int(),
  counts: z.record(z.enum(postStatuses), z.number().int()),
  /** Confirmed subscribers, and the addresses suppressed for good. */
  audience: z.object({
    confirmed: z.number().int(),
    suppressed: z.number().int(),
  }),
});
export type AdminPostList = z.infer<typeof adminPostListSchema>;

/** A send's exact recipients before it goes. */
export const audienceCountSchema = z.object({
  total: z.number().int(),
  free: z.number().int(),
  paid: z.number().int(),
  /** Confirmed subscribers left out: suppressed, or topics they didn't choose. */
  excluded: z.number().int(),
});
export type AudienceCount = z.infer<typeof audienceCountSchema>;

export const presendLevels = ["error", "warning"] as const;
export const presendIssueSchema = z.object({
  kind: z.enum([
    "address",
    "alt",
    "links",
    "size",
    "images",
    "spam",
    "subject",
    "content",
  ]),
  level: z.enum(presendLevels),
  message: z.string(),
});
export type PresendIssue = z.infer<typeof presendIssueSchema>;
export const presendCheckSchema = z.object({
  issues: z.array(presendIssueSchema),
  /** The free copy's HTML size in bytes, against Gmail's clip. */
  bytes: z.number().int(),
  links: z.number().int(),
  images: z.number().int(),
});
export type PresendCheck = z.infer<typeof presendCheckSchema>;

export const testSendResultSchema = z.object({
  sentTo: z.array(z.string()),
});

/** Opens never decide anything; clicks do. */
export const opensLabel = "Opens (includes Apple Mail privacy opens)";

/** A subject line test as it ran, for the post's results. */
export const subjectTestResultsSchema = z.object({
  sample: z.number().int(),
  waitHours: z.number().int(),
  arms: z.array(
    z.object({
      variant: z.enum(subjectVariants),
      subject: z.string(),
      sent: z.number().int(),
      /** Recipients who clicked, scanners left out: what decides. */
      clickers: z.number().int(),
      opens: z.number().int(),
    }),
  ),
  /** Recipients waiting for the winner. */
  held: z.number().int(),
  decideAt: z.string().nullable(),
  winner: z.enum(subjectVariants).nullable(),
  decidedAt: z.string().nullable(),
  /** Why it didn't run: the list was too small to split. */
  skipped: z.string().nullable(),
});
export type SubjectTestResults = z.infer<typeof subjectTestResultsSchema>;

/**
 * Money in the currency's smallest unit, one entry per currency (most
 * sites have one).
 */
export const moneyTotalsSchema = z.array(
  z.object({ currency: z.string(), amount: z.number().int() }),
);
export type MoneyTotals = z.infer<typeof moneyTotalsSchema>;

/**
 * What a post brought, by touch. Last touch: the post was the newsletter
 * visit nearest before the sign-up or payment (within the attribution
 * window). First touch: the visitor's first visit to the site came from
 * the post.
 */
export const touchResultsSchema = z.object({
  /** Accounts created. */
  signups: z.number().int(),
  /** Organisations whose first paid invoice followed. */
  paid: z.number().int(),
  /** Paid store orders. */
  orders: z.number().int(),
  /**
   * Those organisations' paid invoices net of tax to date, before refunds,
   * plus the orders' totals less what was refunded.
   */
  revenue: moneyTotalsSchema,
});
export type TouchResults = z.infer<typeof touchResultsSchema>;

/** Days a newsletter visit counts toward a last-touch sign-up or payment. */
export const newsletterAttributionDays = 30;

export const postRevenueSchema = z.object({
  /** Page views tagged with the post, and the visitors behind them. */
  visits: z.number().int(),
  visitors: z.number().int(),
  lastTouch: touchResultsSchema,
  firstTouch: touchResultsSchema,
});
export type PostRevenue = z.infer<typeof postRevenueSchema>;

export const postResultsSchema = z.object({
  send: sendSummarySchema.nullable(),
  delivered: z.number().int(),
  bounced: z.number().int(),
  complaints: z.number().int(),
  complaintRate: z.number(),
  unsubscribes: z.number().int(),
  opens: z.object({
    /** Recipients with an open, privacy and machine opens included. */
    total: z.number().int(),
    /** Opens that look like a machine's: Apple's proxy, a scanner. */
    machine: z.number().int(),
  }),
  clicks: z.object({
    total: z.number().int(),
    /** Recipients who clicked, scanners left out. */
    unique: z.number().int(),
    links: z.array(
      z.object({
        url: z.string(),
        total: z.number().int(),
        unique: z.number().int(),
      }),
    ),
  }),
  /** Subscribers who signed up from a click in this post. */
  newSubscribers: z.number().int(),
  subjectTest: subjectTestResultsSchema.nullable(),
  revenue: postRevenueSchema,
  /** The post's poll, counted (PRD 120); null for none. */
  poll: pollTallySchema.nullable(),
});
export type PostResults = z.infer<typeof postResultsSchema>;

/* Sending settings ------------------------------------------------------ */

export const newsletterProviders = ["resend", "ses", "log"] as const;
export type NewsletterProvider = (typeof newsletterProviders)[number];
export const newsletterProviderLabels: Record<NewsletterProvider, string> = {
  resend: "Resend",
  ses: "Amazon SES",
  log: "Development log",
};

const emailText = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));

export const newsletterSettingsSchema = z.strictObject({
  fromName: z.string().trim().max(newsletterLimits.fromName).default(""),
  /** The part before @: "hello" sends as hello@news.example.com. */
  fromLocal: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/,
      "Use letters, numbers, dots or hyphens",
    )
    .max(64)
    .default("hello"),
  /** The sending subdomain, kept apart from sign-in and receipt mail. */
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/,
      "Enter a domain like news.example.com",
    )
    .or(z.literal(""))
    .default(""),
  replyTo: emailText.or(z.literal("")).default(""),
  /** A postal address every bulk email must carry (CAN-SPAM, Resend's terms). */
  postalAddress: z
    .string()
    .trim()
    .max(newsletterLimits.postalAddress)
    .default(""),
  /** Who besides you a test send goes to. */
  testEmails: z.array(emailText).max(newsletterLimits.testEmails).default([]),
  /** Cap each day's sends while a new domain builds its reputation. */
  warmup: z.boolean().default(true),
  /** SES's three DKIM tokens (Resend's selector is always `resend`). */
  dkimTokens: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[a-z0-9]{8,64}$/i, "Paste a token SES shows"),
    )
    .max(3)
    .default([]),
});
export type NewsletterSettings = z.infer<typeof newsletterSettingsSchema>;
export type NewsletterSettingsInput = z.input<typeof newsletterSettingsSchema>;

/** The From line: "Name <hello@news.example.com>". */
export function fromAddress(
  settings: Pick<NewsletterSettings, "fromName" | "fromLocal" | "domain">,
  siteName: string,
) {
  const name = (settings.fromName || siteName).replace(/["<>\r\n]/g, "");
  return `"${name}" <${settings.fromLocal}@${settings.domain}>`;
}

/* Domain checks --------------------------------------------------------- */

export const dnsRecordIds = [
  "returnPath",
  "spf",
  "dkim",
  "dmarc",
  "tracking",
] as const;
export type DnsRecordId = (typeof dnsRecordIds)[number];

export const dnsRecordCheckSchema = z.object({
  id: z.enum(dnsRecordIds),
  label: z.string(),
  type: z.enum(["TXT", "MX", "CNAME", "A"]),
  /** Where it goes, in full. */
  name: z.string(),
  /** What to add there. */
  value: z.string(),
  /** What the lookup found. */
  found: z.array(z.string()),
  status: z.enum(["pass", "fail", "warn"]),
  required: z.boolean(),
  /** Why it failed, or what to know. */
  note: z.string(),
});
export type DnsRecordCheck = z.infer<typeof dnsRecordCheckSchema>;

export const dnsCheckSchema = z.object({
  domain: z.string(),
  checkedAt: z.string(),
  records: z.array(dnsRecordCheckSchema),
  /** SPF, DKIM and DMARC all pass. */
  passes: z.boolean(),
});
export type DnsCheck = z.infer<typeof dnsCheckSchema>;

/** Why a send past the test list is refused, naming the records to fix; null when it may go. */
export function dnsBlock(check: DnsCheck | null): string | null {
  if (!check)
    return "Check the sending domain's records first (Admin → Newsletter → Sending).";
  const failing = check.records.filter(
    (record) => record.required && record.status !== "pass",
  );
  if (failing.length === 0) return null;
  return `Sending is blocked until ${failing
    .map((record) => record.label)
    .join(", ")} ${failing.length === 1 ? "passes" : "pass"}: ${failing
    .map((record) => `add ${record.type} ${record.name} "${record.value}"`)
    .join("; ")}.`;
}

/* Warm-up and health ---------------------------------------------------- */

/**
 * A new domain's daily caps, by day since its first broadcast: they double
 * for a week, then grow more slowly. After the last day there's no cap.
 */
export const warmupCaps = [
  50, 100, 200, 400, 750, 1_250, 2_000, 3_000, 5_000, 8_000, 12_000, 20_000,
  30_000, 50_000,
] as const;
/** The cap on a day of the warm-up (0 is the first), or null once it's over. */
export function warmupCap(day: number): number | null {
  if (day < 0) return warmupCaps[0];
  return warmupCaps[Math.floor(day)] ?? null;
}

/**
 * Complaints against what was sent: Gmail and Yahoo want under 0.1%, and
 * 0.3% is their ceiling. Sending pauses at the ceiling; Admin warns from
 * the target.
 */
export const complaintRates = { target: 0.001, ceiling: 0.003 } as const;
export function complaintRate(complaints: number, sent: number) {
  return sent > 0 ? complaints / sent : 0;
}

export const suppressionReasons = [
  "hard_bounce",
  "soft_bounce",
  "complaint",
  "manual",
] as const;
export type SuppressionReason = (typeof suppressionReasons)[number];
export const suppressionReasonLabels: Record<SuppressionReason, string> = {
  hard_bounce: "Hard bounce",
  soft_bounce: "Repeated soft bounces",
  complaint: "Spam complaint",
  manual: "Added by an admin",
};

export const sendingOverviewSchema = z.object({
  provider: z.object({
    kind: z.enum(newsletterProviders).nullable(),
    /** Ready to deliver: keys set (and a sending domain chosen). */
    ready: z.boolean(),
    /** What's missing, in words; null when ready. */
    problem: z.string().nullable(),
    /** Bounces and complaints reach us: the webhook's secret is set. */
    webhook: z.boolean(),
    /** Where to point the provider's webhook. */
    webhookUrl: z.string(),
  }),
  settings: newsletterSettingsSchema,
  /** The name emails carry: the From name when blank, the header, the footer. */
  siteName: z.string(),
  dns: dnsCheckSchema.nullable(),
  /**
   * Account mail's domain (EMAIL_FROM's, PRD 116) and its last check: null
   * when it's unset or the newsletter's own. Nothing waits on it.
   */
  account: z.object({
    domain: z.string().nullable(),
    dns: dnsCheckSchema.nullable(),
  }),
  /** Why a send past the test list would be refused now; null when it may go. */
  blocked: z.string().nullable(),
  warmup: z.object({
    on: z.boolean(),
    /** Day of the warm-up, from 0; null before the first broadcast. */
    day: z.number().int().nullable(),
    /** Today's cap; null for none. */
    cap: z.number().int().nullable(),
    sentToday: z.number().int(),
  }),
  health: z.object({
    sent: z.number().int(),
    delivered: z.number().int(),
    bounced: z.number().int(),
    complaints: z.number().int(),
    complaintRate: z.number(),
    /** Set while sending is paused, with why. */
    paused: z.object({ at: z.string(), reason: z.string() }).nullable(),
    warning: z.string().nullable(),
  }),
  suppressions: z.record(z.enum(suppressionReasons), z.number().int()),
});
export type SendingOverview = z.infer<typeof sendingOverviewSchema>;

export const suppressionSchema = z.object({
  email: z.string(),
  reason: z.enum(suppressionReasons),
  detail: z.string(),
  createdAt: z.string(),
});
export type Suppression = z.infer<typeof suppressionSchema>;
export const suppressionListSchema = z.object({
  suppressions: z.array(suppressionSchema),
  total: z.number().int(),
});
export const suppressionInputSchema = z.strictObject({
  email: emailText,
  detail: z.string().trim().max(200).default(""),
});

/** Preferences, from the "Manage what you get" link. No sign-in. */
export const newsletterPreferencesSchema = z.object({
  email: z.string(),
  status: subscriberStatusSchema,
  /** Null: every topic. */
  topics: z.array(z.string()).nullable(),
  available: z.array(topicRefSchema.extend({ id: z.string() })),
});
export type NewsletterPreferences = z.infer<typeof newsletterPreferencesSchema>;
export const newsletterPreferencesInputSchema = z.strictObject({
  token: z.string().trim().min(16).max(200),
  topics: z.array(z.string().min(1).max(200)).max(50).nullable(),
});

/** The words a paywall break's call to action uses for a rule. */
export function breakCallToAction(rule: AccessRule) {
  if ("signedIn" in rule) return "Create a free account to keep reading";
  return "Upgrade to keep reading";
}

/**
 * What the page editor previews the Post page with (PRD 156, part B): the
 * posts with a page on the web (drafts and scheduled ones too), newest
 * change first, and the one asked for as a reader who doesn't pass its
 * lock sees it: never its paid part. With none asked for, the newest
 * published; null with none to show.
 */
export const postPagePreviewSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: z.enum(postStatuses),
      cover: z.string().nullable(),
    }),
  ),
  shown: z.object({ post: publicPostSchema, preview: z.boolean() }).nullable(),
});
export type PostPagePreview = z.infer<typeof postPagePreviewSchema>;
