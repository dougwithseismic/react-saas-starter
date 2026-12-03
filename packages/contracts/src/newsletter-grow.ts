import { z } from "zod";
import { newsletterLimits, touchResultsSchema } from "./newsletter.js";

/*
 * Growing the newsletter (PRD 100, part B): welcome emails after a
 * subscriber confirms or a member upgrades, referrals with milestones, and
 * revenue per post in Analytics. Subject line tests live with the post in
 * newsletter.ts. Referrals are separate from affiliates (PRD 21): nothing
 * here earns or writes a commission.
 */

/* Welcome emails ------------------------------------------------------- */

export const welcomeSequences = ["welcome", "paid"] as const;
export type WelcomeSequence = (typeof welcomeSequences)[number];
export const welcomeSequenceLabels: Record<WelcomeSequence, string> = {
  welcome: "New subscribers",
  paid: "Paid upgrades",
};
export const welcomeSteps = [1, 2, 3] as const;
export const welcomeEmailIds = welcomeSequences.flatMap((sequence) =>
  welcomeSteps.map((step) => `${sequence}-${step}`),
) as [string, ...string[]];
export const welcomeEmailIdSchema = z.enum(welcomeEmailIds);
export const welcomeEmailRef = (id: string) => {
  const [sequence, step] = id.split("-") as [WelcomeSequence, string];
  return { sequence, step: Number(step) };
};
/**
 * The campaign a welcome email's links carry (welcome:1, paid:2). A colon
 * can't be in a post's address, so it never names a post.
 */
export const welcomeCampaign = (id: string) => id.replace("-", ":");
/** A welcome email's name ("Paid welcome email 2"). */
export function welcomeEmailLabel(id: string): string {
  const { sequence, step } = welcomeEmailRef(id);
  return `${sequence === "paid" ? "Paid welcome" : "Welcome"} email ${step}`;
}
/** A welcome email's name from its campaign, or null for a post's. */
export function welcomeCampaignLabel(campaign: string): string | null {
  const id = campaign.replace(":", "-");
  return welcomeEmailIds.includes(id) ? welcomeEmailLabel(id) : null;
}
/** The longest delay: two months. */
export const welcomeMaxDelayDays = 60;
/**
 * A welcome email that couldn't go within this long of its time (sending
 * was paused, or the server was down) is skipped rather than sent late.
 */
export const welcomeLateDays = 2;

export const welcomeEmailInputSchema = z
  .strictObject({
    enabled: z.boolean(),
    delayDays: z.number().int().min(0).max(welcomeMaxDelayDays),
    subject: z.string().trim().max(newsletterLimits.subject),
    preheader: z.string().trim().max(newsletterLimits.preheader),
    body: z.string().max(newsletterLimits.body),
  })
  .superRefine((value, ctx) => {
    if (value.enabled && (!value.subject || !value.body.trim()))
      ctx.addIssue({
        code: "custom",
        path: ["enabled"],
        message: "Give it a subject and write it before turning it on.",
      });
  });
export type WelcomeEmailInput = z.infer<typeof welcomeEmailInputSchema>;

export const welcomeEmailSchema = z.object({
  id: z.string(),
  sequence: z.enum(welcomeSequences),
  step: z.number().int(),
  enabled: z.boolean(),
  delayDays: z.number().int(),
  subject: z.string(),
  preheader: z.string(),
  body: z.string(),
  updatedAt: z.string().nullable(),
  /** Counts only: who got it isn't listed here. */
  stats: z.object({
    sent: z.number().int(),
    /** Due later, after their delay. */
    waiting: z.number().int(),
    /** Recipients with an open, privacy opens included. */
    opens: z.number().int(),
    /** Recipients who clicked, scanners left out. */
    clickers: z.number().int(),
    unsubscribes: z.number().int(),
  }),
});
export type WelcomeEmail = z.infer<typeof welcomeEmailSchema>;

/* Referrals ------------------------------------------------------------ */

export const referralLimits = {
  /** The highest milestone. */
  milestone: 1000,
  milestones: 10,
  title: 120,
  message: 1000,
  code: 60,
} as const;

export const referralRewardKinds = [
  "download",
  "course",
  "coupon",
  "thanks",
] as const;
export type ReferralRewardKind = (typeof referralRewardKinds)[number];
export const referralRewardKindLabels: Record<ReferralRewardKind, string> = {
  download: "A download",
  course: "A course",
  coupon: "A Stripe coupon code",
  thanks: "A thank-you",
};

export const referralRewardInputSchema = z
  .strictObject({
    referrals: z.number().int().min(1).max(referralLimits.milestone),
    kind: z.enum(referralRewardKinds),
    title: z
      .string()
      .trim()
      .min(1, "Name the reward")
      .max(referralLimits.title),
    message: z.string().trim().max(referralLimits.message).default(""),
    downloadId: z.string().min(1).max(200).nullable().default(null),
    courseId: z.string().min(1).max(200).nullable().default(null),
    /** A promotion code made in Stripe, such as a month of a plan. */
    code: z.string().trim().max(referralLimits.code).default(""),
    enabled: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "download" && !value.downloadId)
      ctx.addIssue({
        code: "custom",
        path: ["downloadId"],
        message: "Pick the download",
      });
    if (value.kind === "course" && !value.courseId)
      ctx.addIssue({
        code: "custom",
        path: ["courseId"],
        message: "Pick the course",
      });
    if (value.kind === "coupon" && !value.code)
      ctx.addIssue({
        code: "custom",
        path: ["code"],
        message: "Enter the promotion code you made in Stripe",
      });
  });
export type ReferralRewardInput = z.input<typeof referralRewardInputSchema>;

export const referralRewardSchema = z.object({
  id: z.string(),
  referrals: z.number().int(),
  kind: z.enum(referralRewardKinds),
  title: z.string(),
  message: z.string(),
  downloadId: z.string().nullable(),
  courseId: z.string().nullable(),
  code: z.string(),
  enabled: z.boolean(),
  /** Times it was granted. */
  granted: z.number().int(),
});
export type ReferralReward = z.infer<typeof referralRewardSchema>;

export const referralSettingsInputSchema = z.strictObject({
  on: z.boolean(),
});

/** Admin → Newsletter → Grow: counts and settings, no one's address. */
export const growOverviewSchema = z.object({
  /** Why nothing sends now (no provider, the records), or null. */
  sendingBlock: z.string().nullable(),
  welcome: z.array(welcomeEmailSchema),
  referrals: z.object({
    on: z.boolean(),
    rewards: z.array(referralRewardSchema),
    totals: z.object({
      /** Subscribers with at least one confirmed referral. */
      referrers: z.number().int(),
      confirmed: z.number().int(),
      pending: z.number().int(),
      refused: z.number().int(),
      granted: z.number().int(),
    }),
  }),
  /** What a reward can be. */
  downloads: z.array(z.object({ id: z.string(), title: z.string() })),
  courses: z.array(z.object({ id: z.string(), title: z.string() })),
});
export type GrowOverview = z.infer<typeof growOverviewSchema>;

/** A subscriber's own referral page, from the token in their emails. */
export const referralPageSchema = z.object({
  email: z.string(),
  on: z.boolean(),
  /** Their link to share; null while referrals are off. */
  link: z.string().nullable(),
  confirmed: z.number().int(),
  /** Signed up through the link but not confirmed yet: these don't count. */
  pending: z.number().int(),
  milestones: z.array(
    z.object({
      id: z.string(),
      referrals: z.number().int(),
      kind: z.enum(referralRewardKinds),
      title: z.string(),
      unlocked: z.boolean(),
      /** Only once it's unlocked. */
      message: z.string().nullable(),
      download: z.object({ title: z.string(), url: z.string() }).nullable(),
      code: z.string().nullable(),
      course: z
        .object({ title: z.string(), slug: z.string(), claimed: z.boolean() })
        .nullable(),
    }),
  ),
});
export type ReferralPage = z.infer<typeof referralPageSchema>;

export const referralClaimInputSchema = z.strictObject({
  token: z.string().min(1).max(500),
  rewardId: z.string().min(1).max(200),
});

/** The address a referral link points at. */
export const referralParam = "friend";
export const referralCodeSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9]{6,20}$/i);

/**
 * Domains of throwaway inboxes. A referral from one never counts. Not a
 * complete list: it stops the common ones, and only referrals use it.
 */
const disposableEmailDomains = new Set([
  "10minutemail.com",
  "20minutemail.com",
  "33mail.com",
  "anonaddy.me",
  "burnermail.io",
  "discard.email",
  "dispostable.com",
  "dropmail.me",
  "emailondeck.com",
  "fakeinbox.com",
  "fakemail.net",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "inboxbear.com",
  "inboxkitten.com",
  "jetable.org",
  "mail.tm",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailnesia.com",
  "mailpoof.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "nada.email",
  "sharklasers.com",
  "spam4.me",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempail.com",
  "tempinbox.com",
  "tempmail.dev",
  "tempmail.net",
  "tempmailo.com",
  "tempr.email",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.de",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() ?? "";
  if (disposableEmailDomains.has(domain)) return true;
  // Subdomains of a listed domain (an inbox per subdomain).
  for (
    let at = domain.indexOf(".");
    at !== -1;
    at = domain.indexOf(".", at + 1)
  )
    if (disposableEmailDomains.has(domain.slice(at + 1))) return true;
  return false;
}

const dotlessDomains = new Set(["gmail.com", "googlemail.com"]);
/**
 * One mailbox's address, so a referrer can't count themselves with a +tag or
 * Gmail's ignored dots: lowercased, the +tag dropped, and Gmail's dots
 * removed.
 */
export function mailboxOf(email: string): string {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  const base = local.split("+")[0] ?? local;
  if (dotlessDomains.has(domain))
    return `${base.replaceAll(".", "")}@gmail.com`;
  return `${base}@${domain}`;
}

/* Revenue per post in Analytics --------------------------------------- */

export const newsletterRevenueQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const newsletterRevenueRowSchema = z.object({
  postId: z.string().nullable(),
  /** The post's slug: the campaign its links carry. */
  campaign: z.string(),
  title: z.string(),
  publishedAt: z.string().nullable(),
  visits: z.number().int(),
  visitors: z.number().int(),
  lastTouch: touchResultsSchema,
  firstTouch: touchResultsSchema,
});
export type NewsletterRevenueRow = z.infer<typeof newsletterRevenueRowSchema>;

/**
 * Analytics → Newsletter: visits, sign-ups, payments and revenue each post
 * brought within the window. Counts and sums only.
 */
export const newsletterRevenueReportSchema = z.object({
  days: z.number().int(),
  rows: z.array(newsletterRevenueRowSchema),
  totals: z.object({
    visits: z.number().int(),
    lastTouch: touchResultsSchema,
    firstTouch: touchResultsSchema,
  }),
});
export type NewsletterRevenueReport = z.infer<
  typeof newsletterRevenueReportSchema
>;
