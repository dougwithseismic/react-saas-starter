/*
 * Verified reviews (PRD 129, part A): a rating from 1 to 5 and a few words
 * on a product, a course or the community, from someone the store, the
 * courses or the community already know: a buyer of the product, a student
 * who finished the course, or a member for long enough. One per person per
 * thing. Each says why it counts ("Bought this", "Finished the course",
 * "Member for 3 months"). A moderator can hide one with a reason, never
 * change it. Pages, the average and `aggregateRating` count only reviews
 * that are verified now and not hidden.
 *
 * The words are plain text: never Markdown, never HTML. React escapes them
 * on the page and `headHtml` escapes them in JSON-LD.
 */
import { z } from "zod";

/** What a review is of. The community has no id of its own: it's `community`. */
export const reviewKinds = ["product", "course", "community"] as const;
export type ReviewKind = (typeof reviewKinds)[number];
export const reviewKindSchema = z.enum(reviewKinds);
export const reviewKindLabels: Record<ReviewKind, string> = {
  product: "Product",
  course: "Course",
  community: "Community",
};
/**
 * The kinds of product reviewed as products: what's shipped, downloaded or
 * bought as a bundle. A course sold in the store is reviewed as the course,
 * by whoever finished it, and a page's unlock has no page of its own.
 */
export const reviewedProductKinds = ["physical", "digital", "bundle"] as const;
export const isReviewedProductKind = (kind: string) =>
  (reviewedProductKinds as readonly string[]).includes(kind);

/** The id a community review's address carries. */
export const communityReviewId = "community";

export const reviewLimits = {
  /** The fewest and most characters a review's words hold. */
  bodyMin: 3,
  body: 2000,
  /** A moderator's reason for hiding one, shown to its reviewer. */
  reason: 300,
  /** Reviews one read of a thing answers at most. */
  page: 50,
  /** Reviews a product's or course's structured data carries. */
  structured: 5,
  /** Rows Admin → Reviews reads at once. */
  admin: 50,
  askAfterDays: 365,
  memberDays: 3650,
} as const;

/* Why a review counts ----------------------------------------------------- */

/**
 * What made its reviewer eligible: a paid order with the product on it, a
 * finished course, or their time in the community.
 */
export const reviewVerifications = [
  "purchase",
  "completion",
  "membership",
] as const;
export type ReviewVerification = (typeof reviewVerifications)[number];
export const reviewVerificationOf: Record<ReviewKind, ReviewVerification> = {
  product: "purchase",
  course: "completion",
  community: "membership",
};

const day = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `now`, never negative. */
export function wholeDaysBetween(from: Date, now: Date) {
  return Math.max(0, Math.floor((now.getTime() - from.getTime()) / day));
}

/** "12 days", "3 months", "2 years": how long, rounded down. */
export function memberFor(days: number) {
  const whole = Math.max(0, Math.floor(days));
  if (whole < 30) return `${whole} ${whole === 1 ? "day" : "days"}`;
  if (whole < 365) {
    const months = Math.floor(whole / 30);
    return `${months} ${months === 1 ? "month" : "months"}`;
  }
  const years = Math.floor(whole / 365);
  return `${years} ${years === 1 ? "year" : "years"}`;
}

/** The words beside a review's Verified mark. */
export function verifiedReason(verified: {
  by: ReviewVerification;
  /** For a member: whole days in the community when they wrote it. */
  days?: number | null;
}) {
  if (verified.by === "purchase") return "Bought this";
  if (verified.by === "completion") return "Finished the course";
  return `Member for ${memberFor(verified.days ?? 0)}`;
}

/**
 * A reviewer as pages name them: their first name and the initial of their
 * last ("Sam R."), never the whole name or an address. An account named by
 * its email address shows the first letter of it.
 */
export function reviewerName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "A member";
  if (trimmed.includes("@")) {
    const letter = /[\p{L}\p{N}]/u.exec(trimmed)?.[0];
    return letter ? `${letter.toLocaleUpperCase()}.` : "A member";
  }
  const words = trimmed.split(/\s+/);
  const first = words[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  const initial = last && /[\p{L}\p{N}]/u.exec(last)?.[0];
  return initial ? `${first} ${initial.toLocaleUpperCase()}.` : first;
}

/* Settings ---------------------------------------------------------------- */

/**
 * Admin → Reviews → Settings. `askAfterDays`: how long after an order is
 * paid its buyer is asked (0: the next run). `memberDays`: how long someone
 * has been in the community before they can review it.
 */
export const reviewSettingsSchema = z.object({
  askAfterDays: z.number().int().min(0).max(reviewLimits.askAfterDays),
  memberDays: z.number().int().min(1).max(reviewLimits.memberDays),
  /** Whether the ask is also emailed; members' home asks either way. */
  askByEmail: z.boolean(),
});
export type ReviewSettings = z.infer<typeof reviewSettingsSchema>;
export const defaultReviewSettings: ReviewSettings = {
  askAfterDays: 7,
  memberDays: 30,
  askByEmail: true,
};
export const reviewSettingsInputSchema = reviewSettingsSchema
  .partial()
  .strict();

/** Whether an order paid at `paidAt` is due its ask: exactly N days counts. */
export function reviewAskDue(
  paidAt: Date,
  settings: Pick<ReviewSettings, "askAfterDays">,
  now: Date,
) {
  return now.getTime() - paidAt.getTime() >= settings.askAfterDays * day;
}

/** Whether someone first in the community at `since` can review it: exactly N days counts. */
export function memberLongEnough(
  since: Date | null,
  settings: Pick<ReviewSettings, "memberDays">,
  now: Date,
) {
  return (
    since !== null &&
    now.getTime() - since.getTime() >= settings.memberDays * day
  );
}

/* Who can review ---------------------------------------------------------- */

/** Why someone can't review a thing. */
export const reviewRefusals = [
  "signed-out",
  "read-only",
  "unconfirmed",
  "reviewed",
  "not-buyer",
  "not-finished",
  "not-member",
  "member-too-new",
] as const;
export type ReviewRefusal = (typeof reviewRefusals)[number];

export function reviewRefusalText(
  why: ReviewRefusal,
  settings: Pick<ReviewSettings, "memberDays"> = defaultReviewSettings,
) {
  switch (why) {
    case "signed-out":
      return "Sign in to leave a review.";
    case "read-only":
      return "This account can only read.";
    case "unconfirmed":
      return "Confirm your email address to leave a review.";
    case "reviewed":
      return "You've already reviewed this.";
    case "not-buyer":
      return "Only people who bought this can review it.";
    case "not-finished":
      return "Finish the course to review it.";
    case "not-member":
      return "Only members of the community can review it.";
    case "member-too-new":
      return `You can review the community once you've been a member for ${memberFor(settings.memberDays)}.`;
  }
}

/**
 * What the store, the courses and the community recorded about one person
 * and one thing, read on the server. Never anything the request says.
 */
export type ReviewFacts = {
  kind: ReviewKind;
  person: { readOnly: boolean; emailVerified: boolean } | null;
  /** They already have a review of it. */
  reviewed: boolean;
  /** Product: a paid order of theirs still holds it (not refunded, cancelled or taken back). */
  bought?: boolean;
  /** Course: they finished every lesson at least once. */
  finished?: boolean;
  /** Community: it's open to them now, and when they were first in it. */
  member?: { open: boolean; since: Date | null };
};

export type ReviewEligibility =
  | { ok: true; verified: { by: ReviewVerification; days: number | null } }
  | { ok: false; why: ReviewRefusal };

/** Whether these facts let someone review, and what verifies it. */
export function reviewEligibility(
  facts: ReviewFacts,
  settings: Pick<ReviewSettings, "memberDays">,
  now: Date,
): ReviewEligibility {
  const { person } = facts;
  if (!person) return { ok: false, why: "signed-out" };
  if (person.readOnly) return { ok: false, why: "read-only" };
  if (facts.kind === "product") {
    if (!facts.bought) return { ok: false, why: "not-buyer" };
  } else if (facts.kind === "course") {
    if (!facts.finished) return { ok: false, why: "not-finished" };
  } else {
    if (!facts.member?.open) return { ok: false, why: "not-member" };
    if (!memberLongEnough(facts.member.since, settings, now))
      return { ok: false, why: "member-too-new" };
  }
  if (facts.reviewed) return { ok: false, why: "reviewed" };
  if (!person.emailVerified) return { ok: false, why: "unconfirmed" };
  return {
    ok: true,
    verified: {
      by: reviewVerificationOf[facts.kind],
      days:
        facts.kind === "community" && facts.member?.since
          ? wholeDaysBetween(facts.member.since, now)
          : null,
    },
  };
}

/* The rating -------------------------------------------------------------- */

export const reviewRatings = [1, 2, 3, 4, 5] as const;
export type ReviewRating = (typeof reviewRatings)[number];
export const ratingSchema = z.number().int().min(1).max(5);

/**
 * A thing's rating: how many reviews count, their average to one decimal
 * (null with none), and how many gave each number of stars, 1 to 5.
 */
export const reviewSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  average: z.number().min(1).max(5).nullable(),
  stars: z.tuple([
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
    z.number().int().nonnegative(),
  ]),
});
export type ReviewSummary = z.infer<typeof reviewSummarySchema>;
export const noReviews: ReviewSummary = {
  count: 0,
  average: null,
  stars: [0, 0, 0, 0, 0],
};

/** The summary of how many reviews gave each rating. */
export function reviewSummaryOfCounts(
  counts: Partial<Record<number, number>>,
): ReviewSummary {
  const stars = reviewRatings.map((rating) =>
    Math.max(0, Math.floor(Number(counts[rating] ?? 0))),
  ) as ReviewSummary["stars"];
  const count = stars.reduce((sum, n) => sum + n, 0);
  if (!count) return noReviews;
  const total = stars.reduce((sum, n, index) => sum + n * (index + 1), 0);
  return { count, average: Math.round((total / count) * 10) / 10, stars };
}

/**
 * The summary of a set of reviews: only those verified now and not hidden
 * count, towards the number and the average alike.
 */
export function reviewSummaryOf(
  reviews: readonly { rating: number; hidden: boolean; verified: boolean }[],
): ReviewSummary {
  const counts: Record<number, number> = {};
  for (const review of reviews) {
    if (review.hidden || !review.verified) continue;
    if (!Number.isInteger(review.rating)) continue;
    if (review.rating < 1 || review.rating > 5) continue;
    counts[review.rating] = (counts[review.rating] ?? 0) + 1;
  }
  return reviewSummaryOfCounts(counts);
}

/** "4.6": the average as pages and structured data write it. */
export const ratingText = (average: number) => average.toFixed(1);

/** "1 review", "12 reviews". */
export const reviewCountText = (count: number) =>
  `${count.toLocaleString("en-GB")} ${count === 1 ? "review" : "reviews"}`;

/* Reading ----------------------------------------------------------------- */

/** A character a review keeps: anything but control characters; tabs and line breaks stay. */
function printable(char: string) {
  const code = char.charCodeAt(0);
  return code === 9 || code === 10 || (code >= 32 && code !== 127);
}

/** Plain text: line breaks kept, runs of blank lines and edge space dropped. */
export function tidyReviewBody(body: string) {
  return Array.from(body.replace(/\r\n?/g, "\n"))
    .filter(printable)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const bodySchema = z
  .string()
  .max(reviewLimits.body * 2)
  .transform(tidyReviewBody)
  .pipe(
    z
      .string()
      .min(reviewLimits.bodyMin, "Add a few words about it")
      .max(
        reviewLimits.body,
        `Keep it under ${reviewLimits.body.toLocaleString("en")} characters`,
      ),
  );

/** POST /api/reviews/on/{kind}/{id}. */
export const reviewInputSchema = z.strictObject({
  rating: ratingSchema,
  body: bodySchema,
});
export type ReviewInput = z.infer<typeof reviewInputSchema>;

const verifiedSchema = z.object({
  by: z.enum(reviewVerifications),
  days: z.number().int().nonnegative().nullable(),
  /** `verifiedReason`, written by the server. */
  reason: z.string(),
});

/** A review as anyone reads it. */
export const publicReviewSchema = z.object({
  id: z.string(),
  rating: ratingSchema,
  body: z.string(),
  /** `reviewerName`: a first name and an initial. */
  author: z.string(),
  verified: verifiedSchema,
  createdAt: z.string(),
});
export type PublicReview = z.infer<typeof publicReviewSchema>;

/** What a review is of, as a link. `path` is null for the community. */
export const reviewTargetSchema = z.object({
  kind: reviewKindSchema,
  id: z.string(),
  title: z.string(),
  path: z.string().nullable(),
});
export type ReviewTarget = z.infer<typeof reviewTargetSchema>;

/** GET /api/reviews/on/{kind}/{id}: a thing's rating and its newest reviews. */
export const reviewListSchema = z.object({
  target: reviewTargetSchema,
  summary: reviewSummarySchema,
  reviews: z.array(publicReviewSchema),
});
export type ReviewList = z.infer<typeof reviewListSchema>;
export const reviewListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(reviewLimits.page).default(6),
});

/**
 * What a product's or course's page carries for its structured data and
 * first paint: the rating and the newest few reviews.
 */
export const pageReviewsSchema = z.object({
  summary: reviewSummarySchema,
  reviews: z.array(publicReviewSchema),
});
export type PageReviews = z.infer<typeof pageReviewsSchema>;

/** A member's own review, with what a moderator did to it. */
export const myReviewSchema = publicReviewSchema.extend({
  target: reviewTargetSchema,
  /** Hidden by a moderator, and why: only its reviewer and admins read this. */
  hidden: z.object({ at: z.string(), reason: z.string() }).nullable(),
  /** False once what verified it is gone (a refund): it shows nowhere. */
  counts: z.boolean(),
});
export type MyReview = z.infer<typeof myReviewSchema>;

/** Something a member is asked to review, in members' home. */
export const reviewAskSchema = z.object({
  target: reviewTargetSchema,
  verified: verifiedSchema,
});
export type ReviewAsk = z.infer<typeof reviewAskSchema>;

/** GET /api/reviews/mine: what they're asked for, and what they wrote. */
export const myReviewsSchema = z.object({
  asks: z.array(reviewAskSchema),
  reviews: z.array(myReviewSchema),
  /** Whether review requests are emailed to them. */
  emails: z.boolean(),
});
export type MyReviews = z.infer<typeof myReviewsSchema>;

/** GET /api/reviews/mine/{kind}/{id}: whether this person can review it. */
export const reviewStandingSchema = z.object({
  target: reviewTargetSchema,
  can: z.boolean(),
  why: z.enum(reviewRefusals).nullable(),
  /** `reviewRefusalText`, with the site's own number of days. */
  message: z.string().nullable(),
  review: myReviewSchema.nullable(),
});
export type ReviewStanding = z.infer<typeof reviewStandingSchema>;

export const reviewEmailSettingsSchema = z.strictObject({
  emails: z.boolean(),
});

/** POST /api/reviews/requests: an email's "stop these" link, by its token. */
export const reviewRequestsInputSchema = z.strictObject({
  token: z.string().min(16).max(300),
  on: z.boolean().default(false),
});
export const reviewRequestsSchema = z.object({ on: z.boolean() });

/* Admin → Reviews --------------------------------------------------------- */

export const adminReviewStates = ["visible", "hidden", "unverified"] as const;
export type AdminReviewState = (typeof adminReviewStates)[number];
export const adminReviewStateLabels: Record<AdminReviewState, string> = {
  visible: "Visible",
  hidden: "Hidden",
  unverified: "No longer verified",
};

export const adminReviewSchema = z.object({
  id: z.string(),
  target: reviewTargetSchema,
  rating: ratingSchema,
  body: z.string(),
  author: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  verified: verifiedSchema,
  state: z.enum(adminReviewStates),
  hidden: z
    .object({ at: z.string(), reason: z.string(), by: z.string().nullable() })
    .nullable(),
  createdAt: z.string(),
});
export type AdminReview = z.infer<typeof adminReviewSchema>;

export const adminReviewsQuerySchema = z.object({
  kind: reviewKindSchema.optional(),
  /** With `kind`: the product's or course's id. */
  target: z.string().trim().min(1).max(100).optional(),
  state: z.enum(adminReviewStates).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type AdminReviewsQuery = z.infer<typeof adminReviewsQuerySchema>;

export const adminReviewsSchema = z.object({
  reviews: z.array(adminReviewSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  counts: z.object({
    visible: z.number().int(),
    hidden: z.number().int(),
    unverified: z.number().int(),
  }),
  /** The things that have reviews, for the filter. */
  targets: z.array(reviewTargetSchema.extend({ reviews: z.number().int() })),
});
export type AdminReviews = z.infer<typeof adminReviewsSchema>;

/** POST /api/admin/reviews/{reviewId}/hide. */
export const reviewHideInputSchema = z.strictObject({
  reason: z
    .string()
    .trim()
    .min(3, "Say why, in a few words: the reviewer reads it")
    .max(reviewLimits.reason),
});

/** The things a Reviews block can show, for the editor's picker. */
export const reviewTargetsSchema = z.object({
  targets: z.array(reviewTargetSchema),
});
export type ReviewTargets = z.infer<typeof reviewTargetsSchema>;

/* The Reviews block ------------------------------------------------------- */

export const reviewsBlockName = "Reviews";
export const membersReviewsBlockName = "MembersReviews";
/**
 * The product blocks' Reviews (PRD 156): its product's rating and newest
 * reviews, the page's product's or one picked by id (`product`). It reads
 * as a Reviews block of that product.
 */
export const productReviewsBlockName = "ProductReviews";

export const reviewsLayouts = ["list", "grid"] as const;
export type ReviewsLayout = (typeof reviewsLayouts)[number];

export type ReviewsBlockProps = {
  /**
   * Whose reviews: `current` (the product or course whose page this is, or
   * the community on its home), `community`, `product:<id>` or
   * `course:<id>`.
   */
  of: string;
  heading: string;
  /** How many reviews it shows, newest first. */
  limit: number;
  layout: ReviewsLayout;
  /** The average, the count and the bars beside the list. */
  showSummary: boolean;
  /** "Write a review" for someone who can. */
  allowWriting: boolean;
};

export const reviewsBlockDefaults: ReviewsBlockProps = {
  of: "current",
  heading: "Reviews",
  limit: 6,
  layout: "list",
  showSummary: true,
  allowWriting: true,
};

/** What a block's `of` names, or null for `current` and anything else. */
export function reviewsBlockTarget(
  of: unknown,
): { kind: ReviewKind; id: string } | null {
  if (typeof of !== "string") return null;
  if (of === "community") return { kind: "community", id: communityReviewId };
  const at = of.indexOf(":");
  if (at <= 0) return null;
  const kind = of.slice(0, at);
  const id = of.slice(at + 1).trim();
  if (!id || id.length > 100) return null;
  return kind === "product" || kind === "course" ? { kind, id } : null;
}

/**
 * What a store product's reviews are of: the product, or for a course sold
 * in the store, its course.
 */
export const productReviewTarget = (product: {
  id: string;
  course?: { id: string } | null;
}): { kind: ReviewKind; id: string } =>
  product.course
    ? { kind: "course", id: product.course.id }
    : { kind: "product", id: product.id };

/** The `of` that names a target. */
export const reviewsBlockOf = (target: { kind: ReviewKind; id: string }) =>
  target.kind === "community" ? "community" : `${target.kind}:${target.id}`;

/**
 * The Reviews blocks' props in a page's content. A product's Reviews
 * (PRD 156) that picked a product also gives its id as `product`: a course
 * sold in the store is reviewed as its course, which only the product
 * says. One that picked the page's own product (`ownProduct`) shows the
 * page's, as `current`.
 */
export function reviewsBlocksIn(
  content: unknown,
  ownProduct?: string,
): (Partial<ReviewsBlockProps> & { product?: string })[] {
  if (!content || typeof content !== "object") return [];
  return Object.values(content as Record<string, unknown>).flatMap((node) => {
    const value = node as {
      type?: { resolvedName?: string };
      props?: Partial<ReviewsBlockProps> & { product?: unknown };
    } | null;
    const name = value?.type?.resolvedName;
    if (name === productReviewsBlockName) {
      const { product, limit } = value?.props ?? {};
      const picked =
        typeof product === "string" && product !== ownProduct ? product : "";
      return [
        {
          of: picked ? `product:${picked}` : "current",
          ...(picked ? { product: picked } : {}),
          ...(limit === undefined ? {} : { limit }),
        },
      ];
    }
    if (name !== reviewsBlockName) return [];
    // A Reviews block says what it shows in `of`, never by a product.
    const { product: _, ...props } = value?.props ?? {};
    return [props];
  });
}

/**
 * Whether any of these parts of a page (its content, header, footer,
 * in-place overlays) has a Reviews block showing this target: one naming
 * it, or one of `current` (or any `of` that names nothing, as the block
 * reads it) on the target's own page. On a product's page, a product's
 * Reviews that picked that product (`ownProduct`) shows the page's.
 */
export function reviewsBlockShows(
  parts: unknown[],
  target: { kind: ReviewKind; id: string },
  ownProduct?: string,
) {
  return parts.some((part) =>
    reviewsBlocksIn(part, ownProduct).some((props) => {
      const named = reviewsBlockTarget(props.of ?? reviewsBlockDefaults.of);
      return !named || (named.kind === target.kind && named.id === target.id);
    }),
  );
}

/** A block's limit as a safe whole number (an agent's import may give text). */
export function reviewsBlockLimit(limit: unknown) {
  const value = Math.floor(Number(limit));
  if (!Number.isFinite(value)) return reviewsBlockDefaults.limit;
  return Math.min(reviewLimits.page, Math.max(1, value));
}

/* Structured data --------------------------------------------------------- */

/**
 * schema.org's AggregateRating and Review for a thing's structured data,
 * or nothing with no reviews: a rating is never written with a count of 0.
 * The values are plain strings and numbers; `headHtml` escapes them.
 */
export function reviewStructuredData(
  reviews: PageReviews | null | undefined,
): Record<string, unknown> {
  const summary = reviews?.summary;
  if (!summary || summary.count < 1 || summary.average === null) return {};
  return {
    aggregateRating: {
      "@type": "AggregateRating",
      ratingValue: ratingText(summary.average),
      reviewCount: summary.count,
      bestRating: 5,
      worstRating: 1,
    },
    ...(reviews.reviews.length
      ? {
          review: reviews.reviews
            .slice(0, reviewLimits.structured)
            .map((review) => ({
              "@type": "Review",
              author: { "@type": "Person", name: review.author },
              datePublished: review.createdAt.slice(0, 10),
              reviewBody: review.body,
              reviewRating: {
                "@type": "Rating",
                ratingValue: review.rating,
                bestRating: 5,
                worstRating: 1,
              },
            })),
        }
      : {}),
  };
}
